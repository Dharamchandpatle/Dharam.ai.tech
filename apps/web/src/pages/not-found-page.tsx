import { SearchIcon } from 'lucide-react';
import { Link } from 'react-router';
import { PageContainer } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { ROUTES } from '@/lib/routes';
import { useGlobalSearch } from '@/components/search/global-search';

const SUGGESTIONS = [
  { label: 'All jobs', to: ROUTES.jobs },
  { label: 'Fresher jobs', to: ROUTES.freshers },
  { label: 'Internships', to: ROUTES.internships },
  { label: 'Remote jobs', to: ROUTES.remote },
  { label: 'Government jobs', to: ROUTES.government },
  { label: 'Companies', to: ROUTES.companies },
  { label: 'Articles', to: ROUTES.articles },
];

export default function NotFoundPage() {
  useDocumentTitle('Page not found', 'The page you were looking for does not exist on DharamAiTech.');
  const { setOpen } = useGlobalSearch();
  return (
    <PageContainer width="prose" className="py-20 text-center">
      <p className="text-sm font-semibold uppercase tracking-wider text-primary">404</p>
      <h1 id="page-title" tabIndex={-1} className="mt-3 text-3xl font-semibold tracking-tight outline-none sm:text-4xl">
        This page doesn’t exist
      </h1>
      <p className="mt-3 text-muted-foreground">The link may be broken or the page may have moved. Try a search or one of these pages.</p>
      <div className="mt-6 flex justify-center">
        <Button onClick={() => setOpen(true)}>
          <SearchIcon /> Search DharamAiTech
        </Button>
      </div>
      <ul className="mt-8 flex flex-wrap justify-center gap-2">
        {SUGGESTIONS.map((s) => (
          <li key={s.to}>
            <Button asChild variant="outline" size="sm">
              <Link to={s.to}>{s.label}</Link>
            </Button>
          </li>
        ))}
      </ul>
    </PageContainer>
  );
}
