import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

interface Props {
  children: ReactNode;
  /** Label for the failed region, used in the fallback text. */
  label: string;
}
interface State {
  error: Error | null;
}

/**
 * Isolates one region of a page. If a section throws while rendering, the rest of the page keeps working.
 * Route-level failures are handled by the router's error element; this is for sections inside a page.
 */
export class SectionErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) console.error(`[${this.props.label}]`, error, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-8 text-center">
        <p className="font-medium">We couldn’t show {this.props.label}.</p>
        <p className="text-sm text-muted-foreground">The rest of the page still works. Try loading this section again.</p>
        <Button variant="outline" size="sm" onClick={() => this.setState({ error: null })}>
          Try again
        </Button>
      </div>
    );
  }
}
