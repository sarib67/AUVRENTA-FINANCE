export type LearningLevel = 'beginner' | 'intermediate' | 'advanced';
export type TourStatus = 'not_started' | 'in_progress' | 'paused' | 'completed' | 'skipped';
export type WorkspaceOnboardingType = 'personal' | 'business' | 'freelance' | 'other';

export interface WorkspaceOnboardingState {
  welcome_seen: boolean;
  wizard_completed: boolean;
  wizard_step: number;
  workspace_type: WorkspaceOnboardingType;
  tour_status: TourStatus;
  tour_step: number;
  completed_tutorials: string[];
  skipped_tutorials: string[];
  dismissed_checklist_items: string[];
  checklist_collapsed: boolean;
  checklist_dismissed: boolean;
  learning_level: LearningLevel;
  last_visited_tutorial: string | null;
  visited_modules: string[];
  updated_at: string;
}

export const DEFAULT_CLIENT_ONBOARDING_STATE: WorkspaceOnboardingState = {
  welcome_seen: true,
  wizard_completed: true,
  wizard_step: 1,
  workspace_type: 'business',
  tour_status: 'not_started',
  tour_step: 0,
  completed_tutorials: [],
  skipped_tutorials: [],
  dismissed_checklist_items: [],
  checklist_collapsed: false,
  checklist_dismissed: false,
  learning_level: 'beginner',
  last_visited_tutorial: null,
  visited_modules: [],
  updated_at: '',
};

export interface TourStep {
  id: string;
  stepNumber: number;
  title: string;
  selector: string;
  fallbackSelector?: string;
  route: string;
  moduleId: string;
  summary: Record<LearningLevel, string>;
  tip: string;
  example?: string;
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'tour-dashboard',
    stepNumber: 1,
    title: 'Your Dashboard',
    selector: '[data-tour="nav-dashboard"]',
    fallbackSelector: '[data-tour="dashboard-overview"]',
    route: '/',
    moduleId: 'dashboard',
    summary: {
      beginner:
        'This is your financial overview. Monitor your balances, income, expenses, recent transactions, and key alerts from one calm workspace.',
      intermediate:
        'Use the Dashboard to compare cash flow across 7D, 30D, 90D, and 12M windows, inspect your Financial Health Score, and jump straight to action items.',
      advanced:
        'The overview aggregates ledger-authoritative metrics via REST and real-time WebSocket updates. Scope filters recalculate all KPIs dynamically.',
    },
    tip: 'Displayed figures always reflect the accounts and data stored in your active workspace.',
    example: 'Try switching between 30D and 12M timeframes to see how net margin shifts over time.',
  },
  {
    id: 'tour-workspace',
    stepNumber: 2,
    title: 'Workspace Switcher',
    selector: '[data-tour="workspace-switcher"]',
    route: '/',
    moduleId: 'workspace',
    summary: {
      beginner:
        'A workspace keeps each set of accounts, tasks, and reports neatly separated — for example, Personal vs Business.',
      intermediate:
        'Switch between workspaces anytime or create a new isolated workspace without mixing ledgers, budgets, or onboarding progress.',
      advanced:
        'Every workspace carries its own scoped currency, tasks, locations, and onboarding state stored cleanly on the backend.',
    },
    tip: 'Each workspace remembers your tutorial progress separately.',
  },
  {
    id: 'tour-accounts',
    stepNumber: 3,
    title: 'Accounts & Balances',
    selector: '[data-tour="nav-accounts"]',
    route: '/accounts',
    moduleId: 'accounts',
    summary: {
      beginner:
        'Accounts hold your operating cash, savings reserves, investments, or credit lines. Add an account to start tracking balances.',
      intermediate:
        'Inspect running balance history per vault, filter by account type, and export formatted CSV statements directly from any account card.',
      advanced:
        'All balances are persisted in integer cents to eliminate floating-point rounding drift across multi-currency ledgers.',
    },
    tip: 'Auvrenta never asks for your bank password or card CVV to track a ledger account.',
  },
  {
    id: 'tour-transactions',
    stepNumber: 4,
    title: 'Transactions & Ledger',
    selector: '[data-tour="nav-transactions"]',
    route: '/transactions',
    moduleId: 'transactions',
    summary: {
      beginner:
        'Every incoming payment and outgoing expense appears here. Search, filter by date or status, and open any row to see full details.',
      intermediate:
        'Combine status filters (completed, pending, failed) with category tags and date windows to reconcile ledger activity in seconds.',
      advanced:
        'All edits and entries invalidate per-user analytics caches atomically and propagate live updates across open views.',
    },
    tip: 'Pending entries represent activity initiated but not yet finalized.',
  },
  {
    id: 'tour-payments',
    stepNumber: 5,
    title: 'Payments Centre',
    selector: '[data-tour="nav-payments"]',
    route: '/payments',
    moduleId: 'payments',
    summary: {
      beginner:
        'Send or receive simulated transfers, manage recipients (beneficiaries), track invoices, and schedule recurring payments safely.',
      intermediate:
        'Use approval policies, fee previews, recurring frequencies, and refunds inside the guided ledger workflow before reviewing statuses.',
      advanced:
        'Payments run on a state-guarded SQLite ledger with audit logs and status history. Demo mode never moves real money.',
    },
    tip: 'DEMO MODE — No real money is moved when practicing inside Auvrenta.',
  },
  {
    id: 'tour-analytics',
    stepNumber: 6,
    title: 'Analytics & Reports',
    selector: '[data-tour="nav-analytics"]',
    route: '/analytics',
    moduleId: 'analytics',
    summary: {
      beginner:
        'Visual charts turn your raw numbers into clear stories — showing whether income beats expenses and where your money goes.',
      intermediate:
        'Filter cash flow by category tags, compare forecast scenarios, and inspect automated anomaly alerts and AI risk summaries.',
      advanced:
        'Forecast curves pair deterministic runway calculations with optional server-side Gemini risk briefings (only when AI consent is enabled).',
    },
    tip: 'Hover any chart bar or line point to inspect exact values and comparisons.',
  },
  {
    id: 'tour-dock',
    stepNumber: 7,
    title: 'Utility Dock & AI Assistant',
    selector: '[data-tour="sidebar-dock"]',
    route: '/',
    moduleId: 'assistant',
    summary: {
      beginner:
        'This floating dock gives quick access to your Workspace Kanban board, Network Map, Mail & Cloud, AUVRENTA AI Assistant, Financial Tools, and Settings.',
      intermediate:
        'Expand the dock anytime for full labels, press Ctrl/Cmd + K for instant search, or toggle light/dark mode at the bottom.',
      advanced:
        'AUVRENTA AI reads authoritative workspace summaries on the server — and never executes financial transactions on its own.',
    },
    tip: 'Press Ctrl + K (or Cmd + K on Mac) from anywhere to jump to any page or record.',
  },
  {
    id: 'tour-help',
    stepNumber: 8,
    title: 'Permanent Help & Guidance',
    selector: '[data-tour="contextual-help-trigger"]',
    route: '/',
    moduleId: 'help',
    summary: {
      beginner:
        'Click this "?" button on any page whenever you feel unsure. It explains the exact page you are viewing and lets you restart this tour anytime.',
      intermediate:
        'Switch between Beginner, Intermediate, and Advanced guidance levels, open step-by-step tutorials, or look up financial terms instantly.',
      advanced:
        'Context-aware help tracks completed tutorials per workspace so your team can jump straight to advanced workflows when ready.',
    },
    tip: 'You are never locked in — close or reopen guidance whenever you need it.',
  },
];

