"""Reports (issue #10; docs/API.md "Reports"). The seed output was also compared 1:1 with the mock."""
from datetime import datetime, timezone

import pytest
from django.core.management import call_command

from api.auth import create_token
from api.ledger import transfer
from api.models import Child, ClassEnrollment, Fundraiser, SchoolClass, User

from .test_fundraisers import create, world  # noqa: F401 - shared fixture

pytestmark = pytest.mark.django_db


def at(day: str) -> datetime:
    return datetime.fromisoformat(f'{day}T10:00:00').replace(tzinfo=timezone.utc)


def contribute(w, f: Fundraiser, payer: str, child: str, amount: int, day: str = '2026-11-20') -> None:
    user = w[payer]
    transfer(type='TOP_UP', from_account=w['external'], to_account=user.account, amount=amount, initiated_by=user,
             created_at=at(day))
    transfer(type='CONTRIBUTION', from_account=user.account, to_account=f.account, amount=amount,
             initiated_by=user, fundraiser=f, child=w[child], created_at=at(day))


@pytest.fixture
def theatre(world):
    """Kuba paid in full, Zosia half; Marta withdrew 30 zł, put back 10 zł; Zosia got 5 zł refunded."""
    f = Fundraiser.objects.get(id=create(world)['id'])
    marta = world['marta']
    contribute(world, f, 'marta', 'kuba', 4500, '2026-11-20')
    contribute(world, f, 'ewa', 'zosia', 2000, '2026-11-25')
    transfer(type='TREASURER_WITHDRAWAL', from_account=f.account, to_account=marta.account, amount=3000,
             initiated_by=marta, fundraiser=f, title='Bilety', created_at=at('2026-12-01'))
    transfer(type='TREASURER_DEPOSIT', from_account=marta.account, to_account=f.account, amount=1000,
             initiated_by=marta, fundraiser=f, title='Reszta', created_at=at('2026-12-02'))
    transfer(type='REFUND', from_account=f.account, to_account=world['ewa'].account, amount=500,
             initiated_by=marta, fundraiser=f, child=world['zosia'], created_at=at('2026-12-03'))
    return f


def get(api, path: str):
    r = api.get(path)
    assert r.status_code == 200, r.json()
    return r.json()


class TestFundraiserReport:
    def test_rows_and_summary(self, world, theatre):
        body = get(world['as_ewa'], f'/api/reports/fundraiser/{theatre.id}')
        assert body['title'] == 'Raport zbiórki: Wyjście do teatru'
        assert body['subtitle'].startswith('Klasa 3B · wygenerowano ')
        assert [(r['operation'], r['person'], r['amount']) for r in body['rows']] == [
            ('Zwrot dla rodzica (Zosia)', 'Marta Nowak', -500),
            ('Zwrot na zbiórkę: Reszta', 'Marta Nowak', 1000),
            ('Wypłata: Bilety', 'Marta Nowak', -3000),
            ('Wpłata za Zosia Kaczmarek (część)', 'Ewa Kaczmarek', 2000),
            ('Wpłata za Kuba Nowak', 'Marta Nowak', 4500),
        ]
        # paidIn 65 zł; withdrawn = 30 − 10 + 5 (refund) = 25 zł; missing = 3 × 45 − 65 = 70 zł
        assert body['summary'] == {'paidIn': 6500, 'withdrawn': 2500, 'balance': 4000, 'missing': 7000}
        theatre.account.refresh_from_db()
        assert body['summary']['balance'] == theatre.account.balance

    def test_top_ups_are_not_listed(self, world, theatre):
        rows = get(world['as_marta'], f'/api/reports/fundraiser/{theatre.id}')['rows']
        assert all('Doładowanie' not in r['operation'] for r in rows) and len(rows) == 5

    def test_date_filter(self, world, theatre):
        body = get(world['as_marta'], f'/api/reports/fundraiser/{theatre.id}?from=2026-11-25&to=2026-12-01')
        assert [r['amount'] for r in body['rows']] == [-3000, 2000]
        assert body['summary'] == {'paidIn': 2000, 'withdrawn': 3000, 'balance': -1000, 'missing': 7000}

    def test_only_from(self, world, theatre):
        body = get(world['as_marta'], f'/api/reports/fundraiser/{theatre.id}?from=2026-12-02')
        assert len(body['rows']) == 2

    def test_not_visible(self, world, theatre):
        r = world['as_piotr'].get(f'/api/reports/fundraiser/{theatre.id}')
        assert r.status_code == 404
        assert r.json()['error'] == {'code': 'NOT_FOUND', 'message': 'Nie znaleziono zbiórki'}

    def test_admin_sees_any(self, world, theatre):
        assert world['as_admin'].get(f'/api/reports/fundraiser/{theatre.id}').status_code == 200


