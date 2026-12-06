import pytest
from django.db import IntegrityError, transaction

from api.errors import ApiError
from api.ledger import transfer
from api.models import Account, Transaction

pytestmark = pytest.mark.django_db


def test_transfer_moves_money_and_records_transaction(external, make_user):
    user = make_user()
    wallet = user.account
    transfer(type='TOP_UP', from_account=external, to_account=wallet, amount=2500, initiated_by=user)
    wallet.refresh_from_db()
    external.refresh_from_db()
    assert wallet.balance == 2500
    assert external.balance == -2500  # only the outside world may go negative
    tx = Transaction.objects.get()
    assert (tx.type, tx.amount, tx.from_account_id, tx.to_account_id) == ('TOP_UP', 2500, external.id, wallet.id)


def test_transfer_rejects_insufficient_funds_without_side_effects(external, make_user):
    payer, other = make_user('a@example.com'), make_user('b@example.com')
    transfer(type='TOP_UP', from_account=external, to_account=payer.account, amount=1000, initiated_by=payer)
    with pytest.raises(ApiError) as exc:
        transfer(type='EXTERNAL_PAYOUT', from_account=payer.account, to_account=other.account, amount=1001,
                 initiated_by=payer, insufficient_field_errors={'amount': 'Dostępne: 10,00 zł'})
    assert (exc.value.status, exc.value.code) == (422, 'INSUFFICIENT_FUNDS')
    assert exc.value.field_errors == {'amount': 'Dostępne: 10,00 zł'}
    assert Account.objects.get(id=payer.account.id).balance == 1000
    assert Transaction.objects.count() == 1


def test_non_positive_amount_is_rejected(external, make_user):
    user = make_user()
    with pytest.raises(ApiError) as exc:
        transfer(type='TOP_UP', from_account=external, to_account=user.account, amount=0, initiated_by=user)
    assert exc.value.status == 400


def test_database_check_constraint_is_last_line_of_defence(make_user):
    user = make_user()
    with pytest.raises(IntegrityError), transaction.atomic():
        Account.objects.filter(id=user.account.id).update(balance=-1)
