"""Read-side business logic shared by many endpoints — port of client/src/mocks/selectors.ts.

Computed values (paid per child, amount due, visibility) live here so that children, classes,
fundraisers, dashboard, reports and admin all compute the same numbers (docs/BUSINESS_RULES.md).
Functions work on batches to avoid one query per row.
"""
import secrets
import uuid
from collections import defaultdict
from collections.abc import Iterable

from django.db.models import Sum
from django.utils import timezone

from .dto import person
from .errors import forbidden, not_found
from .models import (
    Child,
    ClassEnrollment,
    ClassInviteCode,
    EnrollmentStatus,
    Fundraiser,
    FundraiserChild,
    FundraiserStatus,
    SchoolClass,
    Transaction,
    TransactionType,
    User,
)
from .utils import is_uuid, iso_date

# ───────────── lookups ─────────────


def get_or_404(queryset, id_value, message: str):
    """Row by id from ``queryset``; malformed or unknown ids -> 404 with ``message``."""
    obj = queryset.filter(id=id_value).first() if is_uuid(id_value) else None
    if obj is None:
        raise not_found(message)
    return obj


# ───────────── visibility ─────────────


def user_class_ids(user: User) -> list[uuid.UUID]:
    """Classes visible to a user: where they are the treasurer or have a child with an ACTIVE enrolment.

    Treasurer classes first, then the others (both by creation time), like the mock.
    """
    treasured = list(SchoolClass.objects.filter(treasurer=user).order_by('created_at').values_list('id', flat=True))
    via_children = (
        ClassEnrollment.objects.filter(child__parent=user, status=EnrollmentStatus.ACTIVE)
        .order_by('school_class__created_at')
        .values_list('school_class_id', flat=True)
    )
    ids = list(treasured)
    for class_id in via_children:
        if class_id not in ids:
            ids.append(class_id)
    return ids


def require_treasurer(class_id, user: User) -> SchoolClass:
    """The class must exist (404) and the user must be its treasurer (403) — same order as the mock."""
    cls = get_or_404(SchoolClass.objects.all(), class_id, 'Nie znaleziono klasy')
    if cls.treasurer_id != user.id:
        raise forbidden('Tylko Skarbnik klasy może to zrobić')
    return cls


def require_visible_class(class_id, user: User) -> SchoolClass:
    if not is_uuid(class_id) or uuid.UUID(str(class_id)) not in user_class_ids(user):
        raise not_found('Nie znaleziono klasy')
    return SchoolClass.objects.get(id=class_id)


# ───────────── payments per child ─────────────


def paid_map(fundraiser_ids: Iterable) -> dict[tuple[uuid.UUID, uuid.UUID], int]:
    """(fundraiser_id, child_id) -> paid = Σ CONTRIBUTION − Σ CONTRIBUTION_WITHDRAWAL (refunds are not subtracted)."""
    rows = (
        Transaction.objects.filter(
            fundraiser_id__in=list(fundraiser_ids),
            child_id__isnull=False,
            type__in=[TransactionType.CONTRIBUTION, TransactionType.CONTRIBUTION_WITHDRAWAL],
        )
        .values('fundraiser_id', 'child_id', 'type')
        .annotate(total=Sum('amount'))
    )
    result: dict[tuple[uuid.UUID, uuid.UUID], int] = defaultdict(int)
    for row in rows:
        sign = 1 if row['type'] == TransactionType.CONTRIBUTION else -1
        result[(row['fundraiser_id'], row['child_id'])] += sign * int(row['total'])
    return result


def status_for(paid: int, amount: int) -> str:
    if paid >= amount:
        return 'PAID'
    return 'PARTIAL' if paid > 0 else 'UNPAID'


def open_fundraisers():
    """Fundraisers that still collect money: ACTIVE and not blocked by the admin."""
    return Fundraiser.objects.filter(status=FundraiserStatus.ACTIVE, is_blocked=False)


def dues_for_children(child_ids: Iterable) -> dict[uuid.UUID, dict]:
    """child_id -> {fundraisers: [(Fundraiser, paid)], activeFundraisers, amountDue} over all open fundraisers."""
    child_ids = list(child_ids)
    links = (
        FundraiserChild.objects.filter(child_id__in=child_ids, fundraiser__in=open_fundraisers())
        .select_related('fundraiser')
        .order_by('fundraiser__created_at')
    )
    links = list(links)
    paid = paid_map({link.fundraiser_id for link in links})
    result = {cid: {'fundraisers': [], 'activeFundraisers': 0, 'amountDue': 0} for cid in child_ids}
    for link in links:
        f = link.fundraiser
        p = paid[(f.id, link.child_id)]
        entry = result[link.child_id]
        entry['fundraisers'].append((f, p))
        entry['activeFundraisers'] += 1
        entry['amountDue'] += max(0, int(f.amount_per_child) - p)
    return result


