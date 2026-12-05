import type { ChildPaymentStatus } from '@schoolmoney/shared';
import { cn } from '../../lib/cn';

/** Small progress grid on fundraiser cards (dashboard): 1 square = 1 child. */
export function MiniTiles({ paid, partial, total, className }: { paid: number; partial: number; total: number; className?: string }) {
  return (
    <div className={cn('flex w-[189px] flex-wrap gap-[3px]', className)} aria-label={`Opłacone ${paid} z ${total}`} role="img">
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={cn(
            'size-[13px] rounded-[2.5px]',
            i < paid ? 'bg-accent' : i < paid + partial ? 'bg-tile-partial' : 'border border-line',
          )}
        />
      ))}
    </div>
  );
}

/**
 * Big tile with child's initials. PAID = full yellow, PARTIAL = filled from the bottom
 * proportionally to the paid amount, UNPAID = dashed outline.
 */
export function ChildTile({ label, status, fill, selected, onClick, size = 'lg', title }: {
  label: string;
  status: ChildPaymentStatus;
  fill?: number; // 0..1, used for PARTIAL
  selected?: boolean;
  onClick?: () => void;
  size?: 'lg' | 'md';
  title?: string;
}) {
  const fillPct = status === 'PAID' ? 100 : status === 'PARTIAL' ? Math.round(Math.min(Math.max(fill ?? 0.5, 0.1), 0.9) * 100) : 0;
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      title={title}
      aria-pressed={onClick ? selected : undefined}
      className={cn(
        'relative flex aspect-square items-center justify-center overflow-hidden rounded-[8px] font-mono font-medium text-on-accent',
        size === 'lg' ? 'text-sm' : 'text-[13px]',
        status === 'UNPAID' && 'border-[1.5px] border-dashed border-line text-muted',
        status === 'PARTIAL' && 'bg-tile-partial',
        status === 'PAID' && 'bg-accent',
        selected && 'ring-2 ring-line-strong ring-offset-2 ring-offset-card',
        onClick && 'transition hover:brightness-95',
      )}
    >
      {status === 'PARTIAL' && <span className="absolute inset-x-0 bottom-0 bg-accent" style={{ height: `${fillPct}%` }} aria-hidden />}
      <span className="relative">{label}</span>
    </Comp>
  );
}

export function TileLegend() {
  return (
    <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
      <span className="flex items-center gap-1.5">
        <span className="size-3 rounded-[3px] bg-accent" /> Opłacone
      </span>
      <span className="flex items-center gap-1.5">
        <span className="size-3 rounded-[3px] bg-tile-partial" /> Częściowo
      </span>
      <span className="flex items-center gap-1.5">
        <span className="size-3 rounded-[3px] border border-line" /> Brak
      </span>
    </div>
  );
}
