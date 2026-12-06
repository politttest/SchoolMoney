import { useEffect, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import type { ReportDto } from '@schoolmoney/shared';
import { formatDateNumeric, formatPLN } from '../../lib/format';

/**
 * Paper version of a report ("Pobierz PDF" = window.print()).
 * Rendered into <body> only while the browser prints; styles in index.css (.print-doc):
 * A4 portrait, black on white, no scroll containers — long tables continue on the next A4 page
 * with the column headers repeated.
 */
export function PrintableReport({ report }: { report: ReportDto }) {
  const printing = usePrinting();
  if (!printing) return null;
  const s = report.summary;
  const summary = [
    { label: 'Wpłacono', value: s.paidIn },
    { label: 'Wypłacono', value: s.withdrawn },
    { label: 'Saldo', value: s.balance },
    { label: 'Brakuje', value: s.missing },
  ];
  return createPortal(
    <article className="print-doc">
      <header className="print-doc__header">
        <div>
          <p className="print-doc__brand">SchoolMoney</p>
          <h1>{report.title}</h1>
          <p className="print-doc__muted">{report.subtitle}</p>
        </div>
      </header>

      <table className="print-doc__summary">
        <tbody>
          <tr>
            {summary.map((t) => (
              <td key={t.label}>
                <span>{t.label}</span>
                <strong>{formatPLN(t.value)}</strong>
              </td>
            ))}
          </tr>
        </tbody>
      </table>

      <h2>Operacje ({report.rows.length})</h2>
      <table className="print-doc__rows">
        <thead>
          <tr>
            <th style={{ width: '18mm' }}>Data</th>
            <th>Operacja</th>
            <th style={{ width: '40mm' }}>Osoba</th>
            <th style={{ width: '26mm' }} className="print-doc__right">
              Kwota
            </th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((r) => (
            <tr key={r.id}>
              <td>{formatDateNumeric(r.date)}</td>
              <td>{r.operation}</td>
              <td>{r.person}</td>
              <td className="print-doc__right">{formatPLN(r.amount, { sign: true })}</td>
            </tr>
          ))}
          {report.rows.length === 0 && (
            <tr>
              <td colSpan={4} className="print-doc__muted">
                Brak operacji w wybranym okresie
              </td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3}>Saldo</td>
            <td className="print-doc__right">{formatPLN(s.balance)}</td>
          </tr>
        </tfoot>
      </table>

      <footer className="print-doc__muted">Dokument wygenerowany automatycznie w systemie SchoolMoney. Kwoty w złotych polskich (PLN).</footer>
    </article>,
    document.body,
  );
}

/** true between the browser's beforeprint and afterprint (works for the button and for Ctrl+P). */
function usePrinting() {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    // flushSync: the DOM must be updated synchronously, before the browser lays out the print preview
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);
  return printing;
}
