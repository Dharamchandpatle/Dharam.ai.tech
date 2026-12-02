import { DiscoverySections } from '@/components/home/discovery-sections';
import { HomeHero } from '@/components/home/hero';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { brandingCmsSchema, homeCmsSchema, preferencesCmsSchema, siteSponsorshipSchema, type HomeCms } from '@jobsetu/shared';
import { useSiteSettings } from '@/hooks/use-site-settings';
import { Button } from '@/components/ui/button';
import { CmsHomeSections } from '@/components/home/cms-home-sections';
import { CmsBannerSlot } from '@/components/layout/cms-banner';
import { useSeo } from '@/hooks/use-seo';

export default function HomePage() {
  useDocumentTitle();
  const settings = useSiteSettings().data;
  const brand = brandingCmsSchema.safeParse(settings?.['cms.branding']).data;
  const prefs = preferencesCmsSchema.safeParse(settings?.['cms.preferences']).data;
  useSeo({ canonicalPath: '/', title: brand?.metaTitle || brand?.name || undefined, description: brand?.metaDescription || brand?.description || undefined });
  const sponsored = siteSponsorshipSchema.safeParse(settings?.['site.sponsorship']).data;
  const home = homeCmsSchema.safeParse(settings?.['cms.home']).data;
  return (
    <>
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6"><CmsBannerSlot placement="home_top" /></div>
      <HomeHero config={home?.hero} />
      {sponsored?.enabled && prefs?.features.promotions !== false && <section aria-label="Sponsored placement" className="mx-auto mt-8 max-w-[1280px] px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-5">
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Sponsored</p>
            <h2 className="text-lg font-semibold break-words">{sponsored.title}</h2>
            {sponsored.description && <p className="text-sm break-words text-muted-foreground">{sponsored.description}</p>}
          </div>
          <Button variant="outline" asChild><a href={sponsored.url} rel="sponsored noopener noreferrer" target="_blank">Learn more</a></Button>
        </div>
      </section>}
      {home ? <CmsHomeSections sections={home.sections} /> : <DiscoverySections />}
      {!home?.sections.some((item) => item.type === 'promotion' && item.enabled) &&
        <div className="mx-auto max-w-[1280px] px-4 sm:px-6"><CmsBannerSlot placement="home_sections" /></div>}
    </>
  );
}

export function HomeDraftPreview({ config, device }: { config: HomeCms; device: 'desktop' | 'tablet' | 'mobile' }) {
  return <div className="mx-auto w-full overflow-hidden rounded-xl border bg-background" style={{ maxWidth: device === 'mobile' ? 390 : device === 'tablet' ? 768 : 1280 }}>
    <HomeHero config={config.hero} />
    <CmsHomeSections sections={config.sections} preview={device} />
  </div>;
}
