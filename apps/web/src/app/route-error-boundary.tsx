import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { Button } from '@/components/ui/button';

/** Last-resort boundary for render errors and failed chunk loads (e.g. after a deploy). */
export function RouteErrorBoundary() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : 'Unknown error';
  const isChunkError = error instanceof Error && /dynamically imported module|Loading chunk/i.test(error.message);

  return (
    <div className="mx-auto flex min-h-svh max-w-xl flex-col items-center justify-center px-4 text-center">
      <h1 className="text-2xl font-semibold">
        {isChunkError ? 'A new version is available' : 'Something went wrong'}
      </h1>
      <p className="mt-2 text-muted-foreground">
        {isChunkError ? 'Reload the page to get the latest version.' : message}
      </p>
      <div className="mt-6 flex gap-2">
        <Button onClick={() => window.location.reload()}>Reload</Button>
        <Button asChild variant="outline">
          <Link to="/" reloadDocument>Home</Link>
        </Button>
      </div>
    </div>
  );
}
