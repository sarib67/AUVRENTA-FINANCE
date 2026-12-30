import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

const dbPath = process.env.AURELIS_DB_PATH
  ? path.resolve(process.env.AURELIS_DB_PATH)
  : path.resolve(process.cwd(), 'app.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA cache_size = -16000;');
db.exec('PRAGMA temp_store = MEMORY;');
db.exec('PRAGMA mmap_size = 67108864;');
db.exec('PRAGMA foreign_keys = ON;');

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      company_name TEXT NOT NULL DEFAULT 'Auvrenta Capital Partners',
      role TEXT NOT NULL DEFAULT 'Managing Director',
      password_hash TEXT NOT NULL,
      avatar_initials TEXT NOT NULL DEFAULT 'AM',
      theme_preference TEXT NOT NULL DEFAULT 'light',
      currency_preference TEXT NOT NULL DEFAULT 'USD',
      timezone TEXT NOT NULL DEFAULT 'America/New_York',
      notifications_enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      account_number TEXT NOT NULL,
      account_type TEXT NOT NULL CHECK(account_type IN ('savings','current','investment','fixed_deposit','credit')),
      currency TEXT NOT NULL DEFAULT 'USD',
      balance_cents INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','frozen','closed')),
      institution TEXT NOT NULL DEFAULT 'Auvrenta Treasury Vault',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_accounts_user ON accounts(user_id);

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      reference_code TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('income','expense','transfer','investment','withdrawal','deposit')),
      payment_method TEXT NOT NULL DEFAULT 'Wire Transfer',
      status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed','pending','failed','processing')),
      description TEXT NOT NULL DEFAULT '',
      occurred_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_tx_user_occurred ON transactions(user_id, occurred_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tx_account ON transactions(account_id);

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      from_account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      to_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      recipient_name TEXT NOT NULL,
      recipient_reference TEXT NOT NULL,
      payment_type TEXT NOT NULL CHECK(payment_type IN ('send','receive','internal_transfer','scheduled','recurring')),
      amount_cents INTEGER NOT NULL,
      frequency TEXT NOT NULL DEFAULT 'once',
      scheduled_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('initiated','pending','processing','awaiting_approval','scheduled','paused','completed','failed','cancelled','partially_refunded','refunded','reversed')),
      notes TEXT NOT NULL DEFAULT '',
      is_simulated INTEGER NOT NULL DEFAULT 1,
      payment_reference TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'USD',
      purpose TEXT NOT NULL DEFAULT 'Vendor / Treasury Payment',
      payment_method TEXT NOT NULL DEFAULT 'Simulated Wire',
      fee_cents INTEGER NOT NULL DEFAULT 0,
      idempotency_key TEXT,
      provider TEXT NOT NULL DEFAULT 'demo_ledger',
      provider_reference TEXT NOT NULL DEFAULT '',
      refunded_cents INTEGER NOT NULL DEFAULT 0,
      requires_approval INTEGER NOT NULL DEFAULT 0,
      approval_status TEXT NOT NULL DEFAULT 'not_required',
      beneficiary_id INTEGER,
      payment_method_id INTEGER,
      max_executions INTEGER,
      completed_executions INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS investments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      symbol TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('equities','mutual_funds','etfs','bonds','fixed_income','other')),
      quantity REAL NOT NULL,
      avg_cost_cents INTEGER NOT NULL,
      current_price_cents INTEGER NOT NULL,
      day_change_pct REAL NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_investments_user ON investments(user_id);

    CREATE TABLE IF NOT EXISTS watchlist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      symbol TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      price_cents INTEGER NOT NULL,
      change_pct REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      client_code TEXT NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      company TEXT NOT NULL,
      account_type TEXT NOT NULL,
      managed_assets_cents INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','onboarding','vip','inactive')),
      is_demo INTEGER NOT NULL DEFAULT 1,
      last_activity_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_clients_user ON clients(user_id);

    CREATE TABLE IF NOT EXISTS budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      allocated_cents INTEGER NOT NULL,
      spent_cents INTEGER NOT NULL DEFAULT 0,
      period TEXT NOT NULL DEFAULT 'monthly'
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'system',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS automations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      frequency TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      execution_mode TEXT NOT NULL DEFAULT 'configured_manual',
      config_json TEXT NOT NULL DEFAULT '{}',
      last_executed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS automation_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      automation_id INTEGER NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK(status IN ('healthy','triggered','completed','failed')),
      summary TEXT NOT NULL,
      metrics_json TEXT NOT NULL DEFAULT '[]',
      findings_json TEXT NOT NULL DEFAULT '[]',
      duration_ms INTEGER NOT NULL DEFAULT 1,
      executed_by TEXT NOT NULL DEFAULT 'manual' CHECK(executed_by IN ('manual','batch_test','scheduled')),
      executed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_automation_runs_user ON automation_runs(user_id, id DESC);

    CREATE TABLE IF NOT EXISTS workspace_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status_column TEXT NOT NULL DEFAULT 'todo' CHECK(status_column IN ('todo','in_progress','review','completed')),
      priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low','medium','high','urgent')),
      category_label TEXT NOT NULL DEFAULT 'Treasury',
      assignee_name TEXT NOT NULL DEFAULT 'Alex Mercer',
      assignee_initials TEXT NOT NULL DEFAULT 'AM',
      due_date TEXT NOT NULL,
      progress_pct INTEGER NOT NULL DEFAULT 0,
      comments_json TEXT NOT NULL DEFAULT '[]',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_user ON workspace_tasks(user_id, status_column, sort_order);

    CREATE TABLE IF NOT EXISTS locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      country TEXT NOT NULL,
      region TEXT NOT NULL,
      office_type TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      client_count INTEGER NOT NULL DEFAULT 0,
      managed_assets_cents INTEGER NOT NULL DEFAULT 0,
      active_accounts INTEGER NOT NULL DEFAULT 0,
      address TEXT NOT NULL DEFAULT '',
      transaction_volume_cents INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL DEFAULT '',
      recent_activity_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS workspace_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      country TEXT NOT NULL,
      region TEXT NOT NULL,
      office_type TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      client_count INTEGER NOT NULL DEFAULT 0,
      managed_assets_cents INTEGER NOT NULL DEFAULT 0,
      active_accounts INTEGER NOT NULL DEFAULT 0,
      transaction_volume_cents INTEGER NOT NULL DEFAULT 0,
      address TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_ws_locations_user ON workspace_locations(user_id);

    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ticket_code TEXT NOT NULL,
      category TEXT NOT NULL,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'submitted',
      is_demo INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_support_user ON support_tickets(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS ai_conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'New Financial Analysis',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_ai_conv_user ON ai_conversations(user_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS ai_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK(role IN ('user','assistant')),
      content TEXT NOT NULL,
      source_mode TEXT NOT NULL DEFAULT 'authoritative_ledger',
      summary_cards_json TEXT NOT NULL DEFAULT '[]',
      chart_preview_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_ai_msg_conv ON ai_messages(conversation_id, id ASC);

    CREATE TABLE IF NOT EXISTS analytics_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      session_id TEXT NOT NULL,
      event_type TEXT NOT NULL CHECK(event_type IN ('page_view','cta_click','performance')),
      route TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      duration_ms INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_analytics_created ON analytics_events(created_at DESC);

    CREATE TABLE IF NOT EXISTS otp_challenges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      challenge_token TEXT NOT NULL UNIQUE,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      purpose TEXT NOT NULL CHECK(purpose IN ('register_workspace','login','forgot_password')),
      otp_hash TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      attempt_count INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      expires_at TEXT NOT NULL,
      resend_available_at TEXT NOT NULL,
      verified_at TEXT,
      invalidated_at TEXT,
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_otp_challenge_token ON otp_challenges(challenge_token);
    CREATE INDEX IF NOT EXISTS idx_otp_email_purpose ON otp_challenges(email, purpose, created_at DESC);

    CREATE TABLE IF NOT EXISTS auth_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      refresh_token_hash TEXT NOT NULL,
      remember_me INTEGER NOT NULL DEFAULT 0,
      user_agent TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      last_used_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON auth_sessions(user_id, revoked_at);

    CREATE TABLE IF NOT EXISTS trusted_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_token_hash TEXT NOT NULL,
      device_label TEXT NOT NULL DEFAULT 'Web Browser',
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      last_used_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_trusted_devices_user ON trusted_devices(user_id, revoked_at);

    CREATE TABLE IF NOT EXISTS security_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL DEFAULT '',
      event_type TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sec_events_user ON security_events(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS workspaces (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      role_label TEXT NOT NULL DEFAULT 'Managing Director',
      is_current INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_workspaces_user ON workspaces(user_id);

    CREATE TABLE IF NOT EXISTS item_reactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK(target_type IN ('ai_message','task','notification')),
      target_id TEXT NOT NULL,
      reaction TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, target_type, target_id, reaction)
    );
    CREATE INDEX IF NOT EXISTS idx_reactions_user_type ON item_reactions(user_id, target_type);

    CREATE TABLE IF NOT EXISTS feedback_ratings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      surface TEXT NOT NULL DEFAULT 'help_centre',
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      comment TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS privacy_consents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      consent_subject TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('essential','analytics','personalization','ai_assistant')),
      choice TEXT NOT NULL CHECK(choice IN ('granted','withdrawn')),
      policy_version TEXT NOT NULL DEFAULT '2026-12-v1',
      method TEXT NOT NULL DEFAULT 'banner',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_privacy_consents_user ON privacy_consents(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_privacy_consents_subject ON privacy_consents(consent_subject, created_at DESC);

    CREATE TABLE IF NOT EXISTS ai_anomaly_briefs (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      months INTEGER NOT NULL,
      scope TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      model TEXT NOT NULL,
      executive_summary TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('nominal','watch','elevated')),
      bullet_insights_json TEXT NOT NULL,
      generated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, months, scope)
    );

    CREATE TABLE IF NOT EXISTS ai_executive_briefs (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scope TEXT NOT NULL,
      range_days INTEGER NOT NULL,
      fingerprint TEXT NOT NULL,
      model TEXT NOT NULL,
      headline TEXT NOT NULL,
      executive_summary TEXT NOT NULL,
      posture TEXT NOT NULL CHECK(posture IN ('healthy','watch','elevated')),
      variance_highlight TEXT NOT NULL,
      drawdown_highlight TEXT NOT NULL,
      priority_actions_json TEXT NOT NULL,
      generated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, scope, range_days)
    );

    CREATE TABLE IF NOT EXISTS gmail_synced_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      gmail_message_id TEXT NOT NULL,
      thread_id TEXT NOT NULL DEFAULT '',
      attachment_id TEXT NOT NULL DEFAULT '',
      attachment_filename TEXT NOT NULL DEFAULT '',
      from_header TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      vendor TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      document_kind TEXT NOT NULL CHECK(document_kind IN ('invoice','receipt','confirmation')),
      flow_type TEXT NOT NULL CHECK(flow_type IN ('inflow','outflow')),
      source_type TEXT NOT NULL CHECK(source_type IN ('email','pdf')),
      amount_cents INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USD',
      occurred_at TEXT NOT NULL,
      include_in_forecast INTEGER NOT NULL DEFAULT 1,
      imported_tx_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
      ai_parsed INTEGER NOT NULL DEFAULT 0,
      confidence_note TEXT NOT NULL DEFAULT '',
      raw_snippet TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, gmail_message_id)
    );
    CREATE INDEX IF NOT EXISTS idx_gmail_synced_user ON gmail_synced_documents(user_id, occurred_at DESC);

    CREATE TABLE IF NOT EXISTS forecast_alert_settings (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      safety_threshold_cents INTEGER NOT NULL DEFAULT 0,
      alert_recipient_email TEXT NOT NULL DEFAULT '',
      auto_alert_armed INTEGER NOT NULL DEFAULT 0,
      last_alert_fingerprint TEXT NOT NULL DEFAULT '',
      last_alert_sent_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS client_invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      target_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      invoice_number TEXT NOT NULL,
      client_name TEXT NOT NULL,
      client_email TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      issue_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','sent','paid','overdue','void')),
      line_items_json TEXT NOT NULL DEFAULT '[]',
      subtotal_cents INTEGER NOT NULL DEFAULT 0,
      tax_rate_bps INTEGER NOT NULL DEFAULT 0,
      tax_cents INTEGER NOT NULL DEFAULT 0,
      total_cents INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      gmail_message_id TEXT NOT NULL DEFAULT '',
      sent_at TEXT,
      paid_at TEXT,
      paid_tx_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, invoice_number)
    );
    CREATE INDEX IF NOT EXISTS idx_client_invoices_user ON client_invoices(user_id, status, due_date);

    CREATE TABLE IF NOT EXISTS gmail_auto_post_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      vendor_pattern TEXT NOT NULL,
      target_account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      default_category TEXT NOT NULL DEFAULT 'Operating Expense',
      flow_type TEXT NOT NULL DEFAULT 'outflow' CHECK(flow_type IN ('inflow','outflow')),
      max_amount_cents INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_matched_at TEXT,
      auto_posted_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_gmail_rules_user ON gmail_auto_post_rules(user_id, is_active);

    CREATE TABLE IF NOT EXISTS fx_rate_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      base_currency TEXT NOT NULL,
      target_currency TEXT NOT NULL,
      condition TEXT NOT NULL CHECK(condition IN ('above','below')),
      target_rate REAL NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      last_triggered_at TEXT,
      last_triggered_rate REAL,
      trigger_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_fx_alerts_user ON fx_rate_alerts(user_id, is_active);

    CREATE TABLE IF NOT EXISTS risk_alert_rules (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      in_app_enabled INTEGER NOT NULL DEFAULT 1,
      email_enabled INTEGER NOT NULL DEFAULT 1,
      recipient_email TEXT NOT NULL DEFAULT '',
      cooldown_minutes INTEGER NOT NULL DEFAULT 60,
      max_drawdown_pct REAL NOT NULL DEFAULT 10,
      var_95_limit_pct REAL NOT NULL DEFAULT 4,
      portfolio_floor_cents INTEGER NOT NULL DEFAULT 0,
      cash_reserve_floor_cents INTEGER NOT NULL DEFAULT 0,
      min_runway_months REAL NOT NULL DEFAULT 6,
      monthly_net_burn_limit_cents INTEGER NOT NULL DEFAULT 0,
      last_evaluated_at TEXT NOT NULL DEFAULT '',
      last_triggered_at TEXT NOT NULL DEFAULT '',
      last_triggered_fingerprint TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS risk_alert_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rule_key TEXT NOT NULL,
      domain TEXT NOT NULL CHECK(domain IN ('portfolio','liquidity','test')),
      severity TEXT NOT NULL CHECK(severity IN ('info','warning','critical')),
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      channels TEXT NOT NULL DEFAULT 'in_app',
      email_status TEXT NOT NULL DEFAULT 'skipped',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_risk_alert_events_user ON risk_alert_events(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS reconciliation_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      pattern TEXT NOT NULL,
      category TEXT NOT NULL,
      flow_type TEXT NOT NULL DEFAULT 'any' CHECK(flow_type IN ('any','inflow','outflow')),
      is_active INTEGER NOT NULL DEFAULT 1,
      match_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_recon_rules_user ON reconciliation_rules(user_id, is_active);

    CREATE TABLE IF NOT EXISTS reconciliation_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      total_rows INTEGER NOT NULL DEFAULT 0,
      matched_duplicates INTEGER NOT NULL DEFAULT 0,
      auto_categorized INTEGER NOT NULL DEFAULT 0,
      exceptions_count INTEGER NOT NULL DEFAULT 0,
      posted_count INTEGER NOT NULL DEFAULT 0,
      skipped_count INTEGER NOT NULL DEFAULT 0,
      net_posted_cents INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'preview' CHECK(status IN ('preview','completed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_recon_batches_user ON reconciliation_batches(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS reconciliation_rows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id INTEGER NOT NULL REFERENCES reconciliation_batches(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      row_index INTEGER NOT NULL,
      occurred_at TEXT NOT NULL,
      description TEXT NOT NULL,
      reference_code TEXT NOT NULL DEFAULT '',
      amount_cents INTEGER NOT NULL,
      flow_type TEXT NOT NULL CHECK(flow_type IN ('inflow','outflow')),
      suggested_category TEXT NOT NULL DEFAULT 'Uncategorized',
      matched_tx_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
      matched_ref_code TEXT NOT NULL DEFAULT '',
      match_confidence INTEGER NOT NULL DEFAULT 0,
      match_reason TEXT NOT NULL DEFAULT '',
      applied_rule_id INTEGER REFERENCES reconciliation_rules(id) ON DELETE SET NULL,
      applied_rule_label TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL DEFAULT 'post' CHECK(action IN ('post','skip_duplicate','skip')),
      is_exception INTEGER NOT NULL DEFAULT 0,
      exception_reason TEXT NOT NULL DEFAULT '',
      posted_tx_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_recon_rows_batch ON reconciliation_rows(batch_id, row_index ASC);
    CREATE INDEX IF NOT EXISTS idx_tx_user_type_occurred ON transactions(user_id, type, occurred_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tx_user_status ON transactions(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_payments_user_status ON payments(user_id, status, scheduled_date);
    CREATE INDEX IF NOT EXISTS idx_notif_user_read ON notifications(user_id, is_read, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_budgets_user ON budgets(user_id);
    CREATE INDEX IF NOT EXISTS idx_watchlist_user ON watchlist(user_id);
    CREATE INDEX IF NOT EXISTS idx_automations_user_active ON automations(user_id, is_active);

    CREATE TABLE IF NOT EXISTS error_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      source TEXT NOT NULL CHECK(source IN ('client','server','api')),
      severity TEXT NOT NULL DEFAULT 'error' CHECK(severity IN ('warning','error','fatal')),
      fingerprint TEXT NOT NULL,
      message TEXT NOT NULL,
      context TEXT NOT NULL DEFAULT '',
      route TEXT NOT NULL DEFAULT '/',
      occurrence_count INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_error_logs_user ON error_logs(user_id, status, last_seen_at DESC);
    CREATE INDEX IF NOT EXISTS idx_error_logs_fp ON error_logs(fingerprint, status);
  `);

  const safeAlter = (sql: string) => {
    try {
      db.exec(sql);
    } catch {
      // Column already exists
    }
  };

  safeAlter('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1');
  safeAlter("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT '+1 (212) 555-0148'");
  safeAlter("ALTER TABLE users ADD COLUMN company_email TEXT NOT NULL DEFAULT 'treasury@auvrenta.com'");
  safeAlter("ALTER TABLE users ADD COLUMN company_phone TEXT NOT NULL DEFAULT '+1 (212) 555-0190'");
  safeAlter("ALTER TABLE users ADD COLUMN company_address TEXT NOT NULL DEFAULT '350 Madison Avenue, Suite 1400, New York, NY 10017'");
  safeAlter("ALTER TABLE users ADD COLUMN date_format TEXT NOT NULL DEFAULT 'YYYY-MM-DD'");
  safeAlter("ALTER TABLE users ADD COLUMN number_format TEXT NOT NULL DEFAULT '1,234.56'");
  safeAlter("ALTER TABLE users ADD COLUMN default_period TEXT NOT NULL DEFAULT '30D'");
  safeAlter("ALTER TABLE users ADD COLUMN language TEXT NOT NULL DEFAULT 'en-US'");
  safeAlter('ALTER TABLE users ADD COLUMN animation_enabled INTEGER NOT NULL DEFAULT 1');
  safeAlter(
    `ALTER TABLE users ADD COLUMN notification_prefs_json TEXT NOT NULL DEFAULT '{"transactions":true,"payments":true,"accounts":true,"investments":true,"security":true,"weekly_summary":false,"monthly_reports":true}'`
  );
  safeAlter("ALTER TABLE users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active'");
  safeAlter('ALTER TABLE users ADD COLUMN deactivated_at TEXT');
  safeAlter('ALTER TABLE users ADD COLUMN ai_consent_enabled INTEGER NOT NULL DEFAULT 0');
  safeAlter("ALTER TABLE users ADD COLUMN dashboard_layout_json TEXT NOT NULL DEFAULT ''");
  safeAlter('ALTER TABLE users ADD COLUMN onboarding_completed INTEGER NOT NULL DEFAULT 1');
  safeAlter("ALTER TABLE users ADD COLUMN onboarding_state_json TEXT NOT NULL DEFAULT '{}'");

  safeAlter("ALTER TABLE locations ADD COLUMN address TEXT NOT NULL DEFAULT ''");
  safeAlter('ALTER TABLE locations ADD COLUMN transaction_volume_cents INTEGER NOT NULL DEFAULT 0');
  safeAlter("ALTER TABLE locations ADD COLUMN summary TEXT NOT NULL DEFAULT ''");
  safeAlter("ALTER TABLE locations ADD COLUMN recent_activity_json TEXT NOT NULL DEFAULT '[]'");

  safeAlter("ALTER TABLE support_tickets ADD COLUMN ticket_type TEXT NOT NULL DEFAULT 'ticket'");
  safeAlter("ALTER TABLE support_tickets ADD COLUMN callback_phone TEXT NOT NULL DEFAULT ''");
  safeAlter("ALTER TABLE support_tickets ADD COLUMN preferred_window TEXT NOT NULL DEFAULT ''");
  safeAlter('ALTER TABLE accounts ADD COLUMN location_id INTEGER REFERENCES workspace_locations(id) ON DELETE SET NULL');
  safeAlter('ALTER TABLE clients ADD COLUMN location_id INTEGER REFERENCES workspace_locations(id) ON DELETE SET NULL');
  safeAlter("ALTER TABLE notifications ADD COLUMN severity TEXT NOT NULL DEFAULT 'info'");
  safeAlter("ALTER TABLE notifications ADD COLUMN action_url TEXT NOT NULL DEFAULT ''");
  safeAlter('ALTER TABLE notifications ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0');

  // Safely upgrade legacy payments table CHECK constraint without losing any existing rows
  const paymentsMeta = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'payments'")
    .get() as { sql?: string } | undefined;

  if (paymentsMeta?.sql && !paymentsMeta.sql.includes('awaiting_approval')) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN;');
    try {
      db.exec(`
        CREATE TABLE payments_v2 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          from_account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
          to_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
          recipient_name TEXT NOT NULL,
          recipient_reference TEXT NOT NULL,
          payment_type TEXT NOT NULL CHECK(payment_type IN ('send','receive','internal_transfer','scheduled','recurring')),
          amount_cents INTEGER NOT NULL,
          frequency TEXT NOT NULL DEFAULT 'once',
          scheduled_date TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('initiated','pending','processing','awaiting_approval','scheduled','paused','completed','failed','cancelled','partially_refunded','refunded','reversed')),
          notes TEXT NOT NULL DEFAULT '',
          is_simulated INTEGER NOT NULL DEFAULT 1,
          payment_reference TEXT NOT NULL DEFAULT '',
          currency TEXT NOT NULL DEFAULT 'USD',
          purpose TEXT NOT NULL DEFAULT 'Vendor / Treasury Payment',
          payment_method TEXT NOT NULL DEFAULT 'Simulated Wire',
          fee_cents INTEGER NOT NULL DEFAULT 0,
          idempotency_key TEXT,
          provider TEXT NOT NULL DEFAULT 'demo_ledger',
          provider_reference TEXT NOT NULL DEFAULT '',
          refunded_cents INTEGER NOT NULL DEFAULT 0,
          requires_approval INTEGER NOT NULL DEFAULT 0,
          approval_status TEXT NOT NULL DEFAULT 'not_required',
          beneficiary_id INTEGER,
          payment_method_id INTEGER,
          max_executions INTEGER,
          completed_executions INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO payments_v2 (
          id, user_id, from_account_id, to_account_id, recipient_name, recipient_reference,
          payment_type, amount_cents, frequency, scheduled_date, status, notes, is_simulated,
          created_at, updated_at, payment_reference, completed_executions
        )
        SELECT
          id, user_id, from_account_id, to_account_id, recipient_name, recipient_reference,
          payment_type, amount_cents, frequency, scheduled_date, status, notes, is_simulated,
          created_at, created_at, 'PAY-' || printf('%06d', id),
          CASE WHEN status = 'completed' THEN 1 ELSE 0 END
        FROM payments;
        DROP TABLE payments;
        ALTER TABLE payments_v2 RENAME TO payments;
        CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_payments_user_status ON payments(user_id, status, scheduled_date);
      `);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  // Ensure new payment columns exist on already-upgraded tables
  safeAlter("ALTER TABLE payments ADD COLUMN payment_reference TEXT NOT NULL DEFAULT ''");
  safeAlter("ALTER TABLE payments ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD'");
  safeAlter("ALTER TABLE payments ADD COLUMN purpose TEXT NOT NULL DEFAULT 'Vendor / Treasury Payment'");
  safeAlter("ALTER TABLE payments ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'Simulated Wire'");
  safeAlter('ALTER TABLE payments ADD COLUMN fee_cents INTEGER NOT NULL DEFAULT 0');
  safeAlter('ALTER TABLE payments ADD COLUMN idempotency_key TEXT');
  safeAlter("ALTER TABLE payments ADD COLUMN provider TEXT NOT NULL DEFAULT 'demo_ledger'");
  safeAlter("ALTER TABLE payments ADD COLUMN provider_reference TEXT NOT NULL DEFAULT ''");
  safeAlter('ALTER TABLE payments ADD COLUMN refunded_cents INTEGER NOT NULL DEFAULT 0');
  safeAlter('ALTER TABLE payments ADD COLUMN requires_approval INTEGER NOT NULL DEFAULT 0');
  safeAlter("ALTER TABLE payments ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'not_required'");
  safeAlter('ALTER TABLE payments ADD COLUMN beneficiary_id INTEGER');
  safeAlter('ALTER TABLE payments ADD COLUMN payment_method_id INTEGER');
  safeAlter('ALTER TABLE payments ADD COLUMN max_executions INTEGER');
  safeAlter('ALTER TABLE payments ADD COLUMN completed_executions INTEGER NOT NULL DEFAULT 0');
  safeAlter("ALTER TABLE payments ADD COLUMN updated_at TEXT NOT NULL DEFAULT (datetime('now'))");

  // Backfill readable payment_reference on any legacy row missing one
  db.exec("UPDATE payments SET payment_reference = 'PAY-' || printf('%06d', id) WHERE payment_reference = '' OR payment_reference IS NULL");

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_user_idempotency
      ON payments(user_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL AND idempotency_key != '';

    CREATE TABLE IF NOT EXISTS payment_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      from_status TEXT NOT NULL,
      to_status TEXT NOT NULL,
      actor_name TEXT NOT NULL DEFAULT 'System',
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_pay_hist_payment ON payment_status_history(payment_id, id ASC);

    CREATE TABLE IF NOT EXISTS payment_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      summary TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_pay_audit_user ON payment_audit_logs(user_id, id DESC);

    CREATE TABLE IF NOT EXISTS beneficiaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      display_name TEXT NOT NULL,
      beneficiary_type TEXT NOT NULL DEFAULT 'vendor' CHECK(beneficiary_type IN ('individual','vendor','enterprise','internal')),
      bank_or_provider TEXT NOT NULL DEFAULT 'Bank Rail',
      masked_identifier TEXT NOT NULL,
      routing_or_ifsc TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'USD',
      verification_status TEXT NOT NULL DEFAULT 'pending' CHECK(verification_status IN ('pending','verified','flagged')),
      is_favourite INTEGER NOT NULL DEFAULT 0,
      transfer_limit_cents INTEGER,
      notes TEXT NOT NULL DEFAULT '',
      last_payment_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_beneficiaries_user ON beneficiaries(user_id, is_favourite DESC, display_name ASC);

    CREATE TABLE IF NOT EXISTS payment_methods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      method_type TEXT NOT NULL CHECK(method_type IN ('bank_account','upi','debit_card','credit_card','wallet')),
      label TEXT NOT NULL,
      provider_name TEXT NOT NULL,
      masked_account TEXT NOT NULL,
      brand_or_rail TEXT NOT NULL DEFAULT '',
      token_reference TEXT NOT NULL DEFAULT '',
      verification_status TEXT NOT NULL DEFAULT 'demo_only' CHECK(verification_status IN ('demo_only','pending','verified')),
      is_default INTEGER NOT NULL DEFAULT 0,
      is_simulated INTEGER NOT NULL DEFAULT 1,
      last_used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_payment_methods_user ON payment_methods(user_id, is_default DESC, id DESC);

    CREATE TABLE IF NOT EXISTS payment_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      request_token TEXT NOT NULL UNIQUE,
      reference_code TEXT NOT NULL,
      payer_name TEXT NOT NULL DEFAULT '',
      payer_email TEXT NOT NULL DEFAULT '',
      amount_cents INTEGER NOT NULL,
      received_cents INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USD',
      description TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('draft','active','partially_paid','paid','expired','cancelled')),
      is_simulated INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_payment_requests_user ON payment_requests(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS payment_refunds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
      refund_reference TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL DEFAULT 'refund' CHECK(kind IN ('refund','reversal')),
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('requested','pending_approval','processing','completed','failed','rejected')),
      provider_reference TEXT NOT NULL DEFAULT '',
      is_simulated INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_payment_refunds_user ON payment_refunds(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_payment_refunds_payment ON payment_refunds(payment_id);

    CREATE TABLE IF NOT EXISTS payment_approvals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
      approval_reference TEXT NOT NULL UNIQUE,
      initiator_name TEXT NOT NULL,
      beneficiary_name TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      purpose TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      reviewer_name TEXT NOT NULL DEFAULT '',
      decision_reason TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_payment_approvals_user ON payment_approvals(user_id, status, created_at DESC);

    CREATE TABLE IF NOT EXISTS payment_security_settings (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      single_tx_limit_cents INTEGER NOT NULL DEFAULT 100000000,
      daily_limit_cents INTEGER NOT NULL DEFAULT 500000000,
      approval_threshold_cents INTEGER NOT NULL DEFAULT 25000000,
      require_approval_above_threshold INTEGER NOT NULL DEFAULT 0,
      block_duplicate_window_seconds INTEGER NOT NULL DEFAULT 120,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_webhook_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      event_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'processed',
      received_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(provider, event_id)
    );

    CREATE TABLE IF NOT EXISTS payment_checkout_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      payment_request_id INTEGER NOT NULL REFERENCES payment_requests(id) ON DELETE CASCADE,
      session_token TEXT NOT NULL UNIQUE,
      provider TEXT NOT NULL DEFAULT 'demo_sandbox',
      provider_order_id TEXT NOT NULL DEFAULT '',
      provider_payment_id TEXT NOT NULL DEFAULT '',
      payer_name TEXT NOT NULL DEFAULT '',
      payer_email TEXT NOT NULL DEFAULT '',
      payer_phone TEXT NOT NULL DEFAULT '',
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      quantity INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','pending','completed','failed','cancelled','expired')),
      payment_method TEXT NOT NULL DEFAULT 'demo_card',
      receipt_number TEXT NOT NULL DEFAULT '',
      payment_id INTEGER REFERENCES payments(id) ON DELETE SET NULL,
      idempotency_key TEXT,
      expires_at TEXT NOT NULL,
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_checkout_sessions_req ON payment_checkout_sessions(payment_request_id, id DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_checkout_sessions_req_idemp
      ON payment_checkout_sessions(payment_request_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL AND idempotency_key != '';

    CREATE TABLE IF NOT EXISTS payment_security_incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      incident_reference TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'medium' CHECK(severity IN ('low','medium','high','critical')),
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','investigating','escalated','resolved')),
      title TEXT NOT NULL,
      detail TEXT NOT NULL,
      related_entity_type TEXT NOT NULL DEFAULT '',
      related_entity_id TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      evidence_json TEXT NOT NULL DEFAULT '{}',
      investigation_notes TEXT NOT NULL DEFAULT '',
      resolved_by TEXT NOT NULL DEFAULT '',
      resolved_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_pay_sec_incidents_user ON payment_security_incidents(user_id, status, id DESC);

    CREATE TABLE IF NOT EXISTS feature_flags (
      flag_key TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      description TEXT NOT NULL DEFAULT '',
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS automation_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      automation_id INTEGER REFERENCES automations(id) ON DELETE CASCADE,
      job_type TEXT NOT NULL DEFAULT 'rule_execution',
      idempotency_key TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','completed','retrying','dead_letter','cancelled')),
      trigger_source TEXT NOT NULL DEFAULT 'scheduled' CHECK(trigger_source IN ('scheduled','event','manual','recovery','retry')),
      event_name TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      timeout_ms INTEGER NOT NULL DEFAULT 15000,
      next_attempt_at TEXT NOT NULL DEFAULT (datetime('now')),
      locked_until TEXT,
      last_error TEXT NOT NULL DEFAULT '',
      result_summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_automation_jobs_due ON automation_jobs(status, next_attempt_at);
    CREATE INDEX IF NOT EXISTS idx_automation_jobs_user ON automation_jobs(user_id, id DESC);

    CREATE TABLE IF NOT EXISTS automation_approvals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      automation_id INTEGER REFERENCES automations(id) ON DELETE SET NULL,
      approval_key TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      action_type TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Payments',
      autonomy_level INTEGER NOT NULL DEFAULT 3 CHECK(autonomy_level IN (2,3)),
      summary TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      payload_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','expired')),
      reviewer_name TEXT NOT NULL DEFAULT '',
      decision_reason TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL,
      reviewed_at TEXT,
      executed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_automation_approvals_user ON automation_approvals(user_id, status, id DESC);

    CREATE TABLE IF NOT EXISTS automation_settings (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      emergency_paused INTEGER NOT NULL DEFAULT 0,
      default_autonomy_level INTEGER NOT NULL DEFAULT 1 CHECK(default_autonomy_level IN (1,2,3)),
      timezone TEXT NOT NULL DEFAULT 'UTC',
      quiet_hours_start TEXT NOT NULL DEFAULT '22:00',
      quiet_hours_end TEXT NOT NULL DEFAULT '07:00',
      daily_digest_enabled INTEGER NOT NULL DEFAULT 1,
      weekly_digest_enabled INTEGER NOT NULL DEFAULT 1,
      auto_recover_on_start INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS automation_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event_name TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      payload_json TEXT NOT NULL DEFAULT '{}',
      matched_rules INTEGER NOT NULL DEFAULT 0,
      enqueued_jobs INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_automation_events_user ON automation_events(user_id, id DESC);
  `);

  // Safe additive columns on existing automations and automation_runs tables
  safeAlter("ALTER TABLE automations ADD COLUMN trigger_type TEXT NOT NULL DEFAULT 'schedule'");
  safeAlter("ALTER TABLE automations ADD COLUMN event_name TEXT NOT NULL DEFAULT ''");
  safeAlter('ALTER TABLE automations ADD COLUMN autonomy_level INTEGER NOT NULL DEFAULT 1');
  safeAlter('ALTER TABLE automations ADD COLUMN next_run_at TEXT');
  safeAlter('ALTER TABLE automations ADD COLUMN max_retries INTEGER NOT NULL DEFAULT 3');
  safeAlter('ALTER TABLE automations ADD COLUMN timeout_ms INTEGER NOT NULL DEFAULT 15000');
  safeAlter('ALTER TABLE automations ADD COLUMN consecutive_failures INTEGER NOT NULL DEFAULT 0');
  safeAlter("ALTER TABLE automations ADD COLUMN last_error TEXT NOT NULL DEFAULT ''");
  safeAlter('ALTER TABLE automations ADD COLUMN locked_until TEXT');
  safeAlter("ALTER TABLE automations ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''");

  safeAlter("ALTER TABLE automation_runs ADD COLUMN idempotency_key TEXT NOT NULL DEFAULT ''");
  safeAlter("ALTER TABLE automation_runs ADD COLUMN trigger_source TEXT NOT NULL DEFAULT 'manual'");
  safeAlter("ALTER TABLE automation_runs ADD COLUMN event_name TEXT NOT NULL DEFAULT ''");
  safeAlter("ALTER TABLE automation_runs ADD COLUMN error_message TEXT NOT NULL DEFAULT ''");
  safeAlter('ALTER TABLE automation_runs ADD COLUMN attempt_number INTEGER NOT NULL DEFAULT 1');
  safeAlter('ALTER TABLE automation_runs ADD COLUMN job_id INTEGER');

  // Safe additive columns for Receive & Links Checkout + Enterprise Payment Security
  safeAlter("ALTER TABLE payment_requests ADD COLUMN link_type TEXT NOT NULL DEFAULT 'fixed'");
  safeAlter('ALTER TABLE payment_requests ADD COLUMN min_amount_cents INTEGER');
  safeAlter('ALTER TABLE payment_requests ADD COLUMN max_amount_cents INTEGER');
  safeAlter('ALTER TABLE payment_requests ADD COLUMN max_uses INTEGER');
  safeAlter('ALTER TABLE payment_requests ADD COLUMN uses_count INTEGER NOT NULL DEFAULT 0');
  safeAlter('ALTER TABLE payment_requests ADD COLUMN allow_partial INTEGER NOT NULL DEFAULT 0');
  safeAlter("ALTER TABLE payment_requests ADD COLUMN product_name TEXT NOT NULL DEFAULT ''");
  safeAlter('ALTER TABLE payment_requests ADD COLUMN unit_price_cents INTEGER');
  safeAlter('ALTER TABLE payment_requests ADD COLUMN invoice_id INTEGER');
  safeAlter('ALTER TABLE payment_requests ADD COLUMN idempotency_key TEXT');
  safeAlter("ALTER TABLE payment_requests ADD COLUMN due_date TEXT NOT NULL DEFAULT ''");
  safeAlter("ALTER TABLE payment_requests ADD COLUMN notes TEXT NOT NULL DEFAULT ''");

  safeAlter("ALTER TABLE payment_approvals ADD COLUMN payload_hash TEXT NOT NULL DEFAULT ''");
  safeAlter("ALTER TABLE payment_approvals ADD COLUMN risk_level TEXT NOT NULL DEFAULT 'low'");
  safeAlter("ALTER TABLE payment_approvals ADD COLUMN risk_reasons_json TEXT NOT NULL DEFAULT '[]'");
  safeAlter('ALTER TABLE payment_approvals ADD COLUMN expires_at TEXT');

  safeAlter('ALTER TABLE payment_refunds ADD COLUMN idempotency_key TEXT');

  safeAlter("ALTER TABLE payment_audit_logs ADD COLUMN actor_name TEXT NOT NULL DEFAULT 'System'");
  safeAlter("ALTER TABLE payment_audit_logs ADD COLUMN actor_role TEXT NOT NULL DEFAULT ''");
  safeAlter("ALTER TABLE payment_audit_logs ADD COLUMN ip_address TEXT NOT NULL DEFAULT ''");
  safeAlter("ALTER TABLE payment_audit_logs ADD COLUMN previous_state TEXT NOT NULL DEFAULT ''");
  safeAlter("ALTER TABLE payment_audit_logs ADD COLUMN new_state TEXT NOT NULL DEFAULT ''");
  safeAlter("ALTER TABLE payment_audit_logs ADD COLUMN approval_reference TEXT NOT NULL DEFAULT ''");
  safeAlter("ALTER TABLE payment_audit_logs ADD COLUMN provider_reference TEXT NOT NULL DEFAULT ''");
  safeAlter("ALTER TABLE payment_audit_logs ADD COLUMN outcome TEXT NOT NULL DEFAULT 'success'");

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_requests_user_idemp
      ON payment_requests(user_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL AND idempotency_key != '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_refunds_user_idemp
      ON payment_refunds(user_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL AND idempotency_key != '';

    CREATE TABLE IF NOT EXISTS email_delivery_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT NOT NULL UNIQUE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      recipient_masked TEXT NOT NULL DEFAULT '',
      recipient_email TEXT NOT NULL DEFAULT '',
      purpose TEXT NOT NULL DEFAULT 'diagnostic_test',
      provider TEXT NOT NULL DEFAULT 'unconfigured',
      provider_message_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('queued','sent','delivered','deferred','bounced','failed','retried')),
      http_status INTEGER,
      latency_ms INTEGER,
      error_detail TEXT NOT NULL DEFAULT '',
      retry_count INTEGER NOT NULL DEFAULT 0,
      can_retry INTEGER NOT NULL DEFAULT 0,
      parent_event_id TEXT NOT NULL DEFAULT '',
      is_diagnostic INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_email_events_created ON email_delivery_events(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_email_events_status ON email_delivery_events(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_email_events_provider_msg ON email_delivery_events(provider_message_id);
  `);
}
