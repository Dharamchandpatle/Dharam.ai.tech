import { siteFaqSchema, siteStaticCopySchema, staticPageCmsSchema, STATIC_CMS_PAGES, STATIC_CMS_PATHS, type StaticCmsKey, type JobReportInput, type ReportReason } from '@jobsetu/shared';
import { useMutation } from '@tanstack/react-query';
import { ArrowRightIcon, CheckIcon, FlagIcon, MailIcon } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useSiteSettings, useWebsitePreferences } from '@/hooks/use-site-settings';
import { ROUTES } from '@/lib/routes';
import { SITE_CONTACT } from '@/lib/site';
import { ApiRequestError } from '@/services/api-client';
import { jobsService } from '@/services/jobs.service';
import { CmsRichText } from '@/components/common/cms-content';
import { useSeo } from '@/hooks/use-seo';
import { NotFoundState } from '@/components/common/states';

interface InfoPageProps {
  title: string;
  description: string;
  crumb: string;
  eyebrow?: string;
  draft?: boolean;
  children: ReactNode;
}

/** Prose layout shared by the information and legal pages. */
function InfoPage({ title, description, crumb, eyebrow = 'DharamAiTech', draft = false, children }: InfoPageProps) {
  const { pathname } = useLocation();
  const key = pathname.replace(/^\/|\/$/g, '');
  const settings = useSiteSettings().data;
  const timeZone = useWebsitePreferences()?.timezone ?? 'Asia/Kolkata';
  const managed = staticPageCmsSchema.safeParse(settings?.[`cms.${key}`]).data;
  const publishedAt = settings?.[`cms.${key}.publishedAt`];
  const pageTitle = managed?.title || title;
  const pageDescription = managed?.description || description;
  useDocumentTitle(managed?.metaTitle || pageTitle, managed?.metaDescription || pageDescription);
  useSeo({ canonicalPath: pathname, title: managed?.metaTitle || pageTitle, description: managed?.metaDescription || pageDescription, robots: draft && !managed ? 'noindex' : 'index' });
  return (
    <>
      <PageHeader
        eyebrow={eyebrow}
        title={pageTitle}
        description={pageDescription}
        breadcrumbs={[{ label: crumb }]}
        actions={draft && !managed ? <Badge variant="accent">Draft: pending review</Badge> : undefined}
      />
      <PageContainer width="prose" className="space-y-8 py-10 text-[16px] leading-relaxed">
        {managed && <CmsRichText source={managed.content} />}
        {(!managed || key === 'contact' || key === 'report-job') && children}
        {managed && typeof publishedAt === 'string' && <p className="text-sm text-muted-foreground">Last updated {new Date(publishedAt).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone })}</p>}
      </PageContainer>
    </>
  );
}

export function ManagedInfoPage({ page }: { page: StaticCmsKey }) {
  const title = STATIC_CMS_PAGES[page];
  return <InfoPage title={title} crumb={title} description="" draft>
    {page === 'employer-information' ? <Link to={ROUTES.employerRegister} className="font-medium text-primary underline">Register as an employer</Link> :
      <p className="text-muted-foreground">This page is awaiting publication.</p>}
  </InfoPage>;
}

export function ManagedPageAlias() {
  const { slug } = useParams();
  const settings = useSiteSettings();
  if (settings.isPending) return <p role="status" className="p-6">Loading page…</p>;
  const key = slug && (Object.keys(STATIC_CMS_PAGES) as StaticCmsKey[]).find((page) =>
    staticPageCmsSchema.safeParse(settings.data?.[`cms.${page}`]).data?.slug === slug);
  return key ? <Navigate replace to={STATIC_CMS_PATHS[key]} /> : <NotFoundState title="Page not found" links={[{ label: 'Home', to: '/' }]} />;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      <div className="space-y-3 text-muted-foreground [&_strong]:font-semibold [&_strong]:text-foreground">{children}</div>
    </section>
  );
}

