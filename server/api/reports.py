"""Reports — docs/API.md "Reports" (mock: reportFor() handlers.ts 168, endpoints 804–850).

``report_for()`` turns a set of fundraiser transactions into a ReportDto (rows + summary). It is
shared by the fundraiser / child / class reports and, later, the admin system report.

Summary (docs/API.md): paidIn = Σ CONTRIBUTION − Σ CONTRIBUTION_WITHDRAWAL;
withdrawn = Σ TREASURER_WITHDRAWAL + Σ REFUND − Σ TREASURER_DEPOSIT (everything that left the
fundraiser accounts); balance = paidIn − withdrawn; missing is computed by the caller.
Dates are compared as UTC calendar days, like the mock (createdAt.slice(0, 10)).
"""
from datetime import date, datetime, time, timedelta, timezone as dt_timezone

from django.db.models import QuerySet
from django.utils import timezone

from .errors import not_found
from .models import Child, EnrollmentStatus, Fundraiser, FundraiserStatus, SchoolClass, Transaction, TransactionType, User
from .services import (
    current_enrollment,
    dues_for_children,
    get_or_404,
    paid_map,
    participant_children,
    require_visible_class,
    require_visible_fundraiser,
)
from .utils import iso_timestamp

# Money that moves only between a wallet and the outside world is not part of any report.
NOT_REPORTED = [TransactionType.TOP_UP, TransactionType.EXTERNAL_PAYOUT]
CHILD_TYPES = [TransactionType.CONTRIBUTION, TransactionType.CONTRIBUTION_WITHDRAWAL, TransactionType.REFUND]

MONTHS_GENITIVE = [
    'stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca',
    'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia',
]


def polish_long_date(value: datetime) -> str:
    """'23 listopada 2026' — like toLocaleDateString('pl-PL', {day, month: 'long', year}) in Warsaw time."""
    local = timezone.localtime(value)
    return f'{local.day} {MONTHS_GENITIVE[local.month - 1]} {local.year}'


def _utc_day_start(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=dt_timezone.utc)


def _name(first: str, last: str) -> str:
    return f'{first} {last}'


def _row(t: Transaction, title: str, paid: dict) -> tuple[dict, int, int]:
    """One report row and its effect on (paidIn, withdrawn)."""
    child, f = t.child, t.fundraiser
    amount = int(t.amount)
    paid_in = withdrawn = 0
    if t.type == TransactionType.CONTRIBUTION:
        paid_in = amount
        partial = f is not None and paid.get((f.id, t.child_id), 0) < int(f.amount_per_child)
        who = _name(child.first_name, child.last_name) if child else '—'
        operation = f'Wpłata za {who}{" (część)" if partial else ""}'
    elif t.type == TransactionType.CONTRIBUTION_WITHDRAWAL:
        paid_in = -amount
        amount = -amount
        operation = f'Wycofanie wpłaty za {child.first_name if child else "—"}'
    elif t.type == TransactionType.TREASURER_WITHDRAWAL:
        withdrawn = amount
        amount = -amount
        operation = f'Wypłata: {t.title or ""}'
    elif t.type == TransactionType.TREASURER_DEPOSIT:
        withdrawn = -amount
        operation = f'Zwrot na zbiórkę: {t.title or ""}'
    elif t.type == TransactionType.REFUND:
        withdrawn = amount  # refunds also leave the fundraiser account
        amount = -amount
        operation = f'Zwrot dla rodzica{f" ({child.first_name})" if child else ""}'
    else:
        operation = t.title or t.type
    if f is not None and f.title not in title:  # rows of other fundraisers say which one
        operation = f'{f.title}: {operation}'
    row = {
        'id': str(t.id),
        'date': iso_timestamp(t.created_at),
        'operation': operation,
        'person': _name(t.initiated_by.first_name, t.initiated_by.last_name),
        'amount': amount,
    }
    return row, paid_in, withdrawn


