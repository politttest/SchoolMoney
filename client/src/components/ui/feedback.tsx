import type { ReactNode } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { cn } from '../../lib/cn';
import { Button } from './Button';

export type BadgeTone = 'yellow' | 'success' | 'danger';

const tones: Record<BadgeTone, string> = {
  yellow: 'bg-accent-soft text-fg-accent',
  success: 'bg-success-soft text-success',
  danger: 'bg-danger-soft text-danger',
};

export function Badge({ tone = 'yellow', children, className }: { tone?: BadgeTone; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-[6px] px-[9px] py-[3px] text-xs font-semibold whitespace-nowrap', tones[tone], className)}>
      {children}
    </span>
  );
}

export function Avatar({
  text,
  src,
  size = 36,
  square,
  className,
}: {
  text: string;
  /** photo URL; initials are shown when missing */
  src?: string | null;
  size?: number;
  square?: boolean;
  className?: string;
}) {
  if (src)
    return (
      <img
        src={src}
        alt=""
        aria-hidden
        style={{ width: size, height: size }}
        className={cn('shrink-0 object-cover', square ? 'rounded-[8px]' : 'rounded-full', className)}
      />
    );
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: size > 50 ? size * 0.36 : 13 }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center font-semibold',
        square ? 'rounded-[8px] bg-accent font-mono text-on-accent' : 'rounded-full bg-accent-soft text-fg-accent',
        className,
      )}
    >
      {text}
    </span>
  );
}

export function Spinner({ label = 'Ładowanie…' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
      <Loader2 className="size-5 animate-spin text-accent" aria-hidden />
      {label}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-[14px] border border-line bg-card px-6 py-12 text-center">
      <AlertTriangle className="size-6 text-danger" aria-hidden />
      <p className="text-sm text-muted">{message ?? 'Nie udało się załadować danych.'}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Spróbuj ponownie
        </Button>
      )}
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[14px] border border-dashed border-line px-6 py-10 text-center">
      <p className="font-semibold">{title}</p>
      {description && <p className="max-w-md text-sm text-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