export interface ModuleTutorial {
  id: string;
  title: string;
  shortTitle: string;
  category: string;
  route: string;
  routeLabel: string;
  estimatedMinutes: number;
  simulationNotice?: string;
  whatItIs: string;
  whyUseIt: string;
  whereToFind: string;
  howToSteps: { title: string; detail: string }[];
  practicalExample: string;
  rememberPoints: string[];
  completionMessage: string;
  levelNotes: Record<LearningLevel, string>;
}

export const MODULE_TUTORIALS: ModuleTutorial[] = [
  {
    id: 'dashboard',
    title: 'Dashboard Overview',
    shortTitle: 'Dashboard',
    category: 'Dashboard',
    route: '/',
    routeLabel: 'Open Dashboard',
    estimatedMinutes: 3,
    whatItIs:
      'Your central financial home screen combining balances, income vs expenses, recent activity, analytics highlights, and upcoming tasks.',
    whyUseIt:
      'Check the overall health of your workspace in under 30 seconds without opening multiple reports.',
    whereToFind: 'Click "Dashboard" in the top floating navigation bar or the Auvrenta logo.',
    howToSteps: [
      {
        title: 'Choose a timeframe',
        detail: 'Pick 7D, 30D, 90D, or 12M to adjust the period for your income, expense, and cash flow charts.',
      },
      {
        title: 'Review your account scope',
        detail: 'Use the account dropdown in the top right to focus on one specific account or view all accounts together.',
      },
      {
        title: 'Inspect recent transactions & alerts',
        detail: 'Scan the latest activity list and open the bell icon to catch pending payments or automation alerts.',
      },
      {
        title: 'Track your setup checklist',
        detail: 'Follow the Getting Started checklist directly below your overview to complete onboarding at your own pace.',
      },
    ],
    practicalExample:
      'If your 30D expenses jump higher than usual, switch to 90D to see whether it is a one-time bill or a recurring monthly increase.',
    rememberPoints: [
      'Every number shown depends strictly on the accounts and transactions inside your active workspace.',
      'Use the theme button in the dock to switch between light and dark appearances anytime.',
    ],
    completionMessage: 'You now know how to read your Auvrenta Dashboard at a glance.',
    levelNotes: {
      beginner: 'Start with three numbers first: total balance, income, and expenses.',
      intermediate: 'Watch your Financial Health Score and net margin trend across consecutive periods.',
      advanced: 'Use keyboard shortcut Ctrl/Cmd + K from the Dashboard to jump directly to scoped records.',
    },
  },
  {
    id: 'accounts',
    title: 'Accounts & Balances',
    shortTitle: 'Accounts',
    category: 'Account Management',
    route: '/accounts',
    routeLabel: 'Open Accounts',
    estimatedMinutes: 4,
    whatItIs:
      'A directory of your financial accounts — such as operating checking, savings reserves, investments, fixed deposits, or credit lines.',
    whyUseIt:
      'Keep every balance organized in one ledger so your totals, cash flow, and reports stay accurate.',
    whereToFind: 'Click "Accounts" in the top floating navigation bar.',
    howToSteps: [
      {
        title: 'Open Accounts',
        detail: 'Navigate to Accounts from the top navigation bar to see your active ledger accounts.',
      },
      {
        title: 'Select Add / New Account',
        detail: 'Click the Add Account button to create a new record.',
      },
      {
        title: 'Enter basic details',
        detail: 'Add an account name, type (Checking, Savings, Investment, etc.), institution label, currency, and opening balance.',
      },
      {
        title: 'Review and save',
        detail: 'Double-check your figures and save. Your new balance immediately appears on your dashboard.',
      },
      {
        title: 'View history or export',
        detail: 'Click any account card to inspect its running balance trajectory, edit details, archive, or download a CSV statement.',
      },
    ],
    practicalExample:
      'Create a separate "Tax Reserve" savings account with an opening balance of $10,000 so tax funds never look like spendable operating cash.',
    rememberPoints: [
      'Auvrenta never asks for your bank login password or card CVV.',
      'Manual ledger accounts are clearly separated from any external connected service.',
      'You can edit or remove accounts only where your workspace permissions allow.',
    ],
    completionMessage: 'You are ready to create and organize your financial accounts.',
    levelNotes: {
      beginner: 'Even one operating account is enough to start tracking cash flow.',
      intermediate: 'Group accounts by purpose (Operating, Reserves, Investments) for cleaner cash scoping.',
      advanced: 'All monetary values are stored in integer cents to guarantee zero floating-point drift.',
    },
  },
  {
    id: 'transactions',
    title: 'Transactions & Ledger',
    shortTitle: 'Transactions',
    category: 'Transactions',
    route: '/transactions',
    routeLabel: 'Open Transactions',
    estimatedMinutes: 3,
    whatItIs:
      'The complete line-by-line record of money coming in (income) and money going out (expenses or transfers).',
    whyUseIt:
      'Verify every charge, find past receipts quickly, catch duplicate entries, and export clean records for accounting.',
    whereToFind: 'Click "Transactions" in the top navigation bar.',
    howToSteps: [
      {
        title: 'Search by keyword',
        detail: 'Type a vendor name, reference code, or description into the search box to find specific entries.',
      },
      {
        title: 'Filter by date & status',
        detail: 'Narrow results to Completed, Pending, or Failed transactions inside a chosen date window.',
      },
      {
        title: 'Open transaction details',
        detail: 'Click any transaction row to inspect its category, account, payment method, and notes.',
      },
      {
        title: 'Record or export entries',
        detail: 'Use the Add Entry action to record a transaction, or export your filtered ledger as a CSV report.',
      },
    ],
    practicalExample:
      'Filter to "Pending" status every Friday to quickly check which vendor payments or client deposits have not yet settled.',
    rememberPoints: [
      'Pending transactions are initiated but not yet finalized.',
      'Categorizing expenses accurately powers better Analytics charts and budget alerts.',
    ],
    completionMessage: 'You can now search, filter, review, and export your transaction history.',
    levelNotes: {
      beginner: 'Think of Transactions like a digital receipt book sorted newest first.',
      intermediate: 'Combine category tags and status filters before exporting monthly close CSVs.',
      advanced: 'Every ledger mutation broadcasts live balance refreshes via WebSocket.',
    },
  },
  {
    id: 'payments',
    title: 'Payments & Transfers',
    shortTitle: 'Payments',
    category: 'Payments',
    route: '/payments',
    routeLabel: 'Open Payments',
    estimatedMinutes: 5,
    simulationNotice: 'DEMO MODE — NO REAL MONEY IS MOVED. All payment flows model ledger entries locally inside your workspace.',
    whatItIs:
      'A guided centre for sending money, receiving payment requests, managing beneficiaries, scheduling recurring payouts, handling refunds, and tracking statuses.',
    whyUseIt:
      'Plan cash outflows cleanly, keep vendor details organized, and verify every payment before recording it.',
    whereToFind: 'Click "Payments" in the top floating navigation bar.',
    howToSteps: [
      {
        title: 'Select the recipient',
        detail: 'Pick an existing beneficiary, add a new recipient, or choose an internal account for a transfer.',
      },
      {
        title: 'Enter the payment amount',
        detail: 'Type the exact amount and choose the currency. Any applicable fee preview is shown clearly.',
      },
      {
        title: 'Select the payment method',
        detail: 'Choose the funding account and transfer rail (such as internal transfer, ACH, or wire modeling).',
      },
      {
        title: 'Review the payment information',
        detail: 'Verify recipient, amount, date, and optional recurring schedule before proceeding.',
      },
      {
        title: 'Confirm the action',
        detail: 'Submit to create the simulated ledger record (or queue it for approval if above your threshold).',
      },
      {
        title: 'Track the payment status',
        detail: 'Monitor status changes (Pending, Processing, Completed, Refunded) directly inside Payment History.',
      },
    ],
    practicalExample:
      'Schedule a recurring monthly rent transfer on the 1st of each month so upcoming obligations are reflected cleanly in your forecast.',
    rememberPoints: [
      'DEMO MODE — NO REAL MONEY IS MOVED inside this tutorial or simulation ledger.',
      'Never initiate a real external payment as part of learning.',
      'Refunds preserve the original audit trail rather than deleting past history.',
    ],
    completionMessage: 'You have completed the guided Payments walkthrough safely.',
    levelNotes: {
      beginner: 'Practice creating a beneficiary and reviewing the confirmation screen without worrying — no real funds move.',
      intermediate: 'Explore Payment Requests, Scheduled Payments, and Invoices inside the Payments tabs.',
      advanced: 'Configure approval thresholds and daily limits inside Payments Security settings.',
    },
  },
  {
    id: 'investments',
    title: 'Investments & Portfolio',
    shortTitle: 'Investments',
    category: 'Investments',
    route: '/investments',
    routeLabel: 'Open Investments',
    estimatedMinutes: 3,
    whatItIs:
      'Your portfolio overview showing holdings, asset allocation, cost basis, estimated performance, and historical trends.',
    whyUseIt:
      'See how your assets are balanced across equities, bonds, cash, or other holdings without spreadsheets.',
    whereToFind: 'Click "Investments" in the top floating navigation bar.',
    howToSteps: [
      {
        title: 'Review total portfolio value',
        detail: 'Check your overall holdings total alongside unrealized gain or loss.',
      },
      {
        title: 'Inspect allocation breakdown',
        detail: 'Verify whether any single asset class makes up more of your portfolio than intended.',
      },
      {
        title: 'Open individual positions',
        detail: 'Review quantity, cost basis, and historical movement for each recorded asset.',
      },
    ],
    practicalExample:
      'If equities grow to 70% of your portfolio when your target is 65%, an Allocation Drift automation can alert you.',
    rememberPoints: [
      'Check whether entries are manually entered, demonstration data, or externally connected before making real-world decisions.',
      'Past or simulated performance never guarantees future investment returns.',
    ],
    completionMessage: 'You now understand how to review your portfolio overview and allocation.',
    levelNotes: {
      beginner: 'Focus on diversification: avoid having everything concentrated in one asset.',
      intermediate: 'Compare cost basis vs current value to gauge unrealized gains and losses.',
      advanced: 'Pair portfolio drift alerts in Automations with your target equity/bond weights.',
    },
  },
  {
    id: 'clients',
    title: 'Clients & Records',
    shortTitle: 'Clients',
    category: 'Clients',
    route: '/clients',
    routeLabel: 'Open Clients',
    estimatedMinutes: 3,
    whatItIs:
      'A structured directory for adding clients, organizing contact profiles, tracking mandate statuses, and reviewing related financial activity.',
    whyUseIt:
      'Keep every client relationship and invoice balance attached to one clean record.',
    whereToFind: 'Click "Clients" in the top floating navigation bar.',
    howToSteps: [
      {
        title: 'Browse or filter clients',
        detail: 'Filter by status (VIP, Active, Onboarding, Inactive) or search by name and company.',
      },
      {
        title: 'Add a new client',
        detail: 'Click Add Client to save contact details, organization, mandate type, and optional regional hub.',
      },
      {
        title: 'Open client profiles',
        detail: 'Review assets under management, status, and linked invoicing activity anytime.',
      },
    ],
    practicalExample:
      'Tag new customers as "Onboarding" until their first invoice or retainer clears, then promote them to "Active".',
    rememberPoints: [
      'Client records stay isolated inside your workspace and are never shared across users.',
    ],
    completionMessage: 'You are ready to organize your client directory.',
    levelNotes: {
      beginner: 'Store just name, email, and status to start — you can enrich profiles later.',
      intermediate: 'Link clients to regional hubs so they show accurately on your Network Map.',
      advanced: 'Pair client invoices with Gmail sync to track open receivables faster.',
    },
  },
  {
    id: 'analytics',
    title: 'Analytics & Reports',
    shortTitle: 'Analytics',
    category: 'Analytics',
    route: '/analytics',
    routeLabel: 'Open Analytics',
    estimatedMinutes: 4,
    whatItIs:
      'Interactive financial charts comparing income vs expenses, category breakdowns, cash flow trends, anomaly detection, and 12-month forecasts.',
    whyUseIt:
      'Spot patterns early — like rising expenses or upcoming cash dips — before they turn into surprises.',
    whereToFind: 'Click "Analytics" in the top navigation bar.',
    howToSteps: [
      {
        title: 'Pick a timeframe and category filter',
        detail: 'Use timeframe buttons and category dropdowns to isolate specific income or expense tags.',
      },
      {
        title: 'Read the cash flow comparison',
        detail: 'Green/positive bars above expenses mean net surplus; expenses above income mean net outflow for that period.',
      },
      {
        title: 'Explore forecast scenarios',
        detail: 'Compare Base, Optimistic, and Conservative 12-month runway projections.',
      },
      {
        title: 'Export reports',
        detail: 'Download CSV transaction summaries whenever you need to share figures with an accountant or stakeholder.',
      },
    ],
    practicalExample:
      'Filter the Cash Flow chart to a single expense category like "Facilities" to verify whether costs stayed flat over the past 6 months.',
    rememberPoints: [
      'AI anomaly and forecast summaries require explicit AI consent and should always be verified against your underlying numbers.',
    ],
    completionMessage: 'You now know how to interpret Auvrenta charts and financial reports.',
    levelNotes: {
      beginner: 'Look for one simple signal: is net cash flow positive most months?',
      intermediate: 'Watch category concentration and anomaly flags for sudden spending spikes.',
      advanced: 'Run Gemini Forecast Risk & Optimization briefings after tuning scenario assumptions.',
    },
  },
  {
    id: 'workspace',
    title: 'Financial Workspace',
    shortTitle: 'Workspace',
    category: 'Workspace',
    route: '/workspace',
    routeLabel: 'Open Workspace',
    estimatedMinutes: 3,
    whatItIs:
      'A Kanban task board for managing financial close steps, tax deadlines, audits, reviews, and day-to-day operational work.',
    whyUseIt:
      'Track what needs doing, what is in review, and what is completed without messy sticky notes.',
    whereToFind: 'Open the left floating dock (bottom bar on mobile) and click "Workspace".',
    howToSteps: [
      {
        title: 'Create or filter tasks',
        detail: 'Search tasks or filter by priority and assignee to focus on urgent work.',
      },
      {
        title: 'Move cards across stages',
        detail: 'Drag cards between To Do, In Progress, Review, and Completed — or click the quick-complete checkmark.',
      },
      {
        title: 'Open card details',
        detail: 'Add due dates, progress percentages, and timestamped notes inside any task modal.',
      },
    ],
    practicalExample:
      'Keep a recurring "Month-End Close" checklist in To Do covering bank reconciliation, invoice review, and tax reserve checks.',
    rememberPoints: [
      'Workspace tasks save directly to your backend database so they persist across sessions.',
    ],
    completionMessage: 'You can now organize financial tasks on your Workspace board.',
    levelNotes: {
      beginner: 'Use just To Do and Completed if you prefer a simple checklist.',
      intermediate: 'Add a Review stage to double-check sensitive reconciliations before closing.',
      advanced: 'Combine task due dates with Payment Reminders in Automations.',
    },
  },
  {
    id: 'automations',
    title: 'Automations & Rules',
    shortTitle: 'Automations',
    category: 'Automations',
    route: '/automations',
    routeLabel: 'Open Automations',
    estimatedMinutes: 4,
    whatItIs:
      'Live rule-based monitors covering Financial Reports, Balance Alerts, Transaction Alerts, Payment Reminders, Budget Notifications, and Investment Alerts.',
    whyUseIt:
      'Let Auvrenta watch your thresholds automatically instead of checking every account by hand every day.',
    whereToFind: 'Click "Automations" in the top floating navigation bar.',
    howToSteps: [
      {
        title: 'Review active rules & thresholds',
        detail: 'Check each rule card to see its category, trigger condition, and latest run findings.',
      },
      {
        title: 'Create a custom automation',
        detail: 'Click New Automation, pick a category, and set a clear threshold (such as minimum cash balance).',
      },
      {
        title: 'Pause, activate, or test run',
        detail: 'Use "Test Run All Rules" or run any single rule to verify real findings against your live ledger data.',
      },
    ],
    practicalExample:
      'Set a Low Liquidity alert so you receive a notification immediately whenever your cash reserve dips below your comfort floor.',
    rememberPoints: [
      'Always verify rule thresholds before activating alerts that affect real notifications or external services.',
      'Every execution is logged in Recent Execution History with metrics and status.',
    ],
    completionMessage: 'You can now configure, pause, and test live workspace automations.',
    levelNotes: {
      beginner: 'Start with a Balance Alert and a Payment Reminder — easy wins.',
      intermediate: 'Use Budget Variance and High-Value Transaction alerts to catch anomalies early.',
      advanced: 'Inspect execution durations and findings history to fine-tune rule sensitivity.',
    },
  },
  {
    id: 'assistant',
    title: 'AI Financial Assistant',
    shortTitle: 'AI Assistant',
    category: 'AI Financial Assistant',
    route: '/assistant',
    routeLabel: 'Open AI Assistant',
    estimatedMinutes: 3,
    whatItIs:
      'A contextual financial assistant that answers plain-English questions about your balances, cash flow, margins, and saved records.',
    whyUseIt:
      'Get quick summaries and explanations without manually building pivot tables.',
    whereToFind: 'Click "AI Assistant" in the left floating dock (or mobile utility bar).',
    howToSteps: [
      {
        title: 'Start with a quick prompt or question',
        detail: 'Ask things like "Summarize my 30-day cash flow" or "Where did my biggest expenses go?"',
      },
      {
        title: 'Review grounded summaries',
        detail: 'Read the explanation alongside the authoritative KPI cards pulled directly from your workspace.',
      },
      {
        title: 'Manage saved threads',
        detail: 'Revisit earlier conversations or delete threads anytime from the sidebar.',
      },
    ],
    practicalExample:
      'Ask: "Compare my income vs expenses over the last 30 days and highlight any unusual categories."',
    rememberPoints: [
      'AI-generated insights are helpful summaries — always verify critical numbers before making decisions.',
      'The AI Assistant cannot send real money or execute financial transactions on its own.',
      'External Gemini analysis runs only when you opt in to AI consent.',
    ],
    completionMessage: 'You know how to ask effective questions and verify AI insights.',
    levelNotes: {
      beginner: 'Click one of the suggested quick prompts to see your first summary.',
      intermediate: 'Ask follow-up questions to drill into specific categories or timeframes.',
      advanced: 'Control AI data sharing anytime under Settings → Privacy & AI.',
    },
  },
  {
    id: 'network',
    title: 'Network Map',
    shortTitle: 'Network Map',
    category: 'Network Map',
    route: '/network',
    routeLabel: 'Open Network Map',
    estimatedMinutes: 2,
    whatItIs:
      'An interactive geographic map displaying your headquarters, regional offices, branches, and hub-level activity.',
    whyUseIt:
      'Understand where your accounts, teams, and client relationships are concentrated around the world.',
    whereToFind: 'Click "Network Map" in the left floating dock.',
    howToSteps: [
      {
        title: 'Filter locations',
        detail: 'Narrow hubs by type (Headquarters, Regional Offices, Branches) or search by city.',
      },
      {
        title: 'Select any marker or hub card',
        detail: 'Click a map pin to focus the map and view summary details and recent hub activity.',
      },
      {
        title: 'Switch theme modes',
        detail: 'The map adapts automatically between light and dark workspace themes.',
      },
    ],
    practicalExample:
      'Compare regional transaction volume across hubs before planning next quarter’s treasury allocation.',
    rememberPoints: [
      'Sensitive hub details respect your workspace permissions and role-based access rules.',
    ],
    completionMessage: 'You now know how to explore the Global Financial Network Map.',
    levelNotes: {
      beginner: 'Click any marker pin on the map to read the hub summary card.',
      intermediate: 'Use city and hub-type filters to focus on regional distribution.',
      advanced: 'Attach accounts and clients to geographic hubs for regional BI rollups.',
    },
  },
  {
    id: 'tools',
    title: 'Financial Tools',
    shortTitle: 'Financial Tools',
    category: 'Financial Tools',
    route: '/tools',
    routeLabel: 'Open Financial Tools',
    estimatedMinutes: 4,
    whatItIs:
      'A built-in suite of practical calculators including EMI schedules, loan amortization, SIP growth, compound returns, FX converter, tax estimator, and persistent Budget Planner.',
    whyUseIt:
      'Test "what-if" scenarios in seconds before committing to a loan, budget, or currency conversion.',
    whereToFind: 'Click "Financial Tools" in the left floating dock.',
    howToSteps: [
      {
        title: 'Pick a calculator tab',
        detail: 'Choose the tool you need (such as EMI, Compound Interest, FX Converter, Tax Estimator, or Budget Planner).',
      },
      {
        title: 'Adjust inputs or sliders',
        detail: 'Enter principal, rate, timeframe, or currency amount. Validation helps avoid invalid entries.',
      },
      {
        title: 'Save or reset',
        detail: 'In Budget Planner, click Save Budget to store your category limits in the database. Use Reset anytime to start fresh.',
      },
    ],
    practicalExample:
      'Use the FX Converter to estimate the cost of an overseas invoice before entering a simulated transfer in Payments.',
    rememberPoints: [
      'FX rates, SIP projections, and tax estimates are reference modeling tools — confirm statutory rules with a professional advisor.',
    ],
    completionMessage: 'You are ready to model scenarios with Auvrenta Financial Tools.',
    levelNotes: {
      beginner: 'Start with Budget Planner to give every monthly expense category a clear limit.',
      intermediate: 'Compare loan amortization timelines to see how extra payments cut total interest.',
      advanced: 'Pair saved Budget Planner caps with Budget Variance rules in Automations.',
    },
  },
  {
    id: 'help',
    title: 'Help Centre & Learning',
    shortTitle: 'Help Centre',
    category: 'Getting Started',
    route: '/help',
    routeLabel: 'Open Help Centre',
    estimatedMinutes: 2,
    whatItIs:
      'Your searchable knowledge base containing all 14 module tutorials, FAQs, keyboard shortcuts, and in-app support tickets.',
    whyUseIt:
      'Find clear, plain-English answers anytime — or restart the interactive tour whenever you like.',
    whereToFind: 'Click "Help Centre" in the left floating dock, the footer, or the permanent "?" button.',
    howToSteps: [
      {
        title: 'Search naturally',
        detail: 'Type questions like "How do I add an account?" or "How do I export reports?" to match guides and FAQs.',
      },
      {
        title: 'Switch your learning level',
        detail: 'Toggle between Beginner, Intermediate, and Advanced views to adjust how detailed explanations appear.',
      },
      {
        title: 'Launch tutorials or restart the tour',
        detail: 'Click any module card to open its step-by-step tutorial, or press Restart Quick Tour.',
      },
    ],
    practicalExample:
      'If you forget a shortcut, search "keyboard" to see Ctrl/Cmd + K and Esc immediately.',
    rememberPoints: [
      'Submitted support tickets are stored inside your workspace database for demonstration tracking.',
    ],
    completionMessage: 'You always know where to get help inside Auvrenta.',
    levelNotes: {
      beginner: 'Use the permanent "?" button on any page for instant page-specific help.',
      intermediate: 'Browse the 15 Help Centre categories to explore deeper workflows.',
      advanced: 'Use Ctrl/Cmd + K to jump to articles, settings, and modules directly.',
    },
  },
  {
    id: 'settings',
    title: 'Settings & Security',
    shortTitle: 'Settings',
    category: 'Settings',
    route: '/settings',
    routeLabel: 'Open Settings',
    estimatedMinutes: 3,
    whatItIs:
      'The control panel for your profile, workspace preferences, appearance, notifications, security, backups, error tracking, and account lifecycle.',
    whyUseIt:
      'Customize how Auvrenta looks, protect your account, and manage your data cleanly.',
    whereToFind: 'Click "Settings" in the left floating dock or from your profile menu.',
    howToSteps: [
      {
        title: 'Update profile & preferences',
        detail: 'Adjust display name, reporting currency, timezone, date format, and light/dark appearance.',
      },
      {
        title: 'Review security settings',
        detail: 'Check active sessions, password controls, AI consent, and redacted error tracking logs.',
      },
      {
        title: 'Manage data & backups',
        detail: 'Export records, inspect verified daily database backups, or replay the onboarding wizard anytime.',
      },
    ],
    practicalExample:
      'Turn on notifications for Security and Payments so you catch important account events immediately.',
    rememberPoints: [
      'Security-sensitive actions like deleting your account require explicit confirmation.',
      'Re-launching the onboarding wizard or tour never deletes your financial data.',
    ],
    completionMessage: 'You are comfortable configuring Auvrenta Settings and security controls.',
    levelNotes: {
      beginner: 'Update currency, timezone, and light/dark theme first.',
      intermediate: 'Customize notification preferences so alerts stay helpful without noise.',
      advanced: 'Verify daily backup snapshots and monitor redacted error logs in Security.',
    },
  },
];

