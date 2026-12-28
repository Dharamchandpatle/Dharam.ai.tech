import type { JobDetailDTO, JobEventSource } from '@jobsetu/shared';
import { ExternalLinkIcon, MailIcon } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { paths, ROUTES } from '@/lib/routes';
import { jobsService } from '@/services/jobs.service';

/**
 * Apply action. It always leads to the employer's own channel. Clicking records an outbound click for analytics; it does
 * not record an application, and the copy below says so.
 */
export function ApplyPanel({
  job,
  source,
  onTrack,
}: {
  job: JobDetailDTO;
  source: JobEventSource;
  onTrack: (source: JobEventSource) => void;
}) {
  const { lifecycle } = job;

  if (!lifecycle.canApply) {
    const reason = lifecycle.isClosed ? 'closed by the employer' : 'past its last date to apply';
    return (
      <div className="space-y-3 rounded-xl border border-dashed p-5" role="status">
        <p className="font-semibold">Applications are closed</p>
        <p className="text-sm text-muted-foreground">
          This listing is {reason}, so there is no apply link. Similar openings are listed below.
        </p>
        <Button asChild variant="outline">
          <Link to={job.category ? paths.jobsByCategory(job.category.slug) : ROUTES.jobs}>
            {job.category ? `Browse ${job.category.name} jobs` : 'Browse all jobs'}
          </Link>
        </Button>
      </div>
    );
  }

  if (job.applyMethod === 'email' && job.applyEmail) {
    const href = `mailto:${job.applyEmail}?subject=${encodeURIComponent(`Application: ${job.title}`)}`;
    return (
      <div className="space-y-2">
        <Button asChild size="lg" className="w-full sm:w-auto">
          <a href={href} onClick={() => onTrack(source)}>
            <MailIcon /> Email your application
          </a>
        </Button>
        <p className="text-xs text-muted-foreground">
          Opens your email app addressed to the employer ({job.applyEmail}). DharamAiTech cannot see whether you sent it.
        </p>
      </div>
    );
  }

  if (job.applyMethod === 'external' && job.applyUrl) {
    return (
      <div className="space-y-2">
        <Button asChild size="lg" className="w-full sm:w-auto">
          <a href={jobsService.applyRedirectUrl(job.slug, source)} target="_blank" rel="noopener noreferrer nofollow" onClick={() => onTrack(source)}>
            <ExternalLinkIcon /> Apply now on {job.company.name}’s site
          </a>
        </Button>
        <p className="text-xs text-muted-foreground">
          You will continue on the employer’s website in a new tab. DharamAiTech cannot see whether your application was submitted.
        </p>
      </div>
    );
  }

  return (
    <p className="text-sm text-muted-foreground">
      The employer has not published an application link. Check the company’s own website for how to apply.
    </p>
  );
}