class TestChildReport:
    def test_parent(self, world, theatre):
        body = get(world['as_ewa'], f"/api/reports/child/{world['zosia'].id}")
        assert body['title'] == 'Raport dziecka: Zosia Kaczmarek'
        assert body['subtitle'].startswith('Klasa 3B · ')
        # rows from other fundraisers say which one
        assert [r['operation'] for r in body['rows']] == [
            'Wyjście do teatru: Zwrot dla rodzica (Zosia)',
            'Wyjście do teatru: Wpłata za Zosia Kaczmarek (część)',
        ]
        assert body['summary'] == {'paidIn': 2000, 'withdrawn': 500, 'balance': 1500, 'missing': 2500}

    def test_treasurer_of_the_class(self, world, theatre):
        assert world['as_marta'].get(f"/api/reports/child/{world['zosia'].id}").status_code == 200

    def test_other_parent_and_outsider(self, world, theatre):
        for api in (world['as_jan'], world['as_piotr']):
            r = api.get(f"/api/reports/child/{world['zosia'].id}")
            assert r.status_code == 404
            assert r.json()['error']['message'] == 'Nie znaleziono dziecka'

    def test_child_without_class(self, world):
        lone = Child.objects.create(parent=world['jan'], first_name='Staś', last_name='Tomczak')
        body = get(world['as_jan'], f'/api/reports/child/{lone.id}')
        assert body['subtitle'].startswith('Bez klasy · ')
        assert body['rows'] == [] and body['summary'] == {'paidIn': 0, 'withdrawn': 0, 'balance': 0, 'missing': 0}

    def test_pending_child_is_not_visible_to_treasurer(self, world):
        kid = Child.objects.create(parent=world['piotr'], first_name='Tymek', last_name='Obcy')
        ClassEnrollment.objects.create(child=kid, school_class=world['cls'], status='PENDING')
        assert world['as_marta'].get(f'/api/reports/child/{kid.id}').status_code == 404


class TestClassReport:
    def test_class(self, world, theatre):
        other = Fundraiser.objects.get(id=create(world, title='Mikołajki', amountPerChild=1000)['id'])
        contribute(world, other, 'jan', 'ola', 1000, '2026-12-04')
        body = get(world['as_jan'], f"/api/reports/class/{world['cls'].id}")
        assert body['title'] == 'Raport klasy 3B'
        assert body['subtitle'].startswith('SP 12 · ')
        assert body['rows'][0]['operation'] == 'Mikołajki: Wpłata za Ola Tomczak'
        assert len(body['rows']) == 6
        # missing: theatre 70 zł + Mikołajki 3 × 10 − 10 = 20 zł
        assert body['summary'] == {'paidIn': 7500, 'withdrawn': 2500, 'balance': 5000, 'missing': 9000}

    def test_closed_fundraisers_have_no_missing(self, world, theatre):
        Fundraiser.objects.filter(id=theatre.id).update(status='CLOSED')
        assert get(world['as_marta'], f"/api/reports/class/{world['cls'].id}")['summary']['missing'] == 0

    def test_not_member(self, world):
        r = world['as_piotr'].get(f"/api/reports/class/{world['cls'].id}")
        assert r.status_code == 404
        assert r.json()['error']['message'] == 'Nie znaleziono klasy'


class TestQuery:
    def test_dates_in_wrong_order(self, world):
        r = world['as_marta'].get(f"/api/reports/class/{world['cls'].id}?from=2026-12-01&to=2026-11-01")
        assert r.status_code == 400
        assert r.json()['error'] == {'code': 'VALIDATION_ERROR', 'message': 'Data „Do” musi być późniejsza niż „Od”'}

    def test_invalid_date(self, world):
        r = world['as_marta'].get(f"/api/reports/class/{world['cls'].id}?from=2026-02-30")
        assert r.status_code == 400
        assert r.json()['error']['message'] == 'Nieprawidłowa data'

    @pytest.mark.parametrize('path', ['/api/reports/teacher/x', '/api/reports/class/not-a-uuid',
                                      '/api/reports/child/not-a-uuid', '/api/reports/fundraiser/not-a-uuid'])
    def test_unknown(self, world, path):
        assert world['as_marta'].get(path).status_code == 404

    def test_requires_login(self, client, world):
        assert client.get(f"/api/reports/class/{world['cls'].id}").status_code == 401


class TestSeed:
    def test_balance_equals_account_for_every_fundraiser(self, db, client):
        call_command('seed')
        marta = User.objects.get(email='marta.nowak@example.com')
        client.credentials(HTTP_AUTHORIZATION=f'Bearer {create_token(marta)}')
        for f in Fundraiser.objects.filter(school_class__in=SchoolClass.objects.filter(treasurer=marta)):
            summary = get(client, f'/api/reports/fundraiser/{f.id}')['summary']
            assert summary['balance'] == f.account.balance, f.title

    def test_figma_numbers(self, db, client):
        """'Spektakl w teatrze lalek': 17 × 45 zł + 2 × 20 zł paid in, 300 zł advance withdrawn."""
        call_command('seed')
        marta = User.objects.get(email='marta.nowak@example.com')
        client.credentials(HTTP_AUTHORIZATION=f'Bearer {create_token(marta)}')
        f = Fundraiser.objects.get(title='Spektakl w teatrze lalek')
        summary = get(client, f'/api/reports/fundraiser/{f.id}')['summary']
        assert summary['paidIn'] == 17 * 4500 + 2 * 2000
        assert summary['withdrawn'] == 30000
