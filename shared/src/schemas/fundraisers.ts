import { z } from 'zod';
import { LIMITS, amountSchema, idSchema, isoDateSchema, moneyInputSchema, warsawToday } from './common';

const fundraiserFields = {
  title: z
    .string({ required_error: 'Podaj nazwę zbiórki' })
    .trim()
    .min(LIMITS.TITLE_MIN, `Nazwa musi mieć co najmniej ${LIMITS.TITLE_MIN} znaki`)
    .max(LIMITS.TITLE_MAX, `Maksymalnie ${LIMITS.TITLE_MAX} znaków`),
  goal: z
    .string({ required_error: 'Opisz cel zbiórki' })
    .trim()
    .min(LIMITS.TITLE_MIN, 'Opisz cel zbiórki')
    .max(LIMITS.GOAL_MAX, `Maksymalnie ${LIMITS.GOAL_MAX} znaków`),
  description: z.string().trim().max(LIMITS.DESCRIPTION_MAX, `Maksymalnie ${LIMITS.DESCRIPTION_MAX} znaków`).optional(),
  logoUrl: z.string().optional(),
  startDate: isoDateSchema,
  endDate: isoDateSchema,
  amountPerChild: amountSchema,
  /** "Wpłaty w częściach" — several parents may pay for one child in parts. */
  allowPartialPayments: z.boolean().default(true),
};

type DatesShape = { startDate: string; endDate: string };
const datesInOrder = <T extends DatesShape>(v: T, ctx: z.RefinementCtx) => {
  if (v.endDate < v.startDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['endDate'],
      message: 'Data zakończenia nie może być wcześniejsza niż data rozpoczęcia',
    });
  }
};

export const START_IN_PAST = 'Data rozpoczęcia nie może być w przeszłości';
export const END_IN_PAST = 'Data zakończenia nie może być w przeszłości';

/**
 * Dates cannot be in the past (today = Polish date, see warsawToday).
 * A new fundraiser starts today or later. When editing, the end date cannot be in the past, and the start date
 * may stay as it was (a running fundraiser started earlier) but a changed start date cannot be in the past.
 * Pass `originalStartDate` when editing.
 */
export function fundraiserDatesIssue(
  v: DatesShape,
  originalStartDate?: string,
  today: string = warsawToday(),
): { path: 'startDate' | 'endDate'; message: string } | null {
  if (v.startDate < today && v.startDate !== originalStartDate) return { path: 'startDate', message: START_IN_PAST };
  if (v.endDate < today) return { path: 'endDate', message: END_IN_PAST };
  return null;
}

const datesNotInPast =
  (originalStartDate?: string) =>
  <T extends DatesShape>(v: T, ctx: z.RefinementCtx) => {
    const issue = fundraiserDatesIssue(v, originalStartDate);
    if (issue) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [issue.path], message: issue.message });
  };

/** POST /api/fundraisers (server-side validation). */
export const createFundraiserSchema = z
  .object({ classId: idSchema, ...fundraiserFields })
  .superRefine(datesInOrder)
  .superRefine(datesNotInPast());
export type CreateFundraiserInput = z.infer<typeof createFundraiserSchema>;

/**
 * PATCH /api/fundraisers/:id — full edit by the author (classId cannot change).
 * The server also applies fundraiserDatesIssue(values, <stored startDate>).
 */
export const updateFundraiserSchema = z.object(fundraiserFields).superRefine(datesInOrder);
export type UpdateFundraiserInput = z.infer<typeof updateFundraiserSchema>;

/**
 * Client form: amount typed as text ("35,00"), output identical to updateFundraiserSchema.
 * `originalStartDate` = the stored start date when editing (undefined for a new fundraiser).
 */
export const fundraiserFormSchemaFor = (originalStartDate?: string) =>
  z
    .object({ ...fundraiserFields, amountPerChild: moneyInputSchema })
    .superRefine(datesInOrder)
    .superRefine(datesNotInPast(originalStartDate));
export const fundraiserFormSchema = fundraiserFormSchemaFor();
export type FundraiserFormValues = z.input<typeof fundraiserFormSchema>;

export const invoiceSchema = z.object({
  title: z
    .string({ required_error: 'Podaj tytuł dokumentu' })
    .trim()
    .min(LIMITS.TITLE_MIN, 'Podaj tytuł dokumentu, np. FV 118/2026')
    .max(LIMITS.TITLE_MAX, `Maksymalnie ${LIMITS.TITLE_MAX} znaków`),
  amount: amountSchema,
  issueDate: isoDateSchema,
  /** URL returned by POST /api/uploads */
  fileUrl: z.string({ required_error: 'Dołącz plik' }).min(1, 'Dołącz plik'),
});
export type InvoiceInput = z.infer<typeof invoiceSchema>;

export const invoiceFormSchema = invoiceSchema.extend({ amount: moneyInputSchema });
export type InvoiceFormValues = z.input<typeof invoiceFormSchema>;
