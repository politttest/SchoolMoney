"""Read-side business logic shared by many endpoints — port of client/src/mocks/selectors.ts.

Computed values (paid per child, amount due, visibility) live here so that children, classes,
fundraisers, dashboard, reports and admin all compute the same numbers (docs/BUSINESS_RULES.md).
Functions work on batches to avoid one query per row.
"""
import secrets
import uuid
from collections import defaultdict
from collections.abc import Iterable
from datetime import timezone as dt_timezone

from django.db.models import Case, Q, Sum, When
from django.utils import timezone

from .dto import external_iban_of, person
from .errors import forbidden, fundraiser_closed, not_found
from .iban import iban_last4
from .models import (
    Account,
    Child,
    ClassEnrollment,
    ClassInviteCode,
    EnrollmentStatus,
    Fundraiser,
    FundraiserChild,
    FundraiserStatus,
    Invoice,
    SchoolClass,
    Transaction,
    TransactionType,
    User,
    UserRole,
)
from .utils import is_uuid, iso_date, iso_timestamp

# ───────────── lookups ─────────────


def get_or_404(queryset, id_value, message: str):
    """Row by id from ``queryset``; malformed or unknown ids -> 404 with ``message``."""
    obj = queryset.filter(id=id_value).first() if is_uuid(id_value) else None
    if obj is None:
        raise not_found(message)
    return obj


# ───────────── visibility ─────────────


def user_class_ids(user: User) -> list[uuid.UUID]:
    """Classes visible to a user: where they are the treasurer or have a child with an ACTIVE enrolment.

    Treasurer classes first, then the others (both by creation time), like the mock.
    """
    treasured = list(SchoolClass.objects.filter(treasurer=user).order_by('created_at').values_list('id', flat=True))
    via_children = (
        ClassEnrollment.objects.filter(child__parent=user, status=EnrollmentStatus.ACTIVE)
        .order_by('school_class__created_at')
        .values_list('school_class_id', flat=True)
    )
    ids = list(treasured)
    for class_id in via_children:
        if class_id not in ids:
            ids.append(class_id)
    return ids


def require_treasurer(class_id, user: User) -> SchoolClass:
    """The class must exist (404) and the user must be its treasurer (403) — same order as the mock."""
    cls = get_or_404(SchoolClass.objects.all(), class_id, 'Nie znaleziono klasy')
    if cls.treasurer_id != user.id:
        raise forbidden('Tylko Skarbnik klasy może to zrobić')
    return cls


def require_visible_class(class_id, user: User) -> SchoolClass:
    if not is_uuid(class_id) or uuid.UUID(str(class_id)) not in user_class_ids(user):
        raise not_found('Nie znaleziono klasy')
    return SchoolClass.objects.get(id=class_id)


# ───────────── payments per child ─────────────


def paid_map(fundraiser_ids: Iterable) -> dict[tuple[uuid.UUID, uuid.UUID], int]:
    """(fundraiser_id, child_id) -> paid = Σ CONTRIBUTION − Σ CONTRIBUTION_WITHDRAWAL (refunds are not subtracted)."""
    rows = (
        Transaction.objects.filter(
            fundraiser_id__in=list(fundraiser_ids),
            child_id__isnull=False,
            type__in=[TransactionType.CONTRIBUTION, TransactionType.CONTRIBUTION_WITHDRAWAL],
        )
        .values('fundraiser_id', 'child_id', 'type')
        .annotate(total=Sum('amount'))
    )
    result: dict[tuple[uuid.UUID, uuid.UUID], int] = defaultdict(int)
    for row in rows:
        sign = 1 if row['type'] == TransactionType.CONTRIBUTION else -1
        result[(row['fundraiser_id'], row['child_id'])] += sign * int(row['total'])
    return result


def status_for(paid: int, amount: int) -> str:
    if paid >= amount:
        return 'PAID'
    return 'PARTIAL' if paid > 0 else 'UNPAID'


def open_fundraisers():
    """Fundraisers that still collect money: ACTIVE and not blocked by the admin."""
    return Fundraiser.objects.filter(status=FundraiserStatus.ACTIVE, is_blocked=False)


