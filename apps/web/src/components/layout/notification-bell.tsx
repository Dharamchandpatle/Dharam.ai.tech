import { BellIcon } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { useUnreadCount } from '@/hooks/use-me';

export function NotificationBell() {
  const { data: count = 0 } = useUnreadCount();
  const label = count ? `Notifications, ${count} unread` : 'Notifications';
  return (
    <Button asChild variant="ghost" size="icon" className="relative">
      <Link to="/dashboard/notifications" aria-label={label} title={label}>
        <BellIcon />
        {count > 0 && (
          <span className="absolute right-1.5 top-1.5 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-4 text-primary-foreground">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </Link>
    </Button>
  );
}
