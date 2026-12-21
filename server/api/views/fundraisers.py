"""Fundraisers — docs/API.md "Fundraisers" (mock: handlers.ts, section "fundraisers").

Read side and lifecycle (create / edit / close). Money operations on a fundraiser (payments,
treasurer withdraw/deposit, invoices) live in their own module.
"""
from collections import defaultdict

from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .. import schemas
from ..iban import generate_internal_account_number
from ..ledger import transfer
from ..models import (
    Account,
    AccountType,
    ClassEnrollment,
    EnrollmentStatus,
    Fundraiser,
    FundraiserChild,
    FundraiserStatus,
    Transaction,
    TransactionType,
    User,
)
from ..services import (
    TRANSACTION_KINDS,
    require_manage,
    require_open,
    require_treasurer,
    require_visible_fundraiser,
    to_fundraiser_detail,
    to_fundraiser_summaries,
    to_fundraiser_transaction_rows,
    visible_fundraisers,
)
from ..utils import is_uuid, iso_date
from ..validation import parse_body


def create_fundraiser_account() -> Account:
    """Every fundraiser has its own account; numbers are re-generated on the (unlikely) collision."""
    while True:
        number = generate_internal_account_number()
        if not Account.objects.filter(number=number).exists():
            return Account.objects.create(type=AccountType.FUNDRAISER, number=number)


def _editable_fields(data: dict) -> dict:
    """Validated body -> model fields (empty description/logo are stored as NULL, like the mock)."""
    return {
        'title': data['title'],
        'goal': data['goal'],
        'description': data['description'] or None,
        'logo_url': data['logoUrl'] or None,
        'amount_per_child': data['amountPerChild'],
        'start_date': data['startDate'],
        'end_date': data['endDate'],
        'allow_partial_payments': data['allowPartialPayments'],
    }


@api_view(['GET', 'POST'])
def fundraisers(request):
    user: User = request.user
    if request.method == 'GET':
        qs = visible_fundraisers(user).select_related('school_class')
        class_id = request.query_params.get('classId')
        if class_id:
            qs = qs.filter(school_class_id=class_id) if is_uuid(class_id) else qs.none()
        return Response(to_fundraiser_summaries(list(qs.order_by('-created_at', '-id')), user))

    data = parse_body(request, schemas.create_fundraiser_schema, schemas.fundraiser_dates())
    cls = require_treasurer(data['classId'], user)
    with transaction.atomic():
        f = Fundraiser.objects.create(
            school_class=cls, author=user, account=create_fundraiser_account(), **_editable_fields(data)
        )
        # Participants = snapshot of the class's ACTIVE children now; children who join later are not added.
        child_ids = ClassEnrollment.objects.filter(school_class=cls, status=EnrollmentStatus.ACTIVE).values_list(
            'child_id', flat=True
        )
        FundraiserChild.objects.bulk_create([FundraiserChild(fundraiser=f, child_id=cid) for cid in child_ids])
    return Response(to_fundraiser_detail(f, user), status=201)


@api_view(['GET', 'PATCH'])
def fundraiser_detail(request, fundraiser_id):
    user: User = request.user
    if request.method == 'GET':
        return Response(to_fundraiser_detail(require_visible_fundraiser(fundraiser_id, user), user))

    with transaction.atomic():
        f = require_visible_fundraiser(fundraiser_id, user, for_update=True)
        require_manage(f, user)
        require_open(f)
        data = parse_body(request, schemas.update_fundraiser_schema, schemas.fundraiser_dates(iso_date(f.start_date)))
        for field, value in _editable_fields(data).items():
            setattr(f, field, value)
        f.save()
    return Response(to_fundraiser_detail(f, user))


@api_view(['POST'])
def close_fundraiser(request, fundraiser_id):
    """Refunds the remaining balance to payers proportionally to their net contributions, then closes."""
    user: User = request.user
    with transaction.atomic():
        f = require_visible_fundraiser(fundraiser_id, user, for_update=True)
        require_manage(f, user)
        require_open(f)
        account = Account.objects.select_for_update().get(id=f.account_id)
        balance = int(account.balance)

        # Net contribution per payer (initiated_by), in the order they first paid — like the mock's Map.
        by_payer: dict = defaultdict(int)
        rows = (
            Transaction.objects.filter(
                fundraiser=f, type__in=[TransactionType.CONTRIBUTION, TransactionType.CONTRIBUTION_WITHDRAWAL]
            )
            .select_related('initiated_by__account')
            .order_by('created_at', 'id')
        )
        payers_by_id = {}
        for t in rows:
            sign = 1 if t.type == TransactionType.CONTRIBUTION else -1
            by_payer[t.initiated_by_id] += sign * int(t.amount)
            payers_by_id[t.initiated_by_id] = t.initiated_by
        payers = [(payers_by_id[pid], paid) for pid, paid in by_payer.items() if paid > 0]
        total_paid = sum(paid for _, paid in payers)

        left = balance
        for i, (payer, paid) in enumerate(payers):
            # floor(balance × paid / totalPaid); the last payer gets the remainder so the account ends at 0.
            share = left if i == len(payers) - 1 else balance * paid // total_paid
            left -= share
            if share > 0:
                transfer(
                    type=TransactionType.REFUND,
                    from_account=account,
                    to_account=payer.account,
                    amount=share,
                    fundraiser=f,
                    initiated_by=user,
                    title=f'Zwrot: {f.title}',
                )
        if left > 0:
            # Nobody has a net contribution (e.g. only a treasurer deposit is left): return it to the author.
            transfer(
                type=TransactionType.REFUND,
                from_account=account,
                to_account=f.author.account,
                amount=left,
                fundraiser=f,
                initiated_by=user,
                title=f'Zwrot: {f.title}',
            )

        f.status = FundraiserStatus.CLOSED
        f.closed_at = timezone.now()
        f.save(update_fields=['status', 'closed_at'])
    return Response(to_fundraiser_detail(f, user))


@api_view(['GET'])
def fundraiser_transactions(request, fundraiser_id):
    user: User = request.user
    f = require_visible_fundraiser(fundraiser_id, user)
    kind = request.query_params.get('kind') or 'payments'
    if kind not in TRANSACTION_KINDS:
        kind = 'payments'  # the mock falls back to payments for an unknown kind
    return Response(to_fundraiser_transaction_rows(f, kind))
