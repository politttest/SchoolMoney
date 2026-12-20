"""Admin panel, read side (issue #12; docs/API.md "Admin"). The seed output was also compared with the mock."""
import pytest
from django.core.management import call_command

from api.auth import create_token
from api.ledger import transfer
from api.models import Fundraiser, Invoice, User

from .test_fundraisers import create, world  # noqa: F401 - shared fixture
from .test_reports import contribute

pytestmark = pytest.mark.django_db

ADMIN_PATHS = ['/api/admin/stats', '/api/admin/users', '/api/admin/fundraisers', '/api/admin/alerts', '/api/admin/report']


def get(api, path: str):
    r = api.get(path)
    assert r.status_code == 200, r.json()
    return r.json()


@pytest.mark.parametrize('path', ADMIN_PATHS)
def test_parent_is_forbidden(world, path):
    r = world['as_marta'].get(path)
    assert r.status_code == 403
    assert r.json()['error'] == {'code': 'FORBIDDEN', 'message': 'Brak uprawnień administratora'}


@pytest.mark.parametrize('path', ADMIN_PATHS)
def test_requires_login(client, path):
    assert client.get(path).status_code == 401


def test_stats(world):
    f = Fundraiser.objects.get(id=create(world)['id'])
    contribute(world, f, 'ewa', 'zosia', 4500)
    transfer(type='TOP_UP', from_account=world['external'], to_account=world['jan'].account, amount=700,
             initiated_by=world['jan'])
    Fundraiser.objects.filter(id=create(world, title='Zablokowana')['id']).update(is_blocked=True)
    # 45 zł on the fundraiser + 7 zł in Jan's wallet; EXTERNAL_WORLD is not counted
    assert get(world['as_admin'], '/api/admin/stats') == {
        'totalFunds': 5200, 'users': 4, 'treasurers': 1, 'activeFundraisers': 1,
    }


class TestUsers:
    def test_parents_only_treasurers_first(self, world):
        rows = get(world['as_admin'], '/api/admin/users')
        assert [r['email'] for r in rows] == ['marta@example.com', 'ewa@example.com', 'piotr@example.com',
                                             'jan@example.com']
        marta = rows[0]
        assert marta == {
            'id': str(world['marta'].id), 'firstName': 'Marta', 'lastName': 'Nowak', 'email': 'marta@example.com',
            'role': 'PARENT', 'isTreasurer': True, 'classNames': ['3B'], 'isBlocked': False,
        }
        assert rows[2]['classNames'] == []  # Piotr has no child in a class

    def test_treasurers_filter(self, world):
        assert [r['email'] for r in get(world['as_admin'], '/api/admin/users?treasurers=true')] == ['marta@example.com']

    @pytest.mark.parametrize(('q', 'emails'), [('KACZ', ['ewa@example.com']), ('jan@', ['jan@example.com']),
                                               ('ewa kacz', ['ewa@example.com']), ('nikt', [])])
    def test_search(self, world, q, emails):
        assert [r['email'] for r in get(world['as_admin'], f'/api/admin/users?q={q}')] == emails

    def test_blocked_flag(self, world):
        User.objects.filter(id=world['jan'].id).update(is_blocked=True)
        jan = next(r for r in get(world['as_admin'], '/api/admin/users') if r['email'] == 'jan@example.com')
        assert jan['isBlocked'] is True


class TestFundraisers:
    def test_list_and_search(self, world):
        f = Fundraiser.objects.get(id=create(world)['id'])
        create(world, title='Kino')
        contribute(world, f, 'ewa', 'zosia', 4500)
        rows = get(world['as_admin'], '/api/admin/fundraisers')
        assert rows[0] == {
            'id': str(f.id), 'title': 'Wyjście do teatru', 'className': '3B', 'treasurerName': 'Marta Nowak',
            'balance': 4500, 'status': 'ACTIVE', 'isBlocked': False,
        }
        assert [r['title'] for r in rows] == ['Wyjście do teatru', 'Kino']
        assert [r['title'] for r in get(world['as_admin'], '/api/admin/fundraisers?q=KIN')] == ['Kino']


class TestAlerts:
    def test_withdrawal_without_invoice_and_blocked_users(self, world):
        f = Fundraiser.objects.get(id=create(world)['id'])
        contribute(world, f, 'ewa', 'zosia', 4500)
        transfer(type='TREASURER_WITHDRAWAL', from_account=f.account, to_account=world['marta'].account, amount=1000,
                 initiated_by=world['marta'], fundraiser=f, title='Bilety')
        User.objects.filter(id=world['jan'].id).update(is_blocked=True)
        assert get(world['as_admin'], '/api/admin/alerts') == [
            {'id': f'a-f-{f.id}', 'title': 'Zbiórka „Wyjście do teatru” · 3B', 'description': 'Wypłata bez faktury',
             'targetType': 'FUNDRAISER', 'targetId': str(f.id)},
            {'id': f"a-u-{world['jan'].id}", 'title': 'Konto Jan Tomczak', 'description': 'Zablokowane',
             'targetType': 'USER', 'targetId': str(world['jan'].id)},
        ]

    def test_invoice_clears_the_alert(self, world):
        f = Fundraiser.objects.get(id=create(world)['id'])
        contribute(world, f, 'ewa', 'zosia', 4500)
        transfer(type='TREASURER_WITHDRAWAL', from_account=f.account, to_account=world['marta'].account, amount=1000,
                 initiated_by=world['marta'], fundraiser=f, title='Bilety')
        Invoice.objects.create(fundraiser=f, title='FV 1', amount=1000, file_url='/uploads/x.pdf',
                               uploaded_by=world['marta'])
        assert get(world['as_admin'], '/api/admin/alerts') == []


def test_system_report(world):
    f = Fundraiser.objects.get(id=create(world)['id'])
    contribute(world, f, 'ewa', 'zosia', 4500)
    body = get(world['as_admin'], '/api/admin/report')
    assert body['title'] == 'Raport systemowy'
    assert body['subtitle'].startswith('Wszystkie klasy i zbiórki · wygenerowano ')
    assert [r['operation'] for r in body['rows']] == ['Wyjście do teatru: Wpłata za Zosia Kaczmarek']
    assert body['summary'] == {'paidIn': 4500, 'withdrawn': 0, 'balance': 4500, 'missing': 9000}


class TestSeed:
    @pytest.fixture
    def as_admin(self, db, client):
        call_command('seed')
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {create_token(User.objects.get(email='admin@schoolmoney.pl'))}")
        return client

    def test_stats_and_alerts(self, as_admin):
        stats = get(as_admin, '/api/admin/stats')
        assert (stats['treasurers'], stats['activeFundraisers']) == (3, 3)
        alerts = get(as_admin, '/api/admin/alerts')
        assert [a['description'] for a in alerts].count('Zablokowane') == 1  # r.bielak

    def test_system_report_balance_equals_fundraiser_accounts(self, as_admin):
        summary = get(as_admin, '/api/admin/report')['summary']
        assert summary['balance'] == sum(f.account.balance for f in Fundraiser.objects.select_related('account'))
