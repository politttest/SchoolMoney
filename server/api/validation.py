"""Tiny validation toolkit that mimics the zod behaviour the frontend relies on.

A *validator* is a callable ``value -> cleaned value`` that raises ``Invalid(message)``.
``parse_body(schema, data)`` validates an object and, on failure, raises
``400 VALIDATION_ERROR "Popraw zaznaczone pola"`` with ``fieldErrors`` holding the FIRST message
per field — the same algorithm as the mock's ``body()`` helper (client/src/mocks/handlers.ts).

String validators run their steps in order and stop at the first failing one, which yields the
same "first message" as a zod chain like ``z.string().trim().min(..).max(..).regex(..)``.
Concrete schemas live in api/schemas.py and mirror shared/src/schemas/*.ts.
"""
import re
from collections.abc import Callable
from datetime import date
from typing import Any

from .errors import validation_error


class Invalid(Exception):
    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class _Missing:
    def __repr__(self) -> str:
        return 'MISSING'


MISSING: Any = _Missing()  # key absent from the request body (zod: undefined)

Validator = Callable[[Any], Any]
Step = Callable[[Any], Any]

# ───────────── string steps ─────────────


def trim(value: str) -> str:
    return value.strip()


def lower(value: str) -> str:
    return value.lower()


def upper(value: str) -> str:
    return value.upper()


def min_len(n: int, message: str) -> Step:
    def step(value: str) -> str:
        if len(value) < n:
            raise Invalid(message)
        return value

    return step


def max_len(n: int, message: str) -> Step:
    def step(value: str) -> str:
        if len(value) > n:
            raise Invalid(message)
        return value

    return step


def matches(pattern: str | re.Pattern, message: str) -> Step:
    compiled = re.compile(pattern) if isinstance(pattern, str) else pattern

    def step(value: str) -> str:
        if not compiled.search(value):
            raise Invalid(message)
        return value

    return step


def check(predicate: Callable[[Any], bool], message: str) -> Step:
    """zod .refine(): keeps the value, fails when the predicate is false."""

    def step(value: Any) -> Any:
        if not predicate(value):
            raise Invalid(message)
        return value

    return step


def transform(fn: Callable[[Any], Any]) -> Step:
    return fn


# zod 3 e-mail regex (case-insensitive)
_EMAIL_RE = re.compile(
    r"^(?!\.)(?!.*\.\.)([A-Z0-9_'+\-\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\-]*\.)+[A-Z]{2,}$", re.IGNORECASE
)


def email(message: str) -> Step:
    return matches(_EMAIL_RE, message)


# ───────────── validators ─────────────


def string(required_message: str, *steps: Step) -> Validator:
    """Required string. A missing value or a value of another type -> ``required_message``."""

    def validate(value: Any) -> Any:
        if value is MISSING or not isinstance(value, str):
            raise Invalid(required_message)
        for step in steps:
            value = step(value)
        return value

    return validate


def optional(validator: Validator, *after: Step) -> Validator:
    """zod .optional(): missing or null -> None, otherwise ``validator``; ``after`` steps always run."""

    def validate(value: Any) -> Any:
        result = None if value is MISSING or value is None else validator(value)
        for step in after:
            result = step(result)
        return result

    return validate


def integer(required_message: str, *steps: Step) -> Validator:
    """zod z.number().int(): JSON numbers only (no strings, no booleans)."""

    def validate(value: Any) -> Any:
        if value is MISSING or isinstance(value, bool) or not isinstance(value, (int, float)):
            raise Invalid(required_message)
        for step in steps:
            value = step(value)
        return value

    return validate


def is_int(message: str) -> Step:
    def step(value: int | float) -> int:
        if isinstance(value, float):
            if not value.is_integer():
                raise Invalid(message)
            return int(value)
        return value

    return step


def min_value(n: int, message: str) -> Step:
    return check(lambda v: v >= n, message)


def max_value(n: int, message: str) -> Step:
    return check(lambda v: v <= n, message)


def boolean(default: bool | None = None, message: str = 'Nieprawidłowa wartość') -> Validator:
    def validate(value: Any) -> Any:
        if value is MISSING and default is not None:
            return default
        if not isinstance(value, bool):
            raise Invalid(message)
        return value

    return validate


def literal_true(message: str) -> Validator:
    def validate(value: Any) -> bool:
        if value is not True:
            raise Invalid(message)
        return True

    return validate


def parse_iso_date(value: str) -> date | None:
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


# ───────────── object parsing ─────────────

Schema = dict[str, Validator]
Refinement = Callable[[dict[str, Any]], dict[str, str] | None]


def parse(schema: Schema, data: Any, refine: Refinement | None = None) -> dict[str, Any]:
    """Validates ``data`` against ``schema``; returns cleaned values (unknown keys are dropped)."""
    if not isinstance(data, dict):
        raise validation_error('Popraw zaznaczone pola', {'_': 'Nieprawidłowe dane'})
    cleaned: dict[str, Any] = {}
    field_errors: dict[str, str] = {}
    for key, validator in schema.items():
        try:
            cleaned[key] = validator(data.get(key, MISSING))
        except Invalid as exc:
            field_errors.setdefault(key, exc.message)
    if not field_errors and refine:
        field_errors = refine(cleaned) or {}
    if field_errors:
        raise validation_error('Popraw zaznaczone pola', field_errors)
    return cleaned


def parse_body(request, schema: Schema, refine: Refinement | None = None) -> dict[str, Any]:
    """Like the mock's body(): an unreadable JSON body is treated as {}."""
    try:
        data = request.data
    except Exception:  # noqa: BLE001 - malformed JSON / unsupported media type
        data = {}
    if hasattr(data, 'dict') and not isinstance(data, dict):  # QueryDict from multipart
        data = data.dict()
    return parse(schema, data, refine)
