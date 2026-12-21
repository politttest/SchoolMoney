"""Request validation schemas — a 1:1 Python mirror of shared/src/schemas/*.ts.

shared/ (zod) stays the source of truth for the rules and messages. When a rule changes there,
change it here too (the file and constant names below match the TypeScript ones), and keep
api/tests/test_schemas.py in step with shared/src/schemas.test.ts.
"""
import re
from datetime import datetime, timezone

from . import utils
from .iban import is_valid_iban, normalize_iban
from .validation import (
    Invalid,
    boolean,
    check,
    email,
    integer,
    is_int,
    literal_true,
    lower,
    matches,
    max_len,
    max_value,
    min_len,
    min_value,
    optional,
    parse_iso_date,
    string,
    transform,
    trim,
    upper,
)

# ───────────── common.ts ─────────────

LIMITS = {
    'NAME_MAX': 50,
    'EMAIL_MAX': 254,
    'PASSWORD_MIN': 8,
    'PASSWORD_MAX': 72,  # bcrypt limit
    'TITLE_MIN': 3,
    'TITLE_MAX': 100,
    'GOAL_MAX': 200,
    'DESCRIPTION_MAX': 500,
    'MESSAGE_MAX': 1000,
    'REASON_MAX': 300,
    'SCHOOL_NAME_MAX': 100,
    'AMOUNT_MIN': 1,  # 1 grosz
    'AMOUNT_MAX': 100_000_00,  # 100 000,00 zł
    'CHILD_MAX_AGE_YEARS': 20,
    'LOGO_MAX_BYTES': 2 * 1024 * 1024,
    'INVOICE_MAX_BYTES': 5 * 1024 * 1024,
}

_LETTER = r'[^\W\d_]'  # \p{L} — any Unicode letter
NAME_RE = re.compile(rf"^{_LETTER}(?:{_LETTER}|['\- ])*$")
CLASS_CODE_RE = re.compile(r'^[A-Z0-9]{1,4}-[A-Z0-9]{4}$')

id_schema = string('Brak identyfikatora', min_len(1, 'Brak identyfikatora'))


def person_name_schema(label: str):
    return string(
        f'Podaj {label}',
        trim,
        min_len(1, f'Podaj {label}'),
        max_len(LIMITS['NAME_MAX'], f"Maksymalnie {LIMITS['NAME_MAX']} znaków"),
        matches(NAME_RE, 'Dozwolone są tylko litery, spacja, myślnik i apostrof'),
    )


email_schema = string(
    'Podaj adres e-mail',
    trim,
    min_len(1, 'Podaj adres e-mail'),
    max_len(LIMITS['EMAIL_MAX'], 'Adres e-mail jest za długi'),
    email('Nieprawidłowy adres e-mail'),
    lower,
)

iso_date_schema = string(
    'Podaj datę',
    min_len(1, 'Podaj datę'),
    matches(r'^\d{4}-\d{2}-\d{2}$', 'Nieprawidłowa data'),
    check(lambda v: parse_iso_date(v) is not None, 'Nieprawidłowa data'),
)

amount_schema = integer(
    'Podaj kwotę',
    is_int('Kwota musi być w groszach (liczba całkowita)'),
    min_value(LIMITS['AMOUNT_MIN'], 'Kwota musi być większa od zera'),
    max_value(LIMITS['AMOUNT_MAX'], 'Kwota jest za duża (maks. 100 000,00 zł)'),
)

iban_schema = string(
    'Podaj numer rachunku',
    trim,
    min_len(1, 'Podaj numer rachunku'),
    transform(normalize_iban),
    check(is_valid_iban, 'Nieprawidłowy numer rachunku (IBAN)'),
)

class_code_schema = string(
    'Podaj kod klasy',
    trim,
    min_len(1, 'Podaj kod klasy'),
    upper,
    check(lambda v: bool(CLASS_CODE_RE.match(v)), 'Kod ma format np. 3B-K7QX'),
)

# ───────────── auth.ts ─────────────

password_schema = string(
    'Podaj hasło',
    min_len(LIMITS['PASSWORD_MIN'], f"Hasło musi mieć co najmniej {LIMITS['PASSWORD_MIN']} znaków"),
    max_len(LIMITS['PASSWORD_MAX'], f"Hasło może mieć maksymalnie {LIMITS['PASSWORD_MAX']} znaki"),
    check(lambda v: any(ch.isalpha() for ch in v), 'Hasło musi zawierać literę'),
    matches(r'[0-9]', 'Hasło musi zawierać cyfrę'),
)

