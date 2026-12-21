"""Fundraisers: read side + lifecycle (issues #3, #4; docs/API.md "Fundraisers", BUSINESS_RULES §Fundraisers, §Closing)."""
from datetime import timedelta

import pytest
from django.core.management import call_command
from django.utils import timezone

from api.ledger import transfer
from api.models import (
    Account,
    AccountType,
    Child,
    ClassEnrollment,
    Fundraiser,
    SchoolClass,
    Transaction,
    User,
)

pytestmark = pytest.mark.django_db

FUNDRAISER = {
    'title': 'Wyjście do teatru',
    'goal': 'Bilety na spektakl',
    'description': '',
    'logoUrl': '',
    'amountPerChild': 4500,
    'startDate': '2026-11-15',
    'endDate': '2026-12-05',
    'allowPartialPayments': True,
}


def enrol(cls: SchoolClass, parent: User, first: str) -> Child:
    # Participants are listed in child creation order. Children made in one clock tick here would be ordered by
    # their random UUID, so give each one a strictly later created_at (in the app each child is its own request).
    last = Child.objects.order_by('-created_at').values_list('created_at', flat=True).first()
    created_at = max(timezone.now(), last + timedelta(microseconds=1)) if last else timezone.now()
    child = Child.objects.create(parent=parent, first_name=first, last_name=parent.last_name, created_at=created_at)
    ClassEnrollment.objects.create(child=child, school_class=cls, status='ACTIVE')
    return child


@pytest.fixture
def world(make_user, auth_client, external):
    """3B: treasurer Marta (child Kuba), parents Ewa (Zosia) and Jan (Ola); outsider Piotr; admin."""
    marta = make_user('marta@example.com', first='Marta', last='Nowak')
    ewa = make_user('ewa@example.com', first='Ewa', last='Kaczmarek')
    jan = make_user('jan@example.com', first='Jan', last='Tomczak')
    piotr = make_user('piotr@example.com', first='Piotr', last='Obcy')
    admin = make_user('admin@example.com', first='Admin', last='Systemu', role='ADMIN')
    cls = SchoolClass.objects.create(name='3B', school_name='SP 12', school_year='2026/27', treasurer=marta)
    kids = {'kuba': enrol(cls, marta, 'Kuba'), 'zosia': enrol(cls, ewa, 'Zosia'), 'ola': enrol(cls, jan, 'Ola')}
    users = {'marta': marta, 'ewa': ewa, 'jan': jan, 'piotr': piotr, 'admin': admin}
    return {
        **users, **kids, 'cls': cls, 'external': external,
        **{f'as_{name}': auth_client(u) for name, u in users.items()},
    }


def create(world, **overrides) -> dict:
    r = world['as_marta'].post('/api/fundraisers', {**FUNDRAISER, 'classId': str(world['cls'].id), **overrides}, format='json')
    assert r.status_code == 201, r.json()
    return r.json()


def pay(world, fundraiser: dict, payer: str, child: str, amount: int) -> None:
    """Contribution straight through the ledger (the payments endpoint is a separate issue)."""
    user = world[payer]
    f = Fundraiser.objects.get(id=fundraiser['id'])
    transfer(type='TOP_UP', from_account=world['external'], to_account=user.account, amount=amount, initiated_by=user)
    transfer(type='CONTRIBUTION', from_account=user.account, to_account=f.account, amount=amount,
             initiated_by=user, fundraiser=f, child=world[child])


def treasurer_withdraw(world, fundraiser: dict, amount: int) -> None:
    f = Fundraiser.objects.get(id=fundraiser['id'])
    transfer(type='TREASURER_WITHDRAWAL', from_account=f.account, to_account=world['marta'].account, amount=amount,
             initiated_by=world['marta'], fundraiser=f, title='Bilety')


