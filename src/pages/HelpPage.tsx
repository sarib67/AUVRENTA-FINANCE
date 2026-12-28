import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  Search,
  ChevronDown,
  BookOpen,
  Compass,
  Wallet,
  ArrowLeftRight,
  Send,
  TrendingUp,
  KanbanSquare,
  Sparkles,
  ShieldCheck,
  Keyboard,
  LifeBuoy,
  ArrowRight,
  CheckCircle2,
  Clock,
  Info,
  X,
  Check,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiClient, ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { SupportTicket } from '../types';
import { AURELIS_EASE, MotionCard, MotionCollapse, MotionSection, PulseConfirm } from '../components/MotionPrimitives';
import { validateSupportTicketForm } from '../utils/validation';
import { trackCtaClick } from '../utils/analytics';
import { chunkReferenceCode } from '../utils/finance';
import { useDebounce } from '../hooks/usePerceivedPerf';
import { DynamicCallCard, LiquidRating } from '../components/OpticalGlass';
import { useScrollRestoration, useSessionState } from '../hooks/usePreservedListState';
import { matchesForgivingSearch, normalizeSearchQuery, useRecentSearches } from '../utils/search';
import { DisabledHint, FieldLabel } from '../components/FormPrimitives';
import { HelpOnboardingHub } from '../components/HelpOnboardingHub';
import { AppSelect } from '../components/AppSelect';

interface HelpCategory {
  id: string;
  title: string;
  description: string;
  articleCount: number;
  icon: React.ComponentType<{ className?: string }>;
  route: string;
  routeLabel: string;
}

interface FaqItem {
  id: string;
  category: string;
  question: string;
  answer: string;
}

interface DocGuide {
  id: string;
  category: string;
  title: string;
  summary: string;
  readTime: string;
  steps: string[];
  route: string;
  routeLabel: string;
}

