export type ThemeMode = 'light' | 'dark' | 'system';

export interface NotificationPrefs {
  transactions: boolean;
  payments: boolean;
  accounts: boolean;
  investments: boolean;
  security: boolean;
  weekly_summary: boolean;
  monthly_reports: boolean;
}

export interface User {
  id: number;
  email: string;
  full_name: string;
  company_name: string;
  role: string;
  avatar_initials: string;
  theme_preference: ThemeMode;
  currency_preference: string;
  timezone: string;
  notifications_enabled: number;
  email_verified?: number;
  phone?: string;
  company_email?: string;
  company_phone?: string;
  company_address?: string;
  date_format?: string;
  number_format?: string;
  default_period?: string;
  language?: string;
  animation_enabled?: number;
  notification_prefs_json?: string;
  account_status?: string;
  deactivated_at?: string | null;
  ai_consent_enabled?: number;
  dashboard_layout_json?: string;
  onboarding_completed?: number;
  onboarding_state_json?: string;
}

export interface DatabaseBackupRecord {
  filename: string;
  size_bytes: number;
  created_at: string;
  verified: boolean;
}

export interface ErrorLogRecord {
  id: number;
  user_id: number | null;
  source: 'client' | 'server' | 'api';
  severity: 'warning' | 'error' | 'fatal';
  fingerprint: string;
  message: string;
  context: string;
  route: string;
  occurrence_count: number;
  status: 'open' | 'resolved';
  created_at: string;
  last_seen_at: string;
}

export interface PrivacyConsentRecord {
  id: number;
  category: 'essential' | 'analytics' | 'personalization' | 'ai_assistant';
  choice: 'granted' | 'withdrawn';
  policy_version: string;
  method: string;
  created_at: string;
}

export interface PrivacyVendorEntry {
  name: string;
  purpose: string;
  data_shared: string;
  personal_data_involved: boolean;
  processing_region: string;
  controls: string;
}

export interface PrivacyStateResponse {
  policy_version: string;
  ai_consent_enabled: boolean;
  consents: PrivacyConsentRecord[];
  retention_schedule: Array<{ category: string; window: string; basis: string }>;
  vendors: PrivacyVendorEntry[];
}

export interface Workspace {
  id: number;
  user_id: number;
  name: string;
  slug: string;
  role_label: string;
  is_current: number;
  created_at: string;
}

export interface OtpChallenge {
  success?: boolean;
  otp_required: true;
  purpose: 'register_workspace' | 'login' | 'forgot_password';
  challenge_id?: string;
  challenge_token: string;
  email_masked?: string;
  masked_email: string;
  expires_in?: number;
  expires_in_seconds: number;
  resend_available_in?: number;
  resend_cooldown_seconds: number;
  max_attempts: number;
  resends_remaining?: number;
  delivery_channel: 'resend' | 'brevo' | 'sendgrid' | 'webhook' | 'dev_mailbox' | 'unconfigured';
  delivery_notice: string;
  message?: string;
  email?: string;
}

export interface AuthSessionRecord {
  id: number;
  session_id: string;
  remember_me: number;
  user_agent: string;
  ip_address: string;
  expires_at: string;
  last_used_at: string;
  created_at: string;
  is_current: boolean;
}

export interface TrustedDeviceRecord {
  id: number;
  device_id: string;
  device_label: string;
  expires_at: string;
  last_used_at: string;
  created_at: string;
  is_current: boolean;
}

export interface SecurityEventRecord {
  id: number;
  event_type: string;
  detail: string;
  ip_address: string;
  created_at: string;
}

export type AccountType = 'savings' | 'current' | 'investment' | 'fixed_deposit' | 'credit';
export type AccountStatus = 'active' | 'frozen' | 'closed';

export interface Account {
  id: number;
  user_id: number;
  name: string;
  account_number: string;
  account_type: AccountType;
  currency: string;
  balance_cents: number;
  status: AccountStatus;
  institution: string;
  created_at: string;
  updated_at: string;
}

