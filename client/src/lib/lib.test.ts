import { describe, expect, it } from 'vitest';
import type { ReportDto } from '@schoolmoney/shared';
import { reportToCsv, slug } from './csv';
import { formatDateRange, formatRelativeTime, initials, plural } from './format';

describe('format', () => {
  it('Polish plural forms', () => {
    expect(plural(1, ['zbiórka', 'zbiórki', 'zbiórek'])).toBe('zbiórka');
    expect(plural(3, ['zbiórka', 'zbiórki', 'zbiórek'])).toBe('zbiórki');
    expect(plural(5, ['zbiórka', 'zbiórki', 'zbiórek'])).toBe('zbiórek');
    expect(plural(12, ['zbiórka', 'zbiórki', 'zbiórek'])).toBe('zbiórek');
    expect(plural(22, ['zbiórka', 'zbiórki', 'zbiórek'])).toBe('zbiórki');
  });

  it('date range like in Figma', () => {
    expect(formatDateRange('2026-11-16', '2026-12-18')).toBe('16 listopada – 18 grudnia 2026');
  });

  it('relative chat time', () => {
    const now = new Date('2026-12-05T15:00:00');
    expect(formatRelativeTime('2026-12-05T12:41:00', now)).toBe('12:41');
    expect(formatRelativeTime('2026-12-04T09:00:00', now)).toBe('wczoraj');
    expect(formatRelativeTime('2026-11-21T09:00:00', now)).toBe('21 lis');
  });

  it('initials', () => expect(initials('zofia', 'nowak')).toBe('ZN'));
});

describe('csv', () => {
  const report: ReportDto = {
    title: 'Raport zbiórki: Teatr',
    subtitle: 'Klasa 3B',
    generatedAt: '2026-12-05T00:00:00Z',
    summary: { paidIn: 80500, withdrawn: 30000, balance: 50500, missing: 27500 },
    rows: [{ id: '1', date: '2026-11-20T18:42:00Z', operation: 'Wpłata za Zofię; część', person: 'Marta Nowak', amount: 2000 }],
  };

  it('builds semicolon CSV with Polish decimals and escaping', () => {
    const csv = reportToCsv(report).split('\r\n');
    expect(csv[0]).toBe('Data;Operacja;Osoba;Kwota (zł)');
    expect(csv[1]).toBe('2026-11-20;"Wpłata za Zofię; część";Marta Nowak;20,00');
    expect(csv).toContain('Saldo;;;505,00');
  });

  it('slug', () => expect(slug('Raport zbiórki: Spektakl w teatrze')).toBe('raport-zbiorki-spektakl-w-teatrze'));
});
