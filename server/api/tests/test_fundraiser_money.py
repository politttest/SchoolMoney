"""Payments, withdrawing a payment, treasurer withdraw/deposit, invoices (issues #5, #6; BUSINESS_RULES §Payment)."""
import pytest

from api.ledger import transfer
from api.models import Account, ExternalBankAccount, Fundraiser, Invoice, Transaction

from .test_fundraisers import FUNDRAISER, create, world  # noqa: F401 - shared fixture

pytestmark = pytest.mark.django_db

IBAN = 'PL61109010140000071219812874'


def wallet(user) -> int:
    return int(Account.objects.get(user=user).balance)


def top_up(world, name: str, amount: int) -> None:
    user = world[name]
    transfer(type='TOP_UP', from_account=world['external'], to_account=user.account, amount=amount, initiated_by=user)


def with_bank(user) -> None:
    ExternalBankAccount.objects.create(user=user, iban=IBAN)


def pay(api, f: dict, child, amount: int):
    return api.post(f"/api/fundraisers/{f['id']}/payments", {'childId': str(child.id), 'amount': amount}, format='json')


class TestPayment:
    def test_wallet_first_then_bank(self, world):
        f = create(world)
        top_up(world, 'ewa', 1500)
        with_bank(world['ewa'])
        r = pay(world['as_ewa'], f, world['zosia'], 2500)
        assert r.status_code == 200, r.json()
        assert r.json() == {'paidAmount': 2500, 'fromWallet': 1500, 'fromBank': 1000, 'walletBalance': 0}
        assert wallet(world['ewa']) == 0
        types = list(Transaction.objects.filter(initiated_by=world['ewa']).order_by('created_at').values_list('type', 'amount'))
        assert types[-2:] == [('TOP_UP', 1000), ('CONTRIBUTION', 2500)]
        assert Fundraiser.objects.get(id=f['id']).account.balance == 2500

    def test_only_wallet(self, world):
        f = create(world)
        top_up(world, 'ewa', 5000)
        r = pay(world['as_ewa'], f, world['zosia'], 4500)
        assert r.json() == {'paidAmount': 4500, 'fromWallet': 4500, 'fromBank': 0, 'walletBalance': 500}

    def test_no_bank_account(self, world):
        f = create(world)
        r = pay(world['as_ewa'], f, world['zosia'], 1000)
        assert (r.status_code, r.json()['error']['code']) == (422, 'NO_BANK_ACCOUNT')
        assert not Transaction.objects.filter(fundraiser_id=f['id']).exists()

    def test_pay_for_another_child(self, world):
        f = create(world)
        top_up(world, 'ewa', 4500)
        assert pay(world['as_ewa'], f, world['ola'], 4500).status_code == 200
        d = world['as_jan'].get(f"/api/fundraisers/{f['id']}").json()
        assert {p['firstName']: p['status'] for p in d['participants']}['Ola'] == 'PAID'

    def test_more_than_remaining(self, world):
        f = create(world)
        top_up(world, 'ewa', 10000)
        assert pay(world['as_ewa'], f, world['zosia'], 2000).status_code == 200
        r = pay(world['as_ewa'], f, world['zosia'], 3000)
        assert r.status_code == 400
        assert r.json()['error']['fieldErrors'] == {'amount': 'Maksymalnie 25,00\xa0zł'}

    def test_already_paid(self, world):
        f = create(world)
        top_up(world, 'ewa', 10000)
        pay(world['as_ewa'], f, world['zosia'], 4500)
        r = pay(world['as_ewa'], f, world['zosia'], 100)
        assert (r.status_code, r.json()['error']['code']) == (409, 'CONFLICT')

    def test_partial_not_allowed(self, world):
        f = create(world, allowPartialPayments=False)
        top_up(world, 'ewa', 10000)
        r = pay(world['as_ewa'], f, world['zosia'], 2000)
        assert r.status_code == 400
        assert r.json()['error']['fieldErrors'] == {'amount': 'Wpłać pełną kwotę'}
        assert pay(world['as_ewa'], f, world['zosia'], 4500).status_code == 200

    def test_child_not_participant(self, world):
        f = create(world)
        for child_id in ('nope', str(world['marta'].id)):
            r = world['as_ewa'].post(f"/api/fundraisers/{f['id']}/payments", {'childId': child_id, 'amount': 100},
                                     format='json')
            assert r.status_code == 400
            assert r.json()['error']['fieldErrors'] == {'childId': 'Wybierz dziecko z tej klasy'}

    def test_validation(self, world):
        f = create(world)
        r = pay(world['as_ewa'], f, world['zosia'], 0)
        assert r.status_code == 400 and 'amount' in r.json()['error']['fieldErrors']

    def test_closed_blocked_and_invisible(self, world):
        f = create(world)
        top_up(world, 'ewa', 10000)
        Fundraiser.objects.filter(id=f['id']).update(is_blocked=True)
        r = pay(world['as_ewa'], f, world['zosia'], 100)
        assert (r.status_code, r.json()['error']['code']) == (422, 'FUNDRAISER_CLOSED')
        Fundraiser.objects.filter(id=f['id']).update(is_blocked=False, status='CLOSED')
        assert pay(world['as_ewa'], f, world['zosia'], 100).status_code == 422
        assert pay(world['as_piotr'], f, world['zosia'], 100).status_code == 404


