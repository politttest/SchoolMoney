"""SchoolMoney database schema (ported 1:1 from the former Prisma schema).

Money is stored as integer grosze (BigIntegerField), never as floats.
Table and column names are snake_case, the same as in the Prisma version.
"""
import uuid

from django.db import models
from django.db.models import Q
from django.utils import timezone


def _uuid_pk():
    return models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)


# ─────────────────────────── ENUMS ───────────────────────────


class UserRole(models.TextChoices):
    PARENT = 'PARENT'
    ADMIN = 'ADMIN'


class AccountType(models.TextChoices):
    PARENT = 'PARENT'  # parent's wallet ("Portfel")
    FUNDRAISER = 'FUNDRAISER'  # separate account of a fundraiser
    EXTERNAL_WORLD = 'EXTERNAL_WORLD'  # single system account = "outside world"


class EnrollmentStatus(models.TextChoices):
    PENDING = 'PENDING'
    ACTIVE = 'ACTIVE'
    REMOVED = 'REMOVED'


class FundraiserStatus(models.TextChoices):
    ACTIVE = 'ACTIVE'
    CLOSED = 'CLOSED'
    CANCELLED = 'CANCELLED'


class TransactionType(models.TextChoices):
    TOP_UP = 'TOP_UP'  # outside world -> parent wallet
    CONTRIBUTION = 'CONTRIBUTION'  # parent wallet -> fundraiser, for a child
    CONTRIBUTION_WITHDRAWAL = 'CONTRIBUTION_WITHDRAWAL'  # parent withdraws own payment
    TREASURER_WITHDRAWAL = 'TREASURER_WITHDRAWAL'  # fundraiser -> treasurer wallet
    TREASURER_DEPOSIT = 'TREASURER_DEPOSIT'  # treasurer wallet -> fundraiser
    REFUND = 'REFUND'  # automatic refund when a fundraiser is closed
    EXTERNAL_PAYOUT = 'EXTERNAL_PAYOUT'  # wallet -> outside world (money leaves the system)


class ConversationType(models.TextChoices):
    CLASS_GROUP = 'CLASS_GROUP'
    DIRECT = 'DIRECT'
    ADMIN_TREASURER = 'ADMIN_TREASURER'


# ─────────────────────────── USERS AND ACCOUNTS ───────────────────────────


class User(models.Model):
    """Application user. Not Django's auth user: authentication is JWT + bcrypt (see api/auth.py)."""

    id = _uuid_pk()
    email = models.TextField(unique=True)
    password_hash = models.TextField()
    first_name = models.TextField()
    last_name = models.TextField()
    phone = models.CharField(max_length=20, null=True, blank=True)
    avatar_url = models.TextField(null=True, blank=True)
    role = models.CharField(max_length=10, choices=UserRole.choices, default=UserRole.PARENT)
    is_blocked = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'users'

    # Required by Django REST Framework's IsAuthenticated permission.
    is_authenticated = True

    @property
    def is_admin(self) -> bool:
        return self.role == UserRole.ADMIN

    def __str__(self) -> str:
        return f'{self.first_name} {self.last_name} <{self.email}>'


class Account(models.Model):
    id = _uuid_pk()
    type = models.CharField(max_length=20, choices=AccountType.choices)
    number = models.CharField(max_length=28, unique=True)  # internal "SM.." number
    balance = models.BigIntegerField(default=0)  # grosze, cached ledger sum
    user = models.OneToOneField(
        User, null=True, blank=True, on_delete=models.PROTECT, related_name='account', db_column='user_id'
    )
    is_blocked = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'accounts'
        constraints = [
            # Last line of defence for the ledger: only the outside world may go negative.
            models.CheckConstraint(
                condition=Q(balance__gte=0) | Q(type=AccountType.EXTERNAL_WORLD),
                name='accounts_balance_non_negative',
            ),
        ]


class ExternalBankAccount(models.Model):
    id = _uuid_pk()
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='external_bank_accounts', db_column='user_id')
    iban = models.CharField(max_length=34)
    label = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'external_bank_accounts'
        indexes = [models.Index(fields=['user'])]


# ─────────────────────────── CLASSES AND CHILDREN ───────────────────────────


class SchoolClass(models.Model):
    id = _uuid_pk()
    name = models.CharField(max_length=50)  # e.g. 3B
    school_name = models.TextField(null=True, blank=True)
    school_year = models.CharField(max_length=9, null=True, blank=True)  # 2026/27
    treasurer = models.ForeignKey(User, on_delete=models.PROTECT, related_name='treasured_classes', db_column='treasurer_id')
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'classes'
        indexes = [models.Index(fields=['treasurer'])]


