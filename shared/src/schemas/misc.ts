import { z } from 'zod';
import { LIMITS, idSchema, isoDateSchema } from './common';

/** POST /api/conversations/:id/messages */
export const messageSchema = z.object({
  content: z
    .string({ required_error: 'Napisz wiadomość' })
    .trim()
    .min(1, 'Napisz wiadomość')
    .max(LIMITS.MESSAGE_MAX, `Maksymalnie ${LIMITS.MESSAGE_MAX} znaków`),
});
export type MessageInput = z.infer<typeof messageSchema>;

/** POST /api/conversations — start (or reuse) a direct conversation with a user. */
export const startConversationSchema = z.object({ userId: idSchema });
export type StartConversationInput = z.infer<typeof startConversationSchema>;

/** POST /api/admin/{users|fundraisers}/:id/block */
export const blockSchema = z.object({
  reason: z.string().trim().max(LIMITS.REASON_MAX, `Maksymalnie ${LIMITS.REASON_MAX} znaków`).optional(),
});
export type BlockInput = z.infer<typeof blockSchema>;

export const reportTypeSchema = z.enum(['fundraiser', 'child', 'class']);
export type ReportType = z.infer<typeof reportTypeSchema>;

/** GET /api/reports/:type/:id?from=&to= */
export const reportQuerySchema = z
  .object({
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { path: ['to'], message: 'Data „Do” musi być późniejsza niż „Od”' });
export type ReportQuery = z.infer<typeof reportQuerySchema>;
