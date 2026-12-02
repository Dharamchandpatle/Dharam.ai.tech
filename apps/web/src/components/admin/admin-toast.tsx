import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { CheckCircle2Icon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

const ToastContext = createContext<(message: string) => void>(() => undefined);

export const useAdminToast = () => useContext(ToastContext);

export function AdminToasts({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  return <ToastContext.Provider value={(message) => setToast({ message })}>
    {children}
    {toast && <div className="fixed inset-x-3 bottom-4 z-50 flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground shadow-lg sm:right-6 sm:left-auto sm:max-w-sm" role="status">
      <CheckCircle2Icon className="size-5 shrink-0 text-success" aria-hidden /><span className="min-w-0 flex-1">{toast.message}</span>
      <Button size="icon" variant="ghost" aria-label="Dismiss notification" onClick={() => setToast(null)}><XIcon /></Button>
    </div>}
  </ToastContext.Provider>;
}
