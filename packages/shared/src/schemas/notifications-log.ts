import { z } from 'zod';
import { paginationQuerySchema } from './common';

/** Staff view of email delivery attempts. Recipients are already masked by the server. */
export const emailLogQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['sent', 'failed']).optional(),
  tag: z.string().trim().max(60).optional(),
});
export type EmailLogQuery = z.output<typeof emailLogQuerySchema>;