class TestCreate:
    def test_creates_detail_with_participants_snapshot(self, world):
        f = create(world)
        assert f['title'] == 'Wyjście do teatru'
        assert f['description'] is None and f['logoUrl'] is None
        assert f['status'] == 'ACTIVE' and f['canManage'] is True
        assert f['author'] == {'id': str(world['marta'].id), 'firstName': 'Marta', 'lastName': 'Nowak'}
        assert f['accountNumber'].startswith('SM') and len(f['accountNumber']) == 24
        assert [p['firstName'] for p in f['participants']] == ['Kuba', 'Zosia', 'Ola']
        assert f['totalCount'] == 3 and f['goalTotal'] == 3 * 4500
        assert f['balance'] == f['totalPaidIn'] == f['totalWithdrawn'] == 0
        assert f['missing'] == 3 * 4500
        assert f['myChildren'] == [{'childId': str(world['kuba'].id), 'firstName': 'Kuba', 'paid': 0,
                                    'remaining': 4500, 'status': 'UNPAID'}]
        assert Account.objects.get(number=f['accountNumber']).type == AccountType.FUNDRAISER

    def test_child_joining_later_is_not_a_participant(self, world):
        f = create(world)
        enrol(world['cls'], world['piotr'], 'Nowy')
        detail = world['as_marta'].get(f"/api/fundraisers/{f['id']}").json()
        assert detail['totalCount'] == 3

    def test_only_treasurer_creates(self, world):
        r = world['as_ewa'].post('/api/fundraisers', {**FUNDRAISER, 'classId': str(world['cls'].id)}, format='json')
        assert r.status_code == 403
        assert r.json()['error']['code'] == 'FORBIDDEN'

    def test_unknown_class(self, world):
        r = world['as_marta'].post('/api/fundraisers', {**FUNDRAISER, 'classId': 'nope'}, format='json')
        assert r.status_code == 404

    def test_dates_in_order(self, world):
        r = world['as_marta'].post(
            '/api/fundraisers', {**FUNDRAISER, 'classId': str(world['cls'].id), 'endDate': '2026-11-01'}, format='json'
        )
        assert r.status_code == 400
        assert 'endDate' in r.json()['error']['fieldErrors']


class TestRead:
    def test_list_newest_first_and_class_filter(self, world):
        first = create(world, title='Pierwsza zbiórka')
        second = create(world, title='Druga zbiórka')
        ids = [f['id'] for f in world['as_ewa'].get('/api/fundraisers').json()]
        assert ids == [second['id'], first['id']]
        assert len(world['as_ewa'].get(f"/api/fundraisers?classId={world['cls'].id}").json()) == 2
        assert world['as_ewa'].get('/api/fundraisers?classId=other').json() == []
        assert world['as_piotr'].get('/api/fundraisers').json() == []

    def test_summary_counts_and_my_children(self, world):
        f = create(world)
        pay(world, f, 'ewa', 'zosia', 4500)
        pay(world, f, 'jan', 'ola', 1000)
        [summary] = world['as_ewa'].get('/api/fundraisers').json()
        assert (summary['paidCount'], summary['partialCount'], summary['totalCount']) == (1, 1, 3)
        assert summary['myChildren'] == [{'childId': str(world['zosia'].id), 'firstName': 'Zosia', 'paid': 4500,
                                          'remaining': 0, 'status': 'PAID'}]
        assert 'participants' not in summary

    def test_detail_totals(self, world):
        f = create(world)
        pay(world, f, 'ewa', 'zosia', 4500)
        pay(world, f, 'jan', 'kuba', 2000)  # anyone in the class may pay for any participant
        treasurer_withdraw(world, f, 3000)
        d = world['as_jan'].get(f"/api/fundraisers/{f['id']}").json()
        assert d['totalPaidIn'] == 6500 and d['totalWithdrawn'] == 3000 and d['balance'] == 3500
        assert d['missing'] == 3 * 4500 - 6500
        assert d['canManage'] is False
        statuses = {p['firstName']: (p['status'], p['isMine']) for p in d['participants']}
        assert statuses == {'Kuba': ('PARTIAL', False), 'Zosia': ('PAID', False), 'Ola': ('UNPAID', True)}

    def test_not_visible_is_404(self, world):
        f = create(world)
        for path in (f"/api/fundraisers/{f['id']}", f"/api/fundraisers/{f['id']}/transactions"):
            r = world['as_piotr'].get(path)
            assert r.status_code == 404
            assert r.json()['error']['message'] == 'Nie znaleziono zbiórki'
        assert world['as_marta'].get('/api/fundraisers/not-a-uuid').status_code == 404

    def test_admin_sees_any_fundraiser(self, world):
        f = create(world)
        d = world['as_admin'].get(f"/api/fundraisers/{f['id']}").json()
        assert d['id'] == f['id'] and d['canManage'] is False

    def test_transactions_by_kind(self, world):
        f = create(world)
        pay(world, f, 'ewa', 'zosia', 2000)
        pay(world, f, 'ewa', 'zosia', 2500)
        treasurer_withdraw(world, f, 1000)
        payments = world['as_ewa'].get(f"/api/fundraisers/{f['id']}/transactions?kind=payments").json()
        assert [r['amount'] for r in payments] == [2500, 2000]  # newest first
        assert payments[0]['person']['firstName'] == 'Ewa'
        assert payments[0]['child']['firstName'] == 'Zosia'
        assert payments[0]['childStatus'] == 'PAID'
        withdrawals = world['as_ewa'].get(f"/api/fundraisers/{f['id']}/transactions?kind=withdrawals").json()
        assert [(r['type'], r['amount'], r['title'], r['childStatus']) for r in withdrawals] == [
            ('TREASURER_WITHDRAWAL', 1000, 'Bilety', None)
        ]
        assert world['as_ewa'].get(f"/api/fundraisers/{f['id']}/transactions?kind=refunds").json() == []
        assert world['as_ewa'].get(f"/api/fundraisers/{f['id']}/transactions").json() == payments  # default


