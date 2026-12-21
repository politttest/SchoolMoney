"""Wallet — docs/API.md "Wallet" (mock: handlers.ts 744–800, walletRow() in selectors.ts)."""
from django.db import transaction
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .. import schemas
from ..dto import external_iban_of
from ..errors import insufficient_funds, no_bank_account
from ..ledger import external_world_account, transfer
from ..models import Account, TransactionType, User
from ..money import format_pln
from ..services import refunds_this_month, to_wallet_dto, wallet_rows
from ..validation import parse_body


@api_view(['GET'])
def wallet(request):
    user: User = request.user
    account = Account.objects.get(user=user)
    return Response(to_wallet_dto(user, account, refunds_this_month=refunds_this_month(account)))


@api_view(['GET'])
def wallet_transactions(request):
    user: User = request.user
    return Response(wallet_rows(user, Account.objects.get(user=user)))


@api_view(['POST'])
def top_up(request):
    """Money comes in from the user's external bank account (EXTERNAL_WORLD -> wallet)."""
    user: User = request.user
    data = parse_body(request, schemas.top_up_schema)
    if not external_iban_of(user):
        raise no_bank_account('Najpierw dodaj rachunek bankowy w „Moje konto”')
    account = Account.objects.get(user=user)
    transfer(
        type=TransactionType.TOP_UP,
        from_account=external_world_account(),
        to_account=account,
        amount=data['amount'],
        initiated_by=user,
        title='Doładowanie Portfela',
    )
    return Response(to_wallet_dto(user, account))


@api_view(['POST'])
def payout(request):
    """Money leaves the system: wallet -> EXTERNAL_WORLD, to any valid IBAN."""
    user: User = request.user
    data = parse_body(request, schemas.payout_schema)
    with transaction.atomic():
        account = Account.objects.select_for_update().get(user=user)
        field_errors = {'amount': f'Dostępne: {format_pln(int(account.balance))}'}
        if data['amount'] > account.balance:
            raise insufficient_funds('Masz za mało środków w Portfelu', field_errors)
        transfer(
            type=TransactionType.EXTERNAL_PAYOUT,
            from_account=account,
            to_account=external_world_account(),
            amount=data['amount'],
            initiated_by=user,
            external_iban=data['iban'],
            title='Przelew zewnętrzny',
            insufficient_message='Masz za mało środków w Portfelu',
            insufficient_field_errors=field_errors,
        )
    return Response(to_wallet_dto(user, account))
