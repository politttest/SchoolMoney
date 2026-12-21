import { z } from 'zod';
import { LIMITS } from './common';

export const createClassSchema = z.object({
  /** e.g. "3B", "1A" */
  name: z
    .string({ required_error: 'Podaj nazwę klasy' })
    .trim()
    .min(1, 'Podaj nazwę klasy')
    .max(10, 'Maksymalnie 10 znaków')
    .regex(/^[\p{L}\d ]+$/u, 'Dozwolone są litery i cyfry, np. 3B')
    .transform((v) => v.toUpperCase()),
  schoolName: z
    .string({ required_error: 'Podaj nazwę szkoły' })
    .trim()
    .min(3, 'Podaj nazwę szkoły')
    .max(LIMITS.SCHOOL_NAME_MAX, `Maksymalnie ${LIMITS.SCHOOL_NAME_MAX} znaków`),
  /** e.g. "2026/27" */
  schoolYear: z
    .string({ required_error: 'Podaj rok szkolny' })
    .trim()
    .regex(/^\d{4}\/\d{2}$/, 'Rok szkolny w formacie 2026/27')
    .refine((v) => {
      const start = Number(v.slice(0, 4));
      return (start + 1) % 100 === Number(v.slice(5));
    }, 'Drugi rok musi następować po pierwszym, np. 2026/27'),
});
export type CreateClassInput = z.infer<typeof createClassSchema>;
