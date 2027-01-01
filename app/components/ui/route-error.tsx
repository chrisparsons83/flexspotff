import { useRouteError } from '@remix-run/react';
import { EmptyState } from '~/components/ui/empty-state';
import { errorPage } from '~/utils/error-page';

/**
 * What went wrong with a page, for a layout whose ErrorBoundary keeps its own
 * header and tabs around it.
 */
export function RouteError() {
  const { title, message, detail } = errorPage(useRouteError());

  return (
    <>
      <EmptyState title={title}>{message}</EmptyState>
      {detail && import.meta.env.DEV && (
        <p className='font-mono text-sm text-muted-foreground'>{detail}</p>
      )}
    </>
  );
}
