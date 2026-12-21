import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  childSchema,
  createClassSchema,
  fundraiserDatesIssue,
  fundraiserFormSchema,
  fundraiserFormSchemaFor,
  generateInternalAccountNumber,
  isValidIban,
  joinClassSchema,
  loginSchema,
  makePaymentFormSchema,
  warsawToday,
  payoutFormSchema,
  profileSchema,
  registerSchema,
} from './index';

const firstError = (r: { success: boolean; error?: { issues: { message: string; path: (string | number)[] }[] } }) => (r.success ? null : r.error!.issues[0]);

describe('auth schemas', () => {
  const valid = {
    firstName: 'Marta',
    lastName: 'Nowak-Kowalska',
    email: ' Marta.Nowak@Example.com ',
    password: 'tajne123',
    classCode: '',
    acceptTerms: true,
  };

  it('accepts valid registration and normalizes e-mail / empty class code', () => {
    const r = registerSchema.parse(valid);
    expect(r.email).toBe('marta.nowak@example.com');
    expect(r.classCode).toBeUndefined();
  });

  it('upper-cases class code', () => {
    expect(registerSchema.parse({ ...valid, classCode: '3b-k7qx' }).classCode).toBe('3B-K7QX');
  });

  it.each([
    [{ password: 'krotkie' }, 'co najmniej 8'],
    [{ password: 'bezcyfrowe' }, 'cyfrę'],
    [{ firstName: 'M4rta' }, 'litery'],
    [{ email: 'marta@' }, 'Nieprawidłowy adres e-mail'],
    [{ classCode: '3BK7QX' }, 'format'],
    [{ acceptTerms: false }, 'regulamin'],
  ])('rejects %o', (patch, message) => {
    expect(firstError(registerSchema.safeParse({ ...valid, ...patch }))?.message).toContain(message);
  });

  it('login requires password', () => {
    expect(firstError(loginSchema.safeParse({ email: 'a@b.pl', password: '' }))?.message).toBe('Podaj hasło');
  });
});

describe('profile & bank', () => {
  it('validates phone', () => {
    expect(profileSchema.parse({ firstName: 'A', lastName: 'B', email: 'a@b.pl', phone: '+48 500 000 000' }).phone).toBe('+48500000000');
    expect(profileSchema.safeParse({ firstName: 'A', lastName: 'B', email: 'a@b.pl', phone: '12' }).success).toBe(false);
  });

  it('validates IBAN checksum', () => {
    expect(isValidIban('PL61 1090 1014 0000 0712 1981 2874')).toBe(true);
    expect(isValidIban('PL61 1090 1014 0000 0712 1981 2875')).toBe(false);
    expect(isValidIban(generateInternalAccountNumber())).toBe(true);
  });
});

describe('children & classes', () => {
  it('rejects birth date in the future', () => {
    const r = childSchema.safeParse({ firstName: 'Zosia', lastName: 'Nowak', birthDate: '2999-01-01' });
    expect(firstError(r)?.message).toContain('przyszłości');
  });

  it('normalizes join code', () => {
    expect(joinClassSchema.parse({ code: ' 3b-k7qx ' }).code).toBe('3B-K7QX');
  });

  it('validates school year continuity', () => {
    expect(createClassSchema.safeParse({ name: '3b', schoolName: 'SP 12', schoolYear: '2026/27' }).success).toBe(true);
    expect(createClassSchema.safeParse({ name: '3b', schoolName: 'SP 12', schoolYear: '2026/29' }).success).toBe(false);
  });
});

describe('fundraiser form', () => {
  // "today" in Poland = 2026-11-20 (dates cannot be in the past)
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  const base = {
    title: 'Bal karnawałowy',
    goal: 'Wynajem sali i dekoracje',
    description: '',
    startDate: '2026-12-01',
    endDate: '2027-01-31',
    amountPerChild: '35,00',
    allowPartialPayments: true,
  };

  it('converts amount to grosze', () => {
    expect(fundraiserFormSchema.parse(base).amountPerChild).toBe(3500);
  });

  it('rejects end date before start date on the endDate field', () => {
    const issue = firstError(fundraiserFormSchema.safeParse({ ...base, endDate: '2026-11-01' }));
    expect(issue?.path).toEqual(['endDate']);
  });

  it('a new fundraiser cannot start in the past; today is fine', () => {
    const issue = firstError(fundraiserFormSchema.safeParse({ ...base, startDate: '2026-11-19', endDate: '2026-11-25' }));
    expect(issue).toMatchObject({ path: ['startDate'], message: 'Data rozpoczęcia nie może być w przeszłości' });
    expect(fundraiserFormSchema.safeParse({ ...base, startDate: '2026-11-20', endDate: '2026-11-20' }).success).toBe(true);
  });

  it('editing keeps the past start of a running fundraiser, but not a changed one nor a past end', () => {
    const edit = fundraiserFormSchemaFor('2026-11-01');
    expect(edit.safeParse({ ...base, startDate: '2026-11-01', endDate: '2026-11-30' }).success).toBe(true);
    expect(firstError(edit.safeParse({ ...base, startDate: '2026-11-02', endDate: '2026-11-30' }))?.path).toEqual(['startDate']);
    expect(firstError(edit.safeParse({ ...base, startDate: '2026-11-01', endDate: '2026-11-19' }))).toMatchObject({
      path: ['endDate'],
      message: 'Data zakończenia nie może być w przeszłości',
    });
  });

  it('fundraiserDatesIssue and warsawToday use the Polish date', () => {
    // 23:30 UTC on 30 Nov is already 1 Dec in Poland
    expect(warsawToday(new Date('2026-11-30T23:30:00Z'))).toBe('2026-12-01');
    expect(fundraiserDatesIssue({ startDate: '2026-11-30', endDate: '2026-12-02' }, undefined, '2026-12-01')?.path).toBe('startDate');
    expect(fundraiserDatesIssue({ startDate: '2026-12-01', endDate: '2026-12-02' }, undefined, '2026-12-01')).toBeNull();
  });

  it('rejects zero / invalid amounts', () => {
    expect(fundraiserFormSchema.safeParse({ ...base, amountPerChild: '0' }).success).toBe(false);
    expect(fundraiserFormSchema.safeParse({ ...base, amountPerChild: '12,345' }).success).toBe(false);
  });
});

describe('payment form', () => {
  const schema = makePaymentFormSchema(2500, true);

  it('full mode pays the remaining amount', () => {
    expect(schema.parse({ childId: 'c1', mode: 'full' })).toEqual({ childId: 'c1', amount: 2500 });
  });

  it('partial mode cannot exceed remaining', () => {
    expect(firstError(schema.safeParse({ childId: 'c1', mode: 'partial', partialAmount: '30' }))?.message).toContain('większa');
    expect(schema.parse({ childId: 'c1', mode: 'partial', partialAmount: '10' })).toEqual({ childId: 'c1', amount: 1000 });
  });

  it('partial mode is rejected when not allowed', () => {
    const strict = makePaymentFormSchema(2500, false);
    expect(strict.safeParse({ childId: 'c1', mode: 'partial', partialAmount: '10' }).success).toBe(false);
  });

  it('payout requires a valid IBAN', () => {
    expect(payoutFormSchema.safeParse({ iban: 'PL00 1234', amount: '10' }).success).toBe(false);
  });
});
