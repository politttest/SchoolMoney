import { z } from 'zod';
import { LIMITS, classCodeSchema, isoDateSchema, personNameSchema } from './common';

export const birthDateSchema = isoDateSchema.superRefine((value, ctx) => {
  const date = new Date(`${value}T00:00:00Z`);
  const today = new Date();
  if (date.getTime() > today.getTime()) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Data urodzenia nie może być w przyszłości' });
    return;
  }
  const minDate = new Date(today);
  minDate.setUTCFullYear(today.getUTCFullYear() - LIMITS.CHILD_MAX_AGE_YEARS);
  if (date.getTime() < minDate.getTime()) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Dziecko może mieć maksymalnie ${LIMITS.CHILD_MAX_AGE_YEARS} lat` });
  }
});

export const childSchema = z.object({
  firstName: personNameSchema('imię'),
  lastName: personNameSchema('nazwisko'),
  birthDate: birthDateSchema,
  /** URL from POST /api/uploads (PNG, JPG or SVG); empty or missing = no photo (on PATCH: removes it) */
  avatarUrl: z.string().optional(),
});
export type ChildInput = z.infer<typeof childSchema>;

export const joinClassSchema = z.object({
  code: classCodeSchema,
});
export type JoinClassInput = z.infer<typeof joinClassSchema>;