export const MODULE_TUTORIAL_BY_ID: Record<string, ModuleTutorial> = Object.fromEntries(
  MODULE_TUTORIALS.map((m) => [m.id, m])
);

export interface GlossaryTerm {
  id: string;
  term: string;
  definition: string;
}

export const GLOSSARY_TERMS: Record<string, GlossaryTerm> = {
  available_balance: {
    id: 'available_balance',
    term: 'Available Balance',
    definition: 'The amount currently available according to your configured or connected account data.',
  },
  pending_transaction: {
    id: 'pending_transaction',
    term: 'Pending Transaction',
    definition: 'A transaction that has been initiated but has not yet reached a confirmed final status.',
  },
  recurring_payment: {
    id: 'recurring_payment',
    term: 'Recurring Payment',
    definition: 'A payment configured to repeat automatically according to a defined schedule (weekly, monthly, or quarterly).',
  },
  net_cash_flow: {
    id: 'net_cash_flow',
    term: 'Net Cash Flow',
    definition: 'Total money coming in (income) minus total money going out (expenses) over a selected time window.',
  },
  financial_health_score: {
    id: 'financial_health_score',
    term: 'Financial Health Score',
    definition: 'A 0–100 score summarizing your cash flow balance, operating margin, reserve coverage, and ledger consistency.',
  },
  simulated_transfer: {
    id: 'simulated_transfer',
    term: 'Simulated Transfer',
    definition: 'A practice ledger movement inside Auvrenta that updates your workspace numbers without moving real bank money.',
  },
  workspace: {
    id: 'workspace',
    term: 'Workspace',
    definition: 'An isolated financial environment holding its own accounts, transactions, tasks, preferences, and onboarding progress.',
  },
  operating_margin: {
    id: 'operating_margin',
    term: 'Operating Margin',
    definition: 'The percentage of your income remaining after subtracting operating expenses.',
  },
};

