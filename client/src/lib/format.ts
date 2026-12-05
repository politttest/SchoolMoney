import { formatPLN } from '@schoolmoney/shared';

export { formatPLN };

const toDate = (value: string) => (value.length === 10 ? new Date(`${value}T00:00:00`) : new Date(value));

/** "2026-11-16" -> "16 listopada 2026" */
export function formatDateLong(value: string): string {
  return toDate(value).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** "2026-11-22T..." -> "22 lis" */
export function formatDateShort(value: string): string {
  return toDate(value).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' }).replace('.', '');
}

/** "2026-11-20T18:42" -> "20 lis, 18:42" */
export function formatDateTime(value: string): string {
  const d = toDate(value);
  return `${formatDateShort(value)}, ${d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`;
}

/** "2018-03-14" -> "14.03.2018" */
export function formatDateNumeric(value: string): string {
  return toDate(value).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** "16 listopada – 18 grudnia 2026" */
export function formatDateRange(start: string, end: string): string {
  const s = toDate(start);
  const e = toDate(end);
  const sameYear = s.getFullYear() === e.getFullYear();
  const startText = s.toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
  return `${startText} – ${formatDateLong(end)}`;
}

/** Chat list time: today -> "12:41", yesterday -> "wczoraj", older -> "21 lis". */
export function formatRelativeTime(value: string, now = new Date()): string {
  const d = new Date(value);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (d.getTime() >= startOfToday) return d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  if (d.getTime() >= startOfToday - 86_400_000) return 'wczoraj';
  return formatDateShort(value);
}

export function initials(firstName: string, lastName = ''): string {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
}

export const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;

/** Polish plural: plural(5, ['dziecko','dzieci','dzieci']) */
export function plural(n: number, forms: [string, string, string]): string {
  if (n === 1) return forms[0];
  const lastDigit = n % 10;
  const lastTwo = n % 100;
  if (lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14)) return forms[1];
  return forms[2];
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
