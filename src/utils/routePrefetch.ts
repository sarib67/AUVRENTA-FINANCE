const ROUTE_LOADERS: Record<string, () => Promise<unknown>> = {
  '/': () => import('../pages/DashboardPage'),
  '/dashboard': () => import('../pages/DashboardPage'),
  '/accounts': () => import('../pages/AccountsPage'),
  '/transactions': () => import('../pages/TransactionsPage'),
  '/payments': () => import('../pages/PaymentsPage'),
  '/investments': () => import('../pages/InvestmentsPage'),
  '/clients': () => import('../pages/ClientsPage'),
  '/analytics': () => import('../pages/AnalyticsPage'),
  '/treasury': () => import('../pages/TreasuryPage'),
  '/workspace': () => import('../pages/WorkspacePage'),
  '/automations': () => import('../pages/AutomationsPage'),
  '/network': () => import('../pages/NetworkMapPage'),
  '/mail': () => import('../pages/MailWorkspacePage'),
  '/assistant': () => import('../pages/AssistantPage'),
  '/tools': () => import('../pages/ToolsPage'),
  '/help': () => import('../pages/HelpPage'),
  '/settings': () => import('../pages/SettingsPage'),
};

const prefetchedPaths = new Set<string>();

/**
 * Deduplicated route chunk prefetcher triggered on nav link hover/focus
 * so page transitions feel instantaneous instead of stalling on click.
 */
export function prefetchRoute(path: string): void {
  const normalized = path.split('?')[0].split('#')[0] || '/';
  if (prefetchedPaths.has(normalized)) return;
  const loader = ROUTE_LOADERS[normalized];
  if (!loader) return;
  prefetchedPaths.add(normalized);
  void loader().catch(() => {
    // Allow retry if a transient network glitch interrupted prefetching
    prefetchedPaths.delete(normalized);
  });
}
