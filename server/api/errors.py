"""API error format: every non-2xx response is

    { "error": { "code": ApiErrorCode, "message": str, "fieldErrors"?: {field: message} } }

Codes and statuses follow docs/API.md and shared/src/api-types.ts (ApiErrorCode).
"""
import logging

from django.db import IntegrityError
from django.http import Http404
from rest_framework import exceptions as drf
from rest_framework.response import Response

logger = logging.getLogger('api')


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, field_errors: dict[str, str] | None = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.field_errors = field_errors


def error_body(code: str, message: str, field_errors: dict[str, str] | None = None) -> dict:
    error: dict = {'code': code, 'message': message}
    if field_errors:
        error['fieldErrors'] = field_errors
    return {'error': error}


def error_response(status: int, code: str, message: str, field_errors: dict[str, str] | None = None) -> Response:
    return Response(error_body(code, message, field_errors), status=status)


# ── shortcuts (messages identical to the mock where the frontend relies on them) ──


def validation_error(message: str, field_errors: dict[str, str] | None = None) -> ApiError:
    return ApiError(400, 'VALIDATION_ERROR', message, field_errors)


def unauthorized(message: str = 'Zaloguj się ponownie') -> ApiError:
    return ApiError(401, 'UNAUTHORIZED', message)


def account_blocked() -> ApiError:
    return ApiError(403, 'ACCOUNT_BLOCKED', 'Twoje konto zostało zablokowane przez administratora')


def forbidden(message: str = 'Brak uprawnień') -> ApiError:
    return ApiError(403, 'FORBIDDEN', message)


def not_found(message: str = 'Nie znaleziono') -> ApiError:
    return ApiError(404, 'NOT_FOUND', message)


def conflict(message: str, field_errors: dict[str, str] | None = None) -> ApiError:
    return ApiError(409, 'CONFLICT', message, field_errors)


def insufficient_funds(message: str = 'Niewystarczające środki na koncie', field_errors: dict[str, str] | None = None) -> ApiError:
    return ApiError(422, 'INSUFFICIENT_FUNDS', message, field_errors)


def fundraiser_closed(message: str = 'Zbiórka jest zamknięta') -> ApiError:
    return ApiError(422, 'FUNDRAISER_CLOSED', message)


def no_bank_account(message: str = 'Brakuje środków w Portfelu. Dodaj rachunek bankowy w „Moje konto”.') -> ApiError:
    return ApiError(422, 'NO_BANK_ACCOUNT', message)


INTERNAL_ERROR_MESSAGE = 'Wystąpił błąd serwera. Spróbuj ponownie.'


def exception_handler(exc, context):
    """DRF exception handler: maps every exception raised in a view to the API error format."""
    if isinstance(exc, ApiError):
        return error_response(exc.status, exc.code, exc.message, exc.field_errors)
    if isinstance(exc, (drf.NotAuthenticated, drf.AuthenticationFailed)):
        return error_response(401, 'UNAUTHORIZED', 'Zaloguj się ponownie')
    if isinstance(exc, drf.PermissionDenied):
        return error_response(403, 'FORBIDDEN', 'Brak uprawnień')
    if isinstance(exc, (Http404, drf.NotFound)):
        return error_response(404, 'NOT_FOUND', 'Nie znaleziono')
    if isinstance(exc, drf.MethodNotAllowed):
        return error_response(405, 'NOT_FOUND', 'Nieobsługiwana metoda HTTP')
    if isinstance(exc, drf.UnsupportedMediaType):
        return error_response(400, 'VALIDATION_ERROR', 'Nieobsługiwany format danych')
    if isinstance(exc, drf.ParseError):
        return error_response(400, 'VALIDATION_ERROR', 'Nieprawidłowe dane żądania')
    if isinstance(exc, IntegrityError):
        text = str(exc)
        if 'accounts_balance_non_negative' in text:
            return error_response(422, 'INSUFFICIENT_FUNDS', 'Niewystarczające środki na koncie')
        if 'unique' in text.lower() or 'duplicate' in text.lower():
            return error_response(409, 'CONFLICT', 'Taki rekord już istnieje')
    if isinstance(exc, drf.APIException):
        return error_response(exc.status_code, 'VALIDATION_ERROR', str(exc.detail))
    logger.exception('Unhandled error in %s', context.get('view').__class__.__name__ if context else '?')
    return error_response(500, 'INTERNAL_ERROR', INTERNAL_ERROR_MESSAGE)
