import type { JobListItemDTO } from '@jobsetu/shared';
import { ErrorState } from '@/components/common/states';
import { JobCard, JobCardSkeleton } from '@/components/jobs/job-card';
import { useRelatedJobs } from '@/hooks/use-jobs';

/** Related openings in four labelled groups. Empty groups are hidden. A job never appears in two groups. */
export function RelatedJobs({ slug, companyName }: { slug: string; companyName: string }) {
  const related = useRelatedJobs(slug);

  if (related.isError) {
    return <ErrorState error={related.error} onRetry={() => related.refetch()} />;
  }
  if (related.isPending) {
    return (
      <div className="grid gap-4 md:grid-cols-2" aria-busy="true" aria-label="Loading related jobs">
        {Array.from({ length: 2 }, (_, i) => (
          <JobCardSkeleton key={i} />
        ))}
      </div>
    );
  }

  const d = related.data;
  const groups: { id: string; title: string; items: JobListItemDTO[] }[] = [
    { id: 'company', title: `More from ${companyName}`, items: d.sameCompany },
    { id: 'category', title: 'Similar roles in this category', items: d.sameCategory },
    { id: 'location', title: 'Openings in the same location', items: d.sameLocation },
    { id: 'skills', title: 'Roles that use similar skills', items: d.similarSkills },
  ].filter((g) => g.items.length > 0);

  if (groups.length === 0) return null;

  return (
    <div className="space-y-10">
      {groups.map((g) => (
        <section key={g.id} aria-labelledby={`related-${g.id}`}>
          <h3 id={`related-${g.id}`} className="mb-4 text-lg font-semibold tracking-tight">
            {g.title}
          </h3>
          <ul className="grid gap-4 md:grid-cols-2" aria-label={g.title}>
            {g.items.map((job, i) => (
              <li key={job.id}>
                <JobCard job={job} index={i} source="related" />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