def dues_for_children(child_ids: Iterable) -> dict[uuid.UUID, dict]:
    """child_id -> {fundraisers: [(Fundraiser, paid)], activeFundraisers, amountDue} over all open fundraisers."""
    child_ids = list(child_ids)
    links = (
        FundraiserChild.objects.filter(child_id__in=child_ids, fundraiser__in=open_fundraisers(), is_excluded=False)
        .select_related('fundraiser')
        .order_by('fundraiser__created_at')
    )
    links = list(links)
    paid = paid_map({link.fundraiser_id for link in links})
    result = {cid: {'fundraisers': [], 'activeFundraisers': 0, 'amountDue': 0} for cid in child_ids}
    for link in links:
        f = link.fundraiser
        p = paid[(f.id, link.child_id)]
        entry = result[link.child_id]
        entry['fundraisers'].append((f, p))
        entry['activeFundraisers'] += 1
        entry['amountDue'] += max(0, int(f.amount_per_child) - p)
    return result


# ───────────── children ─────────────


def current_enrollments(child_ids: Iterable) -> dict[uuid.UUID, ClassEnrollment]:
    """child_id -> its current (PENDING or ACTIVE) enrolment, with the class loaded."""
    rows = (
        ClassEnrollment.objects.filter(child_id__in=list(child_ids))
        .exclude(status=EnrollmentStatus.REMOVED)
        .select_related('school_class')
        .order_by('requested_at')
    )
    return {e.child_id: e for e in rows}  # latest wins if there were ever two


def current_enrollment(child: Child) -> ClassEnrollment | None:
    return current_enrollments([child.id]).get(child.id)


def to_child_dtos(children: list[Child], viewer: User) -> list[dict]:
    """ChildDto[]"""
    ids = [c.id for c in children]
    enrollments = current_enrollments(ids)
    dues = dues_for_children(ids)
    result = []
    for child in children:
        e = enrollments.get(child.id)
        cls = e.school_class if e else None
        result.append(
            {
                'id': str(child.id),
                'firstName': child.first_name,
                'lastName': child.last_name,
                'birthDate': child.birth_date.isoformat() if child.birth_date else None,
                'avatarUrl': child.avatar_url,
                'class': (
                    {
                        'id': str(cls.id),
                        'name': cls.name,
                        'schoolName': cls.school_name or '',
                        'isTreasurer': cls.treasurer_id == viewer.id,
                    }
                    if cls
                    else None
                ),
                'enrollmentStatus': e.status if e else None,
                'activeFundraisers': dues[child.id]['activeFundraisers'],
                'amountDue': dues[child.id]['amountDue'],
            }
        )
    return result


def to_child_dto(child: Child, viewer: User) -> dict:
    return to_child_dtos([child], viewer)[0]


# ───────────── classes ─────────────

CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'  # no 0/O/1/I


def active_invite_code(code: str) -> ClassInviteCode | None:
    """Active, not expired invite code (or None)."""
    invite = ClassInviteCode.objects.select_related('school_class').filter(code=code, is_active=True).first()
    if invite and invite.expires_at and invite.expires_at < timezone.now():
        return None
    return invite


def class_invite_code(cls: SchoolClass) -> ClassInviteCode | None:
    return ClassInviteCode.objects.filter(school_class=cls, is_active=True).order_by('-created_at').first()


def generate_class_code(class_name: str) -> str:
    """'<CLASS NAME up to 4 chars>-XXXX', matching CLASS_CODE_RE; unique among all codes."""
    prefix = ''.join(ch for ch in class_name.upper() if ch.isascii() and ch.isalnum())[:4] or 'KL'
    while True:
        code = f"{prefix}-{''.join(secrets.choice(CODE_ALPHABET) for _ in range(4))}"
        if not ClassInviteCode.objects.filter(code=code).exists():
            return code


def to_class_summary(cls: SchoolClass, viewer: User) -> dict:
    """ClassSummary"""
    return {
        'id': str(cls.id),
        'name': cls.name,
        'schoolName': cls.school_name or '',
        'isTreasurer': cls.treasurer_id == viewer.id,
    }


