"""Money operations on a fundraiser — docs/API.md "Fundraisers" (mock: handlers.ts 640–725).

Parents: pay for a participating child, withdraw their own payment.
Author (treasurer): withdraw to wallet, deposit back, add invoices.
Every operation locks the fundraiser row first and moves money only through ``ledger.transfer()``.
"""
from django.db import transaction
from django.db.models import Sum
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .. import schemas
from ..errors import conflict, insufficient_funds
from ..ledger import transfer
from ..models import Account, Child, Invoice, Transaction, TransactionType, User
from ..money import format_pln
from ..payments import pay_for_child, validate_payment
from ..services import require_manage, require_open, require_visible_fundraiser, to_invoice_dto
from ..utils import is_uuid
from ..validation import parse_body


@api_view(['POST'])
def pay(request, fundraiser_id):
    user: User = request.user
    with transaction.atomic():
        f = require_visible_fundraiser(fundraiser_id, user, for_update=True)
        require_open(f)
        data = parse_body(request, schemas.payment_schema)
        child = validate_payment(f, data['childId'], data['amount'])
        result = pay_for_child(user, f, child, data['amount'])
    return Response(result)


def own_net_payment(f, child_id, user: User) -> int:
    """Σ own CONTRIBUTION − Σ own CONTRIBUTION_WITHDRAWAL for this child in this fundraiser."""
    sums = dict(
        Transaction.objects.filter(
            fundraiser=f,
            child_id=child_id,
            initiated_by=user,
            type__in=[TransactionType.CONTRIBUTION, TransactionType.CONTRIBUTION_WITHDRAWAL],
        )
        .values('type')
        .annotate(total=Sum('amount'))
        .values_list('type', 'total')
    )
    return int(sums.get(TransactionType.CONTRIBUTION) or 0) - int(sums.get(TransactionType.CONTRIBUTION_WITHDRAWAL) or 0)


@api_view(['POST'])
def withdraw_payment(request, fundraiser_id, child_id):
    """A parent withdraws everything THEY paid for this child in this fundraiser, all at once."""
    user: User = request.user
    with transaction.atomic():
        f = require_visible_fundraiser(fundraiser_id, user, for_update=True)
        require_open(f)
        mine = own_net_payment(f, child_id, user) if is_uuid(child_id) else 0
        if mine <= 0:
            raise conflict('Nie masz wpłat do wycofania za to dziecko')
        transfer(
            type=TransactionType.CONTRIBUTION_WITHDRAWAL,
            from_account=f.account,
            to_account=Account.objects.get(user=user),
            amount=mine,
            fundraiser=f,
            child=Child.objects.get(id=child_id),
            initiated_by=user,
        )
    return Response(status=204)


@api_view(['POST'])
def treasurer_withdraw(request, fundraiser_id):
    """The author takes money out of the fundraiser into their wallet (e.g. to pay for tickets)."""
    user: User = request.user
    with transaction.atomic():
        f = require_visible_fundraiser(fundraiser_id, user, for_update=True)
        require_manage(f, user)
        require_open(f)
        data = parse_body(request, schemas.withdraw_schema)
        balance = int(Account.objects.select_for_update().get(id=f.account_id).balance)
        field_errors = {'amount': f'Saldo zbiórki: {format_pln(balance)}'}
        if data['amount'] > balance:
            raise insufficient_funds('Na koncie zbiórki nie ma tyle środków', field_errors)
        transfer(
            type=TransactionType.TREASURER_WITHDRAWAL,
            from_account=f.account,
            to_account=Account.objects.get(user=user),
            amount=data['amount'],
            fundraiser=f,
            initiated_by=user,
            title=data['title'],
            insufficient_message='Na koncie zbiórki nie ma tyle środków',
            insufficient_field_errors=field_errors,
        )
    return Response(status=204)


@api_view(['POST'])
def treasurer_deposit(request, fundraiser_id):
    """The author returns money from their wallet to the fundraiser."""
    user: User = request.user
    with transaction.atomic():
        f = require_visible_fundraiser(fundraiser_id, user, for_update=True)
        require_manage(f, user)
        require_open(f)
        data = parse_body(request, schemas.deposit_schema)
        wallet = Account.objects.select_for_update().get(user=user)
        field_errors = {'amount': f'W Portfelu: {format_pln(int(wallet.balance))}'}
        if data['amount'] > wallet.balance:
            raise insufficient_funds('Masz za mało środków w Portfelu', field_errors)
        transfer(
            type=TransactionType.TREASURER_DEPOSIT,
            from_account=wallet,
            to_account=f.account,
            amount=data['amount'],
            fundraiser=f,
            initiated_by=user,
            title='Zwrot środków na zbiórkę',
            insufficient_message='Masz za mało środków w Portfelu',
            insufficient_field_errors=field_errors,
        )
    return Response(status=204)


@api_view(['POST'])
def add_invoice(request, fundraiser_id):
    """Only the author adds invoices; allowed on closed fundraisers too (like the mock)."""
    user: User = request.user
    f = require_visible_fundraiser(fundraiser_id, user)
    require_manage(f, user)
    data = parse_body(request, schemas.invoice_schema)
    invoice = Invoice.objects.create(
        fundraiser=f,
        uploaded_by=user,
        title=data['title'],
        amount=data['amount'],
        issue_date=data['issueDate'],
        file_url=data['fileUrl'],
    )
    invoice.refresh_from_db()  # issue_date back as a date object
    return Response(to_invoice_dto(invoice), status=201)