const HELP_CATEGORIES: HelpCategory[] = [
  {
    id: 'Getting Started',
    title: 'Getting Started',
    description: 'Platform overview, floating navigation, command search and workspace onboarding.',
    articleCount: 4,
    icon: Compass,
    route: '/',
    routeLabel: 'Open Dashboard',
  },
  {
    id: 'Accounts & Balances',
    title: 'Accounts & Balances',
    description: 'Manage treasury vaults, multi-currency balances and CSV account statements.',
    articleCount: 5,
    icon: Wallet,
    route: '/accounts',
    routeLabel: 'Open Accounts',
  },
  {
    id: 'Transactions & Ledger',
    title: 'Transactions & Ledger',
    description: 'Search, filter, categorize and reconcile corporate and treasury entries.',
    articleCount: 6,
    icon: ArrowLeftRight,
    route: '/transactions',
    routeLabel: 'Open Transactions',
  },
  {
    id: 'Payments & Transfers',
    title: 'Payments & Transfers',
    description: 'Create simulated treasury transfers, recurring schedules and recipient payouts.',
    articleCount: 4,
    icon: Send,
    route: '/payments',
    routeLabel: 'Open Payments',
  },
  {
    id: 'Investments & Analytics',
    title: 'Investments & Analytics',
    description: 'Track holdings, unrealised P&L, cash flow series and financial health ratios.',
    articleCount: 5,
    icon: TrendingUp,
    route: '/analytics',
    routeLabel: 'Open Analytics',
  },
  {
    id: 'Workspace & Automations',
    title: 'Workspace & Automations',
    description: 'Organize close tasks across Kanban stages and configure rule workflows.',
    articleCount: 4,
    icon: KanbanSquare,
    route: '/workspace',
    routeLabel: 'Open Workspace',
  },
  {
    id: 'AI Financial Assistant',
    title: 'AI Financial Assistant',
    description: 'Query live ledger metrics with grounded executive briefs and saved history.',
    articleCount: 3,
    icon: Sparkles,
    route: '/assistant',
    routeLabel: 'Open AUVRENTA AI',
  },
  {
    id: 'Security & Simulation',
    title: 'Security & Simulation',
    description: 'JWT session storage, scrypt hashing and demonstration environment scope.',
    articleCount: 4,
    icon: ShieldCheck,
    route: '/settings',
    routeLabel: 'Open Settings',
  },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'faq-1',
    category: 'Investments & Analytics',
    question: 'How does Auvrenta calculate my Financial Health Score?',
    answer:
      'Your Financial Health Score (0–100) is computed deterministically on the server from your active net cash flow ratio, operating profit margin, liquid reserves coverage and ledger consistency. It updates whenever new transactions or account balances are recorded.',
  },
  {
    id: 'faq-2',
    category: 'Payments & Transfers',
    question: 'Are payments and transfers executed as live external bank wires?',
    answer:
      'No. All transfers and scheduled payouts inside Payments Centre operate as simulated ledger entries persisted in your Auvrenta SQLite database for treasury modeling. They do not connect to external banking rails or move real funds.',
  },
  {
    id: 'faq-3',
    category: 'Accounts & Balances',
    question: 'How are monetary balances stored to prevent floating-point rounding errors?',
    answer:
      'Every account balance, transaction, payment, budget and investment cost basis is stored as integer cents in SQLite (`balance_cents`, `amount_cents`) and modeled using Decimal precision in the FastAPI SQLAlchemy domain schema.',
  },
  {
    id: 'faq-4',
    category: 'AI Financial Assistant',
    question: 'How does AUVRENTA AI answer questions about my financial position?',
    answer:
      'AUVRENTA AI reads your authoritative account balances, 30-day revenue/expense totals, cash flows and holdings on the server. When a Gemini API key is configured, Gemini synthesizes an executive narrative grounded strictly in those figures; otherwise, the server returns an authoritative ledger summary.',
  },
  {
    id: 'faq-5',
    category: 'Transactions & Ledger',
    question: 'Can I export my accounts, transactions and workspace tasks?',
    answer:
      'Yes. You can download a CSV transaction ledger directly from Analytics or Settings -> Data Management, download individual account statements from Accounts, or export a full JSON archive of your workspace records from Settings.',
  },
  {
    id: 'faq-6',
    category: 'Workspace & Automations',
    question: 'How do I organize or complete tasks inside the Financial Workspace?',
    answer:
      'Drag cards across the four Kanban columns (To Do, In Progress, Review, Completed), click the completion check button on any card, or open a card modal to update priority, assignee, due date, progress percentage and team comments.',
  },
  {
    id: 'faq-7',
    category: 'Investments & Analytics',
    question: 'Are Financial Tools FX rates and tax estimates binding for statutory filing?',
    answer:
      'No. The Currency Converter uses non-live demonstration reference FX rates (`/api/v1/tools/fx-rates`), the SIP calculator displays hypothetical projections, and the Tax Estimator provides simplified progressive bracket estimates that should be verified against local statutory rules.',
  },
  {
    id: 'faq-8',
    category: 'Security & Simulation',
    question: 'How is my authentication session secured across browser refreshes?',
    answer:
      'Access tokens reside strictly in memory (never in localStorage) and are automatically refreshed via an HttpOnly, SameSite-configured refresh cookie backed by scrypt password hashing.',
  },
  {
    id: 'faq-9',
    category: 'Security & Simulation',
    question: 'Can I restore my workspace back to its initial demonstration dataset?',
    answer:
      'Yes. Go to Settings -> Data Management and click Reset Demo Workspace. After confirming in the safety dialog, your accounts, transactions, investments, budgets and tasks are restored cleanly to the seeded baseline.',
  },
  {
    id: 'faq-10',
    category: 'Getting Started',
    question: 'What keyboard shortcuts are supported across Auvrenta?',
    answer:
      'Press Ctrl + K (Windows/Linux) or Cmd + K (macOS) from anywhere inside the platform to launch the Global Search Palette, and press Escape to close active modals, drawers or dropdown menus.',
  },
];

