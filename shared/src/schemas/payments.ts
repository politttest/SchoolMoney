import { z } from 'zod';
import { LIMITS, amountSchema, ibanSchema, idSchema, moneyInputSchema } from './common';

/** POST /api/fundraisers/:id/payments */
export const paymentSchema = z.object({
  childId: idSchema,
  amount: amountSchema,
});
export type PaymentInput = z.infer<typeof paymentSchema>;

/**
 * Payment modal form. `remaining` = how much is still due for the chosen child.
 * Full mode pays exactly `remaining`; partial mode allows 0 < amount <= remaining.
 * The server MUST enforce the same rule (amount <= remaining, partial only if allowed).
 */
export const makePaymentFormSchema = (remaining: number, allowPartial: boolean) =>
  z
    .object({
      childId: idSchema,
      mode: z.enum(['full', 'partial']),
      partialAmount: z.string().optional(),
    })
    .transform((v, ctx): PaymentInput => {
      if (v.mode === 'full') return { childId: v.childId, amount: remaining };
      if (!allowPartial) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mode'], message: 'Ta zbiórka nie pozwala na wpłaty w częściach' });
        return z.NEVER;
      }
      const parsed = moneyInputSchema.safeParse(v.partialAmount ?? '');
      if (!parsed.success) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['partialAmount'], message: parsed.error.issues[0].message });
        return z.NEVER;
      }
      if (parsed.data > remaining) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['partialAmount'], message: 'Kwota nie może być większa niż pozostało do zapłaty' });
        return z.NEVER;
      }
      return { childId: v.childId, amount: parsed.data };
    });
export type PaymentFormValues = { childId: string; mode: 'full' | 'partial'; partialAmount?: string };

/** POST /api/fundraisers/:id/withdraw — treasurer moves money from fundraiser account to own wallet. */
export const withdrawSchema = z.object({
  amount: amountSchema,
  title: z
    .string({ required_error: 'Podaj tytuł wypłaty' })
    .trim()
    .min(LIMITS.TITLE_MIN, 'Podaj tytuł wypłaty, np. zaliczka za teatr')
    .max(LIMITS.TITLE_MAX, `Maksymalnie ${LIMITS.TITLE_MAX} znaków`),
});
export type WithdrawInput = z.infer<typeof withdrawSchema>;
export const withdrawFormSchema = withdrawSchema.extend({ amount: moneyInputSchema });
export type WithdrawFormValues = z.input<typeof withdrawFormSchema>;

/** POST /api/fundraisers/:id/deposit — author returns money to the fundraiser. */
export const depositSchema = z.object({ amount: amountSchema });
export type DepositInput = z.infer<typeof depositSchema>;
export const depositFormSchema = z.object({ amount: moneyInputSchema });
export type DepositFormValues = z.input<typeof depositFormSchema>;

/** POST /api/wallet/top-up — simulated transfer from user's external bank into the wallet. */
export const topUpSchema = z.object({ amount: amountSchema });
export type TopUpInput = z.infer<typeof topUpSchema>;
export const topUpFormSchema = z.object({ amount: moneyInputSchema });
export type TopUpFormValues = z.input<typeof topUpFormSchema>;

/** POST /api/wallet/payout — the ONLY way money leaves the system. */
export const payoutSchema = z.object({ iban: ibanSchema, amount: amountSchema });
export type PayoutInput = z.infer<typeof payoutSchema>;
export const payoutFormSchema = z.object({ iban: ibanSchema, amount: moneyInputSchema });
export type PayoutFormValues = z.input<typeof payoutFormSchema>;
