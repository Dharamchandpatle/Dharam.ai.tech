import {
  EDUCATION_LEVEL_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  JOB_SECTOR_LABELS,
  type JobDetailDTO,
} from '@jobsetu/shared';
import { ExternalLinkIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { formatDate, formatJobDeadline, formatExperience, formatSalary } from '@/lib/format';
import { paths } from '@/lib/routes';

/** Shown in place of content the employer did not provide. Never a guess. */
const NOT_STATED = 'Not stated by the employer.';

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3 border-t border-border pt-7">
      <h2 id={id} className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 text-sm">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Bullets({ items, fallback }: { items: string[]; fallback: string }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">{fallback}</p>;
  return (
    <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-foreground marker:text-primary">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

/**
 * Every section of a listing. Each one shows what the employer published, and says "not stated" when it did not.
 * Government details appear only for government and PSU listings that include them.
 */
export function JobDetailSections({ job }: { job: JobDetailDTO }) {
  const g = job.government;
  const c = job.company;
  const salaryText = job.salary.isDisclosed ? `${formatSalary(job.salary)} (disclosed by the employer)` : 'Not disclosed by the employer';

  return (
    <div className="space-y-8">
      <Section id="about-company" title="About the company">
        <p className="text-sm leading-relaxed text-muted-foreground">{c.description ?? 'The company has not added a description yet.'}</p>
        <Facts
          rows={[
            ['Industry', c.industry ?? 'Not stated'],
            ['Headquarters', c.headquarters ?? 'Not stated'],
            ['Company size', c.size ? `${c.size} employees` : 'Not stated'],
            ['Founded', c.foundedYear ? String(c.foundedYear) : 'Not stated'],
            ['Verification', c.isVerified ? 'Verified by DharamAiTech' : 'Not verified by DharamAiTech yet'],
            ['Official website', c.website ? <a className="text-primary hover:underline" href={c.website} target="_blank" rel="noopener noreferrer nofollow">{c.website.replace(/^https?:\/\//, '')} <ExternalLinkIcon className="inline size-3" aria-hidden /></a> : 'Not stated'],
          ]}
        />
        <Link to={paths.company(c.slug)} className="inline-flex text-sm font-medium text-primary hover:underline underline-offset-4">
          View {c.name}’s profile and openings
        </Link>
      </Section>

      <Section id="job-description" title="Job description">
        <p className="whitespace-pre-line text-[15px] leading-relaxed text-foreground">{job.description}</p>
      </Section>

      <Section id="responsibilities" title="Roles and responsibilities">
        <Bullets items={job.responsibilities} fallback="The posting does not list responsibilities separately. See the job description above." />
      </Section>

      <Section id="required-skills" title="Required skills">
        {job.skills.length ? (
          <ul className="flex flex-wrap gap-2" aria-label="Required skills">
            {job.skills.map((s) => (
              <li key={s.id}>
                <Badge variant="secondary">{s.name}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No skills are stated for this job.</p>
        )}
      </Section>

      <Section id="preferred-skills" title="Preferred skills">
        {job.preferredSkills.length ? (
          <ul className="flex flex-wrap gap-2" aria-label="Preferred skills">
            {job.preferredSkills.map((s) => (
              <li key={s.id}>
                <Badge variant="outline">{s.name}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Not specified by the employer.</p>
        )}
      </Section>

      <Section id="eligibility" title="Eligibility criteria">
        <Facts
          rows={[
            ['Graduation batch', job.batches.length ? job.batches.join(', ') : 'Batch not stated'],
            ['Experience', `${formatExperience(job.experience)} · ${EXPERIENCE_LEVEL_LABELS[job.experienceLevel]}`],
            ...(g ? ([['Age limit', g.ageLimit ?? NOT_STATED]] as [string, ReactNode][]) : []),
          ]}
        />
        <p className="text-xs text-muted-foreground">Eligibility is as the employer stated it. Confirm it against the full listing before you apply.</p>
      </Section>

      <Section id="education" title="Education requirements">
        {job.educationLevels.length ? (
          <ul className="flex flex-wrap gap-2" aria-label="Education levels">
            {job.educationLevels.map((e) => (
              <li key={e}>
                <Badge variant="secondary">{EDUCATION_LEVEL_LABELS[e]}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{NOT_STATED}</p>
        )}
        {job.qualifications.length > 0 && <Bullets items={job.qualifications} fallback="" />}
      </Section>

      <Section id="experience" title="Experience requirements">
        <Facts
          rows={[
            ['Years of experience', formatExperience(job.experience)],
            ['Level', EXPERIENCE_LEVEL_LABELS[job.experienceLevel]],
          ]}
        />
      </Section>

      <Section id="salary-benefits" title="Salary and benefits">
        <Facts
          rows={[
            ['Pay', salaryText],
            ['Pay period', job.salary.isDisclosed ? job.salary.period.replace('_', ' ') : 'Not disclosed'],
            ['Openings', job.openings ? String(job.openings) : 'Not stated'],
            ...(g?.applicationFee ? ([['Application fee', g.applicationFee]] as [string, ReactNode][]) : []),
          ]}
        />
        <div className="pt-2">
          <p className="mb-2 text-xs font-medium text-muted-foreground">Benefits</p>
          <Bullets items={job.benefits} fallback="No benefits are listed in this posting." />
        </div>
      </Section>

      {g?.selectionProcess?.length ? (
        <Section id="selection" title="Selection process">
          <p className="text-xs text-muted-foreground">As published in the recruitment notification.</p>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">
            {g.selectionProcess.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {g.officialNotificationUrl && (
            <a className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline" href={g.officialNotificationUrl} target="_blank" rel="noopener noreferrer nofollow">
              Read the official notification <ExternalLinkIcon className="size-3.5" aria-hidden />
            </a>
          )}
        </Section>
      ) : null}

      {g && (
        <Section id="recruitment-details" title="Recruitment details">
          <Facts
            rows={[
              ['Department', g.department ?? 'Not stated'],
              ['Advertisement number', g.advertisementNumber ?? 'Not stated'],
              ['Total vacancies', g.totalVacancies ? String(g.totalVacancies) : 'Not stated'],
              ['Sector', JOB_SECTOR_LABELS[job.sector]],
            ]}
          />
        </Section>
      )}

      <Section id="application" title="Application instructions">
        {job.applyMethod === 'email' && job.applyEmail ? (
          <p className="text-sm leading-relaxed">
            Send your application by email to <span className="font-medium">{job.applyEmail}</span>, quoting the job title.
          </p>
        ) : job.applyUrl ? (
          <p className="text-sm leading-relaxed">
            Use the “Apply now” button at the top of this page. It opens the employer’s own application page in a new tab.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">The employer has not published an application method. Check their website.</p>
        )}
        <p className="text-xs text-muted-foreground">
          DharamAiTech never charges candidates. Do not pay anyone to apply, to attend a walk-in, or to secure a place.
        </p>
      </Section>

      <Section id="important-dates" title="Important dates">
        <Facts
          rows={[
            ['Posted', formatDate(job.postedAt)],
            ['Last date to apply', job.lastDateToApply ? formatJobDeadline(job.lastDateToApply, job.deadlineHasTime) : 'No deadline stated by the employer'],
            ...(job.drive
              ? ([
                  ['Walk-in or drive date', job.drive.date ? formatDate(job.drive.date) : 'Not stated'],
                  ['Venue', job.drive.venue ?? 'Not stated'],
                ] as [string, ReactNode][])
              : []),
          ]}
        />
      </Section>
    </div>
  );
}
