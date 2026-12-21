"""Chat — docs/API.md "Chat" (mock: conversationSummary() handlers.ts 225, endpoints 855–930).

The frontend polls every 4 s, so the list endpoints use a constant number of queries.
Unread = messages from others newer than the viewer's conversation_members.last_read_at.
"""
from datetime import timedelta

from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .. import schemas
from ..dto import person
from ..errors import not_found
from ..models import (
    ClassEnrollment,
    Conversation,
    ConversationMember,
    ConversationType,
    EnrollmentStatus,
    Message,
    SchoolClass,
    User,
    UserRole,
)
from ..services import polish_sort_key, user_class_ids
from ..utils import is_uuid, iso_timestamp
from ..validation import parse_body


def _summaries(conversations: list[Conversation], viewer: User) -> list[dict]:
    """ConversationSummary[] in the given order — 3 queries for any number of conversations."""
    ids = [c.id for c in conversations]
    members: dict = {cid: [] for cid in ids}
    for m in ConversationMember.objects.filter(conversation_id__in=ids).select_related('user').order_by('id'):
        members[m.conversation_id].append(m)
    last_messages = {
        m.conversation_id: m
        for m in Message.objects.filter(conversation_id__in=ids)
        .select_related('sender')
        .order_by('conversation_id', '-created_at', '-id')
        .distinct('conversation_id')
    }
    unread_filter = Q()
    for cid in ids:
        mine = next((m for m in members[cid] if m.user_id == viewer.id), None)
        last_read = mine.last_read_at if mine else None
        unread_filter |= Q(conversation_id=cid, **({'created_at__gt': last_read} if last_read else {}))
    unread = dict(
        Message.objects.filter(unread_filter).exclude(sender=viewer)
        .values('conversation_id').annotate(n=Count('id')).values_list('conversation_id', 'n')
    ) if ids else {}

    result = []
    for c in conversations:
        people = [m.user for m in members[c.id]]
        if c.type == ConversationType.CLASS_GROUP:
            title = f'Klasa {c.school_class.name}'
            subtitle = f'Skarbnik i {max(0, len(people) - 1)} rodziców'
        else:
            other = next((u for u in people if u.id != viewer.id), viewer)
            title = 'Administrator' if other.role == UserRole.ADMIN else f'{other.first_name} {other.last_name}'
            if c.type == ConversationType.ADMIN_TREASURER:
                class_name = c.school_class.name if c.school_class else ''
                subtitle = f'Skarbnik · {class_name}' if viewer.role == UserRole.ADMIN else 'Kontakt z administratorem'
            else:
                subtitle = 'Rodzic'
        last = last_messages.get(c.id)
        result.append({
            'id': str(c.id),
            'type': c.type,
            'title': title,
            'subtitle': subtitle,
            'lastMessage': {
                'content': last.content,
                'senderName': 'Ty' if last.sender_id == viewer.id else last.sender.first_name,
                'createdAt': iso_timestamp(last.created_at),
            } if last else None,
            'unreadCount': unread.get(c.id, 0),
        })
    return result


def _require_member(conversation_id, user: User) -> Conversation:
    if is_uuid(conversation_id):
        conv = Conversation.objects.filter(id=conversation_id, members__user=user).first()
        if conv is not None:
            return conv
    raise not_found('Nie znaleziono rozmowy')


def _message_dto(m: Message, viewer: User) -> dict:
    return {
        'id': str(m.id),
        'conversationId': str(m.conversation_id),
        'sender': person(m.sender),
        'content': m.content,
        'createdAt': iso_timestamp(m.created_at),
        'isMine': m.sender_id == viewer.id,
    }


@api_view(['GET', 'POST'])
def conversations(request):
    if request.method == 'POST':
        return start_conversation(request)
    user: User = request.user
    convs = list(
        Conversation.objects.filter(members__user=user).select_related('school_class').order_by('created_at', 'id')
    )
    rows = _summaries(convs, user)
    # latest message first; conversations without messages last (stable sort keeps creation order)
    rows.sort(key=lambda r: r['lastMessage']['createdAt'] if r['lastMessage'] else '', reverse=True)
    return Response(rows)


