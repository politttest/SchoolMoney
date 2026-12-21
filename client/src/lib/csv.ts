import type { ReportDto } from '@schoolmoney/shared';

const escape = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Report -> CSV (semicolon separated, Polish Excel friendly, amounts in zł with comma). */
export function reportToCsv(report: ReportDto): string {
  const money = (gr: number) => (gr / 100).toFixed(2).replace('.', ',');
  const lines = [
    ['Data', 'Operacja', 'Osoba', 'Kwota (zł)'],
    ...report.rows.map((r) => [r.date.slice(0, 10), r.operation, r.person, money(r.amount)]),
    [],
    ['Wpłacono', '', '', money(report.summary.paidIn)],
    ['Wypłacono', '', '', money(report.summary.withdrawn)],
    ['Saldo', '', '', money(report.summary.balance)],
    ['Brakuje', '', '', money(report.summary.missing)],
  ];
  return lines.map((l) => l.map((c) => escape(String(c))).join(';')).join('\r\n');
}

export function downloadText(filename: string, content: string, mime = 'text/csv;charset=utf-8') {
  // BOM so Excel opens UTF-8 (Polish letters) correctly
  const blob = new Blob(['﻿', content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
