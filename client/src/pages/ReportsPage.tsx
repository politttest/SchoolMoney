import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, LayoutGrid, UserRound, UsersRound } from 'lucide-react';
import { reportQuerySchema, type ReportType } from '@schoolmoney/shared';
import { useChildren, useClassChildren, useFundraisers, useReport } from '../api/hooks';
import { useSelectedClass } from '../components/layout/SelectedClass';
import { Button } from '../components/ui/Button';
import { PageHeader } from '../components/ui/Card';
import { EmptyState, ErrorState, Spinner } from '../components/ui/feedback';
import { Field, Input, Select } from '../components/ui/form';
import { ReportView } from '../features/reports/ReportView';
import { cn } from '../lib/cn';
import { downloadText, reportToCsv, slug } from '../lib/csv';

const TYPES: { value: ReportType; label: string; description: string; icon: typeof LayoutGrid }[] = [
  { value: 'fundraiser', label: 'Zbiórka', description: 'Wpłaty, wypłaty i faktury jednej zbiórki', icon: LayoutGrid },
  { value: 'child', label: 'Dziecko', description: 'Wszystkie składki jednego dziecka', icon: UserRound },
  { value: 'class', label: 'Klasa', description: 'Podsumowanie zbiórek całej klasy', icon: UsersRound },
];

/** Figma 09 "Raporty finansowe": fundraiser / child / class report, CSV + PDF (print). */
export function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const { classes, selected } = useSelectedClass();
  const type = (params.get('type') as ReportType) || 'fundraiser';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const fundraisers = useFundraisers();
  const myChildren = useChildren();
  const classChildren = useClassChildren(selected?.isTreasurer ? selected.id : undefined);

  // options for the subject select depend on the report type
  const options = useMemo(() => {
    if (type === 'fundraiser') return (fundraisers.data ?? []).map((f) => ({ id: f.id, label: `${f.title} · ${f.className}` }));
    if (type === 'class') return classes.map((c) => ({ id: c.id, label: `Klasa ${c.name}` }));
    const mine = (myChildren.data ?? []).map((c) => ({
      id: c.id,
      label: `${c.firstName} ${c.lastName} (moje dziecko${c.class ? ` · ${c.class.name}` : ''})`,
    }));
    const others = (classChildren.data ?? [])
      .filter((c) => !mine.some((m) => m.id === c.childId))
      .map((c) => ({ id: c.childId, label: `${c.firstName} ${c.lastName}` }));
    return [...mine, ...others];
  }, [type, fundraisers.data, classes, myChildren.data, classChildren.data]);

  // Default subject follows the "Klasa X ▾" selector; an explicit ?id= always wins.
  const defaultId =
    type === 'class'
      ? (selected?.id ?? options[0]?.id)
      : type === 'fundraiser'
        ? ((fundraisers.data ?? []).find((f) => f.classId === selected?.id)?.id ?? options[0]?.id)
        : // child: my own child in the selected class → a child of that class (treasurer) → any
          ((myChildren.data ?? []).find((c) => c.class?.id === selected?.id)?.id ?? classChildren.data?.[0]?.childId ?? options[0]?.id);
  const id = params.get('id') ?? defaultId;
  const range = reportQuerySchema.safeParse({ from: from || undefined, to: to || undefined });
  const rangeError = range.success ? undefined : range.error.issues[0].message;
  const report = useReport(type, range.success ? id : undefined, range.success ? range.data : {});

  const setType = (t: ReportType) => setParams({ type: t });
  const setId = (v: string) => setParams({ type, id: v });

  return (
    <>
      <PageHeader
        title="Raporty finansowe"
        subtitle="Wybierz zakres, sprawdź podgląd i pobierz dokument"
        actions={
          <>
            <Button
              variant="outline"
              icon={<Download className="size-4" />}
              disabled={!report.data}
              onClick={() => report.data && downloadText(`${slug(report.data.title)}.csv`, reportToCsv(report.data))}
            >
              CSV
            </Button>
            <Button icon={<Download className="size-4" />} disabled={!report.data} onClick={() => window.print()}>
              Pobierz PDF
            </Button>
          </>
        }
      />

      <div role="radiogroup" aria-label="Typ raportu" className="grid gap-4 md:grid-cols-3 print:hidden">
        {TYPES.map((t) => (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={type === t.value}
            onClick={() => setType(t.value)}
            className={cn(
              'flex items-center gap-3 rounded-[14px] border px-5 py-4 text-left transition',
              type === t.value ? 'border-2 border-accent bg-accent-soft' : 'border-line bg-card hover:bg-raised',
            )}
          >
            <t.icon className="size-5 shrink-0 text-fg-accent" />
            <span>
              <span className="block text-[17px] font-semibold">{t.label}</span>
              <span className="block text-[13px] text-muted">{t.description}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-3 print:hidden">
        <Field label={TYPES.find((t) => t.value === type)!.label}>
          {(p) => (
            <Select {...p} value={id ?? ''} onChange={(e) => setId(e.target.value)} disabled={!options.length}>
              {options.length === 0 && <option value="">Brak danych</option>}
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Od">{(p) => <Input {...p} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
        <Field label="Do" error={rangeError}>
          {(p) => <Input {...p} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}
        </Field>
      </div>

      {!id ? (
        <EmptyState title="Brak danych do raportu" description="Dodaj dziecko do klasy albo utwórz zbiórkę." />
      ) : report.isLoading ? (
        <Spinner />
      ) : report.isError ? (
        <ErrorState message={report.error.message} onRetry={report.refetch} />
      ) : report.data ? (
        <ReportView report={report.data} />
      ) : null}
    </>
  );
}
