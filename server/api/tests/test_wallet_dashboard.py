"""Wallet, dashboard and pay-all (issues #8, #9; docs/API.md "Wallet", "Dashboard & payments")."""
import pytest
from django.core.management import call_command

from api.auth import create_token
from api.models import Account, ExternalBankAccount, Fundraiser, Transaction, User
from api.services import paid_map

from .test_fundraiser_money import pay, top_up, wallet, with_bank
from .test_fundraisers import FUNDRAISER, create, enrol, world  # noqa: F401 - shared fixture

pytestmark = pytest.mark.django_db

IBAN = 'PL61109010140000071219812874'


class TestWallet:
    def test_get_wallet(self, world):
        with_bank(world['marta'])
        r = world['as_marta'].get('/api/wallet')
        assert r.status_code == 200
        body = r.json()
        assert body['accountNumber'] == world['marta'].account.number
        assert body['balance'] == 0 and body['refundsThisMonth'] == 0
        assert body['externalIban'] == IBAN

    def test_top_up(self, world):
        with_bank(world['ewa'])
        r = world['as_ewa'].post('/api/wallet/top-up', {'amount': 2000}, format='json')
        assert r.status_code == 200, r.json()
        assert r.json()['balance'] == 2000
        t = Transaction.objects.get(to_account=world['ewa'].account)
        assert (t.type, t.from_account_id) == ('TOP_UP', world['external'].id)

    def test_top_up_without_bank(self, world):
        r = world['as_ewa'].post('/api/wallet/top-up', {'amount': 2000}, format='json')
        assert r.status_code == 422
        assert r.json()['error'] == {'code': 'NO_BANK_ACCOUNT', 'message': 'Najpierw dodaj rachunek bankowy w „Moje konto”'}

    def test_top_up_validation(self, world):
        r = world['as_ewa'].post('/api/wallet/top-up', {'amount': 0}, format='json')
        assert r.status_code == 400 and 'amount' in r.json()['error']['fieldErrors']

    def test_payout(self, world):
        top_up(world, 'ewa', 3000)
        r = world['as_ewa'].post('/api/wallet/payout', {'iban': IBAN, 'amount': 1000}, format='json')
        assert r.status_code == 200, r.json()
        assert r.json()['balance'] == 2000
        t = Transaction.objects.get(type='EXTERNAL_PAYOUT')
        assert (t.to_account_id, t.external_iban) == (world['external'].id, IBAN)

    def test_payout_above_balance(self, world):
        top_up(world, 'ewa', 1500)
        r = world['as_ewa'].post('/api/wallet/payout', {'iban': IBAN, 'amount': 10000}, format='json')
        assert r.status_code == 422
        assert r.json()['error'] == {
            'code': 'INSUFFICIENT_FUNDS',
            'message': 'Masz za mało środków w Portfelu',
            'fieldErrors': {'amount': 'Dostępne: 15,00\u00a0zł'},
        }
        assert wallet(world['ewa']) == 1500

    def test_payout_invalid_iban(self, world):
        top_up(world, 'ewa', 1500)
        r = world['as_ewa'].post('/api/wallet/payout', {'iban': 'PL00', 'amount': 100}, format='json')
        assert r.status_code == 400 and 'iban' in r.json()['error']['fieldErrors']

    def test_requires_login(self, client):
        assert client.get('/api/wallet').status_code == 401


