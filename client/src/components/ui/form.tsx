import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/cn';

const controlClass = (invalid?: boolean, className?: string) =>
  cn(
    'w-full rounded-[8px] border bg-card px-[15px] py-[10px] text-sm text-fg placeholder:text-muted/70 outline-none transition',
    'focus:border-accent focus:ring-2 focus:ring-accent/25 disabled:opacity-60',
    invalid ? 'border-danger' : 'border-line',
    className,
  );

type FieldProps = {
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  className?: string;
  children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => ReactNode;
};

/** Label + control + error message, wired for accessibility (getByLabelText works in tests). */
export function Field({ label, error, hint, className, children }: FieldProps) {
  const id = useId();
  const msgId = `${id}-msg`;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[13px] font-semibold text-fg">
        {label}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error || hint ? msgId : undefined })}
      {error ? (
        <p id={msgId} role="alert" className="text-[12px] font-medium text-danger">
          {error}
        </p>
      ) : (
        hint && (
          <p id={msgId} className="text-[12px] text-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={controlClass(rest['aria-invalid'] === true, className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={controlClass(rest['aria-invalid'] === true, cn('min-h-[84px] resize-y', className))} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...rest }, ref) {
  return <select ref={ref} className={controlClass(rest['aria-invalid'] === true, cn('appearance-auto', className))} {...rest} />;
});

export const Checkbox = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; error?: string }>(function Checkbox(
  { label, error, className, ...rest },
  ref,
) {
  const id = useId();
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="flex cursor-pointer items-center gap-2.5 text-[13px] text-muted">
        <span className="relative inline-flex size-5 shrink-0">
          <input
            ref={ref}
            id={id}
            type="checkbox"
            className="peer size-5 cursor-pointer appearance-none rounded-[5px] border border-line bg-card checked:border-accent checked:bg-accent"
            {...rest}
          />
          <Check className="pointer-events-none absolute inset-0.5 hidden size-4 text-on-accent peer-checked:block" strokeWidth={3} aria-hidden />
        </span>
        {label}
      </label>
      {error && (
        <p role="alert" className="text-[12px] font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
});

/** Switch used for "Wpłaty w częściach". */
export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-[15px] font-semibold">{label}</p>
        {description && <p className="text-[13px] text-muted">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cn('relative h-6 w-10 shrink-0 rounded-full transition', checked ? 'bg-accent' : 'bg-line')}
      >
        <span className={cn('absolute top-1 size-4 rounded-full bg-on-accent transition-all', checked ? 'left-5' : 'left-1')} />
      </button>
    </div>
  );
}

/** Two-option segmented control ("Logowanie | Rejestracja", "Całość | Część kwoty"). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
  label,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  className?: string;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={cn('flex rounded-[10px] bg-raised p-1', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex-1 rounded-[8px] px-3 py-2 text-sm transition',
            value === o.value ? 'bg-card font-semibold text-fg shadow-sm' : 'font-medium text-muted hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-[8px] bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
      {message}
    </div>
  );
}
