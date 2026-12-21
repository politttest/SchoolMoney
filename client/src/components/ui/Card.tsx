import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn';

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-[14px] border border-line bg-card px-[22px] py-5', className)} {...rest} />;
}

/** Yellow highlighted card (Do zapłaty, Saldo zbiórki, Kod dostępu...). */
export function AccentCard({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-[14px] bg-accent px-[22px] py-5 text-on-accent', className)} {...rest} />;
}

export function StatCard({
  label,
  value,
  hint,
  accent,
  className,
  children,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  accent?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const Comp = accent ? AccentCard : Card;
  return (
    <Comp className={cn('flex flex-col gap-1.5', className)}>
      <p className={cn('text-[13px] font-semibold', accent ? 'text-on-accent' : 'text-muted')}>{label}</p>
      <p className="font-display text-[36px] leading-[42px] font-bold">{value}</p>
      {hint && <p className={cn('text-[13px]', accent ? 'text-on-accent' : 'text-muted')}>{hint}</p>}
      {children}
    </Comp>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h1 className="font-display text-[28px] leading-[34px] font-bold sm:text-[32px] sm:leading-[38px]">{title}</h1>
        {subtitle && <p className="text-[15px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="font-display text-xl font-bold">{children}</h2>
      {action}
    </div>
  );
}

/** Key/value row used in "Cel / Wpłacono / Wypłacono / Brakuje". */
export function KeyValueRow({ label, value, valueClass }: { label: ReactNode; value: ReactNode; valueClass?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line py-[11px] text-sm last:border-b-0">
      <span className="text-muted">{label}</span>
      <span className={cn('font-semibold', valueClass)}>{value}</span>
    </div>
  );
}