class TestEdit:
    def test_author_edits(self, world):
        f = create(world)
        r = world['as_marta'].patch(f"/api/fundraisers/{f['id']}", {**FUNDRAISER, 'title': 'Teatr lalek',
                                                                    'description': 'Opis'}, format='json')
        assert r.status_code == 200, r.json()
        assert r.json()['title'] == 'Teatr lalek' and r.json()['description'] == 'Opis'

    def test_non_author_forbidden(self, world):
        f = create(world)
        r = world['as_ewa'].patch(f"/api/fundraisers/{f['id']}", FUNDRAISER, format='json')
        assert r.status_code == 403

    def test_closed_or_blocked(self, world):
        f = create(world)
        Fundraiser.objects.filter(id=f['id']).update(is_blocked=True)
        r = world['as_marta'].patch(f"/api/fundraisers/{f['id']}", FUNDRAISER, format='json')
        assert (r.status_code, r.json()['error']['code']) == (422, 'FUNDRAISER_CLOSED')
        assert r.json()['error']['message'] == 'Zbiórka jest zablokowana przez administratora'
        Fundraiser.objects.filter(id=f['id']).update(is_blocked=False, status='CLOSED')
        r = world['as_marta'].patch(f"/api/fundraisers/{f['id']}", FUNDRAISER, format='json')
        assert r.json()['error']['message'] == 'Zbiórka jest zamknięta'


class TestClose:
    def test_proportional_refunds_with_remainder(self, world):
        f = create(world)
        for payer, child in (('ewa', 'zosia'), ('jan', 'ola'), ('marta', 'kuba')):
            pay(world, f, payer, child, 1000)
        treasurer_withdraw(world, f, 2000)  # balance 1000 split between 3 equal payers
        wallets_before = {n: Account.objects.get(id=world[n].account.id).balance for n in ('ewa', 'jan', 'marta')}

        r = world['as_marta'].post(f"/api/fundraisers/{f['id']}/close")
        assert r.status_code == 200, r.json()
        d = r.json()
        assert d['status'] == 'CLOSED' and d['balance'] == 0
        refunds = Transaction.objects.filter(fundraiser_id=f['id'], type='REFUND')
        assert sorted(int(t.amount) for t in refunds) == [333, 333, 334]
        assert sum(int(t.amount) for t in refunds) == 1000
        gained = {n: Account.objects.get(id=world[n].account.id).balance - wallets_before[n] for n in wallets_before}
        assert gained['marta'] == 334  # last payer gets the remainder
        assert Fundraiser.objects.get(id=f['id']).closed_at is not None

        rows = world['as_ewa'].get(f"/api/fundraisers/{f['id']}/transactions?kind=refunds").json()
        assert {r['person']['firstName'] for r in rows} == {'Ewa', 'Jan', 'Marta'}

    def test_refund_proportional_to_net_contribution(self, world):
        f = create(world)
        pay(world, f, 'ewa', 'zosia', 3000)
        pay(world, f, 'jan', 'ola', 1000)
        treasurer_withdraw(world, f, 2000)  # balance 2000 -> 1500 / 500
        world['as_marta'].post(f"/api/fundraisers/{f['id']}/close")
        refunds = {t.to_account_id: int(t.amount) for t in Transaction.objects.filter(fundraiser_id=f['id'], type='REFUND')}
        assert refunds == {world['ewa'].account.id: 1500, world['jan'].account.id: 500}

    def test_close_empty_fundraiser(self, world):
        f = create(world)
        r = world['as_marta'].post(f"/api/fundraisers/{f['id']}/close")
        assert r.status_code == 200 and r.json()['status'] == 'CLOSED'
        assert not Transaction.objects.filter(fundraiser_id=f['id']).exists()

    def test_only_author_and_only_once(self, world):
        f = create(world)
        assert world['as_ewa'].post(f"/api/fundraisers/{f['id']}/close").status_code == 403
        assert world['as_marta'].post(f"/api/fundraisers/{f['id']}/close").status_code == 200
        r = world['as_marta'].post(f"/api/fundraisers/{f['id']}/close")
        assert (r.status_code, r.json()['error']['code']) == (422, 'FUNDRAISER_CLOSED')