login_schema = {
    'email': email_schema,
    'password': string('Podaj hasło', min_len(1, 'Podaj hasło')),
}

register_schema = {
    'firstName': person_name_schema('imię'),
    'lastName': person_name_schema('nazwisko'),
    'email': email_schema,
    'password': password_schema,
    # Optional: if given, the server only validates that the class exists (child is added later).
    'classCode': optional(
        string('Kod ma format np. 3B-K7QX', trim),
        transform(lambda v: v.upper() if v else None),
        check(lambda v: v is None or bool(CLASS_CODE_RE.match(v)), 'Kod ma format np. 3B-K7QX'),
    ),
    'acceptTerms': literal_true('Musisz zaakceptować regulamin'),
}

# ───────────── profile.ts ─────────────

phone_schema = optional(
    string('Nieprawidłowy numer telefonu, np. +48 500 000 000', trim),
    transform(lambda v: re.sub(r'\s', '', v) if v else None),
    check(lambda v: v is None or bool(re.match(r'^\+?[0-9]{9,15}$', v)), 'Nieprawidłowy numer telefonu, np. +48 500 000 000'),
)

profile_schema = {
    'firstName': person_name_schema('imię'),
    'lastName': person_name_schema('nazwisko'),
    'email': email_schema,
    'phone': phone_schema,
}

bank_account_schema = {'iban': iban_schema}

# ───────────── children.ts ─────────────


def birth_date_schema(value):
    value = iso_date_schema(value)
    born = parse_iso_date(value)
    today = datetime.now(timezone.utc).date()
    if born > today:
        raise Invalid('Data urodzenia nie może być w przyszłości')
    years = LIMITS['CHILD_MAX_AGE_YEARS']
    try:
        min_date = today.replace(year=today.year - years)
    except ValueError:  # 29 February -> 1 March, like JS setUTCFullYear
        min_date = today.replace(year=today.year - years, month=3, day=1)
    if born <= min_date:
        raise Invalid(f'Dziecko może mieć maksymalnie {years} lat')
    return value


child_schema = {
    'firstName': person_name_schema('imię'),
    'lastName': person_name_schema('nazwisko'),
    'birthDate': birth_date_schema,
    'avatarUrl': optional(string('Nieprawidłowa wartość')),
}

join_class_schema = {'code': class_code_schema}

# ───────────── classes.ts ─────────────


def _school_year_in_order(v: str) -> bool:
    return (int(v[:4]) + 1) % 100 == int(v[5:])


create_class_schema = {
    'name': string(
        'Podaj nazwę klasy',
        trim,
        min_len(1, 'Podaj nazwę klasy'),
        max_len(10, 'Maksymalnie 10 znaków'),
        matches(rf'^(?:{_LETTER}|[0-9 ])+$', 'Dozwolone są litery i cyfry, np. 3B'),
        upper,
    ),
    'schoolName': string(
        'Podaj nazwę szkoły',
        trim,
        min_len(3, 'Podaj nazwę szkoły'),
        max_len(LIMITS['SCHOOL_NAME_MAX'], f"Maksymalnie {LIMITS['SCHOOL_NAME_MAX']} znaków"),
    ),
    'schoolYear': string(
        'Podaj rok szkolny',
        trim,
        matches(r'^\d{4}/\d{2}$', 'Rok szkolny w formacie 2026/27'),
        check(_school_year_in_order, 'Drugi rok musi następować po pierwszym, np. 2026/27'),
    ),
}

# ───────────── fundraisers.ts ─────────────

_fundraiser_fields = {
    'title': string(
        'Podaj nazwę zbiórki',
        trim,
        min_len(LIMITS['TITLE_MIN'], f"Nazwa musi mieć co najmniej {LIMITS['TITLE_MIN']} znaki"),
        max_len(LIMITS['TITLE_MAX'], f"Maksymalnie {LIMITS['TITLE_MAX']} znaków"),
    ),
    'goal': string(
        'Opisz cel zbiórki',
        trim,
        min_len(LIMITS['TITLE_MIN'], 'Opisz cel zbiórki'),
        max_len(LIMITS['GOAL_MAX'], f"Maksymalnie {LIMITS['GOAL_MAX']} znaków"),
    ),
    'description': optional(
        string(
            'Nieprawidłowa wartość',
            trim,
            max_len(LIMITS['DESCRIPTION_MAX'], f"Maksymalnie {LIMITS['DESCRIPTION_MAX']} znaków"),
        )
    ),
    'logoUrl': optional(string('Nieprawidłowa wartość')),
    'startDate': iso_date_schema,
    'endDate': iso_date_schema,
    'amountPerChild': amount_schema,
    # "Wpłaty w częściach" — several parents may pay for one child in parts.
    'allowPartialPayments': boolean(default=True),
}