export type TransactionType = 'income' | 'expense' | 'transfer' | 'investment' | 'withdrawal' | 'deposit';
export type TransactionStatus = 'completed' | 'pending' | 'failed' | 'processing';

export interface Transaction {
  id: number;
  user_id: number;
  account_id: number;
  account_name?: string;
  reference_code: string;
  title: string;
  category: string;
  amount_cents: number;
  type: TransactionType;
  payment_method: string;
  status: TransactionStatus;
  description: string;
  occurred_at: string;
  created_at: string;
}

export type PaymentLifecycleStatus =
  | 'initiated'
  | 'pending'
  | 'processing'
  | 'awaiting_approval'
  | 'scheduled'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'partially_refunded'
  | 'refunded'
  | 'reversed';

export interface Payment {
  id: number;
  user_id: number;
  from_account_id: number;
  to_account_id: number | null;
  beneficiary_id?: number | null;
  payment_method_id?: number | null;
  from_account_name?: string;
  to_account_name?: string | null;
  recipient_name: string;
  recipient_reference: string;
  payment_reference?: string | null;
  payment_type: 'send' | 'receive' | 'internal_transfer' | 'scheduled' | 'recurring';
  amount_cents: number;
  currency?: string;
  purpose?: string;
  payment_method?: string;
  fee_cents?: number;
  refunded_cents?: number;
  provider?: string;
  provider_reference?: string | null;
  requires_approval?: number;
  approval_status?: 'not_required' | 'pending' | 'approved' | 'rejected';
  frequency: 'once' | 'daily' | 'weekly' | 'monthly' | 'quarterly';
  scheduled_date: string;
  max_executions?: number | null;
  completed_executions?: number;
  status: PaymentLifecycleStatus;
  notes: string;
  is_simulated: number;
  created_at: string;
  updated_at?: string;
}

export interface InvestmentHolding {
  id: number;
  symbol: string;
  name: string;
  category: 'equities' | 'mutual_funds' | 'etfs' | 'bonds' | 'fixed_income' | 'other';
  quantity: number;
  avg_cost_cents: number;
  current_price_cents: number;
  market_value_cents: number;
  cost_basis_cents: number;
  unrealised_pnl_cents: number;
  return_pct: number;
  day_change_pct: number;
  is_demo: number;
}

export interface WatchlistItem {
  id: number;
  symbol: string;
  name: string;
  category: string;
  price_cents: number;
  change_pct: number;
}

export interface Client {
  id: number;
  client_code: string;
  name: string;
  email: string;
  company: string;
  account_type: string;
  managed_assets_cents: number;
  status: 'active' | 'onboarding' | 'vip' | 'inactive';
  is_demo: number;
  last_activity_at: string;
  created_at: string;
}

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  category: string;
  severity?: 'info' | 'success' | 'warning' | 'critical';
  action_url?: string;
  is_pinned?: number;
  is_read: number;
  created_at: string;
}

export type AutomationRunStatus = 'healthy' | 'triggered' | 'completed' | 'failed';

export interface AutomationMetric {
  label: string;
  value: string;
}

export interface AutomationFinding {
  title: string;
  detail: string;
  severity: 'info' | 'warning' | 'critical' | 'ok';
}

export interface AutomationRunRecord {
  id: number;
  automation_id: number;
  automation_name: string;
  automation_category: string;
  status: AutomationRunStatus;
  summary: string;
  metrics: AutomationMetric[];
  findings: AutomationFinding[];
  duration_ms: number;
  executed_by: 'manual' | 'batch_test' | 'scheduled' | 'event' | 'recovery' | 'retry';
  executed_at: string;
  idempotency_key?: string;
  trigger_source?: string;
  event_name?: string;
  error_message?: string;
  attempt_number?: number;
  job_id?: number | null;
}

export interface AutomationRule {
  id: number;
  name: string;
  description: string;
  category: string;
  frequency: string;
  is_active: number;
  execution_mode: string;
  config_json: string;
  last_executed_at: string | null;
  created_at: string;
  latest_run?: AutomationRunRecord | null;
  run_count?: number;
  trigger_type?: 'schedule' | 'event' | 'condition';
  event_name?: string;
  autonomy_level?: 1 | 2 | 3;
  next_run_at?: string | null;
  max_retries?: number;
  timeout_ms?: number;
  consecutive_failures?: number;
  last_error?: string;
  updated_at?: string;
}