export function AboutPage() {
  const copy = siteStaticCopySchema.safeParse(useSiteSettings().data?.['site.static_copy']).data;
  return (
    <InfoPage
      title="About DharamAiTech"
      crumb="About"
      description={copy?.about || 'DharamAiTech is a job discovery platform for India: fresher jobs, internships, experienced roles, remote work, government vacancies and hiring drives.'}
    >
      <Section title="What we do">
        <p>
          DharamAiTech helps people find the jobs they can apply for. Listings are organised by what matters when you decide:
          experience level, batch, location, salary when it is disclosed, and the last date to apply.
        </p>
        <p>
          Employers publish their own roles. DharamAiTech makes them easier to search and compare, and links every listing back to where
          you apply.
        </p>
      </Section>
      <Section title="How we work">
        <p>
          <strong>Browsing is free.</strong> You do not need an account to search or read listings. Saving jobs and job alerts use a
          free account.
        </p>
        <p>
          <strong>We never charge candidates.</strong> If a listing asks you to pay a fee to apply, report it.
        </p>
        <p>
          <strong>Employers start as pending.</strong> A company account is reviewed before its listings are shown as verified, so
          check the verified mark on each company.
        </p>
      </Section>
      <Section title="Where we are going">
        <p>
          Hiring news, career articles and company pages are growing. Anything not yet built is labelled as coming soon.
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Button asChild>
            <Link to={ROUTES.jobs}>
              Browse jobs <ArrowRightIcon />
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to={ROUTES.contact}>Contact us</Link>
          </Button>
        </div>
      </Section>
    </InfoPage>
  );
}

export function AdvertisePage() {
  return (
    <InfoPage
      title="Advertise with DharamAiTech"
      crumb="Advertise"
      description="Reach candidates searching for fresher, experienced, remote and government roles in India."
    >
      <Section title="Hiring on DharamAiTech">
        <p>
          Employers can register a company account, get it reviewed, and publish roles, internships and walk-in drives. Each listing
          shows its salary, experience, batch and deadline, so the candidates who apply are the ones you want.
        </p>
      </Section>
      <Section title="Sponsored placements">
        <p>
          Paid placements are not offered yet. When they are, they will be labelled as sponsored and will never replace the
          organic order of results.
        </p>
      </Section>
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link to={ROUTES.employerRegister}>
            Register as an employer <ArrowRightIcon />
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to={ROUTES.contact}>Talk to us about hiring</Link>
        </Button>
      </div>
    </InfoPage>
  );
}

export function PrivacyPolicyPage() {
  return (
    <InfoPage
      title="Privacy policy"
      crumb="Privacy policy"
      eyebrow="Legal"
      draft
      description="How DharamAiTech collects, uses and deletes personal information. This draft describes the features the platform runs today."
    >
      <Section title="What we collect">
        <p>
          <strong>Account details</strong> you give us when you register: name, email address and, if you add it, a phone number.
        </p>
        <p>
          <strong>Activity on your account</strong> such as saved jobs, applications you track and job alerts. Recently viewed jobs are
          kept only if you agree to personalisation.
        </p>
        <p>
          <strong>Technical data</strong> needed to run the service and keep it secure, such as sign-in sessions and rate-limit records.
        </p>
      </Section>
      <Section title="How we use it">
        <p>We use this information to run your account, show relevant jobs, send alerts you asked for and keep the service secure.</p>
      </Section>
      <Section title="Your choices">
        <p>You can export your account data and delete your account from your account settings. Deletion removes your personal data.</p>
      </Section>
      <Section title="Contact">
        <p>{SITE_CONTACT.supportNote}</p>
      </Section>
    </InfoPage>
  );
}

export function TermsOfServicePage() {
  return (
    <InfoPage
      title="Terms of service"
      crumb="Terms of service"
      eyebrow="Legal"
      draft
      description="The rules for using DharamAiTech. This draft is pending legal review and will be replaced before launch."
    >
      <Section title="Using DharamAiTech">
        <p>DharamAiTech lets you search and read job listings published by employers, and create an account to save jobs and set alerts.</p>
      </Section>
      <Section title="Listings">
        <p>
          Employers are responsible for their listings. DharamAiTech does not guarantee that a listing is accurate, current or leads to a
          job. You must not use DharamAiTech to post misleading, discriminatory or fee-based listings.
        </p>
      </Section>
      <Section title="Accounts">
        <p>You are responsible for keeping your sign-in details secure and for the activity on your account.</p>
      </Section>
      <Section title="Changes">
        <p>We may change these terms. The date of the latest change will be shown here.</p>
      </Section>
    </InfoPage>
  );
}

