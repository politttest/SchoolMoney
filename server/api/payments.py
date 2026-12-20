"""Write-side money logic for parents' payments (docs/BUSINESS_RULES.md §Payment).

Used by POST /fundraisers/:id/payments and POST /payments/pay-all. Callers run inside
``transaction.atomic()`` with the fundraiser row locked, so ``remaining`` cannot change under them.
"""
from .dto import external_iban_of
from .errors import conflict, no_bank_account, validation_error
from .ledger import external_world_account, transfer
from .models import Account, Child, Fundraiser, FundraiserChild, TransactionType, User
from .money import format_pln
from .services import paid_map
from .utils import is_uuid


def remaining_for(f: Fundraiser, child_id) -> int:
    return int(f.amount_per_child) - paid_map([f.id]).get((f.id, child_id), 0)


def validate_payment(f: Fundraiser, child_id: str, amount: int) -> Child:
    """Port of validatePayment() in handlers.ts; returns the participating child."""
    link = (
        FundraiserChild.objects.filter(fundraiser=f, child_id=child_id, is_excluded=False).select_related('child').first()
        if is_uuid(child_id)
        else None
    )
    if link is None:
        raise validation_error('To dziecko nie uczestniczy w tej zbiórce', {'childId': 'Wybierz dziecko z tej klasy'})
    remaining = remaining_for(f, link.child_id)
    if remaining <= 0:
        raise conflict('Za to dziecko zbiórka jest już opłacona')
    if amount > remaining:
        raise validation_error('Kwota większa niż pozostało do zapłaty', {'amount': f'Maksymalnie {format_pln(remaining)}'})
    if not f.allow_partial_payments and amount != remaining:
        raise validation_error('Ta zbiórka nie pozwala na wpłaty w częściach', {'amount': 'Wpłać pełną kwotę'})
    return link.child


def pay_for_child(user: User, f: Fundraiser, child: Child, amount: int) -> dict:
    """Wallet first, the rest is pulled from the user's bank (auto TOP_UP), then CONTRIBUTION.

    Returns PaymentResult. Must run inside ``transaction.atomic()``.
    """
    wallet = Account.objects.select_for_update().get(user=user)
    from_wallet = min(int(wallet.balance), amount)
    from_bank = amount - from_wallet
    if from_bank > 0:
        if not external_iban_of(user):
            raise no_bank_account()
        transfer(
            type=TransactionType.TOP_UP,
            from_account=external_world_account(),
            to_account=wallet,
            amount=from_bank,
            initiated_by=user,
            title='Przelew z rachunku bankowego',
        )
    transfer(
        type=TransactionType.CONTRIBUTION,
        from_account=wallet,
        to_account=f.account,
        amount=amount,
        fundraiser=f,
        child=child,
        initiated_by=user,
    )
    return {'paidAmount': amount, 'fromWallet': from_wallet, 'fromBank': from_bank, 'walletBalance': int(wallet.balance)}