def report_for(title: str, subtitle: str, txs: QuerySet, missing: int,
               date_from: date | None = None, date_to: date | None = None) -> dict:
    """ReportDto for the given transactions, filtered to [date_from, date_to] (UTC days), newest first."""
    if date_from:
        txs = txs.filter(created_at__gte=_utc_day_start(date_from))
    if date_to:
        txs = txs.filter(created_at__lt=_utc_day_start(date_to + timedelta(days=1)))
    txs = list(txs.select_related('child', 'fundraiser', 'initiated_by').order_by('-created_at'))
    paid = paid_map({t.fundraiser_id for t in txs if t.fundraiser_id})
    rows = []
    paid_in = withdrawn = 0
    for t in txs:
        row, p, w = _row(t, title, paid)
        rows.append(row)
        paid_in += p
        withdrawn += w
    now = timezone.now()
    return {
        'title': title,
        'subtitle': f'{subtitle} · wygenerowano {polish_long_date(now)}',
        'generatedAt': iso_timestamp(now),
        'summary': {'paidIn': paid_in, 'withdrawn': withdrawn, 'balance': paid_in - withdrawn, 'missing': missing},
        'rows': rows,
    }


def unpaid_total(fundraisers: list[Fundraiser]) -> int:
    """Σ max(0, amountPerChild × participants − paidIn) — paidIn of the whole fundraiser, like fundraiserTotals()."""
    ids = [f.id for f in fundraisers]
    children = participant_children(ids)
    paid_in: dict = {}
    for (fundraiser_id, _child_id), amount in paid_map(ids).items():
        paid_in[fundraiser_id] = paid_in.get(fundraiser_id, 0) + amount
    return sum(max(0, int(f.amount_per_child) * len(children[f.id]) - paid_in.get(f.id, 0)) for f in fundraisers)


def _fundraiser_transactions(fundraiser_ids) -> QuerySet:
    return Transaction.objects.filter(fundraiser_id__in=fundraiser_ids).exclude(type__in=NOT_REPORTED)


def fundraiser_report(fundraiser_id, user: User, date_from=None, date_to=None) -> dict:
    f = require_visible_fundraiser(fundraiser_id, user)
    cls = SchoolClass.objects.get(id=f.school_class_id)
    return report_for(
        f'Raport zbiórki: {f.title}', f'Klasa {cls.name}',
        _fundraiser_transactions([f.id]), unpaid_total([f]), date_from, date_to,
    )


def child_report(child_id, user: User, date_from=None, date_to=None) -> dict:
    """Visible to the child's parent and to the treasurer of the class the child is ACTIVE in."""
    child = get_or_404(Child.objects.all(), child_id, 'Nie znaleziono dziecka')
    e = current_enrollment(child)
    active_class = e.school_class if e and e.status == EnrollmentStatus.ACTIVE else None
    if child.parent_id != user.id and not (active_class and active_class.treasurer_id == user.id):
        raise not_found('Nie znaleziono dziecka')
    txs = Transaction.objects.filter(child=child, type__in=CHILD_TYPES)
    return report_for(
        f'Raport dziecka: {child.first_name} {child.last_name}',
        f'Klasa {active_class.name}' if active_class else 'Bez klasy',
        txs, dues_for_children([child.id])[child.id]['amountDue'], date_from, date_to,
    )


def class_report(class_id, user: User, date_from=None, date_to=None) -> dict:
    cls: SchoolClass = require_visible_class(class_id, user)
    fundraisers = list(Fundraiser.objects.filter(school_class=cls))
    active = [f for f in fundraisers if f.status == FundraiserStatus.ACTIVE]
    return report_for(
        f'Raport klasy {cls.name}', cls.school_name,
        _fundraiser_transactions([f.id for f in fundraisers]), unpaid_total(active), date_from, date_to,
    )


def system_report() -> dict:
    """Admin report over every class and fundraiser (mock: GET /admin/report, handlers.ts 1033)."""
    active = list(Fundraiser.objects.filter(status=FundraiserStatus.ACTIVE))
    txs = Transaction.objects.filter(fundraiser__isnull=False).exclude(type__in=NOT_REPORTED)
    return report_for('Raport systemowy', 'Wszystkie klasy i zbiórki', txs, unpaid_total(active))