def test_seed_theatre_numbers(db, auth_client):
    """Fundraiser page for the seeded Figma data."""
    call_command('seed')
    marta = User.objects.get(email='marta.nowak@example.com')
    theatre = Fundraiser.objects.get(title='Spektakl w teatrze lalek')
    d = auth_client(marta).get(f'/api/fundraisers/{theatre.id}').json()
    assert d['balance'] == 17 * 4500 + 2 * 2000 - 30000
    assert d['totalPaidIn'] == 17 * 4500 + 2 * 2000
    assert d['totalWithdrawn'] == 30000
    assert d['canManage'] is True
    assert [i['title'] for i in d['invoices']] == ['FV 118/2026 zaliczka']
    summaries = auth_client(marta).get('/api/fundraisers').json()
    assert theatre.title in {s['title'] for s in summaries}


class TestDatesNotInPast:
    """Today is pinned to 2026-11-01 (conftest.fixed_today)."""

    def post(self, world, **dates):
        return world['as_marta'].post('/api/fundraisers', {**FUNDRAISER, 'classId': str(world['cls'].id), **dates},
                                      format='json')

    def test_create_cannot_start_in_the_past(self, world):
        r = self.post(world, startDate='2026-10-31', endDate='2026-11-05')
        assert r.status_code == 400
        assert r.json()['error']['fieldErrors'] == {'startDate': 'Data rozpoczęcia nie może być w przeszłości'}

    def test_create_past_range_reports_start(self, world):
        r = self.post(world, startDate='2026-10-12', endDate='2026-10-13')
        assert r.json()['error']['fieldErrors'] == {'startDate': 'Data rozpoczęcia nie może być w przeszłości'}

    def test_create_order_error_wins_on_end(self, world):
        r = self.post(world, startDate='2026-10-12', endDate='2026-10-01')
        assert r.json()['error']['fieldErrors'] == {
            'startDate': 'Data rozpoczęcia nie może być w przeszłości',
            'endDate': 'Data zakończenia nie może być wcześniejsza niż data rozpoczęcia',
        }

    def test_create_today_is_allowed(self, world):
        assert self.post(world, startDate='2026-11-01', endDate='2026-11-01').status_code == 201

    def test_edit_keeps_past_start_of_running_fundraiser(self, world, monkeypatch):
        f = self.post(world, startDate='2026-11-01', endDate='2026-11-30').json()
        monkeypatch.setattr('api.utils.warsaw_today', lambda: '2026-11-20')  # the fundraiser is running
        url = f"/api/fundraisers/{f['id']}"
        body = {**FUNDRAISER, 'startDate': '2026-11-01', 'endDate': '2026-11-30', 'title': 'Nowy tytuł'}
        r = world['as_marta'].patch(url, body, format='json')
        assert r.status_code == 200 and r.json()['title'] == 'Nowy tytuł'
        # a changed start date cannot be in the past
        r = world['as_marta'].patch(url, {**body, 'startDate': '2026-11-02'}, format='json')
        assert r.json()['error']['fieldErrors'] == {'startDate': 'Data rozpoczęcia nie może być w przeszłości'}
        # the end date cannot be moved into the past
        r = world['as_marta'].patch(url, {**body, 'endDate': '2026-11-19'}, format='json')
        assert r.json()['error']['fieldErrors'] == {'endDate': 'Data zakończenia nie może być w przeszłości'}
