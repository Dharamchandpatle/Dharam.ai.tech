import type { NotificationDTO, NotificationType } from '@jobsetu/shared';
import { useMutation } from '@tanstack/react-query';
import { BellIcon, CheckIcon, ClockIcon, ShieldAlertIcon, SirenIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { EmptyState, ErrorState } from '@/components/common/states';
import { DashboardHeader } from '@/components/dashboard/dashboard-layout';
import { Pagination } from '@/components/jobs/pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useInvalidateMe, useNotifications } from '@/hooks/use-me';
import { timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';
import { meService } from '@/services/me.service';

const ICONS: Partial<Record<NotificationType, typeof BellIcon>> = {
  job_alert: SirenIcon,
  saved_job_deadline: ClockIcon,
  security: ShieldAlertIcon,
};

function Item({ n }: { n: NotificationDTO }) {
  const invalidate = useInvalidateMe();
  const read = useMutation({ mutationFn: () => meService.readNotification(n.id), onSuccess: invalidate });
  const remove = useMutation({ mutationFn: () => meService.deleteNotification(n.id), onSuccess: invalidate });
  const Icon = ICONS[n.type] ?? BellIcon;
  const unread = !n.readAt;

  return (
    <li>
      <Card className={cn('flex gap-3 p-4', unread && 'border-primary/30 bg-primary/5')}>
        <Icon className={cn('mt-0.5 size-5 shrink-0', n.type === 'security' ? 'text-destructive' : 'text-primary')} />
        <div className="min-w-0 flex-1">
          {n.link ? (
            <Link to={n.link} onClick={() => unread && read.mutate()} className={cn('hover:text-primary', unread ? 'font-semibold' : 'font-medium')}>
              {n.title}
            </Link>
          ) : (
            <p className={unread ? 'font-semibold' : 'font-medium'}>{n.title}</p>
          )}
          {n.message && <p className="text-sm text-muted-foreground">{n.message}</p>}
          <p className="mt-1 text-xs text-muted-foreground">{timeAgo(n.createdAt)}</p>
        </div>
        <div className="flex items-start gap-1">
          {unread && (
            <Button variant="ghost" size="icon" onClick={() => read.mutate()} disabled={read.isPending} aria-label={`Mark "${n.title}" as read`} title="Mark as read"><CheckIcon /></Button>
          )}
          <Button variant="ghost" size="icon" onClick={() => remove.mutate()} disabled={remove.isPending} aria-label={`Delete "${n.title}"`} title="Delete"><Trash2Icon /></Button>
        </div>
      </Card>
    </li>
  );
}

export default function NotificationsPage() {
  useDocumentTitle('Notifications');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error, refetch } = useNotifications({ unread: unreadOnly || undefined, page });
  const invalidate = useInvalidateMe();
  const readAll = useMutation({ mutationFn: meService.readAllNotifications, onSuccess: invalidate });
  const unreadCount = data?.meta.unreadCount ?? 0;

  return (
    <>
      <DashboardHeader
        title="Notifications"
        description="Job alert matches, deadline reminders and security notices."
        actions={
          <>
            <Button variant="outline" aria-pressed={unreadOnly} onClick={() => { setUnreadOnly((v) => !v); setPage(1); }}>
              {unreadOnly ? 'Show all' : `Unread only${unreadCount ? ` (${unreadCount})` : ''}`}
            </Button>
            {unreadCount > 0 && <Button onClick={() => readAll.mutate()} disabled={readAll.isPending}><CheckIcon /> Mark all read</Button>}
          </>
        }
      />
      {isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <div className="space-y-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
      ) : !data?.items.length ? (
        <EmptyState
          title={unreadOnly ? 'No unread notifications' : 'No notifications yet'}
          description="Create a job alert or save jobs with deadlines and we’ll let you know when something needs your attention."
          action={!unreadOnly && <Button asChild variant="outline"><Link to="/dashboard/alerts">Set up a job alert</Link></Button>}
        />
      ) : (
        <>
          <ul className="space-y-2">{data.items.map((n) => <Item key={n.id} n={n} />)}</ul>
          <Pagination meta={data.meta.pagination} onPage={setPage} />
        </>
      )}
    </>
  );
}
