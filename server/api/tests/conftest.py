import pytest
from rest_framework.test import APIClient

from api.auth import create_token, hash_password
from api.iban import generate_internal_account_number
from api.models import Account, AccountType, ExternalBankAccount, User

PASSWORD = 'tajne123'
TODAY = '2026-11-01'  # fixed "today" for the fundraiser date rule, so tests with fixed dates do not expire


@pytest.fixture(autouse=True)
def fixed_today(monkeypatch):
    """Fundraiser dates cannot be in the past; pin "today" (Polish date) so the fixed test dates stay valid."""
    monkeypatch.setattr('api.utils.warsaw_today', lambda: TODAY)


@pytest.fixture
def client() -> APIClient:
    return APIClient()


@pytest.fixture
def external(db) -> Account:
    return Account.objects.create(type=AccountType.EXTERNAL_WORLD, number='EXTERNAL')


@pytest.fixture
def make_user(db):
    """make_user(email=..., iban=..., blocked=..., role=...) -> User with a wallet account."""

    def factory(email: str = 'anna@example.com', *, iban: str | None = None, blocked: bool = False,
                role: str = 'PARENT', first: str = 'Anna', last: str = 'Kowalska') -> User:
        user = User.objects.create(
            email=email, password_hash=hash_password(PASSWORD), first_name=first, last_name=last,
            role=role, is_blocked=blocked,
        )
        Account.objects.create(type=AccountType.PARENT, number=generate_internal_account_number(), user=user)
        if iban:
            ExternalBankAccount.objects.create(user=user, iban=iban)
        return user

    return factory


@pytest.fixture
def auth_client():
    """auth_client(user) -> APIClient sending that user's JWT."""

    def factory(user: User) -> APIClient:
        api = APIClient()
        api.credentials(HTTP_AUTHORIZATION=f'Bearer {create_token(user)}')
        return api

    return factory
