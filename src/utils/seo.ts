export interface RouteMeta {
  title: string;
  description: string;
}

const DEFAULT_META: RouteMeta = {
  title: 'AUVRENTA — Financial Management Platform',
  description:
    'Clarity in Finance. Confidence in Every Decision. A unified financial workspace for treasury, cash flow analytics, portfolios, and financial operations.',
};

export const ROUTE_META_MAP: Record<string, RouteMeta> = {
  '/': {
    title: 'Financial Overview · AUVRENTA',
    description:
      'Real-time treasury KPIs, financial health gauge, revenue trajectory, and multi-account liquidity overview.',
  },
  '/dashboard': {
    title: 'Financial Overview · AUVRENTA',
    description:
      'Real-time treasury KPIs, financial health gauge, revenue trajectory, and multi-account liquidity overview.',
  },
  '/login': {
    title: 'Sign In · AUVRENTA',
    description:
      'Access your Auvrenta unified financial workspace, cash flow analytics, and portfolio telemetry.',
  },
  '/register': {
    title: 'Create Workspace · AUVRENTA',
    description:
      'Provision an Auvrenta financial management workspace with starter multi-account ledger data.',
  },
  '/privacy': {
    title: 'Privacy Policy · AUVRENTA',
    description:
      'How Auvrenta collects, stores, and protects account telemetry, cookies, and corporate financial records.',
  },
  '/terms': {
    title: 'Terms & Conditions · AUVRENTA',
    description:
      'Platform usage terms, simulated treasury disclosures, intellectual property, and service governance for Auvrenta.',
  },
  '/accounts': {
    title: 'Accounts & Treasury Vaults · AUVRENTA',
    description:
      'Manage operating, reserve, investment, and credit accounts with live balances and CSV statements.',
  },
  '/transactions': {
    title: 'Transactions & Ledger · AUVRENTA',
    description:
      'Filter, inspect, reconcile, and record corporate ledger transactions in integer-cent precision.',
  },
  '/payments': {
    title: 'Payments & Transfers · AUVRENTA',
    description:
      'Model internal liquidity transfers, vendor payouts, and recurring treasury schedules.',
  },
  '/investments': {
    title: 'Investments & Portfolio · AUVRENTA',
    description:
      'Monitor ETFs, equities, fixed-income allocations, benchmark returns, and watchlist assets.',
  },
  '/clients': {
    title: 'Clients Directory · AUVRENTA',
    description:
      'Track institutional and corporate client mandates, assets under management, and onboarding status.',
  },
  '/analytics': {
    title: 'Analytics & Platform Telemetry · AUVRENTA',
    description:
      'Executive P&L analytics, cash flow velocity, exportable reports, and live site Web Vitals telemetry.',
  },
  '/treasury': {
    title: 'Treasury Dashboard & Liquidity · AUVRENTA',
    description:
      'Live multi-account liquidity metrics, monthly and quarterly cash flow analysis, and cash runway forecasting.',
  },
  '/workspace': {
    title: 'Financial Workspace · AUVRENTA',
    description:
      'Coordinate month-end close, audit prep, and compliance milestones across a Kanban financial board.',
  },
  '/network': {
    title: 'Global Network Map · AUVRENTA',
    description:
      'Interactive global offices map displaying regional headquarters, branches, and liquidity hubs.',
  },
  '/assistant': {
    title: 'AUVRENTA AI · Financial Assistant',
    description:
      'Ask natural-language questions grounded in your verified Auvrenta ledger data.',
  },
  '/tools': {
    title: 'Financial Tools & Calculators · AUVRENTA',
    description:
      'EMI, SIP, compound interest, FX conversion, tax estimator, and persisted monthly budget planner.',
  },
  '/help': {
    title: 'Help Centre & Support · AUVRENTA',
    description:
      'Platform guides, FAQs, keyboard shortcuts, and in-app support ticketing for Auvrenta.',
  },
  '/settings': {
    title: 'Workspace Settings · AUVRENTA',
    description:
      'Manage personal profile, corporate details, theme appearance, security controls, and data exports.',
  },
  '/automations': {
    title: 'Treasury Automations · AUVRENTA',
    description:
      'Configure liquidity threshold alerts, scheduled digests, and manual ledger automation rules.',
  },
};

export function resolveRouteMeta(pathname: string): RouteMeta {
  if (pathname.startsWith('/pay/')) {
    return {
      title: 'Checkout · AUVRENTA FINANCIAL',
      description: 'Complete an authorized Auvrenta payment request or collection checkout.',
    };
  }
  if (pathname.startsWith('/accounts/')) {
    return {
      title: 'Account Statement & Ledger · AUVRENTA',
      description: 'Inspect account balance history, recent transactions, and CSV statement downloads.',
    };
  }
  return ROUTE_META_MAP[pathname] || DEFAULT_META;
}
