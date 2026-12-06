"""Auth & profile endpoints (docs/API.md "Auth & profile", BACKEND_TASKS.md §2 acceptance)."""
from datetime import timedelta

import pytest
from django.utils import timezone

from api.models import Account, AccountType, ClassInviteCode, SchoolClass, User

from .conftest import PASSWORD

pytestmark = pytest.mark.django_db

REGISTER = {
    'firstName': 'Nowy',
    'lastName': 'Rodzic',
    'email': 'Nowy.Rodzic@Example.com',
    'password': 'tajne123',
    'acceptTerms': True,
}


def test_health(client):
    r = client.get('/api/health')
    assert r.status_code == 200
    assert r.json()['status'] == 'ok'


def test_unknown_route_returns_404_in_error_format(client):
    r = client.get('/api/does-not-exist')
    assert r.status_code == 404
    assert r.json() == {'error': {'code': 'NOT_FOUND', 'message': 'Nie znaleziono'}}


class TestRegister:
    def test_creates_parent_with_wallet_and_returns_token(self, client):
        r = client.post('/api/auth/register', REGISTER, format='json')
        assert r.status_code == 201
        body = r.json()
        user = body['user']
        assert user['email'] == 'nowy.rodzic@example.com'
        assert user['role'] == 'PARENT'
        assert user['wallet']['balance'] == 0
        assert user['wallet']['accountNumber'].startswith('SM') and len(user['wallet']['accountNumber']) == 24
        assert user['externalIban'] is None
        assert user['treasurerOfClassIds'] == []
        assert Account.objects.filter(user__email='nowy.rodzic@example.com', type=AccountType.PARENT).count() == 1
        # the returned token works
        me = client.get('/api/auth/me', HTTP_AUTHORIZATION=f"Bearer {body['token']}")
        assert me.status_code == 200 and me.json()['id'] == user['id']

    def test_duplicate_email_is_409_on_email_field(self, client, make_user):
        make_user('nowy.rodzic@example.com')
        r = client.post('/api/auth/register', REGISTER, format='json')
        assert r.status_code == 409
        assert r.json()['error']['code'] == 'CONFLICT'
        assert r.json()['error']['fieldErrors'] == {'email': 'Ten adres e-mail jest już zajęty'}

    def test_unknown_class_code_is_422(self, client):
        r = client.post('/api/auth/register', {**REGISTER, 'classCode': '9Z-AAAA'}, format='json')
        assert r.status_code == 422
        assert r.json()['error']['code'] == 'INVALID_CLASS_CODE'
        assert 'classCode' in r.json()['error']['fieldErrors']
        assert not User.objects.exists()

    def test_known_class_code_is_accepted_but_expired_is_not(self, client, make_user):
        cls = SchoolClass.objects.create(name='3B', school_name='SP 12', school_year='2026/27', treasurer=make_user())
        ClassInviteCode.objects.create(school_class=cls, code='3B-K7QX')
        ClassInviteCode.objects.create(school_class=cls, code='3B-OLD1', expires_at=timezone.now() - timedelta(days=1))
        assert client.post('/api/auth/register', {**REGISTER, 'classCode': '3b-k7qx'}, format='json').status_code == 201
        r = client.post('/api/auth/register', {**REGISTER, 'email': 'x@example.com', 'classCode': '3B-OLD1'}, format='json')
        assert r.status_code == 422

    def test_validation_errors(self, client):
        r = client.post('/api/auth/register', {**REGISTER, 'password': 'krotkie'}, format='json')
        assert r.status_code == 400
        assert r.json()['error']['code'] == 'VALIDATION_ERROR'
        assert 'co najmniej 8' in r.json()['error']['fieldErrors']['password']

    def test_malformed_json_is_treated_as_empty_body(self, client):
        r = client.post('/api/auth/register', '{not json', content_type='application/json')
        assert r.status_code == 400
        assert r.json()['error']['fieldErrors']['email'] == 'Podaj adres e-mail'