export function DisclaimerPage() {
  return (
    <InfoPage
      title="Disclaimer"
      crumb="Disclaimer"
      eyebrow="Legal"
      draft
      description="Important limits on the information shown on DharamAiTech. Read this before you apply or pay anything."
    >
      <Section title="Information from employers">
        <p>
          Job details, salaries, dates and eligibility come from the employer. DharamAiTech copies them and does not verify every
          detail. Always confirm against the official notification or the employer’s own page.
        </p>
      </Section>
      <Section title="No fees">
        <p>
          Applying for a job through DharamAiTech is free. Never pay anyone to get a job, a walk-in place or an interview. If a listing asks
          for payment, <Link className="text-primary hover:underline" to={ROUTES.reportJob}>report it</Link>.
        </p>
      </Section>
      <Section title="Government listings">
        <p>
          For government and PSU recruitment, the official notification is the authority. Where a listing links to one, check the
          eligibility, fee and deadline there.
        </p>
      </Section>
    </InfoPage>
  );
}

const FAQ_ITEMS: { q: string; a: ReactNode }[] = [
  {
    q: 'Do I need an account to browse jobs?',
    a: 'No. You can search, filter and read every listing without signing up. An account is needed to save jobs and set job alerts.',
  },
  {
    q: 'Does DharamAiTech charge candidates?',
    a: 'No. Candidates are never charged. If a listing asks you to pay a fee, report it from the listing page.',
  },
  {
    q: 'What does batch eligibility mean?',
    a: (
      <>
        A batch is the graduating year an employer is hiring from. Batch pages list every opening that names a year, and you can read
        more in our <Link className="text-primary hover:underline" to={ROUTES.articles}>articles</Link>.
      </>
    ),
  },
  {
    q: 'Why does a salary say “Not disclosed”?',
    a: 'The employer did not publish a range. Jobs that do disclose pay appear in Highest paying, and undisclosed roles are listed after them.',
  },
  {
    q: 'How are deadlines shown?',
    a: 'Each listing shows its last date to apply, and listings with a deadline within a week are marked. Use Closing soon to see them first.',
  },
  {
    q: 'How do I save a job or set an alert?',
    a: 'Sign in, then use the bookmark on any job card. Alerts are managed from your dashboard.',
  },
  {
    q: 'Can I search by location, skill or company?',
    a: (
      <>
        Yes. Use the search at the top of any page or press Ctrl K (Cmd K on macOS). You can also browse by{' '}
        <Link className="text-primary hover:underline" to={ROUTES.companies}>company</Link>, city and category.
      </>
    ),
  },
  {
    q: 'How do employers post jobs?',
    a: 'Register an employer account from the Advertise page. Your company is reviewed before its listings are shown as verified.',
  },
  {
    q: 'What if a job is wrong or no longer open?',
    a: (
      <>
        Report it using the <Link className="text-primary hover:underline" to={ROUTES.reportJob}>report a job</Link> page. Listings past their
        last date are removed from search.
      </>
    ),
  },
];

export function FaqPage() {
  const custom = siteFaqSchema.safeParse(useSiteSettings().data?.['site.faq']).data ?? [];
  const questions = [...FAQ_ITEMS, ...custom.map(({ question, answer }) => ({ q: question, a: answer }))];
  return (
    <InfoPage title="Frequently asked questions" crumb="FAQ" eyebrow="Help" description="Answers to the questions candidates and employers ask most often.">
      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {questions.map((item, index) => (
          <li key={`${index}-${item.q}`}>
            <details className="group px-5 py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium outline-none focus-visible:text-primary">
                {item.q}
                <span aria-hidden className="text-muted-foreground transition-transform group-open:rotate-45">+</span>
              </summary>
              <div className="pt-3 text-muted-foreground">{item.a}</div>
            </details>
          </li>
        ))}
      </ul>
    </InfoPage>
  );
}