export interface ContextualHelpConfig {
  route: string;
  moduleId: string;
  heading: string;
  subheading: string;
  glossaryKeys: string[];
  faqs: { q: string; a: string }[];
}

const CONTEXTUAL_HELP_LIST: ContextualHelpConfig[] = [
  {
    route: '/',
    moduleId: 'dashboard',
    heading: 'Need help understanding your Dashboard?',
    subheading: 'Your central snapshot of balances, cash flow, and upcoming activity.',
    glossaryKeys: ['available_balance', 'net_cash_flow', 'financial_health_score'],
    faqs: [
      {
        q: 'Why do my numbers change when I switch 7D / 30D / 12M?',
        a: 'Those buttons change the date window used to sum income, expenses, and trends — your underlying balances stay untouched.',
      },
      {
        q: 'How do I focus on one account?',
        a: 'Use the account selector pill near the top right of the navigation bar.',
      },
    ],
  },
  {
    route: '/accounts',
    moduleId: 'accounts',
    heading: 'Need help managing Accounts?',
    subheading: 'Create, organize, inspect, and export your ledger accounts safely.',
    glossaryKeys: ['available_balance', 'workspace'],
    faqs: [
      {
        q: 'Do I need to enter my bank password?',
        a: 'No. Auvrenta never asks for bank passwords or card CVVs to track ledger accounts.',
      },
      {
        q: 'Can I download a statement for one account?',
        a: 'Yes — open any account card and choose CSV statement export.',
      },
    ],
  },
  {
    route: '/transactions',
    moduleId: 'transactions',
    heading: 'Need help reading Transactions?',
    subheading: 'Search, filter by date or status, and review every ledger entry.',
    glossaryKeys: ['pending_transaction', 'net_cash_flow'],
    faqs: [
      {
        q: 'What does Pending mean?',
        a: 'The transaction was initiated and recorded, but has not yet reached a confirmed final status.',
      },
      {
        q: 'How do I find one specific charge quickly?',
        a: 'Type a vendor or reference number into the search bar, or combine date and status filters.',
      },
    ],
  },
  {
    route: '/payments',
    moduleId: 'payments',
    heading: 'Need help understanding Payments?',
    subheading: 'DEMO MODE — Practice sending, requesting, and scheduling safely with no real money moved.',
    glossaryKeys: ['simulated_transfer', 'recurring_payment', 'pending_transaction'],
    faqs: [
      {
        q: 'Does clicking Send move real money?',
        a: 'No. Payments in Auvrenta operate as simulated ledger entries persisted in your workspace database.',
      },
      {
        q: 'How do recurring payments work?',
        a: 'Pick a repeat frequency (weekly, monthly, or quarterly) when scheduling so upcoming cash flows stay visible.',
      },
    ],
  },
  {
    route: '/investments',
    moduleId: 'investments',
    heading: 'Need help with Investments?',
    subheading: 'Understand portfolio allocation, holdings, and unrealized gains or losses.',
    glossaryKeys: ['available_balance', 'operating_margin'],
    faqs: [
      {
        q: 'Are investment figures live market feeds?',
        a: 'Always check whether entries are manually entered, demonstration data, or connected before acting on them.',
      },
    ],
  },
  {
    route: '/clients',
    moduleId: 'clients',
    heading: 'Need help managing Clients?',
    subheading: 'Keep client profiles, mandate statuses, and balances organized cleanly.',
    glossaryKeys: ['workspace'],
    faqs: [
      {
        q: 'Who can see my client list?',
        a: 'Only authenticated access within your own workspace scope.',
      },
    ],
  },
  {
    route: '/analytics',
    moduleId: 'analytics',
    heading: 'Learn how to understand your financial reports.',
    subheading: 'Compare income vs expenses, filter categories, and review 12-month forecasts.',
    glossaryKeys: ['net_cash_flow', 'operating_margin', 'financial_health_score'],
    faqs: [
      {
        q: 'How do I filter a chart by category?',
        a: 'Use the category dropdown controls above the Cash Flow chart to focus on specific income or expense tags.',
      },
      {
        q: 'Can I trust AI risk summaries blindly?',
        a: 'No — treat AI summaries as helpful starting points and always confirm critical figures against your ledger.',
      },
    ],
  },
  {
    route: '/workspace',
    moduleId: 'workspace',
    heading: 'Need help organizing Workspace tasks?',
    subheading: 'Coordinate financial close steps, audits, and reviews across Kanban stages.',
    glossaryKeys: ['workspace'],
    faqs: [
      {
        q: 'How do I mark a task done?',
        a: 'Click the checkmark on any task card or drag it into the Completed column.',
      },
    ],
  },
  {
    route: '/automations',
    moduleId: 'automations',
    heading: 'Need help configuring Automations?',
    subheading: 'Monitor balances, budgets, payments, and portfolio drift automatically.',
    glossaryKeys: ['available_balance', 'recurring_payment'],
    faqs: [
      {
        q: 'How do I verify my rules actually work?',
        a: 'Click Test Run All Rules to execute every active rule against your real ledger and inspect the findings.',
      },
    ],
  },
  {
    route: '/assistant',
    moduleId: 'assistant',
    heading: 'Need help with AUVRENTA AI?',
    subheading: 'Ask plain-English questions about your balances, cash flow, and expenses.',
    glossaryKeys: ['net_cash_flow', 'financial_health_score'],
    faqs: [
      {
        q: 'Can the assistant send money for me?',
        a: 'No. The assistant provides read-only insights and never executes financial transactions on its own.',
      },
    ],
  },
  {
    route: '/network',
    moduleId: 'network',
    heading: 'Need help reading the Network Map?',
    subheading: 'Explore regional headquarters, branches, and hub-level activity.',
    glossaryKeys: ['workspace'],
    faqs: [
      {
        q: 'How do I focus on one office?',
        a: 'Click any map marker or choose a hub card from the sidebar list.',
      },
    ],
  },
  {
    route: '/tools',
    moduleId: 'tools',
    heading: 'Need help with Financial Tools?',
    subheading: 'Model EMIs, loans, SIP growth, FX conversions, taxes, and budgets.',
    glossaryKeys: ['operating_margin', 'net_cash_flow'],
    faqs: [
      {
        q: 'Are calculator FX rates and tax estimates legally binding?',
        a: 'No — they are reference planning tools to help you model scenarios quickly.',
      },
    ],
  },
  {
    route: '/help',
    moduleId: 'help',
    heading: 'Welcome to the Help & Learning Centre.',
    subheading: 'Search guides, open step-by-step tutorials, or restart the quick tour anytime.',
    glossaryKeys: ['workspace', 'available_balance'],
    faqs: [
      {
        q: 'How do I replay the welcome screen or full tour?',
        a: 'Use the Restart Quick Tour or Open Setup Wizard buttons right here or inside the "?" panel.',
      },
    ],
  },
  {
    route: '/settings',
    moduleId: 'settings',
    heading: 'Need help with Settings & Security?',
    subheading: 'Manage workspace defaults, theme, notifications, backups, and privacy.',
    glossaryKeys: ['workspace'],
    faqs: [
      {
        q: 'Will restarting onboarding delete my financial data?',
        a: 'Never. Restarting only resets the guided walkthrough state.',
      },
    ],
  },
];