class TestWithdrawPayment:
    def test_withdraws_only_own_payments(self, world):
        f = create(world)
        top_up(world, 'ewa', 3000)
        top_up(world, 'jan', 1000)
        pay(world['as_ewa'], f, world['zosia'], 2000)
        pay(world['as_ewa'], f, world['zosia'], 1000)
        pay(world['as_jan'], f, world['zosia'], 1000)
        r = world['as_ewa'].post(f"/api/fundraisers/{f['id']}/payments/{world['zosia'].id}/withdraw")
        assert r.status_code == 204
        assert wallet(world['ewa']) == 3000
        tx = Transaction.objects.get(type='CONTRIBUTION_WITHDRAWAL')
        assert (int(tx.amount), tx.child_id, tx.initiated_by_id) == (3000, world['zosia'].id, world['ewa'].id)
        d = world['as_ewa'].get(f"/api/fundraisers/{f['id']}").json()
        assert {p['firstName']: p['paid'] for p in d['participants']}['Zosia'] == 1000  # Jan's payment stays

    def test_nothing_to_withdraw(self, world):
        f = create(world)
        for child in (str(world['zosia'].id), 'nope'):
            r = world['as_ewa'].post(f"/api/fundraisers/{f['id']}/payments/{child}/withdraw")
            assert (r.status_code, r.json()['error']['code']) == (409, 'CONFLICT')

    def test_twice(self, world):
        f = create(world)
        top_up(world, 'ewa', 1000)
        pay(world['as_ewa'], f, world['zosia'], 1000)
        path = f"/api/fundraisers/{f['id']}/payments/{world['zosia'].id}/withdraw"
        assert world['as_ewa'].post(path).status_code == 204
        assert world['as_ewa'].post(path).status_code == 409


