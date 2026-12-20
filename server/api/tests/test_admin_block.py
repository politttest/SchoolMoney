"""Admin block / unblock (issue #13; docs/API.md "Admin", BUSINESS_RULES "Admin")."""
import pytest

from api.models import AdminAction, Fundraiser, User

from .conftest import PASSWORD
from .test_fundraisers import FUNDRAISER, create, world  # noqa: F401 - shared fixture
from .test_reports import contribute

pytestmark = pytest.mark.django_db


def block(world, target: str, target_id, action: str = 'block', body: dict | None = None, who: str = 'admin'):
    return world[f'as_{who}'].post(f'/api/admin/{target}/{target_id}/{action}', body or {}, format='json')


def actions() -> list[tuple]:
    return list(AdminAction.objects.order_by('created_at').values_list('target_type', 'action', 'reason'))


class TestBlockUser:
    def test_block_then_unblock(self, world, client):
        jan = world['jan']
        r = block(world, 'users', jan.id, body={'reason': '  Podejrzane przelewy  '})
        assert r.status_code == 204 and r.content == b''
        jan.refresh_from_db()
        assert jan.is_blocked

        # the token stops working at once, and login is refused
        r = world['as_jan'].get('/api/auth/me')
        assert r.status_code == 403
        assert r.json()['error'] == {'code': 'ACCOUNT_BLOCKED',
                                     'message': 'Twoje konto zostało zablokowane przez administratora'}
        login = client.post('/api/auth/login', {'email': jan.email, 'password': PASSWORD}, format='json')
        assert login.status_code == 403 and login.json()['error']['code'] == 'ACCOUNT_BLOCKED'

        assert block(world, 'users', jan.id, 'unblock').status_code == 204
        assert world['as_jan'].get('/api/auth/me').status_code == 200
        assert actions() == [('USER', 'BLOCK', 'Podejrzane przelewy'), ('USER', 'UNBLOCK', None)]
        assert AdminAction.objects.filter(admin=world['admin'], target_id=jan.id).count() == 2

    def test_without_reason(self, world):
        assert block(world, 'users', world['jan'].id).status_code == 204
        assert actions() == [('USER', 'BLOCK', None)]

    def test_reason_too_long(self, world):
        r = block(world, 'users', world['jan'].id, body={'reason': 'x' * 301})
        assert r.status_code == 400
        assert r.json()['error']['fieldErrors'] == {'reason': 'Maksymalnie 300 znaków'}
        assert not User.objects.get(id=world['jan'].id).is_blocked and actions() == []

    @pytest.mark.parametrize('action', ['block', 'unblock'])
    def test_admin_cannot_be_blocked(self, world, make_user, action):
        other_admin = make_user('admin2@example.com', role='ADMIN')
        for target in (world['admin'], other_admin):
            r = block(world, 'users', target.id, action)
            assert r.status_code == 403
            assert r.json()['error'] == {'code': 'FORBIDDEN', 'message': 'Nie można zablokować administratora'}
        assert actions() == []


class TestBlockFundraiser:
    @pytest.fixture
    def blocked(self, world):
        f = create(world)
        contribute(world, Fundraiser.objects.get(id=f['id']), 'ewa', 'zosia', 2000)
        assert block(world, 'fundraisers', f['id'], body={'reason': 'Brak faktur'}).status_code == 204
        return f

    def test_flag_and_log(self, world, blocked):
        assert Fundraiser.objects.get(id=blocked['id']).is_blocked
        assert actions() == [('FUNDRAISER', 'BLOCK', 'Brak faktur')]
        assert world['as_ewa'].get(f"/api/fundraisers/{blocked['id']}").json()['isBlocked'] is True

    @pytest.mark.parametrize(('who', 'method', 'path', 'body'), [
        ('ewa', 'post', 'payments', {'childId': 'ZOSIA', 'amount': 500}),
        ('ewa', 'post', 'payments/ZOSIA/withdraw', None),
        ('marta', 'post', 'withdraw', {'amount': 1000, 'title': 'Bilety'}),
        ('marta', 'post', 'deposit', {'amount': 100}),
        ('marta', 'post', 'close', None),
        ('marta', 'patch', '', {**FUNDRAISER, 'title': 'Nowy tytuł'}),
    ])
    def test_every_operation_is_rejected(self, world, blocked, who, method, path, body):
        zosia = str(world['zosia'].id)
        url = f"/api/fundraisers/{blocked['id']}" + (f'/{path.replace("ZOSIA", zosia)}' if path else '')
        if body and body.get('childId') == 'ZOSIA':
            body = {**body, 'childId': zosia}
        r = getattr(world[f'as_{who}'], method)(url, body, format='json')
        assert r.status_code == 422, r.json()
        assert r.json()['error'] == {'code': 'FUNDRAISER_CLOSED', 'message': 'Zbiórka jest zablokowana przez administratora'}

    def test_blocked_is_not_due(self, world, blocked):
        """Dashboard amount due (and so pay-all) skips the blocked fundraiser."""
        assert world['as_ewa'].get('/api/dashboard').json()['amountDue'] == 0

    def test_unblock_reopens(self, world, blocked):
        assert block(world, 'fundraisers', blocked['id'], 'unblock').status_code == 204
        r = world['as_ewa'].post(f"/api/fundraisers/{blocked['id']}/payments/{world['zosia'].id}/withdraw")
        assert r.status_code == 204, r.json()
        assert actions()[-1] == ('FUNDRAISER', 'UNBLOCK', None)


class TestErrors:
    def test_parent_is_forbidden(self, world):
        r = block(world, 'users', world['jan'].id, who='marta')
        assert r.status_code == 403
        assert r.json()['error']['message'] == 'Brak uprawnień administratora'
        assert not User.objects.get(id=world['jan'].id).is_blocked

    @pytest.mark.parametrize(('target', 'target_id', 'action'), [
        ('users', '00000000-0000-0000-0000-000000000000', 'block'),
        ('users', 'not-a-uuid', 'block'),
        ('classes', None, 'block'),
        ('users', None, 'delete'),
    ])
    def test_not_found(self, world, target, target_id, action):
        r = block(world, target, target_id or world['jan'].id, action)
        assert r.status_code == 404
        assert r.json()['error'] == {'code': 'NOT_FOUND', 'message': 'Nie znaleziono'}
        assert actions() == []
