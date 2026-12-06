import { socialMediaCmsSchema } from '@jobsetu/shared';
import { CircleAlertIcon } from 'lucide-react';
import { Link } from 'react-router';
import { visibleSocialLinks } from '@/components/layout/floating-social-media';
import { Card } from '@/components/ui/card';
import { useSiteSettings } from '@/hooks/use-site-settings';

export function SocialSettingsNotice({ editor = false }: { editor?: boolean }) {
  const settings = useSiteSettings();
  const social = socialMediaCmsSchema.safeParse(settings.data?.['cms.social-media']).data;
  if (!settings.isSuccess || visibleSocialLinks(social, 'floating', 'desktop').length
    || visibleSocialLinks(social, 'floating', 'mobile').length) return null;

  return <Card className="mb-4 flex items-start gap-3 border-primary/35 bg-primary-soft p-3">
    <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <div className="space-y-1 text-sm">
      <h2 className="font-semibold">Floating social links need configuration</h2>
      <p>{social?.links.length
        ? 'Enable the floating sidebar and give an enabled profile a matching device and floating placement.'
        : 'Publish at least one enabled social profile with its official HTTPS URL.'}</p>
      {!editor && <Link className="font-medium underline underline-offset-4" to="/admin/content/edit/social-media">Open Social Media Settings</Link>}
    </div>
  </Card>;
}