def to_class_detail(cls: SchoolClass, viewer: User) -> dict:
    """ClassDetail — the invite code is shown only to the treasurer."""
    is_treasurer = cls.treasurer_id == viewer.id
    invite = class_invite_code(cls) if is_treasurer else None
    return {
        **to_class_summary(cls, viewer),
        'schoolYear': cls.school_year or '',
        'treasurer': person(cls.treasurer),
        'childrenCount': ClassEnrollment.objects.filter(school_class=cls, status=EnrollmentStatus.ACTIVE).count(),
        'inviteCode': {'code': invite.code, 'expiresAt': iso_date(invite.expires_at)} if invite else None,
    }


# ───────────── sorting ─────────────

_PL_ALPHABET = 'aąbcćdeęfghijklłmnńoópqrsśtuvwxyzźż'
_PL_ORDER = {ch: i for i, ch in enumerate(_PL_ALPHABET)}


def polish_sort_key(text: str) -> tuple:
    """Approximation of localeCompare(..., 'pl'): Polish letter order, case-insensitive."""
    return tuple(_PL_ORDER.get(ch, 100 + ord(ch)) for ch in text.lower())


# ───────────── fundraisers ─────────────

FUNDRAISER_NOT_FOUND = 'Nie znaleziono zbiórki'
TRANSACTION_KINDS = {
    'payments': (TransactionType.CONTRIBUTION, TransactionType.CONTRIBUTION_WITHDRAWAL),
    'withdrawals': (TransactionType.TREASURER_WITHDRAWAL, TransactionType.TREASURER_DEPOSIT),
    'refunds': (TransactionType.REFUND,),
}


def visible_fundraisers(user: User):
    """Fundraisers of the classes the user sees (treasurer or parent of an ACTIVE child), closed ones included."""
    return Fundraiser.objects.filter(school_class_id__in=user_class_ids(user))


def require_visible_fundraiser(fundraiser_id, user: User, *, for_update: bool = False) -> Fundraiser:
    """The fundraiser if the user may see it (admin sees all), else 404 — never leak existence.

    ``for_update`` locks the row (inside ``transaction.atomic()``) so concurrent money operations
    on one fundraiser are serialised (e.g. a payment racing the close).
    """
    qs = Fundraiser.objects.all()
    if user.role != UserRole.ADMIN:
        qs = qs.filter(school_class_id__in=user_class_ids(user))
    if for_update:
        qs = qs.select_for_update()
    return get_or_404(qs, fundraiser_id, FUNDRAISER_NOT_FOUND)


def require_manage(f: Fundraiser, user: User) -> None:
    """Only the author (treasurer who created it) edits, closes and moves the fundraiser's money."""
    if f.author_id != user.id:
        raise forbidden('Tylko autor zbiórki może to zrobić')


def require_open(f: Fundraiser) -> None:
    """Money operations and edits only on ACTIVE fundraisers that are not blocked by the admin."""
    if f.is_blocked:
        raise fundraiser_closed('Zbiórka jest zablokowana przez administratora')
    if f.status != FundraiserStatus.ACTIVE:
        raise fundraiser_closed('Zbiórka jest zamknięta')


def participant_children(fundraiser_ids: Iterable) -> dict[uuid.UUID, list[Child]]:
    """fundraiser_id -> participating children (creation order, like the mock's snapshot)."""
    links = (
        FundraiserChild.objects.filter(fundraiser_id__in=list(fundraiser_ids), is_excluded=False)
        .select_related('child')
        .order_by('child__created_at', 'child__id')
    )
    result: dict[uuid.UUID, list[Child]] = defaultdict(list)
    for link in links:
        result[link.fundraiser_id].append(link.child)
    return result


def _participants(f: Fundraiser, children: list[Child], paid: dict, viewer: User) -> list[dict]:
    """FundraiserParticipant[]"""
    rows = []
    for child in children:
        p = paid.get((f.id, child.id), 0)
        rows.append(
            {
                'childId': str(child.id),
                'firstName': child.first_name,
                'lastName': child.last_name,
                'paid': p,
                'status': status_for(p, int(f.amount_per_child)),
                'isMine': child.parent_id == viewer.id,
            }
        )
    return rows


