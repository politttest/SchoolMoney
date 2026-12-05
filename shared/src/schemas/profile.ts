import { z } from 'zod';
import { emailSchema, ibanSchema, personNameSchema } from './common';

export const phoneSchema = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v.replace(/\s/g, '') : undefined))
  .refine((v) => v === undefined || /^\+?\d{9,15}$/.test(v), 'Nieprawidłowy numer telefonu, np. +48 500 000 000');

export const profileSchema = z.object({
  firstName: personNameSchema('imię'),
  lastName: personNameSchema('nazwisko'),
  email: emailSchema,
  phone: phoneSchema,
});
export type ProfileInput = z.infer<typeof profileSchema>;

export const bankAccountSchema = z.object({
  iban: ibanSchema,
});
export type BankAccountInput = z.infer<typeof bankAccountSchema>;