def start_conversation(request):
    """1:1 conversation with another user; an existing one of the same type is reused."""
    user: User = request.user
    data = parse_body(request, schemas.start_conversation_schema)
    other_id = data['userId']
    if not is_uuid(other_id) or str(other_id) == str(user.id):
        raise not_found('Nie znaleziono użytkownika')
    with transaction.atomic():
        # Lock both users (in id order, no deadlock) so two parallel starts cannot create two conversations.
        locked = list(User.objects.select_for_update().filter(id__in=[user.id, other_id]).order_by('id'))
        other = next((u for u in locked if str(u.id) == str(other_id)), None)
        if other is None:
            raise not_found('Nie znaleziono użytkownika')
        conv_type = (
            ConversationType.ADMIN_TREASURER
            if UserRole.ADMIN in (user.role, other.role)
            else ConversationType.DIRECT
        )
        conv = (
            # count all members first: an annotate after the member filters would count only the filtered rows
            Conversation.objects.annotate(n=Count('members'))
            .filter(type=conv_type, n=2)
            .filter(members__user=user)
            .filter(members__user=other)
            .order_by('created_at')
            .first()
        )
        if conv is None:
            school_class = None
            if conv_type == ConversationType.ADMIN_TREASURER:
                treasurer = other if user.role == UserRole.ADMIN else user
                school_class = SchoolClass.objects.filter(treasurer=treasurer).order_by('created_at', 'id').first()
            conv = Conversation.objects.create(type=conv_type, school_class=school_class)
            ConversationMember.objects.bulk_create(
                [ConversationMember(conversation=conv, user=user), ConversationMember(conversation=conv, user=other)]
            )
    conv = Conversation.objects.select_related('school_class').get(id=conv.id)
    return Response(_summaries([conv], user)[0], status=201)


@api_view(['GET'])
def contacts(request):
    """ChatContact[]: treasurers and parents of my classes; for the admin — every class treasurer."""
    user: User = request.user
    if user.role == UserRole.ADMIN:
        classes = list(SchoolClass.objects.select_related('treasurer').order_by('created_at', 'id'))
    else:
        by_id = {c.id: c for c in SchoolClass.objects.filter(id__in=user_class_ids(user)).select_related('treasurer')}
        classes = [by_id[cid] for cid in user_class_ids(user) if cid in by_id]
    parents: dict = {c.id: [] for c in classes}
    if user.role != UserRole.ADMIN:
        enrollments = (
            ClassEnrollment.objects.filter(school_class__in=classes, status=EnrollmentStatus.ACTIVE)
            .select_related('child__parent')
            .order_by('requested_at', 'id')
        )
        for e in enrollments:
            parents[e.school_class_id].append(e.child.parent)

    found: dict = {}
    for cls in classes:
        for u in [cls.treasurer, *parents[cls.id]]:
            if u.id == user.id or u.id in found:
                continue
            role = 'Skarbnik' if cls.treasurer_id == u.id else 'Rodzic'
            found[u.id] = {
                'userId': str(u.id),
                'firstName': u.first_name,
                'lastName': u.last_name,
                'subtitle': f'{role} · Klasa {cls.name}',
            }
    return Response(sorted(found.values(), key=lambda c: polish_sort_key(c['lastName'])))


@api_view(['GET', 'POST'])
def messages(request, conversation_id):
    user: User = request.user
    conv = _require_member(conversation_id, user)
    if request.method == 'GET':
        rows = Message.objects.filter(conversation=conv).select_related('sender').order_by('created_at', 'id')
        return Response([_message_dto(m, user) for m in rows])
    data = parse_body(request, schemas.message_schema)
    with transaction.atomic():
        # Lock the conversation so sends in it are serialised, and keep created_at strictly increasing:
        # two messages in the same clock tick would otherwise be ordered by their random UUID.
        Conversation.objects.select_for_update().filter(id=conv.id).first()
        now = timezone.now()
        last = Message.objects.filter(conversation=conv).order_by('-created_at').values_list('created_at', flat=True).first()
        if last is not None and now <= last:
            now = last + timedelta(microseconds=1)
        m = Message.objects.create(conversation=conv, sender=user, content=data['content'], created_at=now)
        # what I wrote myself is read
        ConversationMember.objects.filter(conversation=conv, user=user).update(last_read_at=m.created_at)
    return Response(_message_dto(m, user), status=201)


@api_view(['POST'])
def mark_read(request, conversation_id):
    user: User = request.user
    conv = _require_member(conversation_id, user)
    ConversationMember.objects.filter(conversation=conv, user=user).update(last_read_at=timezone.now())
    return Response(status=204)