def _summary(f: Fundraiser, parts: list[dict]) -> dict:
    amount = int(f.amount_per_child)
    return {
        'id': str(f.id),
        'title': f.title,
        'logoUrl': f.logo_url,
        'classId': str(f.school_class_id),
        'className': f.school_class.name,
        'amountPerChild': amount,
        'startDate': iso_date(f.start_date),
        'endDate': iso_date(f.end_date),
        'status': f.status,
        'isBlocked': f.is_blocked,
        'paidCount': sum(1 for p in parts if p['status'] == 'PAID'),
        'partialCount': sum(1 for p in parts if p['status'] == 'PARTIAL'),
        'totalCount': len(parts),
        'myChildren': [
            {
                'childId': p['childId'],
                'firstName': p['firstName'],
                'paid': p['paid'],
                'remaining': max(0, amount - p['paid']),
                'status': p['status'],
            }
            for p in parts
            if p['isMine']
        ],
    }


def to_fundraiser_summaries(fundraisers: list[Fundraiser], viewer: User) -> list[dict]:
    """FundraiserSummary[] — batched: a constant number of queries for any list length."""
    ids = [f.id for f in fundraisers]
    children = participant_children(ids)
    paid = paid_map(ids)
    return [_summary(f, _participants(f, children[f.id], paid, viewer)) for f in fundraisers]


def fundraiser_totals(f: Fundraiser) -> dict[str, int]:
    """totalPaidIn = Σ CONTRIBUTION − Σ CONTRIBUTION_WITHDRAWAL; totalWithdrawn = Σ TREASURER_WITHDRAWAL − Σ TREASURER_DEPOSIT."""
    sums = dict(
        Transaction.objects.filter(fundraiser=f).values('type').annotate(total=Sum('amount')).values_list('type', 'total')
    )

    def s(t: str) -> int:
        return int(sums.get(t) or 0)

    return {
        'paidIn': s(TransactionType.CONTRIBUTION) - s(TransactionType.CONTRIBUTION_WITHDRAWAL),
        'withdrawn': s(TransactionType.TREASURER_WITHDRAWAL) - s(TransactionType.TREASURER_DEPOSIT),
    }


def to_invoice_dto(invoice: Invoice) -> dict:
    """InvoiceDto"""
    return {
        'id': str(invoice.id),
        'title': invoice.title,
        'amount': int(invoice.amount or 0),
        'issueDate': iso_date(invoice.issue_date),
        'fileUrl': invoice.file_url,
        'createdAt': iso_timestamp(invoice.created_at),
    }


def to_fundraiser_detail(f: Fundraiser, viewer: User) -> dict:
    """FundraiserDetail (port of toFundraiserDetail() in selectors.ts)."""
    f = Fundraiser.objects.select_related('school_class', 'author', 'account').get(id=f.id)  # fresh balance & status
    children = participant_children([f.id])[f.id]
    parts = _participants(f, children, paid_map([f.id]), viewer)
    totals = fundraiser_totals(f)
    goal_total = int(f.amount_per_child) * len(parts)
    return {
        **_summary(f, parts),
        'goal': f.goal or '',
        'description': f.description,
        'allowPartialPayments': f.allow_partial_payments,
        'author': person(f.author),
        'canManage': f.author_id == viewer.id,
        'accountNumber': f.account.number,
        'balance': int(f.account.balance),
        'goalTotal': goal_total,
        'totalPaidIn': totals['paidIn'],
        'totalWithdrawn': totals['withdrawn'],
        'missing': max(0, goal_total - totals['paidIn']),
        'participants': parts,
        'invoices': [to_invoice_dto(i) for i in f.invoices.order_by('created_at')],
    }


