"""Dashboard and "Zapłać wszystko" — docs/API.md "Dashboard & payments" (mock: handlers.ts 316–372)."""
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from ..dto import external_iban_of
from ..errors import no_bank_account
from ..models import Account, Child, Fundraiser, FundraiserChild, Transaction, TransactionType, User
from ..payments import pay_for_child
from ..services import open_fundraisers, paid_map, visible_fundraisers, wallet_rows
from ..utils import iso_date


def own_dues(user: User, fundraisers: list[Fundraiser]) -> list[tuple[Fundraiser, Child, int]]:
    """(fundraiser, own participating child, remaining > 0) in fundraiser then participant order, like the mock."""
    links = (
        FundraiserChild.objects.filter(fundraiser__in=fundraisers, child__parent=user, is_excluded=False)
        .select_related('child')
        .order_by('child__created_at', 'child__id')
    )
    by_fundraiser: dict = {}
    for link in links:
        by_fundraiser.setdefault(link.fundraiser_id, []).append(link.child)
    paid = paid_map([f.id for f in fundraisers])
    dues = []
    for f in fundraisers:
        for child in by_fundraiser.get(f.id, []):
            remaining = int(f.amount_per_child) - paid.get((f.id, child.id), 0)
            if remaining > 0:
                dues.append((f, child, remaining))
    return dues


def _open_visible(user: User):
    return visible_fundraisers(user).filter(id__in=open_fundraisers().values('id')).order_by('created_at', 'id')


@api_view(['GET'])
def dashboard(request):
    user: User = request.user
    wallet = Account.objects.get(user=user)
    due_by_fundraiser: dict = {}
    for f, _child, remaining in own_dues(user, list(_open_visible(user).select_related('account'))):
        due_by_fundraiser.setdefault(f.id, [f, 0])[1] += remaining

    year = timezone.now().year
    contributions = Transaction.objects.filter(
        type=TransactionType.CONTRIBUTION, initiated_by=user, created_at__year=year
    )
    last_refund = (
        Transaction.objects.filter(type=TransactionType.REFUND, to_account=wallet)
        .select_related('fundraiser')
        .order_by('-created_at')
        .first()
    )
    due = list(due_by_fundraiser.values())
    return Response(
        {
            'amountDue': sum(amount for _f, amount in due),
            'dueFundraisers': len(due),
            'nearestDeadline': min((iso_date(f.end_date) for f, _a in due), default=None),
            'paidThisYear': int(contributions.aggregate(total=Sum('amount'))['total'] or 0),
            'paidFundraisersThisYear': contributions.values('fundraiser_id').distinct().count(),
            'childrenCount': Child.objects.filter(parent=user).count(),
            'walletBalance': int(wallet.balance),
            'lastRefundTitle': last_refund.fundraiser.title if last_refund and last_refund.fundraiser else None,
            'recentOperations': [r for r in wallet_rows(user, wallet) if r['type'] != TransactionType.TOP_UP][:5],
        }
    )


@api_view(['POST'])
def pay_all(request):
    """Pays the full remaining amount for every own child in every open fundraiser — all or nothing."""
    user: User = request.user
    result = {'paidAmount': 0, 'fromWallet': 0, 'fromBank': 0, 'walletBalance': 0}
    with transaction.atomic():
        # Lock the fundraisers (stable id order, no deadlocks) so the remaining amounts can't change under us.
        locked = {f.id: f for f in _open_visible(user).select_related('account').select_for_update(of=('self',)).order_by('id')}
        fundraisers = sorted(locked.values(), key=lambda f: (f.created_at, f.id))
        dues = own_dues(user, fundraisers)
        wallet = Account.objects.select_for_update().get(user=user)
        total = sum(remaining for _f, _c, remaining in dues)
        # Check funds for the whole batch BEFORE moving any money.
        if total > wallet.balance and not external_iban_of(user):
            raise no_bank_account()
        for f, child, remaining in dues:
            r = pay_for_child(user, f, child, remaining)
            result['paidAmount'] += r['paidAmount']
            result['fromWallet'] += r['fromWallet']
            result['fromBank'] += r['fromBank']
        wallet.refresh_from_db(fields=['balance'])
        result['walletBalance'] = int(wallet.balance)
    return Response(result)