def dates_in_order(values: dict) -> dict | None:
    if values['endDate'] < values['startDate']:
        return {'endDate': 'Data zakończenia nie może być wcześniejsza niż data rozpoczęcia'}
    return None


START_IN_PAST = 'Data rozpoczęcia nie może być w przeszłości'
END_IN_PAST = 'Data zakończenia nie może być w przeszłości'


def fundraiser_dates_issue(values: dict, original_start_date: str | None = None) -> dict | None:
    """Mirror of fundraiserDatesIssue(): dates cannot be in the past (Polish date). A new fundraiser starts today
    or later; when editing, the end date cannot be in the past and a CHANGED start date cannot be either."""
    today = utils.warsaw_today()
    if values['startDate'] < today and values['startDate'] != original_start_date:
        return {'startDate': START_IN_PAST}
    if values['endDate'] < today:
        return {'endDate': END_IN_PAST}
    return None


def fundraiser_dates(original_start_date: str | None = None):
    """Refinement for create (no original) and edit (stored start date): order first, then not in the past."""

    def refine(values: dict) -> dict | None:
        errors = dict(dates_in_order(values) or {})
        for field, message in (fundraiser_dates_issue(values, original_start_date) or {}).items():
            errors.setdefault(field, message)
        return errors or None

    return refine


create_fundraiser_schema = {'classId': id_schema, **_fundraiser_fields}  # + refine=fundraiser_dates()
update_fundraiser_schema = dict(_fundraiser_fields)  # + refine=fundraiser_dates(<stored start>)

invoice_schema = {
    'title': string(
        'Podaj tytuł dokumentu',
        trim,
        min_len(LIMITS['TITLE_MIN'], 'Podaj tytuł dokumentu, np. FV 118/2026'),
        max_len(LIMITS['TITLE_MAX'], f"Maksymalnie {LIMITS['TITLE_MAX']} znaków"),
    ),
    'amount': amount_schema,
    'issueDate': iso_date_schema,
    # URL returned by POST /api/uploads
    'fileUrl': string('Dołącz plik', min_len(1, 'Dołącz plik')),
}

# ───────────── payments.ts ─────────────

payment_schema = {'childId': id_schema, 'amount': amount_schema}

withdraw_schema = {
    'amount': amount_schema,
    'title': string(
        'Podaj tytuł wypłaty',
        trim,
        min_len(LIMITS['TITLE_MIN'], 'Podaj tytuł wypłaty, np. zaliczka za teatr'),
        max_len(LIMITS['TITLE_MAX'], f"Maksymalnie {LIMITS['TITLE_MAX']} znaków"),
    ),
}

deposit_schema = {'amount': amount_schema}
top_up_schema = {'amount': amount_schema}
payout_schema = {'iban': iban_schema, 'amount': amount_schema}

# ───────────── misc.ts ─────────────

message_schema = {
    'content': string(
        'Napisz wiadomość',
        trim,
        min_len(1, 'Napisz wiadomość'),
        max_len(LIMITS['MESSAGE_MAX'], f"Maksymalnie {LIMITS['MESSAGE_MAX']} znaków"),
    ),
}

start_conversation_schema = {'userId': id_schema}

block_schema = {
    'reason': optional(
        string('Nieprawidłowa wartość', trim, max_len(LIMITS['REASON_MAX'], f"Maksymalnie {LIMITS['REASON_MAX']} znaków"))
    ),
}

REPORT_TYPES = ('fundraiser', 'child', 'class')

report_query_schema = {
    'from': optional(iso_date_schema),
    'to': optional(iso_date_schema),
}


def report_dates_in_order(values: dict) -> dict | None:
    if values['from'] and values['to'] and values['from'] > values['to']:
        return {'to': 'Data „Do” musi być późniejsza niż „Od”'}
    return None