export function ContactPage() {
  const copy = siteStaticCopySchema.safeParse(useSiteSettings().data?.['site.static_copy']).data;
  return (
    <InfoPage title="Contact DharamAiTech" crumb="Contact" eyebrow="Help" description={copy?.contact || SITE_CONTACT.supportNote}>
      <Card className="flex items-start gap-4 p-6">
        <MailIcon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <div className="space-y-1">
          <p className="font-semibold">Email support</p>
          {SITE_CONTACT.supportEmail ? (
            <a className="text-primary hover:underline" href={`mailto:${SITE_CONTACT.supportEmail}`}>
              {SITE_CONTACT.supportEmail}
            </a>
          ) : (
            <p className="text-muted-foreground">
              <Badge variant="secondary">Coming soon</Badge> The support mailbox opens at launch.
            </p>
          )}
        </div>
      </Card>
      <Section title="Before you write">
        <p>
          Many questions are answered in the <Link className="text-primary hover:underline" to={ROUTES.faq}>FAQ</Link>. To report a
          listing, use the <Link className="text-primary hover:underline" to={ROUTES.reportJob}>report a job</Link> page so we get the job
          reference.
        </p>
      </Section>
    </InfoPage>
  );
}

const REASON_LABELS: Record<ReportReason, string> = {
  suspicious_company: 'Suspicious company', fraudulent_recruitment: 'Fraudulent recruitment', inappropriate_content: 'Inappropriate content',
  fake_or_scam: 'Fake or misleading company',
  asks_for_payment: 'Asks me to pay a fee',
  expired: 'Position is closed, filled or expired',
  incorrect_details: 'Wrong salary, location or eligibility',
  duplicate: 'Duplicate of another listing',
  broken_link: 'Apply link does not work',
  other: 'Something else',
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Accepts a bare slug or a pasted listing address (…/jobs/<slug>). Returns null when neither gives a valid slug. */
function jobSlugFromInput(raw: string): string | null {
  const trimmed = raw.trim();
  const fromUrl = /\/(?:jobs|companies|articles)\/([^/?#\s]+)/.exec(trimmed);
  const candidate = (fromUrl ? fromUrl[1]! : trimmed).toLowerCase();
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(candidate) ? candidate : null;
}

type ReportField = 'job' | 'reason' | 'details' | 'email';

export function ReportJobPage() {
  const [params] = useSearchParams();
  const defaultSection = params.get('type');
  const [section, setSection] = useState<'jobs' | 'companies' | 'articles'>(defaultSection === 'companies' || defaultSection === 'articles' ? defaultSection : 'jobs');
  const [jobRef, setJobRef] = useState(params.get('job') ?? '');
  const [reason, setReason] = useState<ReportReason | ''>('');
  const [details, setDetails] = useState('');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<Partial<Record<ReportField, string>>>({});
  const [sentSlug, setSentSlug] = useState<string | null>(null);

  const report = useMutation({
    mutationFn: (v: { slug: string; body: JobReportInput }) => jobsService.reportJob(v.slug, v.body, section),
    onSuccess: (_data, v) => setSentSlug(v.slug),
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const slug = jobSlugFromInput(jobRef);
    const next: Partial<Record<ReportField, string>> = {};
    if (!slug) next.job = 'Enter the public page address or its slug.';
    if (!reason) next.reason = 'Choose the reason that fits best.';
    if (details.trim().length > 2000) next.details = 'Keep details under 2,000 characters.';
    if (email.trim() && !EMAIL_PATTERN.test(email.trim())) next.email = 'Enter a valid email address, or leave this empty.';
    setErrors(next);
    if (Object.keys(next).length > 0 || !slug || !reason) return;
    report.mutate({
      slug,
      body: { reason, details: details.trim() || undefined, reporterEmail: email.trim() || undefined },
    });
  };

  const failure =
    report.error instanceof ApiRequestError && report.error.isNotFound
      ? 'We could not find a listing at that address. Check the link and try again.'
      : report.error instanceof ApiRequestError && report.error.status === 429
        ? report.error.message
        : 'We could not send your report. Check your connection and try again.';

  const header = {
    title: 'Report a listing or content',
    crumb: 'Report content',
    eyebrow: 'Trust and safety',
    description: 'Tell us about a listing that looks wrong, asks for money, or is no longer open. Reports help us keep results trustworthy.',
  };

  if (sentSlug) {
    return (
      <InfoPage {...header}>
        <div role="status" className="flex gap-3 rounded-lg border border-primary/30 bg-primary-soft px-4 py-3 text-sm">
          <CheckIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <p>
            Thanks. We received your report for <span className="font-mono">{sentSlug}</span> and it is waiting for review. Submitting a
            report does not remove the listing by itself.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link to={'/' + section + '/' + sentSlug}>Back to the listing</Link>
        </Button>
      </InfoPage>
    );
  }

  return (
    <InfoPage {...header}>
      <div role="note" className="flex gap-3 rounded-lg border border-accent/50 bg-accent-soft px-4 py-3 text-sm text-accent-foreground">
        <FlagIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p>Reports are read by our team. Do not include passwords or bank details in a report.</p>
      </div>

      <form className="space-y-5" noValidate onSubmit={onSubmit}>
        <label className="block text-sm font-medium">Reported page<Select value={section} onChange={e => setSection(e.target.value as typeof section)}><option value="jobs">Job</option><option value="companies">Company</option><option value="articles">Article</option></Select></label>
        <div className="space-y-2">
          <label htmlFor="report-job" className="text-sm font-medium">
            Listing address or reference
          </label>
          <Input
            id="report-job"
            name="job"
            value={jobRef}
            onChange={(e) => setJobRef(e.target.value)}
            placeholder="e.g. python-developer-intern-acme or the full link"
            aria-invalid={Boolean(errors.job)}
            aria-describedby={errors.job ? 'report-job-error' : 'report-note'}
          />
          {errors.job ? (
            <p id="report-job-error" className="text-xs text-destructive">
              {errors.job}
            </p>
          ) : (
            <p id="report-note" className="text-xs text-muted-foreground">
              Paste the listing link, or the part after <span className="font-mono">/{section}/</span>.
            </p>
          )}
        </div>

        <div className="space-y-2">
          <label htmlFor="report-reason" className="text-sm font-medium">
            Reason
          </label>
          <Select
            id="report-reason"
            name="reason"
            value={reason}
            onChange={(e) => setReason(e.target.value as ReportReason | '')}
            aria-invalid={Boolean(errors.reason)}
            aria-describedby={errors.reason ? 'report-reason-error' : undefined}
          >
            <option value="">Choose a reason</option>
            {(Object.keys(REASON_LABELS) as ReportReason[]).map((r) => (
              <option key={r} value={r}>
                {REASON_LABELS[r]}
              </option>
            ))}
          </Select>
          {errors.reason && (
            <p id="report-reason-error" className="text-xs text-destructive">
              {errors.reason}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <label htmlFor="report-details" className="text-sm font-medium">
            Details <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <Textarea
            id="report-details"
            name="details"
            rows={5}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="What did you see? Include the company and anything that looks wrong."
            aria-invalid={Boolean(errors.details)}
          />
          {errors.details && <p className="text-xs text-destructive">{errors.details}</p>}
        </div>

        <div className="space-y-2">
          <label htmlFor="report-email" className="text-sm font-medium">
            Your email <span className="font-normal text-muted-foreground">(optional, only if you want a reply)</span>
          </label>
          <Input
            id="report-email"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={Boolean(errors.email)}
          />
          {errors.email && <p className="text-xs text-destructive">{errors.email}</p>}
        </div>

        {report.isError && (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={report.isPending}>
            {report.isPending ? 'Sending report…' : 'Submit report'}
          </Button>
          <Button asChild variant="outline">
            <Link to={jobSlugFromInput(jobRef) ? '/' + section + '/' + jobSlugFromInput(jobRef) : ROUTES.jobs}>Back to the listing</Link>
          </Button>
        </div>
      </form>
    </InfoPage>
  );
}
