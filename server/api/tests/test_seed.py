"""The seed must reproduce the mock's Figma data and keep balances equal to the ledger."""
import pytest
from django.core.management import call_command
from django.db.models import Sum

from api.models import Account, AccountType, Fundraiser, Transaction, User


pytestmark = pytest.mark.django_db


@pytest.fixture
def seeded(db):
    call_command('seed')


def ledger_balance(account: Account) -> int:
    incoming = Transaction.objects.filter(to_account=account).aggregate(s=Sum('amount'))['s'] or 0
    outgoing = Transaction.objects.filter(from_account=account).aggregate(s=Sum('amount'))['s'] or 0
    return incoming - outgoing


def test_balances_equal_ledger(seeded):
    for account in Account.objects.all():
        assert account.balance == ledger_balance(account), account.number
    assert not Account.objects.exclude(type=AccountType.EXTERNAL_WORLD).filter(balance__lt=0).exists()


def test_figma_numbers(seeded):
    marta = User.objects.get(email='marta.nowak@example.com')
    assert marta.account.balance == 1500  # "Portfel 15,00 zł"
    assert marta.account.number == 'SM4710200000774133902214'
    assert Fundraiser.objects.get(title='Kino').status == 'CLOSED'
    assert Fundraiser.objects.get(title='Kino').account.balance == 0
    assert Fundraiser.objects.get(title='Kiermasz').is_blocked
    assert Fundraiser.objects.get(title='Spektakl w teatrze lalek').account.balance == 17 * 4500 + 2 * 2000 - 30000


def test_demo_accounts_can_log_in(seeded, client):
    for email in ('marta.nowak@example.com', 'ewa.k@example.com', 'admin@schoolmoney.pl'):
        r = client.post('/api/auth/login', {'email': email, 'password': 'password123'}, format='json')
        assert r.status_code == 200, email
    r = client.post('/api/auth/login', {'email': 'r.bielak@example.com', 'password': 'password123'}, format='json')
    assert r.json()['error']['code'] == 'ACCOUNT_BLOCKED'


def test_seed_runs_only_on_empty_database(seeded):
    users = User.objects.count()
    call_command('seed')
    assert User.objects.count() == users
