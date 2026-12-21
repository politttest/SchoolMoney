import { z } from 'zod';
import { isValidIban, normalizeIban } from '../iban';
import { parsePLN } from '../money';

/** Single source of truth for field limits. Server and client both import these. */
export const LIMITS = {
  NAME_MAX: 50,
  EMAIL_MAX: 254,
  PASSWORD_MIN: 8,
  PASSWORD_MAX: 72, // bcrypt limit
  TITLE_MIN: 3,
  TITLE_MAX: 100,
  GOAL_MAX: 200,
  DESCRIPTION_MAX: 500,
  MESSAGE_MAX: 1000,
  REASON_MAX: 300,
  SCHOOL_NAME_MAX: 100,
  /** 1 grosz */
  AMOUNT_MIN: 1,
  /** 100 000,00 zł */
  AMOUNT_MAX: 100_000_00,
  CHILD_MAX_AGE_YEARS: 20,
  LOGO_MAX_BYTES: 2 * 1024 * 1024,
  INVOICE_MAX_BYTES: 5 * 1024 * 1024,
} as const;

export const idSchema = z.string().min(1, 'Brak identyfikatora');

const NAME_RE = /^[\p{L}][\p{L}' -]*$/u;

export const personNameSchema = (label: string) =>
  z
    .string({ required_error: `Podaj ${label}` })
    .trim()
    .min(1, `Podaj ${label}`)
    .max(LIMITS.NAME_MAX, `Maksymalnie ${LIMITS.NAME_MAX} znaków`)
    .regex(NAME_RE, 'Dozwolone są tylko litery, spacja, myślnik i apostrof');

export const emailSchema = z
  .string({ required_error: 'Podaj adres e-mail' })
  .trim()
  .min(1, 'Podaj adres e-mail')
  .max(LIMITS.EMAIL_MAX, 'Adres e-mail jest za długi')
  .email('Nieprawidłowy adres e-mail')
  .transform((v) => v.toLowerCase());

/** Date as "YYYY-MM-DD" (what <input type="date"> produces and the API exchanges). */
export const isoDateSchema = z
  .string({ required_error: 'Podaj datę' })
  .min(1, 'Podaj datę')
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Nieprawidłowa data')
  .refine((v) => !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()), 'Nieprawidłowa data');

/** Today's date (YYYY-MM-DD) in Poland, the same on every device and on the server. */
export function warsawToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Amount in grosze as it travels in the API (integer). */
export const amountSchema = z
  .number({ required_error: 'Podaj kwotę', invalid_type_error: 'Podaj kwotę' })
  .int('Kwota musi być w groszach (liczba całkowita)')
  .min(LIMITS.AMOUNT_MIN, 'Kwota musi być większa od zera')
  .max(LIMITS.AMOUNT_MAX, 'Kwota jest za duża (maks. 100 000,00 zł)');

/**
 * Amount typed by the user in a form ("35,00") -> grosze. Use ONLY in client forms;
 * the output type is the same as amountSchema, so form output == API payload.
 */
export const moneyInputSchema = z
  .string({ required_error: 'Podaj kwotę' })
  .trim()
  .min(1, 'Podaj kwotę')
  .transform((v, ctx) => {
    const grosze = parsePLN(v);
    if (grosze === null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Nieprawidłowa kwota, np. 35,00' });
      return z.NEVER;
    }
    return grosze;
  })
  .pipe(amountSchema);

export const ibanSchema = z
  .string({ required_error: 'Podaj numer rachunku' })
  .trim()
  .min(1, 'Podaj numer rachunku')
  .transform(normalizeIban)
  .refine(isValidIban, 'Nieprawidłowy numer rachunku (IBAN)');

/** Class invite code, e.g. "3B-K7QX". Stored and compared in upper case. */
export const CLASS_CODE_RE = /^[A-Z0-9]{1,4}-[A-Z0-9]{4}$/;

export const classCodeSchema = z
  .string({ required_error: 'Podaj kod klasy' })
  .trim()
  .min(1, 'Podaj kod klasy')
  .transform((v) => v.toUpperCase())
  .refine((v) => CLASS_CODE_RE.test(v), 'Kod ma format np. 3B-K7QX');
