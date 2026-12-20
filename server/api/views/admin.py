"""Admin panel — docs/API.md "Admin" (mock: handlers.ts 940–1040, BUSINESS_RULES "Admin").

Every endpoint is for role ADMIN only; anyone else gets 403 FORBIDDEN.
"""
from django.db import transaction
from django.db.models import Sum
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .. import schemas
from ..errors import forbidden, not_found
from ..models import (
    Account,
    AccountType,
    AdminAction,
    ClassEnrollment,
    EnrollmentStatus,
    Fundraiser,
    FundraiserStatus,
    Invoice,
    SchoolClass,
    Transaction,
    TransactionType,
    User,
    UserRole,
)
from ..reports import system_report
from ..services import polish_sort_key
from ..utils import is_uuid
from ..validation import parse_body


def require_admin(user: User) -> None:
    if user.role != UserRole.ADMIN:
        raise forbidden('Brak uprawnień administratora')


def _query(request) -> str:
    return (request.query_params.get('q') or '').lower()


@api_view(['GET'])
def stats(request):
    require_admin(request.user)
    total = Account.objects.exclude(type=AccountType.EXTERNAL_WORLD).aggregate(s=Sum('balance'))['s']
    return Response({
        'totalFunds': int(total or 0),
        'users': User.objects.filter(role=UserRole.PARENT).count(),
        'treasurers': SchoolClass.objects.values('treasurer_id').distinct().count(),
        'activeFundraisers': Fundraiser.objects.filter(status=FundraiserStatus.ACTIVE, is_blocked=False).count(),
    })


@api_view(['GET'])
def users(request):
    """AdminUserRow[] — parents only; treasurers first, then by last name (Polish order)."""
    require_admin(request.user)
    q = _query(request)
    treasurers_only = request.query_params.get('treasurers') == 'true'

    treasured: dict = {}
    for cls in SchoolClass.objects.order_by('created_at', 'id'):
        treasured.setdefault(cls.treasurer_id, []).append(cls.name)
    child_classes: dict = {}
    enrollments = (
        ClassEnrollment.objects.filter(status=EnrollmentStatus.ACTIVE)
        .select_related('child', 'school_class')
        .order_by('child__created_at', 'child__id')
    )
    for e in enrollments:
        child_classes.setdefault(e.child.parent_id, []).append(e.school_class.name)

    rows = []
    for u in User.objects.filter(role=UserRole.PARENT).order_by('created_at', 'id'):
        is_treasurer = u.id in treasured
        if treasurers_only and not is_treasurer:
            continue
        if q and q not in f'{u.first_name} {u.last_name} {u.email}'.lower():
            continue
        rows.append({
            'id': str(u.id),
            'firstName': u.first_name,
            'lastName': u.last_name,
            'email': u.email,
            'role': u.role,
            'isTreasurer': is_treasurer,
            'classNames': list(dict.fromkeys(treasured.get(u.id, []) + child_classes.get(u.id, []))),
            'isBlocked': u.is_blocked,
        })
    rows.sort(key=lambda r: (not r['isTreasurer'], polish_sort_key(r['lastName'])))
    return Response(rows)


@api_view(['GET'])
def fundraisers(request):
    """AdminFundraiserRow[] — every fundraiser, in creation order, optionally filtered by title."""
    require_admin(request.user)
    q = _query(request)
    rows = []
    for f in Fundraiser.objects.select_related('school_class', 'author', 'account').order_by('created_at', 'id'):
        if q and q not in f.title.lower():
            continue
        rows.append({
            'id': str(f.id),
            'title': f.title,
            'className': f.school_class.name,
            'treasurerName': f'{f.author.first_name} {f.author.last_name}',
            'balance': int(f.account.balance),
            'status': f.status,
            'isBlocked': f.is_blocked,
        })
    return Response(rows)


@api_view(['GET'])
def alerts(request):
    """AdminAlert[] — fundraisers with a treasurer withdrawal but no invoice, then blocked accounts."""
    require_admin(request.user)
    withdrew = set(
        Transaction.objects.filter(type=TransactionType.TREASURER_WITHDRAWAL).values_list('fundraiser_id', flat=True)
    )
    with_invoice = set(Invoice.objects.values_list('fundraiser_id', flat=True))
    result = [
        {
            'id': f'a-f-{f.id}',
            'title': f'Zbiórka „{f.title}” · {f.school_class.name}',
            'description': 'Wypłata bez faktury',
            'targetType': 'FUNDRAISER',
            'targetId': str(f.id),
        }
        for f in Fundraiser.objects.select_related('school_class').order_by('created_at', 'id')
        if f.id in withdrew and f.id not in with_invoice
    ]
    result += [
        {
            'id': f'a-u-{u.id}',
            'title': f'Konto {u.first_name} {u.last_name}',
            'description': 'Zablokowane',
            'targetType': 'USER',
            'targetId': str(u.id),
        }
        for u in User.objects.filter(is_blocked=True).order_by('created_at', 'id')
    ]
    return Response(result)


@api_view(['GET'])
def report(request):
    require_admin(request.user)
    return Response(system_report())


BLOCK_TARGETS = {'users': (User, 'USER'), 'fundraisers': (Fundraiser, 'FUNDRAISER')}


@api_view(['POST'])
def block(request, target, target_id, action):
    """POST /admin/{users|fundraisers}/:id/{block|unblock} -> 204, logged in admin_actions.

    Same order of checks as the mock: admin, body (block only), target exists, not an admin.
    A blocked user's token stops working at once (JWTAuthentication); a blocked fundraiser
    rejects every money operation with 422 FUNDRAISER_CLOSED (services.require_open).
    """
    admin = request.user
    require_admin(admin)
    reason = parse_body(request, schemas.block_schema)['reason'] if action == 'block' else None
    model, target_type = BLOCK_TARGETS.get(target, (None, None))
    if model is None or action not in ('block', 'unblock') or not is_uuid(target_id):
        raise not_found('Nie znaleziono')
    with transaction.atomic():
        # Lock the row so a block cannot interleave with a money operation on the same fundraiser.
        entity = model.objects.select_for_update().filter(id=target_id).first()
        if entity is None:
            raise not_found('Nie znaleziono')
        if model is User and entity.role == UserRole.ADMIN:
            raise forbidden('Nie można zablokować administratora')
        entity.is_blocked = action == 'block'
        entity.save(update_fields=['is_blocked'])
        AdminAction.objects.create(
            admin=admin, target_type=target_type, target_id=entity.id, action=action.upper(), reason=reason or None
        )
    return Response(status=204)
