"""Classes & enrolment — docs/API.md "Classes" (mock: handlers.ts, section "classes")."""
from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .. import schemas
from ..dto import person
from ..errors import not_found
from ..models import (
    ClassEnrollment,
    ClassInviteCode,
    Conversation,
    ConversationMember,
    ConversationType,
    EnrollmentStatus,
    FundraiserChild,
    SchoolClass,
    User,
)
from ..services import (
    class_invite_code,
    dues_for_children,
    generate_class_code,
    get_or_404,
    open_fundraisers,
    paid_map,
    polish_sort_key,
    require_treasurer,
    require_visible_class,
    to_class_detail,
    to_class_summary,
    user_class_ids,
)
from ..utils import is_uuid, iso_date, iso_timestamp
from ..validation import parse_body


@api_view(['GET', 'POST'])
def classes(request):
    user: User = request.user
    if request.method == 'GET':
        by_id = SchoolClass.objects.in_bulk(user_class_ids(user))
        return Response([to_class_summary(by_id[class_id], user) for class_id in user_class_ids(user)])

    data = parse_body(request, schemas.create_class_schema)
    with transaction.atomic():
        cls = SchoolClass.objects.create(
            name=data['name'], school_name=data['schoolName'], school_year=data['schoolYear'], treasurer=user
        )
        ClassInviteCode.objects.create(school_class=cls, code=generate_class_code(cls.name))
        conversation = Conversation.objects.create(type=ConversationType.CLASS_GROUP, school_class=cls)
        ConversationMember.objects.create(conversation=conversation, user=user)
    return Response(to_class_detail(cls, user), status=201)


@api_view(['GET'])
def class_detail(request, class_id):
    user: User = request.user
    cls = require_visible_class(class_id, user)
    return Response(to_class_detail(cls, user))


@api_view(['GET'])
def class_children(request, class_id):
    """ClassChildRow[] for ACTIVE children, sorted by last name (Polish order)."""
    user: User = request.user
    cls = require_visible_class(class_id, user)
    enrollments = list(
        ClassEnrollment.objects.filter(school_class=cls, status=EnrollmentStatus.ACTIVE).select_related('child__parent')
    )
    child_ids = [e.child_id for e in enrollments]

    # this class's open fundraisers and who takes part in them
    class_fundraisers = {f.id: f for f in open_fundraisers().filter(school_class=cls)}
    participation: dict = {}
    for link in FundraiserChild.objects.filter(
        fundraiser_id__in=class_fundraisers, child_id__in=child_ids, is_excluded=False
    ):
        participation.setdefault(link.child_id, []).append(class_fundraisers[link.fundraiser_id])
    paid = paid_map(class_fundraisers)
    dues = dues_for_children(child_ids)  # amount due over ALL open fundraisers, like the mock

    rows = []
    for e in enrollments:
        child = e.child
        mine = participation.get(child.id, [])
        rows.append(
            {
                'childId': str(child.id),
                'firstName': child.first_name,
                'lastName': child.last_name,
                'birthDate': iso_date(child.birth_date),
                'avatarUrl': child.avatar_url,
                'parent': person(child.parent),
                'paidFundraisers': sum(1 for f in mine if paid[(f.id, child.id)] >= f.amount_per_child),
                'activeFundraisers': len(mine),
                'amountDue': dues[child.id]['amountDue'],
            }
        )
    rows.sort(key=lambda r: polish_sort_key(r['lastName']))
    return Response(rows)


@api_view(['GET'])
def pending_enrollments(request, class_id):
    """PendingEnrollment[] — join requests waiting for the treasurer (newest first)."""
    user: User = request.user
    cls = require_treasurer(class_id, user)
    pending = (
        ClassEnrollment.objects.filter(school_class=cls, status=EnrollmentStatus.PENDING)
        .select_related('child__parent')
        .order_by('-requested_at')
    )
    return Response(
        [
            {
                'enrollmentId': str(e.id),
                'child': {'id': str(e.child.id), 'firstName': e.child.first_name, 'lastName': e.child.last_name},
                'parent': person(e.child.parent),
                'requestedAt': iso_timestamp(e.requested_at),
            }
            for e in pending
        ]
    )


@api_view(['POST'])
def decide_enrollment(request, class_id, enrollment_id, action):
    """approve -> ACTIVE (+ parent joins the class group chat); reject -> REMOVED."""
    if action not in ('approve', 'reject'):
        raise not_found()
    user: User = request.user
    cls = require_treasurer(class_id, user)
    with transaction.atomic():
        enrollment = get_or_404(
            ClassEnrollment.objects.select_for_update().filter(school_class=cls, status=EnrollmentStatus.PENDING),
            enrollment_id,
            'Nie znaleziono prośby',
        )
        now = timezone.now()
        if action == 'approve':
            enrollment.status = EnrollmentStatus.ACTIVE
            enrollment.approved_at = now
            enrollment.save(update_fields=['status', 'approved_at'])
            parent_id = enrollment.child.parent_id
            conversation = Conversation.objects.filter(type=ConversationType.CLASS_GROUP, school_class=cls).first()
            if conversation:
                ConversationMember.objects.get_or_create(conversation=conversation, user_id=parent_id)
        else:
            enrollment.status = EnrollmentStatus.REMOVED
            enrollment.left_at = now
            enrollment.save(update_fields=['status', 'left_at'])
    return Response(status=204)


@api_view(['POST'])
def regenerate_invite_code(request, class_id):
    """New invite code; the previous one is deactivated (one active code per class)."""
    user: User = request.user
    cls = require_treasurer(class_id, user)
    with transaction.atomic():
        previous = class_invite_code(cls)
        # keep the previous expiry date if it is still in the future (the mock keeps it too)
        expires_at = previous.expires_at if previous and previous.expires_at and previous.expires_at > timezone.now() else None
        ClassInviteCode.objects.filter(school_class=cls, is_active=True).update(is_active=False)
        invite = ClassInviteCode.objects.create(school_class=cls, code=generate_class_code(cls.name), expires_at=expires_at)
    return Response({'code': invite.code, 'expiresAt': iso_date(invite.expires_at)})


@api_view(['DELETE'])
def remove_child_from_class(request, class_id, child_id):
    user: User = request.user
    cls = require_treasurer(class_id, user)
    enrollment = ClassEnrollment.objects.filter(
        school_class=cls, child_id=child_id, status=EnrollmentStatus.ACTIVE
    ).first() if is_uuid(child_id) else None
    if enrollment is None:
        raise not_found('Dziecko nie należy do tej klasy')
    enrollment.status = EnrollmentStatus.REMOVED
    enrollment.left_at = timezone.now()
    enrollment.save(update_fields=['status', 'left_at'])
    return Response(status=204)

