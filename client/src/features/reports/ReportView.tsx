import type { ReportDto } from '@schoolmoney/shared';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/feedback';
import { Table, Td, Th } from '../../components/ui/Table';
import { cn } from '../../lib/cn';
import { formatDateShort, formatPLN } from '../../lib/format';
import { PrintableReport } from './PrintableReport';

/** On-screen report preview; the paper version is <PrintableReport> (window.print()). */
export function ReportView({ report }: { report: ReportDto }) {
  const s = report.summary;
  const tiles = [
    { label: 'Wpłacono', value: s.paidIn },
    { label: 'Wypłacono', value: s.withdrawn },
    { label: 'Saldo', value: s.balance, accent: true },
    { label: 'Brakuje', value: s.missing },
  ];
  return (
    <Card className="flex flex-col gap-5 sm:px-7 sm:py-7">
      <PrintableReport report={report} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-[22px] font-bold">{report.title}</h2>
          <p className="text-[13px] text-muted">{report.subtitle}</p>
        </div>
        <Badge className="print:hidden">Podgląd</Badge>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className={cn('rounded-[10px] px-4 py-3', t.accent ? 'bg-accent text-on-accent' : 'bg-raised')}>
            <p className="text-xs font-semibold">{t.label}</p>
            <p className="font-display text-[22px] font-bold">{formatPLN(t.value)}</p>
          </div>
        ))}
      </div>
      <Table>
        <thead>
          <tr>
            <Th className="w-24">Data</Th>
            <Th>Operacja</Th>
            <Th>Osoba</Th>
            <Th className="text-right">Kwota</Th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((r) => (
            <tr key={r.id}>
              <Td className="text-muted">{formatDateShort(r.date)}</Td>
              <Td className="font-medium">{r.operation}</Td>
              <Td className="text-muted">{r.person}</Td>
              <Td className={cn('text-right font-semibold', r.amount > 0 ? 'text-success' : 'text-danger')}>{formatPLN(r.amount, { sign: true })}</Td>
            </tr>
          ))}
          {report.rows.length === 0 && (
            <tr>
              <Td colSpan={4} className="py-6 text-center text-muted">
                Brak operacji w wybranym okresie
              </Td>
            </tr>
          )}
        </tbody>
      </Table>
    </Card>
  );
}