const DOC_GUIDES: DocGuide[] = [
  {
    id: 'guide-dashboard',
    category: 'Getting Started',
    title: 'Executive Dashboard & Real-Time Metrics',
    summary:
      'Understand the performance gauge, 7D/30D/90D/12M timeframe filters, cash flow comparisons and live WebSocket balance updates.',
    readTime: '3 min read',
    steps: [
      'Use the top timeframe pills (7D, 30D, 90D, 12M) to recalculate revenue, expenses and net profit windows.',
      'Hover over any bar or trend series to inspect period-over-period comparisons and net margin deltas.',
      'Click the bell icon in the floating top navigation bar to review real-time notifications from ledger events.',
    ],
    route: '/',
    routeLabel: 'View Dashboard',
  },
  {
    id: 'guide-accounts',
    category: 'Accounts & Balances',
    title: 'Managing Corporate Accounts & CSV Statements',
    summary:
      'Create treasury, savings, investment or credit accounts, inspect running balance history and export CSV statements.',
    readTime: '4 min read',
    steps: [
      'Open Accounts from the top navigation pill to inspect total liquid reserves across active vaults.',
      'Use New Account to provision an additional treasury or operating account with custom currency and initial balance.',
      'Select any account card to inspect its balance trajectory and download a formatted CSV statement.',
    ],
    route: '/accounts',
    routeLabel: 'Manage Accounts',
  },
  {
    id: 'guide-payments',
    category: 'Payments & Transfers',
    title: 'Scheduling Simulated Treasury Transfers',
    summary:
      'Initiate internal account-to-account transfers or external counterparty schedules in a controlled simulation ledger.',
    readTime: '3 min read',
    steps: [
      'Choose Internal Transfer to move funds between two existing accounts or Send Payment for counterparty modeling.',
      'Pick a frequency (Once, Weekly, Monthly, Quarterly) and scheduled execution date.',
      'All entries update your SQLite ledger immediately and carry a simulated indicator for audit clarity.',
    ],
    route: '/payments',
    routeLabel: 'Go to Payments',
  },
  {
    id: 'guide-workspace',
    category: 'Workspace & Automations',
    title: 'Financial Close Kanban & Team Collaboration',
    summary:
      'Coordinate month-end close, tax compliance, audit prep and budget reviews across four Kanban stages.',
    readTime: '4 min read',
    steps: [
      'Filter tasks by priority, assignee or keyword search at the top of the Workspace page.',
      'Drag task cards between To Do, In Progress, Review and Completed, or click the quick-complete checkmark.',
      'Click any card to add timestamped team comments, adjust completion percentage or edit due dates.',
    ],
    route: '/workspace',
    routeLabel: 'Open Workspace',
  },
  {
    id: 'guide-network',
    category: 'Getting Started',
    title: 'Exploring the Global Financial Network Map',
    summary:
      'Inspect regional headquarters, operational branches, managed assets and transaction volumes across global hubs.',
    readTime: '2 min read',
    steps: [
      'Filter offices by type (Headquarters, Regional Offices, Branches, Client Distribution) or search by city/region.',
      'Click any map marker or sidebar hub card to focus the Leaflet viewport and load recent branch activity.',
      'Switch between Light and Dark themes to observe adaptive monochromatic OpenStreetMap styling.',
    ],
    route: '/network',
    routeLabel: 'Open Network Map',
  },
  {
    id: 'guide-tools',
    category: 'Investments & Analytics',
    title: 'Using Financial Calculators & Persistent Budgets',
    summary:
      'Model EMI schedules, loan amortization, SIP growth, compound returns, FX conversions, tax estimates and monthly budgets.',
    readTime: '5 min read',
    steps: [
      'Select any of the 10 calculators inside Financial Tools from the horizontal pill selector.',
      'Adjust sliders or numeric inputs with built-in validation; click Reset to restore baseline inputs.',
      'In Budget Planner, customize category allocations and click Save Budget to persist them to SQLite.',
    ],
    route: '/tools',
    routeLabel: 'Open Financial Tools',
  },
  {
    id: 'guide-assistant',
    category: 'AI Financial Assistant',
    title: 'Executive Queries & Saved Conversation Threads',
    summary:
      'Ask structured questions about expenses, margins, cash flow and investments with persisted conversation history.',
    readTime: '3 min read',
    steps: [
      'Start from any of the 8 quick prompts on the welcome screen or type a custom question below.',
      'Review generated KPI summary cards and trajectory charts alongside the analyst explanation.',
      'Switch between saved threads in the left history sidebar or clear/delete conversations at any time.',
    ],
    route: '/assistant',
    routeLabel: 'Open AUVRENTA AI',
  },
];