export function getContextualHelpForPath(pathname: string): ContextualHelpConfig {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/dashboard') return CONTEXTUAL_HELP_LIST[0];
  if (clean.startsWith('/accounts')) return CONTEXTUAL_HELP_LIST[1];
  const matched = CONTEXTUAL_HELP_LIST.find(
    (c) => c.route !== '/' && (clean === c.route || clean.startsWith(`${c.route}/`) || clean.includes(c.route))
  );
  return matched || CONTEXTUAL_HELP_LIST[0];
}

export const HELP_CENTER_CATEGORIES = [
  { id: 'Getting Started', title: 'Getting Started', moduleId: 'dashboard', description: 'Welcome tour, navigation, shortcuts, and workspace basics.' },
  { id: 'Account Management', title: 'Account Management', moduleId: 'accounts', description: 'Add, organize, edit, and export ledger accounts.' },
  { id: 'Dashboard', title: 'Dashboard', moduleId: 'dashboard', description: 'Read KPIs, timeframe windows, and your Financial Health Score.' },
  { id: 'Transactions', title: 'Transactions', moduleId: 'transactions', description: 'Search, filter by status or date, and export ledger entries.' },
  { id: 'Payments', title: 'Payments', moduleId: 'payments', description: 'Simulated transfers, beneficiaries, requests, schedules, and refunds.' },
  { id: 'Investments', title: 'Investments', moduleId: 'investments', description: 'Portfolio overview, allocation drift, and holdings.' },
  { id: 'Clients', title: 'Clients', moduleId: 'clients', description: 'Manage client profiles, mandates, and onboarding status.' },
  { id: 'Analytics', title: 'Analytics', moduleId: 'analytics', description: 'Cash flow charts, category filters, forecasts, and reports.' },
  { id: 'Workspace', title: 'Workspace', moduleId: 'workspace', description: 'Kanban boards, close tasks, priorities, and collaboration.' },
  { id: 'Automations', title: 'Automations', moduleId: 'automations', description: 'Triggers, alerts, live rule testing, and execution history.' },
  { id: 'AI Financial Assistant', title: 'AI Financial Assistant', moduleId: 'assistant', description: 'Grounded queries, saved threads, and AI verification tips.' },
  { id: 'Network Map', title: 'Network Map', moduleId: 'network', description: 'Interactive geographic hubs, branches, and regional metrics.' },
  { id: 'Financial Tools', title: 'Financial Tools', moduleId: 'tools', description: 'Calculators, FX modeling, tax estimator, and Budget Planner.' },
  { id: 'Security and Privacy', title: 'Security and Privacy', moduleId: 'settings', description: 'Sessions, backups, redacted error tracking, and AI consent.' },
  { id: 'Settings', title: 'Settings', moduleId: 'settings', description: 'Profile, workspace preferences, appearance, and notifications.' },
] as const;
