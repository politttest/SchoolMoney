import { z } from 'zod';
import { LIMITS, amountSchema, idSchema, isoDateSchema, moneyInputSchema } from './common';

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

/** POST /api/fundraisers (server-side validation). */
export const createFundraiserSchema = z
  .object({ classId: idSchema, ...fundraiserFields })
  .superRefine(datesInOrder);
export type CreateFundraiserInput = z.infer<typeof createFundraiserSchema>;

/** PATCH /api/fundraisers/:id — full edit by the author (classId cannot change). */
export const updateFundraiserSchema = z.object(fundraiserFields).superRefine(datesInOrder);
export type UpdateFundraiserInput = z.infer<typeof updateFundraiserSchema>;

/** Client form: amount typed as text ("35,00"), output identical to updateFundraiserSchema. */
export const fundraiserFormSchema = z
  .object({ ...fundraiserFields, amountPerChild: moneyInputSchema })
  .superRefine(datesInOrder);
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