class TestTreasurer:
    def test_withdraw_and_deposit(self, world):
        f = create(world)
        top_up(world, 'ewa', 4500)
        pay(world['as_ewa'], f, world['zosia'], 4500)
        r = world['as_marta'].post(f"/api/fundraisers/{f['id']}/withdraw", {'amount': 3000, 'title': 'Bilety'},
                                   format='json')
        assert r.status_code == 204
        assert wallet(world['marta']) == 3000
        r = world['as_marta'].post(f"/api/fundraisers/{f['id']}/deposit", {'amount': 500}, format='json')
        assert r.status_code == 204
        d = world['as_marta'].get(f"/api/fundraisers/{f['id']}").json()
        assert (d['balance'], d['totalWithdrawn']) == (2000, 2500)
        rows = world['as_marta'].get(f"/api/fundraisers/{f['id']}/transactions?kind=withdrawals").json()
        assert [(r['type'], r['title']) for r in rows] == [
            ('TREASURER_DEPOSIT', 'Zwrot środków na zbiórkę'), ('TREASURER_WITHDRAWAL', 'Bilety'),
        ]

    def test_withdraw_more_than_balance(self, world):
        f = create(world)
        top_up(world, 'ewa', 4500)
        pay(world['as_ewa'], f, world['zosia'], 4500)
        r = world['as_marta'].post(f"/api/fundraisers/{f['id']}/withdraw", {'amount': 5000, 'title': 'Bilety'},
                                   format='json')
        assert (r.status_code, r.json()['error']['code']) == (422, 'INSUFFICIENT_FUNDS')
        assert r.json()['error']['fieldErrors'] == {'amount': 'Saldo zbiórki: 45,00\xa0zł'}

    def test_withdraw_requires_title(self, world):
        f = create(world)
        r = world['as_marta'].post(f"/api/fundraisers/{f['id']}/withdraw", {'amount': 100}, format='json')
        assert r.status_code == 400 and 'title' in r.json()['error']['fieldErrors']

    def test_deposit_more_than_wallet(self, world):
        f = create(world)
        r = world['as_marta'].post(f"/api/fundraisers/{f['id']}/deposit", {'amount': 100}, format='json')
        assert r.status_code == 422
        assert r.json()['error']['fieldErrors'] == {'amount': 'W Portfelu: 0,00\xa0zł'}

    def test_only_author(self, world):
        f = create(world)
        for path, body in (('withdraw', {'amount': 100, 'title': 'Bilety'}), ('deposit', {'amount': 100}),
                           ('invoices', {'title': 'FV 1/2026', 'amount': 100, 'issueDate': '2026-11-20',
                                         'fileUrl': '/uploads/a.pdf'})):
            r = world['as_ewa'].post(f"/api/fundraisers/{f['id']}/{path}", body, format='json')
            assert r.status_code == 403, path
            assert world['as_piotr'].post(f"/api/fundraisers/{f['id']}/{path}", body, format='json').status_code == 404

    def test_closed(self, world):
        f = create(world)
        Fundraiser.objects.filter(id=f['id']).update(status='CLOSED')
        r = world['as_marta'].post(f"/api/fundraisers/{f['id']}/deposit", {'amount': 100}, format='json')
        assert r.json()['error']['code'] == 'FUNDRAISER_CLOSED'


class TestInvoices:
    def test_add_and_visible_to_members(self, world):
        f = create(world)
        body = {'title': 'FV 118/2026', 'amount': 30000, 'issueDate': '2026-11-19', 'fileUrl': '/uploads/fv.pdf'}
        r = world['as_marta'].post(f"/api/fundraisers/{f['id']}/invoices", body, format='json')
        assert r.status_code == 201, r.json()
        dto = r.json()
        assert {k: dto[k] for k in body} == body
        assert dto['createdAt'].endswith('Z')
        d = world['as_ewa'].get(f"/api/fundraisers/{f['id']}").json()
        assert d['invoices'] == [dto]
        assert Invoice.objects.get().uploaded_by == world['marta']

    def test_validation(self, world):
        f = create(world)
        r = world['as_marta'].post(f"/api/fundraisers/{f['id']}/invoices", {'title': 'FV'}, format='json')
        assert r.status_code == 400
        assert set(r.json()['error']['fieldErrors']) >= {'amount', 'issueDate', 'fileUrl'}


def test_full_cycle_then_close(world):
    """Pay, treasurer withdraws, parent withdraws own payment, close -> balance 0 and refunds."""
    f = create(world)
    with_bank(world['ewa'])
    with_bank(world['jan'])
    assert pay(world['as_ewa'], f, world['zosia'], 4500).status_code == 200
    assert pay(world['as_jan'], f, world['ola'], 4500).status_code == 200
    assert world['as_marta'].post(f"/api/fundraisers/{f['id']}/withdraw", {'amount': 3000, 'title': 'Zaliczka'},
                                  format='json').status_code == 204
    assert world['as_jan'].post(f"/api/fundraisers/{f['id']}/payments/{world['ola'].id}/withdraw").status_code == 204
    d = world['as_marta'].post(f"/api/fundraisers/{f['id']}/close").json()
    assert d['status'] == 'CLOSED' and d['balance'] == 0
    # balance 9000 − 3000 − 4500 = 1500 is refunded to Ewa, the only payer left; her wallet was 0
    assert wallet(world['ewa']) == 1500