class TestLogin:
    def test_success(self, client, make_user):
        make_user('anna@example.com')
        r = client.post('/api/auth/login', {'email': ' Anna@Example.com ', 'password': PASSWORD}, format='json')
        assert r.status_code == 200
        assert r.json()['user']['email'] == 'anna@example.com'
        assert r.json()['token']

    @pytest.mark.parametrize(('email', 'password'), [('anna@example.com', 'zle-haslo1'), ('nikt@example.com', PASSWORD)])
    def test_wrong_credentials_are_401(self, client, make_user, email, password):
        make_user('anna@example.com')
        r = client.post('/api/auth/login', {'email': email, 'password': password}, format='json')
        assert r.status_code == 401
        assert r.json() == {'error': {'code': 'UNAUTHORIZED', 'message': 'Nieprawidłowy e-mail lub hasło'}}

    def test_blocked_user_is_403(self, client, make_user):
        make_user('anna@example.com', blocked=True)
        r = client.post('/api/auth/login', {'email': 'anna@example.com', 'password': PASSWORD}, format='json')
        assert r.status_code == 403
        assert r.json()['error']['code'] == 'ACCOUNT_BLOCKED'


class TestAuthenticatedRequests:
    def test_missing_token_is_401(self, client):
        r = client.get('/api/auth/me')
        assert r.status_code == 401
        assert r.json()['error']['code'] == 'UNAUTHORIZED'

    def test_invalid_token_is_401(self, client):
        r = client.get('/api/auth/me', HTTP_AUTHORIZATION='Bearer nonsense')
        assert r.status_code == 401

    def test_user_blocked_after_login_is_403_on_every_request(self, make_user, auth_client):
        user = make_user()
        api = auth_client(user)
        assert api.get('/api/auth/me').status_code == 200
        User.objects.filter(id=user.id).update(is_blocked=True)
        r = api.get('/api/auth/me')
        assert r.status_code == 403
        assert r.json()['error']['code'] == 'ACCOUNT_BLOCKED'

    def test_me_lists_treasurer_classes(self, make_user, auth_client):
        user = make_user()
        cls = SchoolClass.objects.create(name='3B', school_name='SP 12', school_year='2026/27', treasurer=user)
        assert auth_client(user).get('/api/auth/me').json()['treasurerOfClassIds'] == [str(cls.id)]


class TestProfile:
    def test_update_profile(self, make_user, auth_client):
        user = make_user()
        r = auth_client(user).patch(
            '/api/me',
            {'firstName': 'Anna', 'lastName': 'Nowak', 'email': 'ANNA.N@example.com', 'phone': '+48 600 100 200'},
            format='json',
        )
        assert r.status_code == 200
        assert r.json()['lastName'] == 'Nowak'
        assert r.json()['email'] == 'anna.n@example.com'
        assert r.json()['phone'] == '+48600100200'

    def test_update_profile_email_taken(self, make_user, auth_client):
        make_user('zajety@example.com')
        user = make_user('anna@example.com')
        r = auth_client(user).patch(
            '/api/me', {'firstName': 'Anna', 'lastName': 'Nowak', 'email': 'zajety@example.com'}, format='json'
        )
        assert r.status_code == 409
        assert r.json()['error']['fieldErrors'] == {'email': 'Ten adres e-mail jest już zajęty'}

    def test_set_and_change_bank_account(self, make_user, auth_client):
        user = make_user()
        api = auth_client(user)
        r = api.put('/api/me/bank-account', {'iban': 'PL61 1090 1014 0000 0712 1981 2874'}, format='json')
        assert r.status_code == 200
        assert r.json()['externalIban'] == 'PL61109010140000071219812874'
        r = api.put('/api/me/bank-account', {'iban': 'PL05109010140000712198004821'}, format='json')
        assert r.json()['externalIban'] == 'PL05109010140000712198004821'
        assert user.external_bank_accounts.count() == 1

    def test_invalid_iban(self, make_user, auth_client):
        r = auth_client(make_user()).put('/api/me/bank-account', {'iban': 'PL00 1234'}, format='json')
        assert r.status_code == 400
        assert r.json()['error']['fieldErrors']['iban'] == 'Nieprawidłowy numer rachunku (IBAN)'
