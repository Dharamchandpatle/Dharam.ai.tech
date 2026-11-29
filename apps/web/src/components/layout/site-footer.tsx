import { BRAND } from '@jobsetu/shared';
import { MailIcon } from 'lucide-react';
import { Link } from 'react-router';
import { Logo } from '@/components/brand/logo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { SEED_DATA_NOTICE, SITE_CONTACT, SOCIAL_LINKS } from '@/lib/site';
import { FOOTER_COMPANY_LINKS, FOOTER_JOB_LINKS, FOOTER_LEGAL_LINKS, FOOTER_SUPPORT_LINKS } from './nav-links';

type LinkItem = { label: string; to: string };

function FooterColumn({ title, links }: { title: string; links: readonly LinkItem[] }) {
  return (
    <nav aria-label={title}>
      <h2 className="mb-3 text-sm font-semibold text-foreground">{title}</h2>
      <ul className="space-y-2.5">
        {links.map((l) => (
          <li key={l.to}>
            <Link
              to={l.to}
              className="text-sm text-muted-foreground transition-colors hover:text-foreground hover:underline hover:underline-offset-4"
            >
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Newsletter is not wired to a mail service yet, so the form is visibly disabled rather than fake. */
function Newsletter() {
  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <MailIcon className="size-4 text-primary" aria-hidden /> Weekly jobs digest
        </h2>
        <Badge variant="secondary">Coming soon</Badge>
      </div>
      <p className="mt-1.5 text-sm text-muted-foreground">Fresh openings picked for your skills, once a week. No spam.</p>
      <form
        className="mt-4 flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => e.preventDefault()}
        aria-describedby="newsletter-status"
      >
        <label htmlFor="newsletter-email" className="sr-only">
          Email address
        </label>
        <Input id="newsletter-email" type="email" placeholder="you@example.com" disabled className="flex-1" />
        <Button type="submit" disabled>
          Subscribe
        </Button>
      </form>
      <p id="newsletter-status" className="mt-2 text-xs text-muted-foreground">
        Subscriptions open at launch. Job alerts for saved searches are available from your dashboard.
      </p>
    </div>
  );
}

function SocialLinks() {
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Social media">
      {SOCIAL_LINKS.map((s) => (
        <li key={s.label}>
          {s.href ? (
            <a href={s.href} target="_blank" rel="noopener noreferrer" className="rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-secondary">
              {s.label}
            </a>
          ) : (
            <span
              aria-disabled="true"
              title={`${s.label} channel: coming soon`}
              className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-md border border-dashed px-3 py-1.5 text-xs font-medium text-muted-foreground"
            >
              {s.label}
              <span className="text-[10px] uppercase tracking-wide">soon</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-20 border-t border-border bg-surface">
      <div className="mx-auto grid max-w-[1280px] gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1.3fr_2fr]">
        <div className="space-y-5">
          <Logo />
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground">{BRAND.description}</p>
          <p className="max-w-md text-sm text-muted-foreground">
            {BRAND.name} never charges candidates. If a listing asks you for money, report it from the listing page.
          </p>
          <Newsletter />
          <SocialLinks />
        </div>

        <div className="grid gap-8 sm:grid-cols-3">
          <FooterColumn title="Jobs" links={FOOTER_JOB_LINKS} />
          <FooterColumn title="Companies & updates" links={FOOTER_COMPANY_LINKS} />
          <div className="space-y-8">
            <FooterColumn title="Help & support" links={FOOTER_SUPPORT_LINKS} />
            <FooterColumn title="Legal" links={FOOTER_LEGAL_LINKS} />
            <div>
              <h2 className="mb-3 text-sm font-semibold text-foreground">Contact</h2>
              <p className="text-sm text-muted-foreground">{SITE_CONTACT.supportNote}</p>
              {SITE_CONTACT.supportEmail ? (
                <a href={`mailto:${SITE_CONTACT.supportEmail}`} className="mt-2 inline-block text-sm font-medium text-primary hover:underline">
                  {SITE_CONTACT.supportEmail}
                </a>
              ) : (
                <p className="mt-2 text-sm font-medium text-muted-foreground">Support email: coming soon</p>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-border">
        <div className="mx-auto flex max-w-[1280px] flex-col items-center gap-2 px-4 py-5 text-xs text-muted-foreground sm:flex-row sm:justify-between sm:px-6">
          <p>
            © {new Date().getFullYear()} {BRAND.name}. Made in India.
          </p>
          {import.meta.env.DEV && (
            <Badge variant="accent" className="font-normal">
              {SEED_DATA_NOTICE}
            </Badge>
          )}
        </div>
      </div>
    </footer>
  );
}
