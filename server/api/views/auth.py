"""Auth & profile — docs/API.md "Auth & profile" (mock: handlers.ts, section "auth")."""
from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .. import schemas
from ..auth import check_password, create_token, hash_password
from ..dto import to_current_user
from ..errors import ApiError, account_blocked, conflict, unauthorized
from ..iban import generate_internal_account_number
from ..models import Account, AccountType, ClassInviteCode, ExternalBankAccount, User
from ..validation import parse_body

EMAIL_TAKEN = 'Ten adres e-mail jest już zajęty'


def create_wallet(user: User) -> Account:
    """Every parent has exactly one wallet account; numbers are re-generated on the (unlikely) collision."""
    while True:
        number = generate_internal_account_number()
        if not Account.objects.filter(number=number).exists():
            return Account.objects.create(type=AccountType.PARENT, number=number, user=user)


def active_invite_code(code: str) -> ClassInviteCode | None:
    """Active, not expired invite code (or None)."""
    invite = ClassInviteCode.objects.select_related('school_class').filter(code=code, is_active=True).first()
    if invite and invite.expires_at and invite.expires_at < timezone.now():
        return None
    return invite


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def login(request):
    data = parse_body(request, schemas.login_schema)
    user = User.objects.filter(email=data['email']).first()
    if user is None or not check_password(data['password'], user.password_hash):
        raise unauthorized('Nieprawidłowy e-mail lub hasło')
    if user.is_blocked:
        raise account_blocked()
    return Response({'token': create_token(user), 'user': to_current_user(user)})


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def register(request):
    data = parse_body(request, schemas.register_schema)
    if User.objects.filter(email=data['email']).exists():
        raise conflict('Konto z tym adresem e-mail już istnieje', {'email': EMAIL_TAKEN})
    if data['classCode'] and active_invite_code(data['classCode']) is None:
        message = 'Nie znaleziono klasy o tym kodzie'
        raise ApiError(422, 'INVALID_CLASS_CODE', message, {'classCode': message})
    # The class code is NOT used to enrol anyone: the user adds a child next, on /account.
    with transaction.atomic():
        user = User.objects.create(
            email=data['email'],
            password_hash=hash_password(data['password']),
            first_name=data['firstName'],
            last_name=data['lastName'],
        )
        create_wallet(user)
    return Response({'token': create_token(user), 'user': to_current_user(user)}, status=201)


@api_view(['GET'])
def me(request):
    return Response(to_current_user(request.user))


@api_view(['PATCH'])
def update_profile(request):
    user: User = request.user
    data = parse_body(request, schemas.profile_schema)
    if User.objects.filter(email=data['email']).exclude(id=user.id).exists():
        raise conflict(EMAIL_TAKEN, {'email': EMAIL_TAKEN})
    user.first_name = data['firstName']
    user.last_name = data['lastName']
    user.email = data['email']
    user.phone = data['phone']
    user.save(update_fields=['first_name', 'last_name', 'email', 'phone'])
    return Response(to_current_user(user))


@api_view(['PUT'])
def set_bank_account(request):
    """Sets the user's external IBAN: updates their latest external_bank_accounts row or inserts the first one."""
    user: User = request.user
    data = parse_body(request, schemas.bank_account_schema)
    row = ExternalBankAccount.objects.filter(user=user).order_by('-created_at').first()
    if row:
        row.iban = data['iban']
        row.save(update_fields=['iban'])
    else:
        ExternalBankAccount.objects.create(user=user, iban=data['iban'])
    return Response(to_current_user(user))