def to_fundraiser_transaction_rows(f: Fundraiser, kind: str) -> list[dict]:
    """FundraiserTransactionRow[] for one tab of the fundraiser page, newest first."""
    txs = list(
        Transaction.objects.filter(fundraiser=f, type__in=TRANSACTION_KINDS[kind])
        .select_related('child', 'initiated_by', 'to_account__user')
        .order_by('-created_at', '-id')
    )
    paid = paid_map([f.id])
    rows = []
    for t in txs:
        child = t.child
        # A refund is shown under the parent who receives it, everything else under who made it.
        who = t.to_account.user if t.type == TransactionType.REFUND and t.to_account.user else t.initiated_by
        rows.append(
            {
                'id': str(t.id),
                'type': t.type,
                'child': {'id': str(child.id), 'firstName': child.first_name, 'lastName': child.last_name} if child else None,
                'person': person(who),
                'title': t.title,
                'createdAt': iso_timestamp(t.created_at),
                'amount': int(t.amount),
                'childStatus': (
                    status_for(paid.get((f.id, child.id), 0), int(f.amount_per_child))
                    if child and t.type == TransactionType.CONTRIBUTION
                    else None
                ),
            }
        )
    return rows


# ───────────── wallet ─────────────


def to_wallet_dto(user: User, wallet: Account, *, refunds_this_month: int = 0) -> dict:
    """WalletDto. Like the mock, top-up/payout responses report refundsThisMonth = 0."""
    return {
        'accountNumber': wallet.number,
        'balance': int(wallet.balance),
        'externalIban': external_iban_of(user),
        'refundsThisMonth': refunds_this_month,
    }


def refunds_this_month(wallet: Account) -> int:
    """Σ REFUND received by the wallet in the current (UTC) month."""
    now = timezone.now().astimezone(dt_timezone.utc)
    total = Transaction.objects.filter(
        type=TransactionType.REFUND, to_account=wallet, created_at__year=now.year, created_at__month=now.month
    ).aggregate(total=Sum('amount'))['total']
    return int(total or 0)


def _wallet_row(t: Transaction, wallet: Account, bank_last4: str | None) -> dict:
    """Port of walletRow() in selectors.ts: labels per transaction type, amount signed for the wallet owner."""
    f = t.fundraiser
    child = f'Za: {t.child.first_name}' if t.child else None
    title_of = f.title if f else ''
    labels = {
        TransactionType.TOP_UP: ('Doładowanie Portfela', f'Z rachunku{f" •••• {bank_last4}" if bank_last4 else ""}'),
        TransactionType.CONTRIBUTION: (f'Wpłata: {title_of}', child),
        TransactionType.CONTRIBUTION_WITHDRAWAL: (f'Wycofanie wpłaty: {title_of}', child),
        TransactionType.TREASURER_WITHDRAWAL: (f'Wypłata ze zbiórki: {title_of}', t.title),
        TransactionType.TREASURER_DEPOSIT: (f'Zwrot na zbiórkę: {title_of}', t.title),
        TransactionType.REFUND: (
            f'Zwrot: {title_of.lower()}',
            f'Zamknięcie zbiórki, klasa {f.school_class.name}' if f else None,
        ),
        TransactionType.EXTERNAL_PAYOUT: (
            'Przelew zewnętrzny',
            f'Na rachunek •••• {iban_last4(t.external_iban)}' if t.external_iban else None,
        ),
    }
    title, subtitle = labels[t.type]
    amount = int(t.amount)
    return {
        'id': str(t.id),
        'type': t.type,
        'title': title,
        'subtitle': subtitle,
        'createdAt': iso_timestamp(t.created_at),
        'amount': amount if t.to_account_id == wallet.id else -amount,
    }


def wallet_rows(user: User, wallet: Account) -> list[dict]:
    """WalletTransactionRow[] newest first. On equal timestamps the auto TOP_UP comes before its payment,
    like the mock's stable sort over insertion order."""
    iban = external_iban_of(user)
    txs = (
        Transaction.objects.filter(Q(from_account=wallet) | Q(to_account=wallet))
        .select_related('fundraiser__school_class', 'child')
        .order_by('-created_at', Case(When(type=TransactionType.TOP_UP, then=0), default=1))
    )
    last4 = iban_last4(iban) if iban else None
    return [_wallet_row(t, wallet, last4) for t in txs]
