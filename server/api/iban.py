"""IBAN helpers — Python port of shared/src/iban.ts.

- External accounts (user's real bank) are validated as real IBANs (PL = 28 characters).
- Internal SchoolMoney accounts use the fictional prefix "SM" + 2 check digits + "1020" + 16 digits.
"""
import re
import secrets

_IBAN_RE = re.compile(r'^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$')


def normalize_iban(value: str) -> str:
    return re.sub(r'[\s -]', '', value).upper()


def iban_last4(value: str) -> str:
    return normalize_iban(value)[-4:]


def _to_numeric(iban: str) -> str:
    rearranged = iban[4:] + iban[:4]
    return ''.join(str(ord(ch) - 55) if 'A' <= ch <= 'Z' else ch for ch in rearranged)


def _mod97(numeric: str) -> int:
    return int(numeric) % 97


def is_valid_iban(value: str) -> bool:
    """ISO 13616 check (mod 97 == 1). Polish IBANs must have exactly 28 characters."""
    iban = normalize_iban(value)
    if not _IBAN_RE.match(iban):
        return False
    if iban.startswith('PL') and len(iban) != 28:
        return False
    return _mod97(_to_numeric(iban)) == 1


def generate_internal_account_number() -> str:
    """Valid internal account number "SM" + check digits + "1020" + 16 random digits (24 characters)."""
    bban = '1020' + ''.join(str(secrets.randbelow(10)) for _ in range(16))
    check = 98 - _mod97(_to_numeric(f'SM00{bban}'))
    return f'SM{check:02d}{bban}'
