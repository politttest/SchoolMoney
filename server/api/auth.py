"""Authentication: bcrypt password hashes + JWT bearer tokens (HS256, payload {sub, iat, exp}, 7 days)."""
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from django.conf import settings
from rest_framework.authentication import BaseAuthentication

from .errors import account_blocked, unauthorized
from .models import User
from .utils import is_uuid

BCRYPT_ROUNDS = 10


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt(rounds=BCRYPT_ROUNDS)).decode('ascii')


def check_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode('utf-8'), password_hash.encode('ascii'))
    except ValueError:  # malformed hash in the database
        return False


def create_token(user: User) -> str:
    now = datetime.now(timezone.utc)
    payload = {'sub': str(user.id), 'iat': now, 'exp': now + timedelta(days=settings.JWT_EXPIRES_DAYS)}
    return jwt.encode(payload, settings.JWT_SECRET, algorithm='HS256')


class JWTAuthentication(BaseAuthentication):
    """Reads ``Authorization: Bearer <JWT>``; loads the user on every request and rejects blocked users."""

    def authenticate(self, request):
        header = request.META.get('HTTP_AUTHORIZATION', '')
        if not header:
            return None  # IsAuthenticated then answers 401 UNAUTHORIZED
        scheme, _, token = header.partition(' ')
        if scheme.lower() != 'bearer' or not token:
            raise unauthorized()
        try:
            payload = jwt.decode(token.strip(), settings.JWT_SECRET, algorithms=['HS256'])
        except jwt.PyJWTError:
            raise unauthorized()
        user = User.objects.filter(id=payload.get('sub')).first() if is_uuid(payload.get('sub')) else None
        if user is None:
            raise unauthorized()
        if user.is_blocked:
            raise account_blocked()
        return user, token

    def authenticate_header(self, request) -> str:
        # Makes DRF answer 401 (not 403) when credentials are missing.
        return 'Bearer'
