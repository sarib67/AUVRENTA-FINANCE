import { db } from './db.ts';
import { hashPassword } from './auth.ts';

function daysAgoIso(days: number): string {
  const d = new Date(Date.now() - days * 86_400_000);
  return d.toISOString();
}

function daysFromNowDate(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export function seedLocationsIfEmpty(): void {
  const offices: Array<[string, string, string, string, string, number, number, number, number, number, string, number, string, string]> = [
    [
      'Auvrenta Global HQ',
      'New York',
      'United States',
      'North America',
      'Headquarters',
      40.758,
      -73.9855,
      142,
      4850000000,
      318,
      '350 Madison Avenue, Floor 14, New York, NY (Fictional Demo)',
      1284000000,
      'Primary North American treasury command, institutional clearing desk, and executive board operations.',
      JSON.stringify([
        'Settled $4.85M institutional SWIFT liquidity sweep',
        'Completed Q4 multi-bank cash concentration audit',
        'Onboarded 6 North American corporate treasury mandates',
      ]),
    ],
    [
      'Auvrenta EMEA Regional Office',
      'London',
      'United Kingdom',
      'Europe',
      'Regional Office',
      51.5145,
      -0.0906,
      98,
      3120000000,
      214,
      '22 Bishopsgate, Level 19, London EC2N (Fictional Demo)',
      845000000,
      'Cross-border GBP/EUR FX hedging hub and European institutional settlement desk.',
      JSON.stringify([
        'Executed £2.4M sterling reserve rebalancing',
        'Cleared 114 SEPA & CHAPS corporate disbursements',
      ]),
    ],
    [
      'Auvrenta Zurich Wealth Branch',
      'Zurich',
      'Switzerland',
      'Europe',
      'Branch',
      47.3769,
      8.5417,
      64,
      2890000000,
      145,
      'Bahnhofstrasse 42, 8001 Zurich (Fictional Demo)',
      612000000,
      'Alpine private custody branch overseeing CHF fixed-income and sovereign debt allocations.',
      JSON.stringify([
        'Settled CHF 1.9M sovereign bond coupon tranche',
        'Completed Alpine Holdings AG annual portfolio review',
      ]),
    ],
    [
      'Auvrenta APAC Regional Office',
      'Singapore',
      'Singapore',
      'Asia-Pacific',
      'Regional Office',
      1.2801,
      103.8509,
      87,
      2410000000,
      196,
      '10 Marina Boulevard, Tower 2, Singapore (Fictional Demo)',
      734000000,
      'Asia-Pacific liquidity hub connecting cross-border corporate treasury and ASEAN trade settlement.',
      JSON.stringify([
        'Processed $3.1M APAC trade treasury clearing batch',
        'Expanded multi-currency SGD/USD reserve pool',
      ]),
    ],
    [
      'Auvrenta West Coast Branch',
      'San Francisco',
      'United States',
      'North America',
      'Branch',
      37.7897,
      -122.4014,
      53,
      1760000000,
      128,
      '555 California Street, Suite 2200, San Francisco, CA (Fictional Demo)',
      498000000,
      'Venture & high-growth technology treasury branch managing automated liquidity sweeps.',
      JSON.stringify([
        'Closed $2.98M venture treasury onboarding facility',
        'Automated payroll funding schedule for 18 enterprise accounts',
      ]),
    ],
    [
      'Auvrenta Nordics Client Centre',
      'Stockholm',
      'Sweden',
      'Europe',
      'Client Distribution',
      59.3326,
      18.0649,
      31,
      940000000,
      72,
      'Kungsgatan 28, 111 35 Stockholm (Fictional Demo)',
      264000000,
      'Dedicated Nordic client onboarding and ESG institutional advisory distribution centre.',
      JSON.stringify([
        'Hosted Nordic institutional treasury roundtable',
        'Distributed Q4 green bond allocation briefing',
      ]),
    ],
    [
      'Auvrenta Tokyo Client Centre',
      'Tokyo',
      'Japan',
      'Asia-Pacific',
      'Client Distribution',
      35.6812,
      139.7671,
      46,
      1620000000,
      109,
      '1-5-1 Marunouchi, Chiyoda-ku, Tokyo (Fictional Demo)',
      419000000,
      'Institutional client distribution centre covering JPY corporate mandates and custody support.',
      JSON.stringify([
        'Delivered quarterly Yen FX sensitivity model',
        'Completed 14 institutional client custody reviews',
      ]),
    ],
  ];

  const row = db.prepare('SELECT COUNT(*) as cnt FROM locations').get() as { cnt: number };
  if (row.cnt === 0) {
    const insertLoc = db.prepare(`
      INSERT INTO locations (name, city, country, region, office_type, latitude, longitude, client_count, managed_assets_cents, active_accounts, address, transaction_volume_cents, summary, recent_activity_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const o of offices) {
      insertLoc.run(...o);
    }
  } else {
    // Backfill newly added location detail fields on existing seeded database
    const updLoc = db.prepare(`
      UPDATE locations
      SET office_type = ?, address = ?, transaction_volume_cents = ?, summary = ?, recent_activity_json = ?
      WHERE city = ? AND (address = '' OR address IS NULL)
    `);
    for (const o of offices) {
      updLoc.run(o[4], o[10], o[11], o[12], o[13], o[1]);
    }
    const renameLoc = db.prepare(`UPDATE locations SET name = ? WHERE name = ?`);
    const locRenames: Array<[string, string]> = [
      ['Auvrenta Global HQ', 'Aurelis Global HQ'],
      ['Auvrenta EMEA Regional Office', 'Aurelis EMEA Regional Office'],
      ['Auvrenta Zurich Wealth Branch', 'Aurelis Zurich Wealth Branch'],
      ['Auvrenta APAC Regional Office', 'Aurelis APAC Regional Office'],
      ['Auvrenta West Coast Branch', 'Aurelis West Coast Branch'],
      ['Auvrenta Nordics Client Centre', 'Aurelis Nordics Client Centre'],
      ['Auvrenta Tokyo Client Centre', 'Aurelis Tokyo Client Centre'],
    ];
    for (const [nextName, legacyName] of locRenames) {
      renameLoc.run(nextName, legacyName);
    }
  }
}

export function createEmptyWorkspaceForUser(
  userId: number,
  companyName = 'Auvrenta Workspace',
  roleLabel = 'Managing Director'
): void {
  const existingWs = db.prepare('SELECT id FROM workspaces WHERE user_id = ?').get(userId);
  if (existingWs) return;
  const wsName = companyName.trim() || 'Auvrenta Workspace';
  const slug =
    wsName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'auvrenta-workspace';
  db.prepare(
    'INSERT INTO workspaces (user_id, name, slug, role_label, is_current) VALUES (?, ?, ?, ?, 1)'
  ).run(userId, wsName, slug, roleLabel.trim() || 'Managing Director');
}

export function seedStarterWorkspaceForUser(userId: number, fullName: string, initials: string): void {
  const acctStmt = db.prepare(`
    INSERT INTO accounts (user_id, name, account_number, account_type, currency, balance_cents, status, institution)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const operating = acctStmt.run(userId, 'Operating Treasury', 'AUR-4401-8821', 'current', 'USD', 48524000, 'active', 'Auvrenta Commercial Bank');
  const reserve = acctStmt.run(userId, 'Liquidity Reserve', 'AUR-7712-3044', 'savings', 'USD', 62400000, 'active', 'Auvrenta Reserve Custody');
  const growth = acctStmt.run(userId, 'Institutional Portfolio', 'AUR-9104-5519', 'investment', 'USD', 89350000, 'active', 'Auvrenta Asset Management');
  const term = acctStmt.run(userId, '12-Month Treasury Term', 'AUR-2090-1182', 'fixed_deposit', 'USD', 35000000, 'active', 'Auvrenta Fixed Income');
  const credit = acctStmt.run(userId, 'Corporate Revolving Line', 'AUR-5530-9012', 'credit', 'USD', -6420000, 'active', 'Auvrenta Credit Facility');

  const opId = Number(operating.lastInsertRowid);
  const resId = Number(reserve.lastInsertRowid);
  const grwId = Number(growth.lastInsertRowid);
  const termId = Number(term.lastInsertRowid);
  const crdId = Number(credit.lastInsertRowid);

  const txStmt = db.prepare(`
    INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, description, occurred_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const txs: Array<[number, string, string, string, number, string, string, string, string, string]> = [
    [opId, 'TXN-90412', 'Enterprise Advisory Retainer — Northstar Labs', 'Advisory Revenue', 4850000, 'income', 'SWIFT Wire', 'completed', 'Q4 strategic treasury retainer settlement', daysAgoIso(1)],
    [opId, 'TXN-90411', 'Cloud Infrastructure & Data Feeds', 'Operations', 684000, 'expense', 'Corporate Card', 'completed', 'Bloomberg & market telemetry feed subscription', daysAgoIso(2)],
    [resId, 'TXN-90410', 'Quarterly Yield Sweep', 'Yield Income', 1420000, 'deposit', 'ACH Transfer', 'completed', 'Automated sweep from money market custody', daysAgoIso(3)],
    [grwId, 'TXN-90409', 'Vanguard S&P 500 Allocation', 'Equities', 2500000, 'investment', 'Custody Settlement', 'completed', 'Scheduled index rebalancing order', daysAgoIso(4)],
    [opId, 'TXN-90408', 'Global Executive Payroll Run', 'Payroll', 3120000, 'expense', 'ACH Batch', 'completed', 'Semi-monthly corporate payroll disbursement', daysAgoIso(5)],
    [opId, 'TXN-90407', 'Vanguard Capital Management Fee', 'Advisory Revenue', 6240000, 'income', 'Fedwire', 'completed', 'Asset management quarterly performance fee', daysAgoIso(7)],
    [crdId, 'TXN-90406', 'Zurich Summit Travel & Client Hosting', 'Client Relations', 425000, 'expense', 'Corporate Card', 'completed', 'Institutional LP forum expenses', daysAgoIso(9)],
    [opId, 'TXN-90405', 'Apex Robotics Treasury Setup Fee', 'Consulting Revenue', 2980000, 'income', 'SWIFT Wire', 'completed', 'Cross-border liquidity onboarding fee', daysAgoIso(11)],
    [opId, 'TXN-90404', 'KPMG Statutory Audit Escrow', 'Legal & Compliance', 1150000, 'expense', 'Wire Transfer', 'pending', 'Annual IFRS & SOC2 compliance audit tranche', daysAgoIso(12)],
    [resId, 'TXN-90403', 'Liquidity Transfer to Operating', 'Internal Transfer', 1500000, 'transfer', 'Internal Ledger', 'completed', 'Pre-payroll liquidity balancing', daysAgoIso(14)],
    [opId, 'TXN-90402', 'Meridian BioTech Portfolio Fee', 'Advisory Revenue', 4190000, 'income', 'ACH Credit', 'completed', 'Monthly wealth structuring fee', daysAgoIso(18)],
    [opId, 'TXN-90401', 'Manhattan HQ Lease Settlement', 'Facilities', 1840000, 'expense', 'ACH Debit', 'completed', 'Monthly commercial lease payment', daysAgoIso(21)],
    [termId, 'TXN-90399', 'Fixed Deposit Coupon Distribution', 'Fixed Income', 980000, 'income', 'Custody Credit', 'completed', '4.85% annualized yield payout', daysAgoIso(26)],
    [opId, 'TXN-90398', 'Horizon Logistics FX Hedging Fee', 'Advisory Revenue', 3760000, 'income', 'SWIFT Wire', 'completed', 'Multi-currency treasury advisory', daysAgoIso(34)],
    [opId, 'TXN-90397', 'External Legal Counsel Retainer', 'Legal & Compliance', 940000, 'expense', 'Wire Transfer', 'completed', 'Cross-border regulatory filings', daysAgoIso(39)],
    [opId, 'TXN-90396', 'Sterling Manufacturing Capital Fee', 'Consulting Revenue', 5340000, 'income', 'Fedwire', 'completed', 'Debt restructuring advisory completion', daysAgoIso(46)],
    [opId, 'TXN-90395', 'Enterprise Security & SOC2 Tooling', 'Operations', 520000, 'expense', 'Corporate Card', 'processing', 'Annual security audit infrastructure', daysAgoIso(52)],
    [grwId, 'TXN-90394', 'US Treasury 10Y Bond Coupon', 'Fixed Income', 1650000, 'income', 'Custody Credit', 'completed', 'Semi-annual sovereign coupon settlement', daysAgoIso(61)],
  ];

  for (const t of txs) {
    txStmt.run(userId, ...t);
  }

  const payStmt = db.prepare(`
    INSERT INTO payments (user_id, from_account_id, to_account_id, recipient_name, recipient_reference, payment_type, amount_cents, frequency, scheduled_date, status, notes, is_simulated)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  payStmt.run(userId, opId, null, 'KPMG Statutory Advisory', 'IBAN-CH93-0076-2011', 'scheduled', 1150000, 'once', daysFromNowDate(4), 'scheduled', 'Simulated demonstration payment — Q4 audit installment');
  payStmt.run(userId, resId, opId, 'Operating Treasury', 'AUR-4401-8821', 'internal_transfer', 1500000, 'once', daysFromNowDate(-14), 'completed', 'Simulated internal liquidity rebalance');
  payStmt.run(userId, opId, null, 'Auvrenta Cloud & Market Data', 'ACH-88201944', 'recurring', 684000, 'monthly', daysFromNowDate(12), 'scheduled', 'Simulated recurring market feed billing');
  payStmt.run(userId, opId, null, 'Northstar Labs Settlement', 'WIRE-US-4410', 'receive', 4850000, 'once', daysFromNowDate(-1), 'completed', 'Simulated incoming client wire');

  const invStmt = db.prepare(`
    INSERT INTO investments (user_id, symbol, name, category, quantity, avg_cost_cents, current_price_cents, day_change_pct, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  invStmt.run(userId, 'VOO', 'Vanguard S&P 500 ETF', 'etfs', 650, 44200, 51480, 1.24);
  invStmt.run(userId, 'MSFT', 'Microsoft Corporation', 'equities', 420, 36800, 43950, 0.87);
  invStmt.run(userId, 'UST10Y', 'US Treasury 10Y Note Fund', 'bonds', 1800, 9850, 10120, 0.31);
  invStmt.run(userId, 'SGOV', 'iShares 0-3 Month Treasury ETF', 'fixed_income', 1400, 10010, 10065, 0.04);
  invStmt.run(userId, 'VFIAX', 'Vanguard 500 Index Admiral', 'mutual_funds', 310, 41500, 48820, 1.18);
  invStmt.run(userId, 'NVDA', 'NVIDIA Corporation', 'equities', 580, 9400, 13840, 2.15);

  const watchStmt = db.prepare(`
    INSERT INTO watchlist (user_id, symbol, name, category, price_cents, change_pct)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  watchStmt.run(userId, 'AAPL', 'Apple Inc.', 'equities', 23480, 0.94);
  watchStmt.run(userId, 'BND', 'Vanguard Total Bond Market ETF', 'bonds', 7345, -0.18);
  watchStmt.run(userId, 'QQQ', 'Invesco QQQ Trust', 'etfs', 51240, 1.42);
  watchStmt.run(userId, 'GLD', 'SPDR Gold Shares', 'other', 24690, 0.65);

  const clientStmt = db.prepare(`
    INSERT INTO clients (user_id, client_code, name, email, company, account_type, managed_assets_cents, status, is_demo, last_activity_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  clientStmt.run(userId, 'CL-1041', 'Elena Vance', 'e.vance@northstarlabs.io', 'Northstar Labs', 'Corporate Treasury', 425000000, 'vip', daysAgoIso(1));
  clientStmt.run(userId, 'CL-1042', 'Marcus Thorne', 'm.thorne@meridianbio.com', 'Meridian BioTech', 'Institutional Custody', 318000000, 'active', daysAgoIso(2));
  clientStmt.run(userId, 'CL-1043', 'Clara Lindqvist', 'clara@nordicventures.se', 'Nordic Ventures AB', 'Multi-Currency Reserve', 194000000, 'active', daysAgoIso(4));
  clientStmt.run(userId, 'CL-1044', 'David Chen', 'dchen@apexrobotics.ai', 'Apex Robotics', 'Venture Treasury', 156000000, 'vip', daysAgoIso(3));
  clientStmt.run(userId, 'CL-1045', 'Sophia Sterling', 's.sterling@sterlingmfg.co.uk', 'Sterling Manufacturing', 'Commercial Credit & FX', 278000000, 'active', daysAgoIso(6));
  clientStmt.run(userId, 'CL-1046', 'Henrik Weber', 'h.weber@alpineholdings.ch', 'Alpine Holdings AG', 'Private Wealth', 512000000, 'vip', daysAgoIso(2));
  clientStmt.run(userId, 'CL-1047', 'Nadia Al-Mansoor', 'nadia@crescentcapital.ae', 'Crescent Capital', 'Fixed Income Mandate', 224000000, 'onboarding', daysAgoIso(8));

  const budgetStmt = db.prepare(`
    INSERT INTO budgets (user_id, category, allocated_cents, spent_cents, period)
    VALUES (?, ?, ?, ?, 'monthly')
  `);
  budgetStmt.run(userId, 'Payroll', 3500000, 3120000);
  budgetStmt.run(userId, 'Operations', 1500000, 1204000);
  budgetStmt.run(userId, 'Legal & Compliance', 2500000, 2090000);
  budgetStmt.run(userId, 'Facilities', 2000000, 1840000);
  budgetStmt.run(userId, 'Client Relations', 800000, 425000);

  const notifStmt = db.prepare(`
    INSERT INTO notifications (user_id, title, message, category, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  notifStmt.run(userId, 'Incoming Wire Settled', 'Northstar Labs settled $48,500.00 into Operating Treasury.', 'transaction', 0, daysAgoIso(1));
  notifStmt.run(userId, 'Q4 Audit Milestone Approaching', 'KPMG Statutory Audit Escrow ($11,500.00) is pending final approval.', 'workspace', 0, daysAgoIso(2));
  notifStmt.run(userId, 'Portfolio Rebalance Complete', 'VOO index allocation added $25,000.00 at $514.80 average mark.', 'investment', 1, daysAgoIso(4));

  const autoStmt = db.prepare(`
    INSERT INTO automations (user_id, name, description, category, frequency, is_active, execution_mode, config_json, last_executed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  autoStmt.run(userId, 'Monthly Executive P&L Digest', 'Compile consolidated income statement and cash flow variance summary.', 'Financial Reports', 'Monthly (1st at 08:00)', 1, 'configured_manual', JSON.stringify({ format: 'PDF + CSV', recipients: ['board@auvrenta.com'] }), daysAgoIso(5));
  autoStmt.run(userId, 'Low Liquidity Threshold Alert', 'Trigger real-time WebSocket alert if Operating Treasury dips below $150,000.', 'Balance Alerts', 'Real-time threshold', 1, 'configured_manual', JSON.stringify({ threshold_cents: 15000000, account: 'Operating Treasury' }), daysAgoIso(1));
  autoStmt.run(userId, 'High-Value Transaction Review', 'Flag outgoing transfers exceeding $25,000 for dual-signatory confirmation.', 'Transaction Alerts', 'Continuous rule', 1, 'configured_manual', JSON.stringify({ limit_cents: 2500000 }), daysAgoIso(3));
  autoStmt.run(userId, 'Scheduled Payment Reminder', 'Notify treasury officers 48 hours before recurring vendor disbursements.', 'Payment Reminders', 'Daily check at 09:00', 1, 'configured_manual', JSON.stringify({ lead_hours: 48 }), daysAgoIso(2));
  autoStmt.run(userId, 'Budget Variance Warning', 'Alert department heads when monthly category spend reaches 85% of allocation.', 'Budget Notifications', 'Weekly (Monday)', 0, 'configured_manual', JSON.stringify({ pct_threshold: 85 }), daysAgoIso(10));
  autoStmt.run(userId, 'Portfolio Drift Alert', 'Monitor equity and fixed income weights against target 65/35 mandate.', 'Investment Alerts', 'Market close', 1, 'configured_manual', JSON.stringify({ max_drift_pct: 4.5 }), daysAgoIso(1));

  const taskStmt = db.prepare(`
    INSERT INTO workspace_tasks (user_id, title, description, status_column, priority, category_label, assignee_name, assignee_initials, due_date, progress_pct, comments_json, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  taskStmt.run(
    userId,
    'Review monthly financial statements',
    'Verify consolidated balance sheet, inter-account eliminations, and December accruals.',
    'todo',
    'high',
    'Reporting',
    fullName,
    initials,
    daysFromNowDate(3),
    20,
    JSON.stringify([{ id: 'c1', author: 'Elena Vance', text: 'Trial balance uploaded to treasury folder.', createdAt: daysAgoIso(1) }]),
    0
  );
  taskStmt.run(
    userId,
    'Approve pending audit escrow wire',
    'Confirm KPMG statutory audit invoice #8841 and release $11,500 escrow tranche.',
    'todo',
    'urgent',
    'Compliance',
    'Claire Beaumont',
    'CB',
    daysFromNowDate(2),
    10,
    JSON.stringify([]),
    1
  );
  taskStmt.run(
    userId,
    'Prepare Q4 board liquidity deck',
    'Assemble 12-month revenue trajectory, runway sensitivity, and APAC growth charts.',
    'in_progress',
    'high',
    'Strategy',
    fullName,
    initials,
    daysFromNowDate(5),
    65,
    JSON.stringify([{ id: 'c2', author: fullName, text: 'Drafting cash flow bridge slides.', createdAt: daysAgoIso(1) }]),
    0
  );
  taskStmt.run(
    userId,
    'Reconcile multi-currency FX settlements',
    'Match Zurich and London SWIFT statements against internal ledger references.',
    'in_progress',
    'medium',
    'Treasury',
    'Marcus Thorne',
    'MT',
    daysFromNowDate(4),
    55,
    JSON.stringify([]),
    1
  );
  taskStmt.run(
    userId,
    'Review institutional ETF allocation',
    'Assess VOO and UST10Y weightings ahead of year-end tax-loss harvesting window.',
    'review',
    'medium',
    'Investments',
    'Claire Beaumont',
    'CB',
    daysFromNowDate(6),
    85,
    JSON.stringify([{ id: 'c3', author: 'Claire Beaumont', text: 'Portfolio drift is currently +1.8% equities.', createdAt: daysAgoIso(2) }]),
    0
  );
  taskStmt.run(
    userId,
    'Complete Crescent Capital KYC dossier',
    'Finalize AML documentation and beneficial ownership verification for CL-1047.',
    'review',
    'high',
    'Client Ops',
    fullName,
    initials,
    daysFromNowDate(1),
    90,
    JSON.stringify([]),
    1
  );
  taskStmt.run(
    userId,
    'Execute Q4 payroll disbursement',
    'Completed semi-monthly corporate payroll batch across North America & EMEA.',
    'completed',
    'medium',
    'Operations',
    fullName,
    initials,
    daysFromNowDate(-5),
    100,
    JSON.stringify([]),
    0
  );
  taskStmt.run(
    userId,
    'Renew Bloomberg telemetry licensing',
    'Annual renewal settled via corporate treasury card; receipt archived.',
    'completed',
    'low',
    'Operations',
    'Marcus Thorne',
    'MT',
    daysFromNowDate(-2),
    100,
    JSON.stringify([]),
    1
  );

  const existingWs = db.prepare('SELECT id FROM workspaces WHERE user_id = ?').get(userId);
  if (!existingWs) {
    const userRow = db.prepare('SELECT company_name, role FROM users WHERE id = ?').get(userId) as
      | { company_name?: string; role?: string }
      | undefined;
    const wsName = userRow?.company_name || 'Auvrenta Workspace';
    const slug = wsName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'auvrenta-workspace';
    db.prepare(
      'INSERT INTO workspaces (user_id, name, slug, role_label, is_current) VALUES (?, ?, ?, ?, 1)'
    ).run(userId, wsName, slug, userRow?.role || 'Managing Director');
  }
}

export function ensureDemoSeed(): void {
  seedLocationsIfEmpty();

  const demoAccounts = [
    {
      email: 'alex.mercer@aurelisfinancial.com',
      fullName: 'Alex Mercer',
      companyName: 'Auvrenta Partners',
      role: 'Chief Financial Officer',
      password: process.env.DEMO_ACCOUNT_PASSWORD || 'AurelisDemo2026!',
      initials: 'AM',
    },
    {
      email: 'demo@aurelisfinancial.com',
      fullName: 'Jordan Vance',
      companyName: 'Auvrenta Demo Holdings',
      role: 'Treasury Director',
      password: process.env.DEMO_SECONDARY_PASSWORD || 'DemoAurelis#2026',
      initials: 'JV',
    },
  ];

  for (const acct of demoAccounts) {
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(acct.email) as { id: number } | undefined;
    if (existing) {
      const ws = db.prepare('SELECT id FROM workspaces WHERE user_id = ?').get(existing.id);
      if (!ws) {
        const slug = acct.companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        db.prepare(
          'INSERT INTO workspaces (user_id, name, slug, role_label, is_current) VALUES (?, ?, ?, ?, 1)'
        ).run(existing.id, acct.companyName, slug, acct.role);
      }
      continue;
    }

    const res = db
      .prepare(
        `INSERT INTO users (email, full_name, company_name, role, password_hash, avatar_initials, theme_preference, currency_preference, timezone, email_verified)
         VALUES (?, ?, ?, ?, ?, ?, 'light', 'USD', 'America/New_York', 1)`
      )
      .run(acct.email, acct.fullName, acct.companyName, acct.role, hashPassword(acct.password), acct.initials);

    const userId = Number(res.lastInsertRowid);
    seedStarterWorkspaceForUser(userId, acct.fullName, acct.initials);
  }

  // Safely migrate exact legacy default display strings on existing SQLite databases
  const companyRenames: Array<[string, string]> = [
    ['Auvrenta Partners', 'Aurelis Financial Partners'],
    ['Auvrenta Demo Holdings', 'Aurelis Demo Holdings'],
    ['Auvrenta Workspace', 'Aurelis Financial Workspace'],
    ['Auvrenta Capital Partners', 'Aurelis Capital Partners'],
  ];
  const updUserCompany = db.prepare('UPDATE users SET company_name = ? WHERE company_name = ?');
  const updWsName = db.prepare('UPDATE workspaces SET name = ? WHERE name = ?');
  for (const [nextVal, legacyVal] of companyRenames) {
    updUserCompany.run(nextVal, legacyVal);
    updWsName.run(nextVal, legacyVal);
  }
  const instRenames: Array<[string, string]> = [
    ['Auvrenta Commercial Bank', 'Aurelis Commercial Bank'],
    ['Auvrenta Reserve Custody', 'Aurelis Reserve Custody'],
    ['Auvrenta Asset Management', 'Aurelis Asset Management'],
    ['Auvrenta Fixed Income', 'Aurelis Fixed Income'],
    ['Auvrenta Credit Facility', 'Aurelis Credit Facility'],
    ['Auvrenta Treasury Vault', 'Aurelis Treasury Vault'],
  ];
  const updAcctInst = db.prepare('UPDATE accounts SET institution = ? WHERE institution = ?');
  for (const [nextVal, legacyVal] of instRenames) {
    updAcctInst.run(nextVal, legacyVal);
  }
  db.prepare("UPDATE payments SET recipient_name = 'Auvrenta Cloud & Market Data' WHERE recipient_name = 'Aurelis Cloud & Market Data'").run();
}
