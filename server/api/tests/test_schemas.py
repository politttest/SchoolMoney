"""Port of the server-relevant cases of shared/src/schemas.test.ts (the zod schemas are the source of truth)."""
import pytest

from api import schemas
from api.errors import ApiError
from api.iban import generate_internal_account_number, is_valid_iban
from api.money import format_pln
from api.validation import parse


def errors_of(schema, data, refine=None) -> dict[str, str]:
    with pytest.raises(ApiError) as exc:
        parse(schema, data, refine)
    assert exc.value.status == 400
    assert exc.value.code == 'VALIDATION_ERROR'
    assert exc.value.message == 'Popraw zaznaczone pola'
    return exc.value.field_errors


VALID_REGISTER = {
    'firstName': 'Marta',
    'lastName': 'Nowak-Kowalska',
    'email': ' Marta.Nowak@Example.com ',
    'password': 'tajne123',
    'classCode': '',
    'acceptTerms': True,
}


class TestAuthSchemas:
    def test_accepts_valid_registration_and_normalizes(self):
        r = parse(schemas.register_schema, VALID_REGISTER)
        assert r['email'] == 'marta.nowak@example.com'
        assert r['classCode'] is None

    def test_upper_cases_class_code(self):
        assert parse(schemas.register_schema, {**VALID_REGISTER, 'classCode': '3b-k7qx'})['classCode'] == '3B-K7QX'

    @pytest.mark.parametrize(
        ('patch', 'field', 'message'),
        [
            ({'password': 'krotkie'}, 'password', 'co najmniej 8'),
            ({'password': 'bezcyfrowe'}, 'password', 'cyfrę'),
            ({'password': '12345678'}, 'password', 'literę'),
            ({'firstName': 'M4rta'}, 'firstName', 'litery'),
            ({'email': 'marta@'}, 'email', 'Nieprawidłowy adres e-mail'),
            ({'classCode': '3BK7QX'}, 'classCode', 'format'),
            ({'acceptTerms': False}, 'acceptTerms', 'regulamin'),
        ],
    )
    def test_rejects(self, patch, field, message):
        assert message in errors_of(schemas.register_schema, {**VALID_REGISTER, **patch})[field]

    def test_missing_fields_use_required_messages(self):
        errors = errors_of(schemas.register_schema, {})
        assert errors['firstName'] == 'Podaj imię'
        assert errors['email'] == 'Podaj adres e-mail'
        assert errors['password'] == 'Podaj hasło'
        assert 'classCode' not in errors

    def test_login_requires_password(self):
        assert errors_of(schemas.login_schema, {'email': 'a@b.pl', 'password': ''}) == {'password': 'Podaj hasło'}

    def test_non_object_body(self):
        assert errors_of(schemas.login_schema, ['x']) == {'_': 'Nieprawidłowe dane'}


class TestProfileAndBank:
    def test_validates_phone(self):
        base = {'firstName': 'A', 'lastName': 'B', 'email': 'a@b.pl'}
        assert parse(schemas.profile_schema, {**base, 'phone': '+48 500 000 000'})['phone'] == '+48500000000'
        assert parse(schemas.profile_schema, {**base, 'phone': ''})['phone'] is None
        assert 'phone' in errors_of(schemas.profile_schema, {**base, 'phone': '12'})

    def test_validates_iban_checksum(self):
        assert is_valid_iban('PL61 1090 1014 0000 0712 1981 2874')
        assert not is_valid_iban('PL61 1090 1014 0000 0712 1981 2875')
        assert is_valid_iban(generate_internal_account_number())

    def test_bank_account_normalizes_iban(self):
        assert parse(schemas.bank_account_schema, {'iban': 'pl61 1090 1014 0000 0712 1981 2874'})['iban'] == (
            'PL61109010140000071219812874'
        )

    def test_payout_requires_valid_iban(self):
        assert 'iban' in errors_of(schemas.payout_schema, {'iban': 'PL00 1234', 'amount': 1000})


class TestChildrenAndClasses:
    def test_rejects_birth_date_in_the_future(self):
        errors = errors_of(schemas.child_schema, {'firstName': 'Zosia', 'lastName': 'Nowak', 'birthDate': '2999-01-01'})
        assert 'przyszłości' in errors['birthDate']

    def test_rejects_too_old_child(self):
        errors = errors_of(schemas.child_schema, {'firstName': 'Zosia', 'lastName': 'Nowak', 'birthDate': '1990-01-01'})
        assert 'maksymalnie 20 lat' in errors['birthDate']

    def test_rejects_impossible_date(self):
        errors = errors_of(schemas.child_schema, {'firstName': 'Zosia', 'lastName': 'Nowak', 'birthDate': '2020-02-30'})
        assert errors['birthDate'] == 'Nieprawidłowa data'

    def test_normalizes_join_code(self):
        assert parse(schemas.join_class_schema, {'code': ' 3b-k7qx '})['code'] == '3B-K7QX'

    def test_validates_school_year_continuity(self):
        assert parse(schemas.create_class_schema, {'name': '3b', 'schoolName': 'SP 12', 'schoolYear': '2026/27'})['name'] == '3B'
        assert 'schoolYear' in errors_of(
            schemas.create_class_schema, {'name': '3b', 'schoolName': 'SP 12', 'schoolYear': '2026/29'}
        )


class TestFundraiserAndMoney:
    BASE = {
        'title': 'Bal karnawałowy',
        'goal': 'Wynajem sali i dekoracje',
        'description': '',
        'startDate': '2026-12-01',
        'endDate': '2027-01-31',
        'amountPerChild': 3500,
    }

    def test_defaults_partial_payments_to_true(self):
        assert parse(schemas.update_fundraiser_schema, self.BASE, schemas.dates_in_order)['allowPartialPayments'] is True

    def test_rejects_end_date_before_start_date_on_end_date_field(self):
        errors = errors_of(schemas.update_fundraiser_schema, {**self.BASE, 'endDate': '2026-11-01'}, schemas.dates_in_order)
        assert list(errors) == ['endDate']

    @pytest.mark.parametrize(
        ('amount', 'message'),
        [(0, 'większa od zera'), (12.5, 'groszach'), ('35,00', 'Podaj kwotę'), (True, 'Podaj kwotę'), (10_000_001, 'za duża')],
    )
    def test_rejects_invalid_amounts(self, amount, message):
        errors = errors_of(schemas.update_fundraiser_schema, {**self.BASE, 'amountPerChild': amount}, schemas.dates_in_order)
        assert message in errors['amountPerChild']

    def test_format_pln(self):
        assert format_pln(108000) == '1 080,00 zł'
        assert format_pln(2500) == '25,00 zł'
        assert format_pln(-1500) == '−15,00 zł'
