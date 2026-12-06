"""Django settings for the SchoolMoney API.

Configuration comes from environment variables (see .env.example). For local development
server/.env is loaded automatically; in Docker and CI the variables are set by the environment.
"""
import os
from pathlib import Path
from urllib.parse import unquote, urlparse

BASE_DIR = Path(__file__).resolve().parent.parent


def _load_dotenv(path: Path) -> None:
    """Minimal .env loader: KEY=VALUE lines, existing environment variables win."""
    if not path.exists():
        return
    for line in path.read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key, value = line.split('=', 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv(BASE_DIR / '.env')


def _env_bool(name: str, default: bool = False) -> bool:
    return os.environ.get(name, str(default)).strip().lower() in {'1', 'true', 'yes', 'on'}


DEBUG = _env_bool('DJANGO_DEBUG', False)

JWT_SECRET = os.environ.get('JWT_SECRET', '')
if not JWT_SECRET:
    if not DEBUG:
        # Fail loudly in production instead of signing tokens with a guessable key.
        raise RuntimeError('JWT_SECRET environment variable is required (copy server/.env.example to server/.env)')
    JWT_SECRET = 'dev-only-insecure-secret'
JWT_EXPIRES_DAYS = 7

# Django itself needs a secret (it is not used for auth tokens here).
SECRET_KEY = os.environ.get('DJANGO_SECRET_KEY', JWT_SECRET)

ALLOWED_HOSTS = [h.strip() for h in os.environ.get('DJANGO_ALLOWED_HOSTS', '*').split(',') if h.strip()]

INSTALLED_APPS = [
    'django.contrib.contenttypes',
    'django.contrib.auth',
    'rest_framework',
    'api',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'django.middleware.common.CommonMiddleware',
]

ROOT_URLCONF = 'config.urls'
WSGI_APPLICATION = 'config.wsgi.application'
APPEND_SLASH = False


def _database_from_url(url: str) -> dict:
    """Parses postgresql://user:pass@host:port/name. Query params (e.g. Prisma's ?schema=public) are ignored."""
    parsed = urlparse(url)
    return {
        'ENGINE': 'django.db.backends.postgresql',
        'NAME': unquote(parsed.path.lstrip('/')),
        'USER': unquote(parsed.username or ''),
        'PASSWORD': unquote(parsed.password or ''),
        'HOST': parsed.hostname or 'localhost',
        'PORT': str(parsed.port or 5432),
        'ATOMIC_REQUESTS': False,
        'OPTIONS': {'connect_timeout': 5},
    }


DATABASES = {
    'default': _database_from_url(
        os.environ.get('DATABASE_URL', 'postgresql://schoolmoney:schoolmoney@localhost:5433/schoolmoney')
    )
}

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

LANGUAGE_CODE = 'pl'
TIME_ZONE = 'Europe/Warsaw'
USE_I18N = True
USE_TZ = True

# Uploaded logos and invoices; served at /uploads/ (nginx and Vite proxy this path to the API).
MEDIA_ROOT = Path(os.environ.get('UPLOADS_DIR', BASE_DIR / 'uploads'))
MEDIA_URL = '/uploads/'

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': ['api.auth.JWTAuthentication'],
    'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.IsAuthenticated'],
    'DEFAULT_RENDERER_CLASSES': ['rest_framework.renderers.JSONRenderer'],
    'DEFAULT_PARSER_CLASSES': [
        'rest_framework.parsers.JSONParser',
        'rest_framework.parsers.MultiPartParser',
    ],
    'EXCEPTION_HANDLER': 'api.errors.exception_handler',
    'UNAUTHENTICATED_USER': None,
}

LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'handlers': {'console': {'class': 'logging.StreamHandler'}},
    'root': {'handlers': ['console'], 'level': 'INFO'},
}