# ───────────── children ─────────────


def current_enrollments(child_ids: Iterable) -> dict[uuid.UUID, ClassEnrollment]:
    """child_id -> its current (PENDING or ACTIVE) enrolment, with the class loaded."""
    rows = (
        ClassEnrollment.objects.filter(child_id__in=list(child_ids))
        .exclude(status=EnrollmentStatus.REMOVED)
        .select_related('school_class')
        .order_by('requested_at')
    )
    return {e.child_id: e for e in rows}  # latest wins if there were ever two


def current_enrollment(child: Child) -> ClassEnrollment | None:
    return current_enrollments([child.id]).get(child.id)


def to_child_dtos(children: list[Child], viewer: User) -> list[dict]:
    """ChildDto[]"""
    ids = [c.id for c in children]
    enrollments = current_enrollments(ids)
    dues = dues_for_children(ids)
    result = []
    for child in children:
        e = enrollments.get(child.id)
        cls = e.school_class if e else None
        result.append(
            {
                'id': str(child.id),
                'firstName': child.first_name,
                'lastName': child.last_name,
                'birthDate': child.birth_date.isoformat() if child.birth_date else None,
                'avatarUrl': child.avatar_url,
                'class': (
                    {
                        'id': str(cls.id),
                        'name': cls.name,
                        'schoolName': cls.school_name or '',
                        'isTreasurer': cls.treasurer_id == viewer.id,
                    }
                    if cls
                    else None
                ),
                'enrollmentStatus': e.status if e else None,
                'activeFundraisers': dues[child.id]['activeFundraisers'],
                'amountDue': dues[child.id]['amountDue'],
            }
        )
    return result


def to_child_dto(child: Child, viewer: User) -> dict:
    return to_child_dtos([child], viewer)[0]


# ───────────── classes ─────────────

CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'  # no 0/O/1/I


def active_invite_code(code: str) -> ClassInviteCode | None:
    """Active, not expired invite code (or None)."""
    invite = ClassInviteCode.objects.select_related('school_class').filter(code=code, is_active=True).first()
    if invite and invite.expires_at and invite.expires_at < timezone.now():
        return None
    return invite


def class_invite_code(cls: SchoolClass) -> ClassInviteCode | None:
    return ClassInviteCode.objects.filter(school_class=cls, is_active=True).order_by('-created_at').first()


def generate_class_code(class_name: str) -> str:
    """'<CLASS NAME up to 4 chars>-XXXX', matching CLASS_CODE_RE; unique among all codes."""
    prefix = ''.join(ch for ch in class_name.upper() if ch.isascii() and ch.isalnum())[:4] or 'KL'
    while True:
        code = f"{prefix}-{''.join(secrets.choice(CODE_ALPHABET) for _ in range(4))}"
        if not ClassInviteCode.objects.filter(code=code).exists():
            return code


def to_class_summary(cls: SchoolClass, viewer: User) -> dict:
    """ClassSummary"""
    return {
        'id': str(cls.id),
        'name': cls.name,
        'schoolName': cls.school_name or '',
        'isTreasurer': cls.treasurer_id == viewer.id,
    }


def to_class_detail(cls: SchoolClass, viewer: User) -> dict:
    """ClassDetail — the invite code is shown only to the treasurer."""
    is_treasurer = cls.treasurer_id == viewer.id
    invite = class_invite_code(cls) if is_treasurer else None
    return {
        **to_class_summary(cls, viewer),
        'schoolYear': cls.school_year or '',
        'treasurer': person(cls.treasurer),
        'childrenCount': ClassEnrollment.objects.filter(school_class=cls, status=EnrollmentStatus.ACTIVE).count(),
        'inviteCode': {'code': invite.code, 'expiresAt': iso_date(invite.expires_at)} if invite else None,
    }


# ───────────── sorting ─────────────

_PL_ALPHABET = 'aąbcćdeęfghijklłmnńoópqrsśtuvwxyzźż'
_PL_ORDER = {ch: i for i, ch in enumerate(_PL_ALPHABET)}


def polish_sort_key(text: str) -> tuple:
    """Approximation of localeCompare(..., 'pl'): Polish letter order, case-insensitive."""
    return tuple(_PL_ORDER.get(ch, 100 + ord(ch)) for ch in text.lower())
