import { db } from './db.ts';

export interface FeatureFlagDefinition {
  key: string;
  description: string;
  defaultEnabled: boolean;
}

export const FEATURE_FLAG_DEFINITIONS: readonly FeatureFlagDefinition[] = [
  {
    key: 'ai_assistant',
    description: 'Enable AI financial assistant and anomaly briefing workflows.',
    defaultEnabled: true,
  },
  {
    key: 'live_fx_rates',
    description: 'Fetch live FX rates from the external exchange-rate upstream.',
    defaultEnabled: true,
  },
  {
    key: 'automations_scheduler',
    description: 'Run scheduled background treasury automations.',
    defaultEnabled: true,
  },
  {
    key: 'gmail_sync',
    description: 'Allow Gmail invoice and receipt synchronization.',
    defaultEnabled: true,
  },
  {
    key: 'automated_backups',
    description: 'Run scheduled online SQLite backups via the job queue.',
    defaultEnabled: true,
  },
  {
    key: 'payments_execution',
    description: 'Allow creating and executing outbound payment transfers.',
    defaultEnabled: true,
  },
];

const KNOWN_FLAG_MAP = new Map(FEATURE_FLAG_DEFINITIONS.map((f) => [f.key, f]));

function parseEnvOverride(key: string): boolean | null {
  const envName = `FF_${key.toUpperCase()}`;
  const raw = process.env[envName];
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return null;
}

export function isFeatureFlagEnabled(key: string): boolean {
  const envOverride = parseEnvOverride(key);
  if (envOverride !== null) return envOverride;

  const def = KNOWN_FLAG_MAP.get(key);
  try {
    const row = db
      .prepare('SELECT enabled FROM feature_flags WHERE flag_key = ?')
      .get(key) as { enabled: number } | undefined;
    if (row) return row.enabled === 1;
  } catch {
    // Fall back safely if table is not yet initialized
  }
  return def ? def.defaultEnabled : false;
}

export function evaluateAllFeatureFlags(): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const def of FEATURE_FLAG_DEFINITIONS) {
    out[def.key] = isFeatureFlagEnabled(def.key);
  }
  return out;
}

export interface FeatureFlagRecord {
  key: string;
  description: string;
  enabled: boolean;
  source: 'env' | 'database' | 'default';
  updated_at: string | null;
}

export function listFeatureFlags(): FeatureFlagRecord[] {
  let rows: Array<{ flag_key: string; enabled: number; updated_at: string | null }> = [];
  try {
    rows = db
      .prepare('SELECT flag_key, enabled, updated_at FROM feature_flags')
      .all() as Array<{ flag_key: string; enabled: number; updated_at: string | null }>;
  } catch {
    rows = [];
  }
  const dbMap = new Map(rows.map((r) => [r.flag_key, r]));

  return FEATURE_FLAG_DEFINITIONS.map((def) => {
    const envOverride = parseEnvOverride(def.key);
    const dbRow = dbMap.get(def.key);
    if (envOverride !== null) {
      return {
        key: def.key,
        description: def.description,
        enabled: envOverride,
        source: 'env',
        updated_at: dbRow?.updated_at ?? null,
      };
    }
    if (dbRow) {
      return {
        key: def.key,
        description: def.description,
        enabled: dbRow.enabled === 1,
        source: 'database',
        updated_at: dbRow.updated_at,
      };
    }
    return {
      key: def.key,
      description: def.description,
      enabled: def.defaultEnabled,
      source: 'default',
      updated_at: null,
    };
  });
}

export function setFeatureFlag(
  key: string,
  enabled: boolean,
  updatedByUserId: number | null
): FeatureFlagRecord | null {
  const def = KNOWN_FLAG_MAP.get(key);
  if (!def) return null;

  db.prepare(
    `INSERT INTO feature_flags (flag_key, enabled, description, updated_by, updated_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(flag_key) DO UPDATE SET
       enabled = excluded.enabled,
       updated_by = excluded.updated_by,
       updated_at = datetime('now')`
  ).run(key, enabled ? 1 : 0, def.description, updatedByUserId);

  return listFeatureFlags().find((f) => f.key === key) ?? null;
}
