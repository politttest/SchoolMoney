"""The ledger: the ONLY place where account balances change.

Every money movement inserts a ``transactions`` row and updates both cached balances in the same
database transaction (docs/BUSINESS_RULES.md §Ledger). Callers wrap whole business operations in
``django.db.transaction.atomic()`` so that e.g. TOP_UP + CONTRIBUTION succeed or fail together.
"""
from datetime import datetime

from django.db import transaction as db_transaction
from django.db.models import F

from .errors import insufficient_funds, validation_error
from .models import Account, AccountType, Child, Fundraiser, Transaction, User


def transfer(
    *,
    type: str,
    from_account: Account,
    to_account: Account,
    amount: int,
    initiated_by: User,
    fundraiser: Fundraiser | None = None,
    child: Child | None = None,
    title: str | None = None,
    external_iban: str | None = None,
    created_at: datetime | None = None,
    insufficient_message: str = 'Niewystarczające środki na koncie',
    insufficient_field_errors: dict[str, str] | None = None,
) -> Transaction:
    """Moves ``amount`` grosze between two accounts. Raises 422 INSUFFICIENT_FUNDS when the source is too low."""
    if amount <= 0:
        raise validation_error('Kwota musi być większa od zera')

    with db_transaction.atomic():
        # Lock both rows in a stable order (by id) so concurrent transfers cannot deadlock or overdraw.
        locked = {
            acc.id: acc
            for acc in Account.objects.select_for_update().filter(id__in=[from_account.id, to_account.id]).order_by('id')
        }
        source = locked[from_account.id]
        if source.type != AccountType.EXTERNAL_WORLD and source.balance < amount:
            raise insufficient_funds(insufficient_message, insufficient_field_errors)

        Account.objects.filter(id=from_account.id).update(balance=F('balance') - amount)
        Account.objects.filter(id=to_account.id).update(balance=F('balance') + amount)

        extra = {'created_at': created_at} if created_at else {}
        tx = Transaction.objects.create(
            type=type,
            from_account_id=from_account.id,
            to_account_id=to_account.id,
            amount=amount,
            initiated_by=initiated_by,
            fundraiser=fundraiser,
            child=child,
            title=title,
            external_iban=external_iban,
            **extra,
        )

    # Keep the caller's in-memory objects in sync with the database.
    from_account.refresh_from_db(fields=['balance'])
    if to_account.pk != from_account.pk:
        to_account.refresh_from_db(fields=['balance'])
    return tx


def external_world_account() -> Account:
    """The single system account that is the source of top-ups and the target of external payouts."""
    return Account.objects.get(type=AccountType.EXTERNAL_WORLD)