class TestWalletTransactions:
    def test_rows_signed_newest_first_with_labels(self, world):
        f = create(world, title='Wyjście do teatru')
        with_bank(world['ewa'])
        top_up(world, 'ewa', 1500)
        assert pay(world['as_ewa'], f, world['zosia'], 2500).status_code == 200  # 1500 wallet + 1000 bank
        assert world['as_ewa'].post(f'/api/fundraisers/{f["id"]}/payments/{world["zosia"].id}/withdraw').status_code == 204
        assert world['as_ewa'].post('/api/wallet/payout', {'iban': IBAN, 'amount': 500}, format='json').status_code == 200

        rows = world['as_ewa'].get('/api/wallet/transactions').json()
        summary = [(r['type'], r['title'], r['subtitle'], r['amount']) for r in rows]
        assert summary == [
            ('EXTERNAL_PAYOUT', 'Przelew zewnętrzny', 'Na rachunek •••• 2874', -500),
            ('CONTRIBUTION_WITHDRAWAL', 'Wycofanie wpłaty: Wyjście do teatru', 'Za: Zosia', 2500),
            ('CONTRIBUTION', 'Wpłata: Wyjście do teatru', 'Za: Zosia', -2500),
            ('TOP_UP', 'Doładowanie Portfela', 'Z rachunku •••• 2874', 1000),
            ('TOP_UP', 'Doładowanie Portfela', 'Z rachunku •••• 2874', 1500),
        ]
        assert [r['createdAt'] for r in rows] == sorted((r['createdAt'] for r in rows), reverse=True)

    def test_treasurer_and_refund_rows(self, world):
        f = create(world, title='Kino')
        with_bank(world['ewa'])
        pay(world['as_ewa'], f, world['zosia'], 4500)
        api = world['as_marta']
        assert api.post(f'/api/fundraisers/{f["id"]}/withdraw', {'amount': 1000, 'title': 'Bilety'}, format='json').status_code == 204
        assert api.post(f'/api/fundraisers/{f["id"]}/deposit', {'amount': 400}, format='json').status_code == 204
        assert api.post(f'/api/fundraisers/{f["id"]}/close').status_code == 200

        marta_rows = [(r['title'], r['subtitle'], r['amount']) for r in api.get('/api/wallet/transactions').json()]
        assert ('Wypłata ze zbiórki: Kino', 'Bilety', 1000) in marta_rows
        assert ('Zwrot na zbiórkę: Kino', 'Zwrot środków na zbiórkę', -400) in marta_rows
        refund = world['as_ewa'].get('/api/wallet/transactions').json()[0]
        assert (refund['type'], refund['title'], refund['subtitle'], refund['amount']) == (
            'REFUND', 'Zwrot: kino', 'Zamknięcie zbiórki, klasa 3B', 3900,
        )
        assert world['as_ewa'].get('/api/wallet').json()['refundsThisMonth'] == 3900

    def test_only_own_wallet(self, world):
        top_up(world, 'ewa', 1500)
        assert world['as_jan'].get('/api/wallet/transactions').json() == []


class TestDashboard:
    def test_due_and_totals(self, world):
        f1 = create(world, title='Teatr', endDate='2026-12-05')
        create(world, title='Kino', amountPerChild=1000, endDate='2026-12-01')
        with_bank(world['ewa'])
        pay(world['as_ewa'], f1, world['zosia'], 2000)
        d = world['as_ewa'].get('/api/dashboard').json()
        assert d['amountDue'] == 2500 + 1000
        assert d['dueFundraisers'] == 2
        assert d['nearestDeadline'] == '2026-12-01'
        assert d['paidThisYear'] == 2000 and d['paidFundraisersThisYear'] == 1
        assert d['childrenCount'] == 1
        assert d['walletBalance'] == 0
        assert d['lastRefundTitle'] is None
        # TOP_UP rows are hidden on the dashboard
        assert [r['type'] for r in d['recentOperations']] == ['CONTRIBUTION']

    def test_closed_and_blocked_not_due(self, world):
        create(world, title='Teatr')
        f2 = create(world, title='Kino')
        Fundraiser.objects.filter(id=f2['id']).update(is_blocked=True)
        d = world['as_ewa'].get('/api/dashboard').json()
        assert (d['amountDue'], d['dueFundraisers']) == (4500, 1)

    def test_nothing_due(self, world):
        d = world['as_piotr'].get('/api/dashboard').json()
        assert (d['amountDue'], d['dueFundraisers'], d['nearestDeadline'], d['childrenCount']) == (0, 0, None, 0)
        assert d['recentOperations'] == []

    def test_recent_operations_max_5(self, world):
        f = create(world, amountPerChild=100000)
        with_bank(world['ewa'])
        for _ in range(7):
            pay(world['as_ewa'], f, world['zosia'], 100)
        assert len(world['as_ewa'].get('/api/dashboard').json()['recentOperations']) == 5


