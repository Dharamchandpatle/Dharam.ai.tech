import { jobPostingJsonLd as jobSchema, organizationJsonLd as organizationSchema, articleJsonLd as articleSchema } from '@jobsetu/shared';
import { mediaUrl } from './media';
export { breadcrumbJsonLd } from '@jobsetu/shared';
export const jobPostingJsonLd = (job: Parameters<typeof jobSchema>[0], url: string) => jobSchema(job, url, mediaUrl);
export const organizationJsonLd = (company: Parameters<typeof organizationSchema>[0], url: string) => organizationSchema(company, url, mediaUrl);
export const articleJsonLd = (article: Parameters<typeof articleSchema>[0], url: string) => articleSchema(article, url, mediaUrl);
