import { z } from 'zod';
import { companyListQuerySchema, jobListQuerySchema, searchSuggestionQuerySchema, slugSchema } from '@jobsetu/shared';

export const slugParamsSchema = z.object({ slug: slugSchema });

export const similarJobsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(12).default(6),
});

export { companyListQuerySchema, jobListQuerySchema, searchSuggestionQuerySchema };
