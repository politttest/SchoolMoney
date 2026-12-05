import { z } from 'zod';
import { CLASS_CODE_RE, LIMITS, emailSchema, personNameSchema } from './common';

export const passwordSchema = z
  .string({ required_error: 'Podaj hasło' })
  .min(LIMITS.PASSWORD_MIN, `Hasło musi mieć co najmniej ${LIMITS.PASSWORD_MIN} znaków`)
  .max(LIMITS.PASSWORD_MAX, `Hasło może mieć maksymalnie ${LIMITS.PASSWORD_MAX} znaki`)
  .regex(/\p{L}/u, 'Hasło musi zawierać literę')
  .regex(/\d/, 'Hasło musi zawierać cyfrę');

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string({ required_error: 'Podaj hasło' }).min(1, 'Podaj hasło'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const registerSchema = z.object({
  firstName: personNameSchema('imię'),
  lastName: personNameSchema('nazwisko'),
  email: emailSchema,
  password: passwordSchema,
  /** Optional: if given, the server only validates that the class exists (child is added later). */
  classCode: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v.toUpperCase() : undefined))
    .refine((v) => v === undefined || CLASS_CODE_RE.test(v), 'Kod ma format np. 3B-K7QX'),
  acceptTerms: z.literal(true, {
    errorMap: () => ({ message: 'Musisz zaakceptować regulamin' }),
  }),
});
export type RegisterInput = z.infer<typeof registerSchema>;