class ClassInviteCode(models.Model):
    id = _uuid_pk()
    school_class = models.ForeignKey(SchoolClass, on_delete=models.CASCADE, related_name='invite_codes', db_column='class_id')
    # Format ^[A-Z0-9]{1,4}-[A-Z0-9]{4}$ -> up to 9 characters.
    code = models.CharField(max_length=9, unique=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'class_invite_codes'
        indexes = [models.Index(fields=['school_class'])]


class Child(models.Model):
    id = _uuid_pk()
    parent = models.ForeignKey(User, on_delete=models.PROTECT, related_name='children', db_column='parent_id')
    first_name = models.TextField()
    last_name = models.TextField()
    birth_date = models.DateField(null=True, blank=True)
    avatar_url = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'children'
        indexes = [models.Index(fields=['parent'])]


class ClassEnrollment(models.Model):
    id = _uuid_pk()
    child = models.ForeignKey(Child, on_delete=models.CASCADE, related_name='enrollments', db_column='child_id')
    school_class = models.ForeignKey(SchoolClass, on_delete=models.CASCADE, related_name='enrollments', db_column='class_id')
    invite_code = models.ForeignKey(
        ClassInviteCode,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='enrollments',
        db_column='invite_code_id',
    )
    status = models.CharField(max_length=10, choices=EnrollmentStatus.choices, default=EnrollmentStatus.PENDING)
    requested_at = models.DateTimeField(default=timezone.now)
    approved_at = models.DateTimeField(null=True, blank=True)
    left_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'class_enrollments'
        indexes = [models.Index(fields=['school_class', 'status']), models.Index(fields=['child'])]


# ─────────────────────────── FUNDRAISERS ───────────────────────────


class Fundraiser(models.Model):
    id = _uuid_pk()
    school_class = models.ForeignKey(SchoolClass, on_delete=models.PROTECT, related_name='fundraisers', db_column='class_id')
    author = models.ForeignKey(User, on_delete=models.PROTECT, related_name='authored_fundraisers', db_column='author_id')
    account = models.OneToOneField(Account, on_delete=models.PROTECT, related_name='fundraiser', db_column='account_id')
    title = models.TextField()
    goal = models.TextField(null=True, blank=True)
    description = models.TextField(null=True, blank=True)
    logo_url = models.TextField(null=True, blank=True)
    amount_per_child = models.BigIntegerField()  # grosze
    start_date = models.DateField()
    end_date = models.DateField()
    allow_partial_payments = models.BooleanField(default=True)
    status = models.CharField(max_length=10, choices=FundraiserStatus.choices, default=FundraiserStatus.ACTIVE)
    is_blocked = models.BooleanField(default=False)
    closed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'fundraisers'
        indexes = [models.Index(fields=['school_class', 'status'])]


class FundraiserChild(models.Model):
    """Participants = snapshot of the class's ACTIVE children when the fundraiser was created."""

    id = _uuid_pk()
    fundraiser = models.ForeignKey(Fundraiser, on_delete=models.CASCADE, related_name='participants', db_column='fundraiser_id')
    child = models.ForeignKey(Child, on_delete=models.CASCADE, related_name='fundraiser_children', db_column='child_id')
    is_excluded = models.BooleanField(default=False)

    class Meta:
        db_table = 'fundraiser_children'
        constraints = [models.UniqueConstraint(fields=['fundraiser', 'child'], name='fundraiser_children_unique')]


class Transaction(models.Model):
    """Ledger row. Balances change ONLY by inserting these (see api/ledger.py)."""

    id = _uuid_pk()
    type = models.CharField(max_length=30, choices=TransactionType.choices)
    from_account = models.ForeignKey(
        Account, on_delete=models.PROTECT, related_name='outgoing_transactions', db_column='from_account_id'
    )
    to_account = models.ForeignKey(
        Account, on_delete=models.PROTECT, related_name='incoming_transactions', db_column='to_account_id'
    )
    amount = models.BigIntegerField()  # > 0, grosze
    fundraiser = models.ForeignKey(
        Fundraiser, null=True, blank=True, on_delete=models.PROTECT, related_name='transactions', db_column='fundraiser_id'
    )
    child = models.ForeignKey(
        Child, null=True, blank=True, on_delete=models.PROTECT, related_name='transactions', db_column='child_id'
    )
    initiated_by = models.ForeignKey(
        User, on_delete=models.PROTECT, related_name='initiated_transactions', db_column='initiated_by'
    )
    external_iban = models.CharField(max_length=34, null=True, blank=True)  # for EXTERNAL_PAYOUT
    title = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'transactions'
        indexes = [
            models.Index(fields=['from_account']),
            models.Index(fields=['to_account']),
            models.Index(fields=['fundraiser', 'child']),
            models.Index(fields=['created_at']),
        ]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name='transactions_amount_positive')]


class Invoice(models.Model):
    id = _uuid_pk()
    fundraiser = models.ForeignKey(Fundraiser, on_delete=models.CASCADE, related_name='invoices', db_column='fundraiser_id')
    uploaded_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='uploaded_invoices', db_column='uploaded_by')
    title = models.TextField()
    amount = models.BigIntegerField(null=True, blank=True)  # grosze
    file_url = models.TextField()
    issue_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'invoices'
        indexes = [models.Index(fields=['fundraiser'])]


# ─────────────────────────── CHAT ───────────────────────────


class Conversation(models.Model):
    id = _uuid_pk()
    type = models.CharField(max_length=20, choices=ConversationType.choices)
    school_class = models.ForeignKey(
        SchoolClass, null=True, blank=True, on_delete=models.CASCADE, related_name='conversations', db_column='class_id'
    )
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'conversations'
        indexes = [models.Index(fields=['school_class'])]


class ConversationMember(models.Model):
    id = _uuid_pk()
    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name='members', db_column='conversation_id')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='conversation_memberships', db_column='user_id')
    last_read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'conversation_members'
        constraints = [models.UniqueConstraint(fields=['conversation', 'user'], name='conversation_members_unique')]


class Message(models.Model):
    id = _uuid_pk()
    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name='messages', db_column='conversation_id')
    sender = models.ForeignKey(User, on_delete=models.PROTECT, related_name='sent_messages', db_column='sender_id')
    content = models.TextField()
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'messages'
        indexes = [models.Index(fields=['conversation', 'created_at'])]


# ─────────────────────────── ADMIN ───────────────────────────


class AdminAction(models.Model):
    id = _uuid_pk()
    admin = models.ForeignKey(User, on_delete=models.PROTECT, related_name='admin_actions', db_column='admin_id')
    target_type = models.CharField(max_length=20)  # USER / FUNDRAISER / ACCOUNT
    target_id = models.UUIDField()
    action = models.CharField(max_length=20)  # BLOCK / UNBLOCK
    reason = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'admin_actions'
        indexes = [models.Index(fields=['target_type', 'target_id'])]
