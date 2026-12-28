import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { db } from './db.ts';

export const BACKUP_PREFIX = 'auvrenta-backup-';
export const DEFAULT_BACKUP_RETENTION = 7;
export const BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface DatabaseBackupRecord {
  filename: string;
  size_bytes: number;
  created_at: string;
  verified: boolean;
}

export function getBackupDir(): string {
  const raw = process.env.AURELIS_BACKUP_DIR?.trim();
  return raw ? path.resolve(raw) : path.resolve(process.cwd(), 'backups');
}

function getBackupRetention(): number {
  const parsed = Number(process.env.AURELIS_BACKUP_RETENTION || DEFAULT_BACKUP_RETENTION);
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_BACKUP_RETENTION;
  return Math.min(30, Math.floor(parsed));
}

function ensureBackupDir(): string {
  const dir = getBackupDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function escapeSqliteStringLiteral(value: string): string {
  return value.replace(/'/g, "''");
}

function verifySnapshotIntegrity(filePath: string): boolean {
  let checkDb: DatabaseSync | null = null;
  try {
    checkDb = new DatabaseSync(filePath, { readOnly: true });
    const row = checkDb.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined;
    return row?.quick_check === 'ok';
  } catch {
    return false;
  } finally {
    try {
      checkDb?.close();
    } catch {
      // ignore close errors
    }
  }
}

export function listDatabaseBackups(): DatabaseBackupRecord[] {
  const dir = getBackupDir();
  if (!fs.existsSync(dir)) return [];

  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((ent) => ent.isFile() && ent.name.startsWith(BACKUP_PREFIX) && ent.name.endsWith('.db'));

  const records = entries
    .map((ent) => {
      const fullPath = path.join(dir, ent.name);
      const stat = fs.statSync(fullPath);
      return {
        filename: ent.name,
        size_bytes: stat.size,
        created_at: stat.mtime.toISOString(),
        verified: stat.size > 0,
      };
    })
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  return records;
}

export function pruneOldBackups(keepCount = getBackupRetention()): number {
  const dir = getBackupDir();
  if (!fs.existsSync(dir)) return 0;

  const listed = listDatabaseBackups();
  if (listed.length <= keepCount) return 0;

  let removed = 0;
  for (const old of listed.slice(keepCount)) {
    try {
      fs.unlinkSync(path.join(dir, old.filename));
      removed += 1;
    } catch {
      // ignore deletion failure for already-removed file
    }
  }
  return removed;
}

export function createDatabaseBackup(): DatabaseBackupRecord {
  const dir = ensureBackupDir();
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const nonce = randomBytes(3).toString('hex');
  const filename = `${BACKUP_PREFIX}${stamp}-${nonce}.db`;
  const targetPath = path.join(dir, filename);

  // SQLite VACUUM INTO creates a consistent, defragmented online snapshot safe under WAL mode
  db.exec(`VACUUM INTO '${escapeSqliteStringLiteral(targetPath)}'`);

  const verified = verifySnapshotIntegrity(targetPath);
  if (!verified) {
    try {
      fs.unlinkSync(targetPath);
    } catch {
      // ignore cleanup failure
    }
    throw new Error('Backup snapshot failed integrity check.');
  }

  const stat = fs.statSync(targetPath);
  pruneOldBackups();

  return {
    filename,
    size_bytes: stat.size,
    created_at: stat.mtime.toISOString(),
    verified: true,
  };
}

export function runScheduledBackupIfDue(intervalMs = BACKUP_INTERVAL_MS): DatabaseBackupRecord | null {
  try {
    const existing = listDatabaseBackups();
    if (existing.length > 0) {
      const latestMs = Date.parse(existing[0].created_at);
      if (Number.isFinite(latestMs) && Date.now() - latestMs < intervalMs) {
        return null;
      }
    }
    return createDatabaseBackup();
  } catch (err) {
    if (process.env.NODE_ENV !== 'production') {
      console.error('Scheduled database backup skipped:', err instanceof Error ? err.message : 'Unknown error');
    }
    return null;
  }
}
