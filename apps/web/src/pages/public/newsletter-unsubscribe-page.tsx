import { useMutation } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { apiRequest } from '@/services/api-client';

export default function NewsletterUnsubscribePage() {
  useDocumentTitle('Unsubscribe from weekly jobs');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const unsubscribe = useMutation({ mutationFn: () => apiRequest('/api/v1/notifications/unsubscribe', { method: 'POST', body: { token } }) });
  return <div className="mx-auto max-w-xl px-4 py-16"><Card className="space-y-4 p-6">
    <h1 className="text-2xl font-semibold">Unsubscribe from the weekly jobs digest</h1>
    {unsubscribe.isSuccess ? <p role="status">You are unsubscribed.</p> : token ? <Button onClick={() => unsubscribe.mutate()} disabled={unsubscribe.isPending}>Confirm unsubscribe</Button> : <p>This link is missing a subscription token.</p>}
    {unsubscribe.isError && <p role="alert" className="text-destructive">{unsubscribe.error.message}</p>}
    <Button asChild variant="outline"><Link to="/jobs">Browse jobs</Link></Button>
  </Card></div>;
}