export function HelpPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [search, setSearch] = useSessionState<string>('help.search', '');
  const debouncedSearch = useDebounce(search, 120);
  const [selectedCategory, setSelectedCategory] = useSessionState<string>('help.category', 'All');
  const [openFaqId, setOpenFaqId] = useState<string>('faq-1');
  const [activeGuideId, setActiveGuideId] = useSessionState<string>('help.guide', DOC_GUIDES[0].id);
  const { recent: recentSearches, recordSearch, clearRecent } = useRecentSearches('help');

  useScrollRestoration('help', true);

  // Support feedback rating state
  const [feedbackRating, setFeedbackRating] = useState(0);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [savingFeedback, setSavingFeedback] = useState(false);
  const [feedbackSaved, setFeedbackSaved] = useState(false);

  // Support ticket state
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [ticketCategory, setTicketCategory] = useState('General Inquiry');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDescription, setTicketDescription] = useState('');
  const [ticketHoneypot, setTicketHoneypot] = useState('');
  const [ticketFieldErrors, setTicketFieldErrors] = useState<Record<string, string>>({});
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [ticketError, setTicketError] = useState<string | null>(null);
  const supportFormStartedRef = React.useRef<number>(Date.now());

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [ticketRes, fbRes] = await Promise.all([
          apiClient.get<{ tickets: SupportTicket[] }>('/support/tickets'),
          apiClient.get<{ latest: { rating: number; comment: string } | null }>('/support/feedback').catch(() => ({ latest: null })),
        ]);
        if (active) {
          setTickets(ticketRes.tickets);
          if (fbRes.latest) {
            setFeedbackRating(fbRes.latest.rating);
            setFeedbackComment(fbRes.latest.comment || '');
          }
        }
      } catch {
        // Keep empty state gracefully
      } finally {
        if (active) setLoadingTickets(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleSaveFeedback = async (ratingVal: number) => {
    setFeedbackRating(ratingVal);
    setSavingFeedback(true);
    setFeedbackSaved(false);
    try {
      await apiClient.post('/support/feedback', {
        surface: 'help_centre',
        rating: ratingVal,
        comment: feedbackComment.trim(),
      });
      setFeedbackSaved(true);
      pushToast({ title: 'Feedback saved', description: `Rated Help Centre ${ratingVal}/5.` });
    } catch {
      pushToast({ title: 'Could not save feedback', variant: 'error' });
    } finally {
      setSavingFeedback(false);
    }
  };

  const query = normalizeSearchQuery(debouncedSearch);

  useEffect(() => {
    if (query.length >= 2) {
      recordSearch(query);
    }
  }, [query, recordSearch]);

  const filteredCategories = useMemo(() => {
    if (!query) return HELP_CATEGORIES;
    return HELP_CATEGORIES.filter((c) => matchesForgivingSearch(query, [c.title, c.description]));
  }, [query]);

  const filteredFaqs = useMemo(() => {
    return FAQ_ITEMS.filter((item) => {
      const catMatch = selectedCategory === 'All' || item.category === selectedCategory;
      const searchMatch =
        !query || matchesForgivingSearch(query, [item.question, item.answer, item.category]);
      return catMatch && searchMatch;
    });
  }, [query, selectedCategory]);

  const filteredGuides = useMemo(() => {
    return DOC_GUIDES.filter((g) => {
      const catMatch = selectedCategory === 'All' || g.category === selectedCategory;
      const searchMatch =
        !query || matchesForgivingSearch(query, [g.title, g.summary, g.category, ...g.steps]);
      return catMatch && searchMatch;
    });
  }, [query, selectedCategory]);

  const activeGuide =
    filteredGuides.find((g) => g.id === activeGuideId) ||
    filteredGuides[0] ||
    DOC_GUIDES[0];

  const handleTicketSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTicketError(null);
    const check = validateSupportTicketForm({
      category: ticketCategory,
      subject: ticketSubject,
      description: ticketDescription,
      honeypot: ticketHoneypot,
    });
    if (!check.valid) {
      setTicketFieldErrors(check.errors);
      setTicketError(check.errors._form || null);
      return;
    }

    setTicketFieldErrors({});
    setSubmittingTicket(true);
    trackCtaClick('support_ticket_submit', '/help');
    try {
      const res = await apiClient.post<{ ticket: SupportTicket }>('/support/tickets', {
        category: ticketCategory,
        subject: ticketSubject.trim(),
        description: ticketDescription.trim(),
        website_url: ticketHoneypot,
        form_started_at: supportFormStartedRef.current,
      });
      setTickets((prev) => [res.ticket, ...prev]);
      setTicketSubject('');
      setTicketDescription('');
      supportFormStartedRef.current = Date.now();
      pushToast({
        title: `Ticket ${res.ticket.ticket_code} submitted`,
        description: 'Saved to your in-app demonstration support history.',
      });
    } catch (err) {
      const detail = err instanceof ApiError ? err.detail : 'Could not submit support ticket.';
      setTicketError(detail);
      pushToast({ title: 'Submission failed', description: detail, variant: 'error' });
    } finally {
      setSubmittingTicket(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Search */}
      <MotionSection className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="max-w-2xl space-y-1">
            <p className="text-[11px] font-semibold tracking-[0.04em] text-[#8E744B] dark:text-[#B69B70]">
              Knowledge &amp; Support
            </p>
            <h1 className="text-3xl sm:text-[34px] font-semibold tracking-[-0.025em] leading-[1.12]">
              Help Centre
            </h1>
            <p className="text-sm text-[#636363] dark:text-[#A3A3A3] mt-1.5">
              Search platform guides, explore frequently asked questions and log support inquiries within your Auvrenta workspace.
            </p>
          </div>
          <div className="w-full lg:w-[400px] space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search help articles and FAQs"
                placeholder="Search guides, FAQs, shortcuts..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] pl-11 pr-11 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#171717]/20 dark:focus:ring-white/20"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search query"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg inline-flex items-center justify-center text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            {recentSearches.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] px-1">
                <span className="text-[#636363] dark:text-[#A3A3A3]">Recent:</span>
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setSearch(term)}
                    className="rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-0.5 hover:border-[#171717] dark:hover:border-white/40"
                  >
                    {term}
                  </button>
                ))}
                <button type="button" onClick={clearRecent} className="text-[#636363] dark:text-[#A3A3A3] hover:underline ml-1">
                  Clear
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Category Filter Bar */}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={selectedCategory === 'All'}
            onClick={() => setSelectedCategory('All')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              selectedCategory === 'All'
                ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5] ring-2 ring-[#171717]/15 dark:ring-white/20'
                : 'bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3] border-transparent hover:bg-[#E9E9E5] dark:hover:bg-[#2A2A2A]'
            }`}
          >
            {selectedCategory === 'All' && <Check className="w-3 h-3" />}
            <span>All Topics</span>
          </button>
          {HELP_CATEGORIES.map((cat) => {
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedCategory(cat.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  active
                    ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5] ring-2 ring-[#171717]/15 dark:ring-white/20'
                    : 'bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3] border-transparent hover:bg-[#E9E9E5] dark:hover:bg-[#2A2A2A]'
                }`}
              >
                {active && <Check className="w-3 h-3" />}
                <span>{cat.title}</span>
              </button>
            );
          })}
        </div>
      </MotionSection>

      {/* Interactive Learning Centre: Welcome, Wizard, Quick Tour, 14 Module Tutorials, 15 Categories & Glossary */}
      <HelpOnboardingHub searchQuery={query} />

      {/* Advisory Desk Callback + Help Experience Rating */}
      <section aria-label="Advisory desk and feedback" className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7">
          <DynamicCallCard
            defaultPhone={user?.phone || ''}
            onScheduled={() => {
              apiClient
                .get<{ tickets: SupportTicket[] }>('/support/tickets')
                .then((res) => setTickets(res.tickets))
                .catch(() => undefined);
            }}
          />
        </div>
        <MotionCard index={0} className="lg:col-span-5 rounded-[18px] optical-glass-elevated p-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">Rate Help Centre Clarity</h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                Instant feedback persisted to your workspace profile.
              </p>
            </div>
            {feedbackSaved && (
              <PulseConfirm triggerKey={feedbackSaved}>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#186F50] dark:text-[#54C99A]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Recorded
                </span>
              </PulseConfirm>
            )}
          </div>
          <LiquidRating
            value={feedbackRating}
            onChange={(val) => void handleSaveFeedback(val)}
            disabled={savingFeedback}
          />
          <div className="space-y-1.5">
            <FieldLabel htmlFor="help-feedback-note" optional>
              Documentation Note
            </FieldLabel>
            <div className="flex items-center gap-2">
              <input
                id="help-feedback-note"
                type="text"
                value={feedbackComment}
                onChange={(e) => setFeedbackComment(e.target.value)}
                placeholder="Optional documentation note..."
                className="flex-1 rounded-xl bg-white/80 dark:bg-[#191919]/80 border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#171717]/20 dark:focus:ring-white/20"
              />
              <button
                type="button"
                disabled={savingFeedback || feedbackRating < 1}
                onClick={() => void handleSaveFeedback(feedbackRating || 5)}
                className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium disabled:opacity-50 btn-tactile"
              >
                {savingFeedback ? 'Saving…' : 'Save Note'}
              </button>
            </div>
            <DisabledHint
              reason={
                feedbackRating < 1
                  ? 'Select a 1–5 clarity rating above to enable saving a documentation note.'
                  : null
              }
            />
          </div>
        </MotionCard>
      </section>

      {/* 8 Help Category Cards */}
      <section aria-labelledby="help-categories-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="help-categories-heading" className="text-base font-semibold tracking-[-0.015em]">
            Help Categories ({filteredCategories.length})
          </h2>
          {selectedCategory !== 'All' && (
            <button
              type="button"
              onClick={() => setSelectedCategory('All')}
              className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
            >
              Show all categories
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {filteredCategories.map((cat, idx) => {
            const Icon = cat.icon;
            const isSelected = selectedCategory === cat.id;
            return (
              <MotionCard
                key={cat.id}
                index={idx}
                hoverLift
                className={`rounded-[18px] bg-white dark:bg-[#191919] border p-5 flex flex-col justify-between transition-colors ${
                  isSelected
                    ? 'border-[#171717] dark:border-[#F5F5F5] shadow-sm'
                    : 'border-[#E6E6E3] dark:border-[#303030] hover:border-[#C9C9C4] dark:hover:border-[#444444]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="w-9 h-9 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] flex items-center justify-center">
                      <Icon className="w-4 h-4 text-[#171717] dark:text-[#F5F5F5]" />
                    </span>
                    <span className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                      {cat.articleCount} articles
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold">{cat.title}</h3>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1 leading-relaxed">
                    {cat.description}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-[#E6E6E3]/70 dark:border-[#303030]/70 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory(isSelected ? 'All' : cat.id)}
                    className="text-xs font-medium hover:underline"
                  >
                    {isSelected ? 'Clear filter' : 'Filter FAQs'}
                  </button>
                  <Link
                    to={cat.route}
                    className="inline-flex items-center gap-1 text-xs text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                  >
                    {cat.routeLabel} <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
              </MotionCard>
            );
          })}
        </div>
      </section>

      {/* Documentation Guides + Keyboard Shortcuts */}
      <section aria-labelledby="docs-heading" className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <MotionCard index={0} className="lg:col-span-5 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
              <h2 id="docs-heading" className="text-base font-semibold tracking-[-0.015em]">
                Documentation Guides ({filteredGuides.length})
              </h2>
            </div>
          </div>

          {filteredGuides.length === 0 ? (
            <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-6 text-center space-y-2.5">
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                No documentation guides match your current filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setSelectedCategory('All');
                }}
                className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-3.5 py-1.5 text-xs font-medium"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              {filteredGuides.map((guide) => {
                const active = activeGuide.id === guide.id;
                return (
                  <button
                    key={guide.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActiveGuideId(guide.id)}
                    className={`w-full text-left rounded-xl p-3 border transition-colors ${
                      active
                        ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5]'
                        : 'bg-[#F5F5F3]/70 dark:bg-[#222222]/60 border-transparent hover:bg-[#E9E9E5] dark:hover:bg-[#2A2A2A]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold inline-flex items-center gap-1.5">
                        {active && <Check className="w-3 h-3 shrink-0" />}
                        <span>{guide.title}</span>
                      </span>
                      <span className="text-[10px] font-mono-num opacity-70 shrink-0">
                        {guide.readTime}
                      </span>
                    </div>
                    <p className="text-[11px] opacity-75 mt-1 line-clamp-1">{guide.summary}</p>
                  </button>
                );
              })}
            </div>
          )}

          {/* Keyboard Shortcuts Box */}
          <div className="pt-3 border-t border-[#E6E6E3] dark:border-[#303030]">
            <div className="flex items-center gap-2 mb-2.5">
              <Keyboard className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
              <h3 className="text-xs font-semibold text-[#636363] dark:text-[#A3A3A3]">
                Keyboard Shortcuts
              </h3>
            </div>
            <ul className="space-y-2 text-xs">
              <li className="flex items-center justify-between">
                <span className="text-[#636363] dark:text-[#A3A3A3]">Global Search Palette</span>
                <kbd className="px-2 py-0.5 rounded-md bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] font-mono-num text-[11px]">
                  Ctrl / Cmd + K
                </kbd>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-[#636363] dark:text-[#A3A3A3]">Close Modal or Drawer</span>
                <kbd className="px-2 py-0.5 rounded-md bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] font-mono-num text-[11px]">
                  Esc
                </kbd>
              </li>
            </ul>
          </div>
        </MotionCard>

        {/* Active Guide Viewer */}
        <MotionCard index={1} className="lg:col-span-7 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeGuide.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: AURELIS_EASE }}
              className="space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3]">
                  {activeGuide.category}
                </span>
                <span className="text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3]">{activeGuide.readTime}</span>
              </div>

              <div>
                <h3 className="text-xl font-semibold tracking-tight">{activeGuide.title}</h3>
                <p className="text-sm text-[#636363] dark:text-[#A3A3A3] mt-2 leading-relaxed max-w-prose">
                  {activeGuide.summary}
                </p>
              </div>

              <div className="space-y-3">
                <h4 className="text-xs font-semibold text-[#636363] dark:text-[#A3A3A3]">
                  Workflow Steps
                </h4>
                <ol className="space-y-2.5 max-w-prose">
                  {activeGuide.steps.map((step, idx) => (
                    <li
                      key={step}
                      className="flex items-start gap-3 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3.5 text-xs leading-relaxed"
                    >
                      <span className="w-5 h-5 rounded-full bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] flex items-center justify-center font-mono-num text-[11px] font-semibold shrink-0">
                        {idx + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#E6E6E3] dark:border-[#303030]">
                <span className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                  Ready to try this workflow directly in the platform?
                </span>
                <Link
                  to={activeGuide.route}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium hover:opacity-90"
                >
                  {activeGuide.routeLabel} <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </motion.div>
          </AnimatePresence>
        </MotionCard>
      </section>

      {/* 10 Interactive Expandable FAQs */}
      <MotionSection
        delay={0.08}
        aria-labelledby="faq-heading"
        className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="faq-heading" className="text-base font-semibold tracking-[-0.015em]">
              Frequently Asked Questions ({filteredFaqs.length})
            </h2>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
              Expand any question to review detailed guidance on calculations, security and workspace capabilities.
            </p>
          </div>
        </div>

        {filteredFaqs.length === 0 ? (
          <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-6 text-center space-y-2.5">
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
              No FAQs matched &ldquo;{search}&rdquo;. Try clearing your search or selecting All Topics.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSelectedCategory('All');
              }}
              className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-3.5 py-1.5 text-xs font-medium"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
            {filteredFaqs.map((faq) => {
              const isOpen = openFaqId === faq.id;
              return (
                <div key={faq.id} className="py-3 first:pt-1 last:pb-1">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqId(isOpen ? '' : faq.id)}
                    className="w-full flex items-center justify-between gap-4 text-left py-1.5 group"
                  >
                    <div className="space-y-0.5">
                      <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                        {faq.category}
                      </span>
                      <p className="text-sm font-medium group-hover:underline">{faq.question}</p>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-[#636363] dark:text-[#A3A3A3] shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  <MotionCollapse open={isOpen}>
                    <div className="mt-2 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-4 text-xs text-[#555555] dark:text-[#C4C4C4] leading-relaxed max-w-prose">
                      {faq.answer}
                    </div>
                  </MotionCollapse>
                </div>
              );
            })}
          </div>
        )}
      </MotionSection>

      {/* Contact Support Form + Ticket History */}
      <section aria-labelledby="support-heading" className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <MotionCard index={0} className="lg:col-span-6 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <LifeBuoy className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
            <h2 id="support-heading" className="text-base font-semibold tracking-[-0.015em]">
              Contact Support
            </h2>
          </div>

          <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3.5 flex items-start gap-2.5 text-xs text-[#636363] dark:text-[#A3A3A3]">
            <Info className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3] shrink-0 mt-0.5" />
            <span>
              In-app demonstration workflow: submitted tickets are stored directly in your workspace SQLite database and logged in your notification centre rather than dispatched to external email queues.
            </span>
          </div>

          <form noValidate onSubmit={handleTicketSubmit} className="space-y-4">
            <div className="sr-only" aria-hidden="true">
              <label htmlFor="support-website-url">Website URL</label>
              <input
                id="support-website-url"
                name="website_url"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={ticketHoneypot}
                onChange={(e) => setTicketHoneypot(e.target.value)}
              />
            </div>

            <div>
              <FieldLabel htmlFor="support-category" required>
                Topic Category
              </FieldLabel>
              <AppSelect
                id="support-category"
                value={ticketCategory}
                onChange={(e) => setTicketCategory(e.target.value)}
                className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm"
              >
                <option value="General Inquiry">General Inquiry</option>
                <option value="Accounts & Ledger">Accounts &amp; Ledger</option>
                <option value="Payments & Transfers">Payments &amp; Transfers</option>
                <option value="Workspace & Automations">Workspace &amp; Automations</option>
                <option value="AI Assistant">AI Financial Assistant</option>
                <option value="Security & Access">Security &amp; Access</option>
                <option value="Bug Report">Bug Report</option>
              </AppSelect>
            </div>

            <div>
              <FieldLabel htmlFor="support-subject" required>
                Subject
              </FieldLabel>
              <input
                id="support-subject"
                type="text"
                aria-invalid={Boolean(ticketFieldErrors.subject)}
                placeholder="Brief summary of your question or issue"
                value={ticketSubject}
                onChange={(e) => {
                  setTicketSubject(e.target.value);
                  if (ticketFieldErrors.subject) setTicketFieldErrors((p) => ({ ...p, subject: '' }));
                }}
                className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm"
              />
              {ticketFieldErrors.subject && (
                <p className="mt-1 text-xs font-medium text-[#B83232] dark:text-[#F07878]">
                  {ticketFieldErrors.subject}
                </p>
              )}
            </div>

            <div>
              <FieldLabel htmlFor="support-description" required>
                Description
              </FieldLabel>
              <textarea
                id="support-description"
                rows={4}
                aria-invalid={Boolean(ticketFieldErrors.description)}
                placeholder="Include any relevant account reference, workflow step or observed behavior..."
                value={ticketDescription}
                onChange={(e) => {
                  setTicketDescription(e.target.value);
                  if (ticketFieldErrors.description) setTicketFieldErrors((p) => ({ ...p, description: '' }));
                }}
                className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm resize-y"
              />
              {ticketFieldErrors.description && (
                <p className="mt-1 text-xs font-medium text-[#B83232] dark:text-[#F07878]">
                  {ticketFieldErrors.description}
                </p>
              )}
            </div>

            {ticketError && (
              <p role="alert" className="text-xs text-[#B83232] dark:text-[#F07878] font-medium">
                {ticketError}
              </p>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="submit"
                  disabled={submittingTicket}
                  className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-5 py-2.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  {submittingTicket ? 'Submitting Ticket...' : 'Submit Support Ticket'}
                </button>
                <div className="flex items-center gap-3 text-xs text-[#636363] dark:text-[#A3A3A3]">
                  <Link to="/privacy" className="hover:underline">Privacy Policy</Link>
                  <Link to="/terms" className="hover:underline">Terms</Link>
                </div>
              </div>
              {(!ticketSubject.trim() || !ticketDescription.trim()) && (
                <DisabledHint reason="Fill in Subject and Description above to submit an inquiry." />
              )}
            </div>
          </form>
        </MotionCard>

        {/* Support Ticket History */}
        <MotionCard index={1} className="lg:col-span-6 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">Support Ticket History</h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                Persisted demonstration inquiries linked to your account.
              </p>
            </div>
            <span className="text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3]">{tickets.length} total</span>
          </div>

          {loadingTickets ? (
            <div className="space-y-2.5">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="h-20 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse"
                />
              ))}
            </div>
          ) : tickets.length === 0 ? (
            <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-8 text-center space-y-1.5">
              <CheckCircle2 className="w-6 h-6 text-[#636363] dark:text-[#A3A3A3] mx-auto" />
              <p className="text-sm font-medium">No support tickets logged yet</p>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                Submit a ticket using the form to track demonstration inquiries here.
              </p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
              {tickets.map((ticket) => (
                <div
                  key={ticket.id}
                  className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num text-xs font-semibold">
                        {chunkReferenceCode(ticket.ticket_code)}
                      </span>
                      <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{ticket.category}</span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#186F50] dark:text-[#54C99A] capitalize">
                      <Clock className="w-3 h-3" /> {ticket.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-sm font-medium">{ticket.subject}</p>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                    {ticket.description}
                  </p>
                  <p className="text-[10px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                    Logged {ticket.created_at.slice(0, 16).replace('T', ' ')}
                  </p>
                </div>
              ))}
            </div>
          )}
        </MotionCard>
      </section>
    </div>
  );
}
