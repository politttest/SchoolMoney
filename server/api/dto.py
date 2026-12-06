"""Database rows -> response DTOs. Shapes match shared/src/api-types.ts exactly (camelCase, money as int grosze)."""
from .models import ExternalBankAccount, SchoolClass, User


def person(user: User) -> dict:
    return {'id': str(user.id), 'firstName': user.first_name, 'lastName': user.last_name}


def external_iban_of(user: User) -> str | None:
    """User's external bank account = their latest row in external_bank_accounts."""
    row = ExternalBankAccount.objects.filter(user=user).order_by('-created_at').first()
    return row.iban if row else None


def to_current_user(user: User) -> dict:
    """CurrentUser"""
    account = getattr(user, 'account', None)
    return {
        'id': str(user.id),
        'email': user.email,
        'firstName': user.first_name,
        'lastName': user.last_name,
        'phone': user.phone,
        'avatarUrl': user.avatar_url,
        'role': user.role,
        'wallet': {
            'accountNumber': account.number if account else '',
            'balance': int(account.balance) if account else 0,
        },
        'externalIban': external_iban_of(user),
        'treasurerOfClassIds': [
            str(class_id) for class_id in SchoolClass.objects.filter(treasurer=user).order_by('created_at').values_list('id', flat=True)
        ],
    }
