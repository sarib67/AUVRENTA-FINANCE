import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  DatabaseBackup,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import { useToast } from '../context/ToastContext';
import type { DatabaseBackupRecord, ErrorLogRecord } from '../types';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestamp(iso: string): string {
  const clean = iso.includes('T') ? iso.slice(0, 16).replace('T', ' ') : iso.slice(0, 16);
  return `${clean} UTC`;
}

export function DatabaseBackupsPanel() {
  const { pushToast } = useToast();
  const [backups, setBackups] = useState<DatabaseBackupRecord[]>([]);
  const [retentionCount, setRetentionCount] = useState(7);
  const [schedule, setSchedule] = useState('Daily rolling online snapshot');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [restricted, setRestricted] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadBackups = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    setRestricted(false);
    try {
      const data = await apiClient.get<{
        backups: DatabaseBackupRecord[];
        retention_count: number;
        schedule: string;
      }>('/system/backups');
      setBackups(data.backups || []);
      setRetentionCount(data.retention_count || 7);
      setSchedule(data.schedule || 'Daily rolling online snapshot');
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setRestricted(true);
      } else {
        setErrorMsg(err instanceof ApiError ? err.detail : 'Unable to load backup history.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBackups();
  }, [loadBackups]);

  const handleCreateBackup = async () => {
    setCreating(true);
    setErrorMsg('');
    try {
      const res = await apiClient.post<{
        backup: DatabaseBackupRecord;
        backups: DatabaseBackupRecord[];
        retention_count: number;
        schedule: string;
      }>('/system/backups', {});
      setBackups(res.backups || []);
      setRetentionCount(res.retention_count || 7);
      pushToast({
        title: 'Backup verified',
        description: `Created snapshot ${res.backup.filename} (${formatBytes(res.backup.size_bytes)}).`,
        variant: 'success',
      });
    } catch (err) {
      const msg = err instanceof ApiError ? err.detail : 'Failed to create database snapshot.';
      setErrorMsg(msg);
      pushToast({ title: 'Backup failed', description: msg, variant: 'error' });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      data-testid="database-backups-panel"
      className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] p-6 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <DatabaseBackup className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
            <h3 className="text-base font-semibold tracking-[-0.015em]">Automated Database Backups</h3>
          </div>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
            {schedule} · Keeps the latest {retentionCount} integrity-checked SQLite snapshots.
          </p>
        </div>

        {!restricted && (
          <button
            type="button"
            data-testid="create-backup-btn"
            disabled={creating || loading}
            onClick={() => void handleCreateBackup()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${creating ? 'animate-spin' : ''}`} />
            <span>{creating ? 'Creating Snapshot…' : 'Create Backup Now'}</span>
          </button>
        )}
      </div>

      {restricted ? (
        <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] px-3.5 py-3 text-xs text-[#636363] dark:text-[#A3A3A3]">
          Database backup management is restricted to authorized workspace administrators.
        </div>
      ) : loading ? (
        <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] h-20 animate-pulse" />
      ) : errorMsg ? (
        <div
          role="alert"
          className="rounded-xl border border-[#B83232]/30 bg-[#B83232]/10 dark:border-[#F07878]/30 dark:bg-[#F07878]/10 px-3.5 py-2.5 text-xs text-[#B83232] dark:text-[#F07878] flex items-center justify-between gap-3"
        >
          <span>{errorMsg}</span>
          <button type="button" onClick={() => void loadBackups()} className="underline font-medium shrink-0">
            Retry
          </button>
        </div>
      ) : backups.length === 0 ? (
        <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] px-4 py-5 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
          No snapshots recorded yet. Run your first verified backup above.
        </div>
      ) : (
        <div className="space-y-2 max-h-56 overflow-y-auto">
          {backups.map((b) => (
            <div
              key={b.filename}
              className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3]/80 dark:border-[#303030] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <p className="font-mono-num font-medium truncate">{b.filename}</p>
                <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                  {formatTimestamp(b.created_at)} · {formatBytes(b.size_bytes)}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-lg bg-[#186F50]/10 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A] px-2.5 py-0.5 text-[11px] font-medium shrink-0">
                <ShieldCheck className="w-3 h-3" />
                <span>{b.verified ? 'Integrity Verified' : 'Pending Check'}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ErrorTrackingPanel() {
  const { pushToast } = useToast();
  const [errors, setErrors] = useState<ErrorLogRecord[]>([]);
  const [summary, setSummary] = useState({ open_count: 0, resolved_count: 0, total_occurrences: 0 });
  const [includesServer, setIncludesServer] = useState(false);
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const loadErrors = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const qs = filter === 'all' ? '' : `?status=${filter}`;
      const data = await apiClient.get<{
        errors: ErrorLogRecord[];
        summary: { open_count: number; resolved_count: number; total_occurrences: number };
        includes_server_errors: boolean;
      }>(`/errors${qs}`);
      setErrors(data.errors || []);
      setSummary(data.summary || { open_count: 0, resolved_count: 0, total_occurrences: 0 });
      setIncludesServer(Boolean(data.includes_server_errors));
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.detail : 'Unable to load error tracking logs.');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void loadErrors();
  }, [loadErrors]);

  const handleToggleStatus = async (item: ErrorLogRecord) => {
    const nextStatus = item.status === 'open' ? 'resolved' : 'open';
    setUpdatingId(item.id);
    try {
      const res = await apiClient.patch<{ error: ErrorLogRecord }>(`/errors/${item.id}/status`, {
        status: nextStatus,
      });
      setErrors((prev) => prev.map((e) => (e.id === item.id ? res.error : e)));
      setSummary((prev) => ({
        ...prev,
        open_count: prev.open_count + (nextStatus === 'open' ? 1 : -1),
        resolved_count: prev.resolved_count + (nextStatus === 'resolved' ? 1 : -1),
      }));
      pushToast({
        title: nextStatus === 'resolved' ? 'Error marked resolved' : 'Error reopened',
        variant: 'info',
      });
    } catch (err) {
      pushToast({
        title: 'Update failed',
        description: err instanceof ApiError ? err.detail : 'Unable to update error status.',
        variant: 'error',
      });
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div
      data-testid="error-tracking-panel"
      className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] p-6 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Bug className="w-4 h-4 text-[#8F610C] dark:text-[#E6BD72]" />
            <h3 className="text-base font-semibold tracking-[-0.015em]">Application Error Tracking</h3>
          </div>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
            Redacted {includesServer ? 'client, API & server' : 'client & API'} runtime errors · 30-day rolling retention ·{' '}
            <span className="font-mono-num">{summary.open_count} open</span> ·{' '}
            <span className="font-mono-num">{summary.resolved_count} resolved</span>
          </p>
        </div>

        <div className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1">
          {(['all', 'open', 'resolved'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded-[8px] px-3 py-1 text-[11px] font-semibold capitalize transition-colors ${
                filter === tab
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] h-20 animate-pulse" />
      ) : errorMsg ? (
        <div
          role="alert"
          className="rounded-xl border border-[#B83232]/30 bg-[#B83232]/10 dark:border-[#F07878]/30 dark:bg-[#F07878]/10 px-3.5 py-2.5 text-xs text-[#B83232] dark:text-[#F07878] flex items-center justify-between gap-3"
        >
          <span>{errorMsg}</span>
          <button type="button" onClick={() => void loadErrors()} className="underline font-medium shrink-0">
            Retry
          </button>
        </div>
      ) : errors.length === 0 ? (
        <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] px-4 py-5 flex items-center justify-center gap-2 text-xs text-[#186F50] dark:text-[#54C99A]">
          <CheckCircle2 className="w-4 h-4" />
          <span>No {filter === 'all' ? '' : `${filter} `}runtime errors recorded.</span>
        </div>
      ) : (
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {errors.map((item) => (
            <div
              key={item.id}
              className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3]/80 dark:border-[#303030] px-3.5 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-semibold capitalize ${
                      item.severity === 'fatal'
                        ? 'bg-[#B83232]/15 text-[#B83232] dark:text-[#F07878]'
                        : item.severity === 'warning'
                          ? 'bg-[#8F610C]/15 text-[#8F610C] dark:text-[#E6BD72]'
                          : 'bg-[#171717]/10 text-[#171717] dark:bg-white/15 dark:text-white'
                    }`}
                  >
                    <AlertTriangle className="w-2.5 h-2.5" />
                    {item.source} · {item.severity}
                  </span>
                  <span className="font-mono-num text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                    {item.route} · ×{item.occurrence_count}
                  </span>
                  <span className="font-mono-num text-[10px] text-[#636363] dark:text-[#A3A3A3]">
                    {formatTimestamp(item.last_seen_at)}
                  </span>
                </div>
                <p className="font-medium break-words">{item.message}</p>
                {item.context && (
                  <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] break-words">
                    {item.context}
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={updatingId === item.id}
                onClick={() => void handleToggleStatus(item)}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-3 py-1 text-[11px] font-medium hover:bg-[#E9E9E5] dark:hover:bg-[#303030] disabled:opacity-50 shrink-0 self-start"
              >
                {item.status === 'open' ? (
                  <>
                    <CheckCircle2 className="w-3 h-3 text-[#186F50] dark:text-[#54C99A]" />
                    <span>Resolve</span>
                  </>
                ) : (
                  <>
                    <RotateCcw className="w-3 h-3" />
                    <span>Reopen</span>
                  </>
                )}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