class TestPayAll:
    def test_pays_every_own_child_everywhere(self, world):
        f1 = create(world, title='Teatr')  # 45,00
        f2 = create(world, title='Kino', amountPerChild=1000)
        second = enrol(world['cls'], world['ewa'], 'Staś')  # joins after the snapshot: not a participant
        with_bank(world['ewa'])
        top_up(world, 'ewa', 1500)
        pay(world['as_ewa'], f1, world['zosia'], 500)

        r = world['as_ewa'].post('/api/payments/pay-all')
        assert r.status_code == 200, r.json()
        assert r.json() == {'paidAmount': 4000 + 1000, 'fromWallet': 1000, 'fromBank': 4000, 'walletBalance': 0}
        paid = paid_map([f1['id'], f2['id']])
        zosia = world['zosia'].id
        assert paid[(Fundraiser.objects.get(id=f1['id']).id, zosia)] == 4500
        assert paid[(Fundraiser.objects.get(id=f2['id']).id, zosia)] == 1000
        assert not Transaction.objects.filter(child=second).exists()
        # other parents' children stay unpaid
        assert not Transaction.objects.filter(child__in=[world['kuba'], world['ola']]).exists()

    def test_nothing_to_pay(self, world):
        r = world['as_piotr'].post('/api/payments/pay-all')
        assert r.status_code == 200
        assert r.json() == {'paidAmount': 0, 'fromWallet': 0, 'fromBank': 0, 'walletBalance': 0}

    def test_no_bank_is_all_or_nothing(self, world):
        create(world, title='Teatr')
        create(world, title='Kino', amountPerChild=1000)
        top_up(world, 'ewa', 4500)  # enough for the first one only
        ExternalBankAccount.objects.filter(user=world['ewa']).delete()
        r = world['as_ewa'].post('/api/payments/pay-all')
        assert r.status_code == 422
        assert r.json()['error']['code'] == 'NO_BANK_ACCOUNT'
        assert not Transaction.objects.filter(type='CONTRIBUTION').exists()
        assert wallet(world['ewa']) == 4500

    def test_enough_in_wallet_without_bank(self, world):
        create(world, title='Teatr')
        top_up(world, 'ewa', 5000)
        ExternalBankAccount.objects.filter(user=world['ewa']).delete()
        r = world['as_ewa'].post('/api/payments/pay-all')
        assert r.json() == {'paidAmount': 4500, 'fromWallet': 4500, 'fromBank': 0, 'walletBalance': 500}


@pytest.fixture
def seeded(db, client):
    call_command('seed')
    marta = User.objects.get(email='marta.nowak@example.com')
    client.credentials(HTTP_AUTHORIZATION=f'Bearer {create_token(marta)}')
    return client


class TestSeed:
    def test_marta_dashboard_like_mock(self, seeded):
        d = seeded.get('/api/dashboard').json()
        assert (d['dueFundraisers'], d['amountDue'], d['walletBalance']) == (2, 5500, 1500)

    def test_marta_pay_all_like_mock(self, seeded):
        # 55 zł due, 15 zł in the wallet -> 40 zł from the bank account (client/src/test/pay-all.test.tsx)
        r = seeded.post('/api/payments/pay-all').json()
        assert (r['paidAmount'], r['fromWallet'], r['fromBank'], r['walletBalance']) == (5500, 1500, 4000, 0)
        assert seeded.get('/api/dashboard').json()['amountDue'] == 0

    def test_marta_wallet_history(self, seeded):
        rows = seeded.get('/api/wallet/transactions').json()
        marta = User.objects.get(email='marta.nowak@example.com')
        assert sum(r['amount'] for r in rows) == Account.objects.get(user=marta).balance
        assert [r['createdAt'] for r in rows] == sorted((r['createdAt'] for r in rows), reverse=True)
