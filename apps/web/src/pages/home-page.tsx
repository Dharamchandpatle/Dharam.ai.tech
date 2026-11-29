import { DiscoverySections } from '@/components/home/discovery-sections';
import { HomeHero } from '@/components/home/hero';
import { useDocumentTitle } from '@/hooks/use-document-title';

export default function HomePage() {
  useDocumentTitle();
  return (
    <>
      <HomeHero />
      <DiscoverySections />
    </>
  );
}