export interface AutomationJob {
  id: number;
  user_id: number;
  automation_id: number | null;
  automation_name?: string;
  job_type: string;
  idempotency_key: string;
  status: 'pending' | 'running' | 'completed' | 'retrying' | 'dead_letter' | 'cancelled';
  trigger_source: string;
  event_name: string;
  payload_json: string;
  attempts: number;
  max_attempts: number;
  timeout_ms: number;
  next_attempt_at: string;
  locked_until: string | null;
  last_error: string;
  result_summary: string;
  created_at: string;
  updated_at: string;
}

export interface AutomationApproval {
  id: number;
  user_id: number;
  automation_id: number | null;
  approval_key: string;
  title: string;
  action_type: string;
  category: string;
  autonomy_level: 2 | 3;
  summary: string;
  payload_json: string;
  payload_hash: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  reviewer_name: string;
  decision_reason: string;
  expires_at: string;
  reviewed_at: string | null;
  executed_at: string | null;
  created_at: string;
}

export interface AutomationSettings {
  user_id: number;
  emergency_paused: number;
  default_autonomy_level: 1 | 2 | 3;
  timezone: string;
  quiet_hours_start: string;
  quiet_hours_end: string;
  daily_digest_enabled: number;
  weekly_digest_enabled: number;
  auto_recover_on_start: number;
  updated_at: string;
}

export interface AutomationEvent {
  id: number;
  user_id: number;
  event_name: string;
  idempotency_key: string;
  payload_json: string;
  matched_rules: number;
  enqueued_jobs: number;
  created_at: string;
}

export interface AutomationEngineHealth {
  emergency_paused: boolean;
  scheduler_active: boolean;
  pending_jobs: number;
  running_jobs: number;
  retrying_jobs: number;
  dead_letter_jobs: number;
  completed_jobs: number;
  overdue_rules: number;
  pending_approvals: number;
  next_scheduled_run_at: string | null;
  last_backup_at: string | null;
  backup_count: number;
  recent_events_24h: number;
  engine_uptime_seconds: number;
}

