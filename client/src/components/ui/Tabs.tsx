import { cn } from '../../lib/cn';

/** Text tabs with accent color for the active one ("Wpłaty | Wypłaty | Zwroty"). */
export function TextTabs<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-5">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          type="button"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn('text-[15px] transition', value === o.value ? 'font-semibold text-fg-accent' : 'font-medium text-muted hover:text-fg')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
