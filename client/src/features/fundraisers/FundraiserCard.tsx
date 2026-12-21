import type { FundraiserSummary } from '@schoolmoney/shared';
import { Link } from 'react-router-dom';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/feedback';
import { MiniTiles } from '../../components/ui/Tiles';
import { formatDateShort, formatPLN } from '../../lib/format';

type MyChild = FundraiserSummary['myChildren'][number];

export function paymentBadge(child: MyChild | undefined, f: Pick<FundraiserSummary, 'status' | 'isBlocked'>) {
  if (f.isBlocked) return <Badge tone="danger">Zablokowana</Badge>;
  if (f.status === 'CLOSED') return <Badge tone="yellow">Zamknięta</Badge>;
  if (!child) return null;
  if (child.status === 'PAID') return <Badge tone="success">Opłacone</Badge>;
  if (child.status === 'PARTIAL') return <Badge tone="yellow">Częściowo opłacone: {formatPLN(child.paid)}</Badge>;
  return <Badge tone="danger">Nieopłacone</Badge>;
}

/** Dashboard / list card. One card = one fundraiser (+ optionally one of my children). */
export function FundraiserCard({ f, child, onPay }: { f: FundraiserSummary; child?: MyChild; onPay?: (childId: string) => void }) {
  const canPay = child && child.remaining > 0 && f.status === 'ACTIVE' && !f.isBlocked;
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        {f.logoUrl && <img src={f.logoUrl} alt="" className="size-11 shrink-0 rounded-[10px] border border-line object-cover" />}
        <div className="min-w-0 flex-1">
          <Link to={`/fundraisers/${f.id}`} className="text-[17px] font-semibold hover:underline">
            {f.title}
          </Link>
          <p className="text-[13px] text-muted">
            Klasa {f.className}
            {child ? ` · ${child.firstName}` : ''} · do {formatDateShort(f.endDate)}
          </p>
        </div>
        <p className="font-display text-[22px] font-bold whitespace-nowrap">{formatPLN(f.amountPerChild)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <MiniTiles paid={f.paidCount} partial={f.partialCount} total={f.totalCount} />
        <div className="flex min-w-[140px] flex-1 flex-col items-start gap-1">
          <p className="text-[13px] font-medium">
            {f.paidCount} z {f.totalCount} dzieci
          </p>
          {paymentBadge(child, f)}
        </div>
        {canPay ? (
          <Button onClick={() => onPay?.(child.childId)}>
            {child.status === 'PARTIAL' ? 'Dopłać' : 'Opłać'} {formatPLN(child.remaining)}
          </Button>
        ) : (
          <ButtonLink to={`/fundraisers/${f.id}`} variant="outline">
            Szczegóły
          </ButtonLink>
        )}
      </div>
    </Card>
  );
}
