import { JOB_SECTOR_LABELS, type CompanyDTO } from '@jobsetu/shared';
import { BadgeCheckIcon, BriefcaseIcon, MapPinIcon } from 'lucide-react';
import { Link } from 'react-router';
import { CompanyLogo } from '@/components/jobs/company-logo';
import { formatCount } from '@/lib/format';
import { paths } from '@/lib/routes';

/**
 * Company summary used in the directory and the company sections. Shows the verification state as stated, and the
 * open-role count under the current filters, never an estimate.
 */
export function CompanyCard({ company, index = 0 }: { company: CompanyDTO; index?: number }) {
  return (
    <article className="group relative flex h-full gap-4 rounded-xl border border-border bg-card p-5 shadow-xs transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lift focus-within:ring-[3px] focus-within:ring-ring/40" data-index={index}>
      <CompanyLogo name={company.name} logoUrl={company.logoUrl} size="md" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <h3 className="flex items-center gap-1.5 text-[15px] font-semibold leading-snug">
          <Link to={paths.company(company.slug)} className="truncate rounded-sm outline-none after:absolute after:inset-0 after:rounded-xl group-hover:text-primary focus-visible:text-primary">
            {company.name}
          </Link>
          {company.isVerified && <BadgeCheckIcon className="size-4 shrink-0 text-primary" aria-label="Verified by DharamAiTech" role="img" />}
        </h3>
        <p className="text-sm text-muted-foreground">
          {JOB_SECTOR_LABELS[company.type]}
          {company.industry ? ` · ${company.industry}` : ''}
        </p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {company.headquarters && (
            <span className="inline-flex items-center gap-1">
              <MapPinIcon className="size-3.5" aria-hidden /> {company.headquarters}
            </span>
          )}
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            <BriefcaseIcon className="size-3.5" aria-hidden />
            {company.openJobs > 0 ? `${formatCount(company.openJobs)} open ${company.openJobs === 1 ? 'role' : 'roles'}` : 'No open roles'}
          </span>
        </p>
        <p className="inline-flex items-center gap-1 text-xs font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          View company <ArrowHint />
        </p>
      </div>
    </article>
  );
}

function ArrowHint() {
  return <span aria-hidden>→</span>;
}