export type TaskColumn = 'todo' | 'in_progress' | 'review' | 'completed';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface TaskComment {
  id: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface WorkspaceTask {
  id: number;
  title: string;
  description: string;
  status_column: TaskColumn;
  priority: TaskPriority;
  category_label: string;
  assignee_name: string;
  assignee_initials: string;
  due_date: string;
  progress_pct: number;
  comments_json: string;
  sort_order: number;
  created_at: string;
}

export interface OfficeLocation {
  id: number;
  name: string;
  city: string;
  country: string;
  region: string;
  office_type: string;
  latitude: number;
  longitude: number;
  client_count: number;
  managed_assets_cents: number;
  active_accounts: number;
  transaction_volume_cents: number;
  share_of_aum_pct: number;
  turnover_pct: number;
  avg_aum_per_client_cents: number;
  masked_location_label: string;
  summary: string;
  redacted_activity_count: number;
}

export interface GeoAccessPolicy {
  authorized: boolean;
  clearance_tier: 'authorized_executive' | 'restricted_aggregate';
  role_label: string;
  reason: string;
}

export interface RegionalGeoBreakdown {
  region: string;
  hub_count: number;
  client_count: number;
  active_accounts: number;
  managed_assets_cents: number;
  transaction_volume_cents: number;
  share_pct: number;
  turnover_pct: number;
  avg_aum_per_client_cents: number;
}

export interface GeoCorridor {
  id: string;
  from_id: number;
  to_id: number;
  label: string;
  from_city: string;
  to_city: string;
  from_coords: [number, number];
  to_coords: [number, number];
  fx_pair: string;
  corridor_volume_cents: number;
  avg_settlement_hours: number;
}

export interface GeoInsight {
  id: string;
  title: string;
  metric: string;
  detail: string;
  tone: 'positive' | 'neutral' | 'warning';
}

export interface GeoBiDashboardResponse {
  mode: 'demonstration' | 'workspace';
  is_demo_data: boolean;
  workspace_id: number | null;
  access_policy: GeoAccessPolicy;
  summary: {
    total_hubs: number;
    branch_and_hq_count: number;
    total_accounts: number;
    total_clients: number;
    total_managed_assets_cents: number;
    total_transaction_volume_cents: number;
    capital_turnover_pct: number;
    avg_aum_per_client_cents: number;
    concentration_risk: {
      top_region: string;
      top_region_share_pct: number;
      top_hub: string;
      top_hub_share_pct: number;
      status: 'none' | 'balanced' | 'elevated' | 'concentrated';
    };
  };
  regional_breakdown: RegionalGeoBreakdown[];
  corridors: GeoCorridor[];
  insights: GeoInsight[];
  locations: OfficeLocation[];
}

export interface SensitiveGeoDetailsResponse {
  location_id: number;
  hub_name: string;
  city: string;
  country: string;
  region: string;
  full_address: string;
  is_demonstration: boolean;
  transactions: Array<{
    id: number | string;
    reference_code: string;
    title: string;
    category: string;
    amount_cents: number;
    type: string;
    payment_method: string;
    status: string;
    occurred_at: string;
    account_name?: string;
  }>;
  clients: Array<{
    id: number | string;
    client_code: string;
    name: string;
    email: string;
    company: string;
    account_type: string;
    managed_assets_cents: number;
    status: string;
  }>;
}

export interface SupportTicket {
  id: number;
  ticket_code: string;
  category: string;
  subject: string;
  description: string;
  status: string;
  is_demo: number;
  created_at: string;
}

export interface AiConversation {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface AiChatMessage {
  id: number | string;
  role: 'user' | 'assistant';
  content: string;
  source_mode?: string;
  summary_cards?: Array<{ label: string; value: string }>;
  chart_preview?: Array<{ label: string; revenue: number; expenses: number }>;
  created_at?: string;
}

export interface BudgetItem {
  id: number;
  category: string;
  allocated_cents: number;
  spent_cents: number;
  period: string;
}

export interface AnalyticsOverview {
  kpis: {
    total_assets_cents: number;
    assets_delta_pct: number;
    total_revenue_cents: number;
    yearly_revenue_cents: number;
    revenue_delta_pct: number;
    total_expenses_cents: number;
    expenses_delta_pct: number;
    net_profit_cents: number;
    profit_margin_pct: number;
    profit_delta_pct: number;
    incoming_cash_cents: number;
    outgoing_cash_cents: number;
    net_cashflow_cents: number;
    cashflow_delta_pct: number;
    sparklines?: {
      assets: number[];
      revenue: number[];
      expenses: number[];
      profit: number[];
      cashflow: number[];
    };
  };
  health: {
    score: number;
    targetAchievementPct: number;
    tierLabel: string;
    trend_points: number;
    monthly_performance_pct: number;
  };
  distribution: Array<{ name: string; value_cents: number }>;
  expense_by_category: Array<{ category: string; amount_cents: number }>;
  monthly_series: Array<{
    label: string;
    revenue: number;
    previous_revenue: number;
    expenses: number;
    previous_expenses?: number;
    profit: number;
    previous_profit?: number;
    cash_in: number;
    cash_out: number;
    cashflow?: number;
    previous_cashflow?: number;
    assets?: number;
  }>;
  recent_activity: Transaction[];
  accounts_count: number;
  transactions_count: number;
}

export interface MonthlyCashflowBucket {
  monthKey: string;
  label: string;
  inflowCents: number;
  outflowCents: number;
  netCents: number;
  txCount: number;
  topExpenseCategory: string;
  topExpenseCents: number;
}

export interface CashflowAnomalyItem {
  id: string;
  monthKey: string;
  label: string;
  kind: 'outflow_spike' | 'inflow_drop' | 'negative_net' | 'category_spike';
  severity: 'elevated' | 'watch' | 'info';
  title: string;
  metricImpactCents: number;
  variancePct: number;
  zScore: number;
  category?: string;
  detail: string;
}

export interface CashflowAnomalyBrief {
  executive_summary: string;
  severity: 'nominal' | 'watch' | 'elevated';
  bullet_insights: Array<{
    title: string;
    insight: string;
    metric_impact: string;
    recommended_action: string;
  }>;
  model: string;
  generated_at: string;
  fingerprint: string;
  is_stale: boolean;
}

export interface CashflowAnomalyResponse {
  report: {
    monthsAnalyzed: number;
    scope: string;
    hasRecords: boolean;
    baseline: {
      avgInflowCents: number;
      avgOutflowCents: number;
      avgNetCents: number;
      stdDevOutflowCents: number;
      stdDevNetCents: number;
    };
    monthlySeries: MonthlyCashflowBucket[];
    anomalies: CashflowAnomalyItem[];
    fingerprint: string;
  };
  gemini_configured: boolean;
  ai_consent_enabled: boolean;
  gemini_brief: CashflowAnomalyBrief | null;
}

export interface GmailSyncedDocument {
  id: number;
  user_id: number;
  gmail_message_id: string;
  thread_id: string;
  attachment_id: string;
  attachment_filename: string;
  from_header: string;
  subject: string;
  vendor: string;
  title: string;
  category: string;
  document_kind: 'invoice' | 'receipt' | 'confirmation';
  flow_type: 'inflow' | 'outflow';
  source_type: 'email' | 'pdf';
  amount_cents: number;
  currency: string;
  occurred_at: string;
  include_in_forecast: number;
  imported_tx_id: number | null;
  ai_parsed: number;
  confidence_note: string;
  raw_snippet: string;
  created_at: string;
  updated_at: string;
}

export interface ForecastAlertSettings {
  safety_threshold_cents: number;
  alert_recipient_email: string;
  auto_alert_armed: number;
  last_alert_fingerprint: string;
  last_alert_sent_at: string;
}

export interface ForecastGeminiInsights {
  executive_assessment: string;
  risk_level: 'low' | 'moderate' | 'critical';
  model: string;
  generated_at: string;
  runway_risks: Array<{
    title: string;
    severity: 'high' | 'medium' | 'watch';
    month_label: string;
    impact: string;
    mitigation: string;
  }>;
  optimization_opportunities: Array<{
    title: string;
    potential_impact: string;
    timeframe: string;
    action_step: string;
  }>;
}

export interface InvoiceLineItem {
  description: string;
  quantity: number;
  unit_price_cents: number;
}

export type ClientInvoiceStatus = 'draft' | 'sent' | 'paid' | 'overdue' | 'void';

export interface ClientInvoice {
  id: number;
  user_id: number;
  client_id: number | null;
  target_account_id: number | null;
  target_account_name?: string | null;
  invoice_number: string;
  client_name: string;
  client_email: string;
  currency: string;
  issue_date: string;
  due_date: string;
  status: ClientInvoiceStatus;
  effective_status?: ClientInvoiceStatus;
  line_items_json: string;
  line_items?: InvoiceLineItem[];
  subtotal_cents: number;
  tax_rate_bps: number;
  tax_cents: number;
  total_cents: number;
  notes: string;
  gmail_message_id: string;
  sent_at: string | null;
  paid_at: string | null;
  paid_tx_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface InvoicesSummary {
  total_outstanding_cents: number;
  overdue_cents: number;
  draft_cents: number;
  collected_cents: number;
  open_count: number;
  overdue_count: number;
  total_count: number;
}

export interface GmailAutoPostRule {
  id: number;
  user_id: number;
  vendor_pattern: string;
  target_account_id: number;
  account_name?: string;
  default_category: string;
  flow_type: 'inflow' | 'outflow';
  max_amount_cents: number;
  is_active: number;
  last_matched_at: string | null;
  auto_posted_count: number;
  created_at: string;
  updated_at: string;
}

export interface PaymentStatusHistoryItem {
  id: number;
  payment_id: number;
  from_status: string;
  to_status: string;
  actor_name: string;
  reason: string;
  created_at: string;
}

export interface PaymentProviderItem {
  id: string;
  name: string;
  region: string;
  status: 'configured' | 'not_configured';
  env_keys: string[];
}

export interface PaymentProviderReadiness {
  operating_mode: 'demo' | 'live';
  webhook_secret_configured: boolean;
  providers: PaymentProviderItem[];
}

export interface PaymentOverviewResponse {
  operating_mode: 'demo' | 'live';
  pending_approvals_count: number;
  kpis: {
    total_sent_cents: number;
    sent_delta_pct: number;
    total_received_cents: number;
    successful_count: number;
    pending_count: number;
    failed_count: number;
    total_refunds_cents: number;
    avg_transaction_cents: number;
    monthly_volume_cents: number;
    monthly_volume_delta_pct: number;
  };
  volume_series: Array<{ bucket: string; label: string; sent_cents: number; received_cents: number }>;
  status_distribution: Array<{ status: string; count: number }>;
  method_distribution: Array<{ method: string; volume_cents: number }>;
  recent_payments: Payment[];
  upcoming_payments: Payment[];
  activity_timeline: Array<{
    id: number;
    entity_type: string;
    entity_id: string;
    action: string;
    summary: string;
    created_at: string;
  }>;
}

export interface Beneficiary {
  id: number;
  user_id: number;
  display_name: string;
  beneficiary_type: 'individual' | 'vendor' | 'enterprise' | 'internal';
  bank_or_provider: string;
  masked_identifier: string;
  routing_or_ifsc: string;
  currency: string;
  is_favourite: number;
  verification_status: 'pending' | 'verified' | 'flagged';
  transfer_limit_cents: number | null;
  last_paid_at: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface PaymentMethodItem {
  id: number;
  method_type: 'bank_account' | 'upi' | 'debit_card' | 'credit_card' | 'wallet';
  label: string;
  provider_name: string;
  masked_account: string;
  brand_or_rail: string;
  verification_status: 'pending' | 'verified' | 'expired';
  is_default: number;
  is_simulated: number;
  last_used_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentRequestItem {
  id: number;
  request_token: string;
  reference_code: string;
  target_account_id: number | null;
  target_account_name?: string | null;
  payer_name: string;
  payer_email: string;
  amount_cents: number;
  received_cents?: number;
  currency: string;
  description: string;
  link_type?: 'fixed' | 'custom_amount' | 'product';
  min_amount_cents?: number | null;
  max_amount_cents?: number | null;
  max_uses?: number | null;
  uses_count?: number;
  allow_partial?: number;
  product_name?: string;
  unit_price_cents?: number | null;
  invoice_id?: number | null;
  invoice_number?: string | null;
  due_date?: string;
  notes?: string;
  status: 'active' | 'partially_paid' | 'paid' | 'expired' | 'cancelled';
  expires_at: string;
  paid_at: string | null;
  payment_id: number | null;
  is_simulated: number;
  created_at: string;
}

export interface PaymentCollectionItem {
  id: number;
  payment_request_id: number;
  session_token: string;
  provider: string;
  provider_order_id: string;
  provider_payment_id: string;
  payer_name: string;
  payer_email: string;
  payer_phone: string;
  amount_cents: number;
  currency: string;
  quantity: number;
  status: 'active' | 'pending' | 'completed' | 'failed' | 'cancelled';
  payment_method: string;
  receipt_number: string;
  payment_id: number | null;
  payment_reference?: string | null;
  reference_code: string;
  description: string;
  link_type: string;
  product_name: string;
  completed_at: string | null;
  created_at: string;
}

export interface PublicCheckoutData {
  link: {
    request_token: string;
    reference_code: string;
    business_name: string;
    business_email: string;
    business_phone: string;
    link_type: 'fixed' | 'custom_amount' | 'product';
    product_name: string;
    description: string;
    amount_cents: number;
    remaining_cents: number;
    min_amount_cents: number | null;
    max_amount_cents: number | null;
    unit_price_cents: number | null;
    currency: string;
    allow_partial: boolean;
    max_uses: number | null;
    uses_count: number;
    expires_at: string;
    due_date: string;
    invoice_number: string | null;
    default_payer_name: string;
    default_payer_email: string;
    link_state: 'active' | 'expired' | 'cancelled' | 'already_completed';
  };
  session: {
    session_token: string;
    provider: string;
    provider_order_id: string;
    provider_payment_id?: string;
    payer_name: string;
    payer_email: string;
    amount_cents: number;
    currency: string;
    quantity: number;
    status: 'active' | 'pending' | 'completed' | 'failed' | 'cancelled';
    payment_method: string;
    receipt_number: string;
    expires_at: string;
    completed_at: string | null;
  } | null;
  provider_readiness: {
    operating_mode: 'demo' | 'live';
    available_methods: string[];
  };
}

export interface PaymentRefundItem {
  id: number;
  payment_id: number;
  payment_reference?: string;
  recipient_name?: string;
  original_amount_cents?: number;
  payment_status?: string;
  refund_reference: string;
  kind: 'refund' | 'reversal';
  amount_cents: number;
  reason: string;
  status: 'completed' | 'pending' | 'rejected';
  is_simulated: number;
  created_at: string;
}

export interface PaymentApprovalItem {
  id: number;
  payment_id: number;
  approval_reference?: string;
  payment_reference?: string;
  payment_type?: string;
  payment_status?: string;
  scheduled_date?: string;
  initiator_name?: string;
  beneficiary_name?: string;
  amount_cents?: number;
  currency?: string;
  purpose?: string;
  payload_hash?: string;
  risk_level?: 'low' | 'medium' | 'high' | 'critical';
  risk_reasons_json?: string;
  expires_at?: string | null;
  status: 'pending' | 'approved' | 'rejected';
  reviewer_name?: string;
  decision_reason?: string;
  reviewed_at?: string | null;
  created_at: string;
}

export interface PaymentSecurityIncidentItem {
  id: number;
  incident_reference: string;
  category: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  status: 'open' | 'investigating' | 'escalated' | 'resolved';
  title: string;
  detail: string;
  related_entity_type: string;
  related_entity_id: string;
  ip_address: string;
  investigation_notes: string;
  resolved_by: string;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentAnalyticsResponse {
  operating_mode: 'demo' | 'live';
  summary: {
    total_count: number;
    total_volume_cents: number;
    incoming_cents: number;
    outgoing_cents: number;
    avg_value_cents: number;
    success_rate_pct: number;
    failure_rate_pct: number;
    refund_rate_pct: number;
  };
  top_beneficiaries: Array<{ name: string; total_cents: number; count: number }>;
  method_breakdown: Array<{ method: string; total_cents: number; count: number }>;
  monthly_trend: Array<{ month: string; volume_cents: number; count: number; incoming_cents?: number; outgoing_cents?: number }>;
  failed_payments: Payment[];
}

export interface PaymentSecurityResponse {
  settings: {
    user_id: number;
    single_tx_limit_cents: number;
    daily_limit_cents: number;
    approval_threshold_cents: number;
    require_approval_above_threshold: boolean;
    block_duplicate_window_seconds: number;
    updated_at: string;
  };
  provider_readiness: PaymentProviderReadiness;
  pending_approvals_count: number;
  active_payment_methods_count: number;
  audit_logs: Array<{
    id: number;
    entity_type: string;
    entity_id: string;
    action: string;
    summary: string;
    actor_name?: string;
    actor_role?: string;
    ip_address?: string;
    previous_state?: string;
    new_state?: string;
    approval_reference?: string;
    provider_reference?: string;
    outcome?: 'success' | 'blocked' | 'failed';
    metadata_json: string;
    created_at: string;
  }>;
  recent_auth_events: Array<{
    id: number;
    event_type: string;
    detail: string;
    ip_address: string;
    created_at: string;
  }>;
  incidents: PaymentSecurityIncidentItem[];
}
