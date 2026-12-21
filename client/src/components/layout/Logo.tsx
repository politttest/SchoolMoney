import { Link } from 'react-router-dom';
import { cn } from '../../lib/cn';

export function LogoMark({ className, color = 'var(--accent-yellow)' }: { className?: string; color?: string }) {
  return (
    <svg viewBox="0 0 26 26" className={cn('size-[26px]', className)} aria-hidden>
      <rect width="12" height="12" rx="3" fill={color} />
      <rect x="14" width="12" height="12" rx="3" fill={color} />
      <rect y="14" width="12" height="12" rx="3" fill={color} />
      <rect x="14.75" y="14.75" width="10.5" height="10.5" rx="2.5" fill="none" stroke={color} strokeWidth="1.5" />
    </svg>
  );
}

export function Logo({ to = '/', markColor, className }: { to?: string; markColor?: string; className?: string }) {
  return (
    <Link to={to} className={cn('flex items-center gap-2.5', className)} aria-label="SchoolMoney — strona główna">
      <LogoMark color={markColor} />
      <span className="font-display text-[19px] font-bold">SchoolMoney</span>
    </Link>
  );
}
