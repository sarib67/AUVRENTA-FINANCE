import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileText,
  Layers,
  PauseCircle,
  Play,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import { wsService } from '../api/websocket';
import type {
  AutomationApproval,
  AutomationEngineHealth,
  AutomationEvent,
  AutomationJob,
  AutomationRule,
  AutomationRunRecord,
  AutomationRunStatus,
  AutomationSettings,
} from '../types';
import {
  AUTOMATION_CATEGORIES,
  AUTOMATION_EVENTS,
  AUTOMATION_TEMPLATES,
  getAutonomyLevelLabel,
  type AutomationAutonomyLevel,
  type AutomationTemplateDef,
  type AutomationTriggerType,
} from '../utils/automationControl';
import { useToast } from '../context/ToastContext';
import { MotionCard, MotionSection } from '../components/MotionPrimitives';
import { CardGridSkeleton } from '../components/Skeletons';
import { SplitConfirmButton } from '../components/OpticalGlass';
import { PageHeader } from '../components/DesignPrimitives';
import { AppSelect } from '../components/AppSelect';

type ControlTab = 'rules' | 'templates' | 'approvals' | 'jobs' | 'health';

const STATUS_META: Record<
  AutomationRunStatus,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  triggered: {
    label: 'Alert Triggered',
    badgeClass: 'bg-[#8F610C]/15 text-[#8F610C] dark:text-[#E6BD72]',
    icon: AlertTriangle,
  },
  healthy: {
    label: 'Healthy',
    badgeClass: 'bg-[#186F50]/12 text-[#186F50] dark:bg-[#54C99A]/15 dark:text-[#54C99A]',
    icon: CheckCircle2,
  },
  completed: {
    label: 'Report Ready',
    badgeClass: 'bg-[#171717]/10 text-[#171717] dark:bg-white/15 dark:text-white',
    icon: FileText,
  },
  failed: {
    label: 'Failed',
    badgeClass: 'bg-[#B83232]/12 text-[#B83232] dark:bg-[#F07878]/15 dark:text-[#F07878]',
    icon: AlertTriangle,
  },
};

const JOB_STATUS_STYLE: Record<AutomationJob['status'], string> = {
  pending: 'bg-[#171717]/10 text-[#171717] dark:bg-white/15 dark:text-white',
  running: 'bg-[#186F50]/12 text-[#186F50] dark:bg-[#54C99A]/15 dark:text-[#54C99A]',
  completed: 'bg-[#186F50]/12 text-[#186F50] dark:bg-[#54C99A]/15 dark:text-[#54C99A]',
  retrying: 'bg-[#8F610C]/15 text-[#8F610C] dark:text-[#E6BD72]',
  dead_letter: 'bg-[#B83232]/12 text-[#B83232] dark:bg-[#F07878]/15 dark:text-[#F07878]',
  cancelled: 'bg-[#636363]/15 text-[#636363] dark:text-[#A3A3A3]',
};

const APPROVAL_STATUS_STYLE: Record<AutomationApproval['status'], string> = {
  pending: 'bg-[#8F610C]/15 text-[#8F610C] dark:text-[#E6BD72]',
  approved: 'bg-[#186F50]/12 text-[#186F50] dark:bg-[#54C99A]/15 dark:text-[#54C99A]',
  rejected: 'bg-[#B83232]/12 text-[#B83232] dark:bg-[#F07878]/15 dark:text-[#F07878]',
  expired: 'bg-[#636363]/15 text-[#636363] dark:text-[#A3A3A3]',
};

function formatRunTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return iso.includes('T') ? iso.slice(0, 19).replace('T', ' ') : iso.slice(0, 19);
}

function getDefaultThresholdForCategory(category: string): { key: string; label: string; defaultVal: string } {
  switch (category) {
    case 'Balance Alerts':
      return { key: 'threshold_usd', label: 'Alert Floor (USD)', defaultVal: '150000' };
    case 'Transaction Alerts':
      return { key: 'limit_usd', label: 'Review Limit (USD)', defaultVal: '25000' };
    case 'Payment Reminders':
      return { key: 'lead_hours', label: 'Lead Window (hours)', defaultVal: '48' };
    case 'Invoice & Receivables':
      return { key: 'grace_days', label: 'Grace Period (days)', defaultVal: '0' };
    case 'Budget Notifications':
      return { key: 'pct_threshold', label: 'Utilization Threshold (%)', defaultVal: '85' };
    case 'Cash Flow & Anomalies':
      return { key: 'months', label: 'Lookback Months', defaultVal: '6' };
    case 'Treasury & Liquidity':
      return { key: 'min_runway_months', label: 'Min Runway (months)', defaultVal: '6' };
    case 'Investment Alerts':
      return { key: 'max_drift_pct', label: 'Max Drift (±%)', defaultVal: '4.5' };
    case 'Gmail Sync Watch':
      return { key: 'review_alert_count', label: 'Review Queue Alert Count', defaultVal: '1' };
    case 'Security Monitoring':
      return { key: 'max_failed_events', label: 'Failed Events Threshold', defaultVal: '3' };
    case 'System Health & Backups':
      return { key: 'max_backup_age_hours', label: 'Max Backup Age (hours)', defaultVal: '36' };
    default:
      return { key: 'window_days', label: 'Lookback Window (days)', defaultVal: '30' };
  }
}

export function AutomationsPage() {
  const [activeTab, setActiveTab] = useState<ControlTab>('rules');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [recentRuns, setRecentRuns] = useState<AutomationRunRecord[]>([]);
  const [settings, setSettings] = useState<AutomationSettings | null>(null);
  const [engineHealth, setEngineHealth] = useState<AutomationEngineHealth | null>(null);
  const [approvals, setApprovals] = useState<AutomationApproval[]>([]);
  const [jobs, setJobs] = useState<AutomationJob[]>([]);
  const [recentEvents, setRecentEvents] = useState<AutomationEvent[]>([]);
  const [templates, setTemplates] = useState<AutomationTemplateDef[]>(AUTOMATION_TEMPLATES);

  const [loading, setLoading] = useState(true);
  const [runningRuleId, setRunningRuleId] = useState<number | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [togglingEmergency, setTogglingEmergency] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [activatingTemplate, setActivatingTemplate] = useState<string | null>(null);
  const [decidingApprovalId, setDecidingApprovalId] = useState<number | null>(null);
  const [jobActionId, setJobActionId] = useState<number | null>(null);
  const [expandedRuleIds, setExpandedRuleIds] = useState<Record<number, boolean>>({});

  // Settings form state
  const [tzInput, setTzInput] = useState('UTC');
  const [quietStart, setQuietStart] = useState('22:00');
  const [quietEnd, setQuietEnd] = useState('07:00');
  const [defaultAutonomy, setDefaultAutonomy] = useState<AutomationAutonomyLevel>(1);
  const [dailyDigest, setDailyDigest] = useState(true);
  const [weeklyDigest, setWeeklyDigest] = useState(true);
  const [autoRecover, setAutoRecover] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  // Manual safe event dispatch state
  const [dispatchEventName, setDispatchEventName] = useState<string>('transaction.created');
  const [dispatchingEvent, setDispatchingEvent] = useState(false);

  // New Automation Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('Balance Alerts');
  const [frequency, setFrequency] = useState('Daily at 09:00');
  const [triggerType, setTriggerType] = useState<AutomationTriggerType>('schedule');
  const [eventName, setEventName] = useState<string>('');
  const [autonomyLevel, setAutonomyLevel] = useState<AutomationAutonomyLevel>(1);
  const [thresholdVal, setThresholdVal] = useState('150000');
  const [saving, setSaving] = useState(false);

  // Request Approval Modal state
  const [approvalModalOpen, setApprovalModalOpen] = useState(false);
  const [apTitle, setApTitle] = useState('');
  const [apCategory, setApCategory] = useState('Payments');
  const [apActionType, setApActionType] = useState('treasury_review');
  const [apLevel, setApLevel] = useState<2 | 3>(3);
  const [apSummary, setApSummary] = useState('');
  const [apAmountUsd, setApAmountUsd] = useState('');
  const [creatingApproval, setCreatingApproval] = useState(false);

  const { pushToast } = useToast();

  const load = useCallback(async () => {
    try {
      const res = await apiClient.get<{
        automations: AutomationRule[];
        recent_runs?: AutomationRunRecord[];
        settings?: AutomationSettings;
        engine_health?: AutomationEngineHealth;
        approvals?: AutomationApproval[];
        jobs?: AutomationJob[];
        recent_events?: AutomationEvent[];
        templates?: AutomationTemplateDef[];
      }>('/automations');
      setRules(res.automations || []);
      setRecentRuns(res.recent_runs || []);
      if (res.settings) {
        setSettings(res.settings);
        setTzInput(res.settings.timezone || 'UTC');
        setQuietStart(res.settings.quiet_hours_start || '22:00');
        setQuietEnd(res.settings.quiet_hours_end || '07:00');
        setDefaultAutonomy(res.settings.default_autonomy_level || 1);
        setDailyDigest(Boolean(res.settings.daily_digest_enabled));
        setWeeklyDigest(Boolean(res.settings.weekly_digest_enabled));
        setAutoRecover(Boolean(res.settings.auto_recover_on_start));
      }
      if (res.engine_health) setEngineHealth(res.engine_health);
      setApprovals(res.approvals || []);
      setJobs(res.jobs || []);
      setRecentEvents(res.recent_events || []);
      if (res.templates?.length) setTemplates(res.templates);
    } catch {
      pushToast({ title: 'Unable to load automations', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void load();
    return wsService.subscribe('automation.executed', () => {
      void load();
    });
  }, [load]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (modalOpen) setModalOpen(false);
        if (approvalModalOpen) setApprovalModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, approvalModalOpen]);

  const kpis = useMemo(() => {
    const active = rules.filter((r) => Boolean(r.is_active)).length;
    const triggered = rules.filter((r) => r.latest_run?.status === 'triggered').length;
    const pendingApprovals = engineHealth?.pending_approvals ?? approvals.filter((a) => a.status === 'pending').length;
    const queuedOrRetrying =
      (engineHealth?.pending_jobs ?? 0) + (engineHealth?.retrying_jobs ?? 0) + (engineHealth?.running_jobs ?? 0);
    const deadLetter = engineHealth?.dead_letter_jobs ?? jobs.filter((j) => j.status === 'dead_letter').length;
    return { active, triggered, pendingApprovals, queuedOrRetrying, deadLetter };
  }, [rules, engineHealth, approvals, jobs]);

  const filteredRules = useMemo(() => {
    if (categoryFilter === 'ALL') return rules;
    return rules.filter((r) => r.category === categoryFilter);
  }, [rules, categoryFilter]);

  const activeRuleNames = useMemo(() => new Set(rules.map((r) => r.name.toLowerCase())), [rules]);

  const isEmergencyPaused = Boolean(settings?.emergency_paused ?? engineHealth?.emergency_paused);

  const toggleExpanded = (id: number) => {
    setExpandedRuleIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleEmergencyPause = async () => {
    setTogglingEmergency(true);
    const nextPaused = !isEmergencyPaused;
    try {
      await apiClient.put('/automations/settings', { emergency_paused: nextPaused });
      await load();
    } catch (err) {
      pushToast({
        title: 'Unable to update pause state',
        description: err instanceof ApiError ? err.detail : 'Request failed.',
        variant: 'error',
      });
    } finally {
      setTogglingEmergency(false);
    }
  };

  const toggleRule = async (rule: AutomationRule) => {
    const next = !Boolean(rule.is_active);
    try {
      await apiClient.put(`/automations/${rule.id}`, { is_active: next });
      pushToast({ title: next ? 'Rule enabled' : 'Rule paused', description: rule.name });
      await load();
    } catch (err) {
      pushToast({
        title: 'Update failed',
        description: err instanceof ApiError ? err.detail : 'Unable to update rule state.',
        variant: 'error',
      });
    }
  };

  const runNow = async (rule: AutomationRule) => {
    setRunningRuleId(rule.id);
    try {
      const res = await apiClient.post<{ automation: AutomationRule; run: AutomationRunRecord }>(
        `/automations/${rule.id}/run`
      );
      setExpandedRuleIds((prev) => ({ ...prev, [rule.id]: true }));
      pushToast({
        title:
          res.run.status === 'triggered'
            ? `${rule.name}: Alert triggered`
            : `${rule.name}: Run verified`,
        description: res.run.summary,
        variant: res.run.status === 'triggered' ? 'info' : 'success',
      });
      await load();
    } catch (err) {
      pushToast({
        title: 'Execution failed',
        description: err instanceof ApiError ? err.detail : 'Unable to run automation rule.',
        variant: 'error',
      });
    } finally {
      setRunningRuleId(null);
    }
  };

  const runAllRules = async (includePaused: boolean) => {
    setRunningAll(true);
    try {
      const res = await apiClient.post<{
        runs: AutomationRunRecord[];
        summary: { total: number; triggered: number; healthy: number; completed: number; failed: number };
      }>('/automations/run-all', { include_paused: includePaused });
      const nextExpanded: Record<number, boolean> = {};
      for (const r of res.runs) nextExpanded[r.automation_id] = true;
      setExpandedRuleIds((prev) => ({ ...prev, ...nextExpanded }));
      await load();
    } catch (err) {
      pushToast({
        title: 'Batch test run failed',
        description: err instanceof ApiError ? err.detail : 'Unable to execute automations.',
        variant: 'error',
      });
    } finally {
      setRunningAll(false);
    }
  };

  const deleteRule = async (rule: AutomationRule) => {
    await apiClient.delete(`/automations/${rule.id}`);
    pushToast({ title: 'Rule deleted', description: rule.name });
    await load();
  };

  const activateTemplate = async (tpl: AutomationTemplateDef) => {
    setActivatingTemplate(tpl.key);
    try {
      const res = await apiClient.post<{ automation: AutomationRule; run: AutomationRunRecord }>(
        '/automations/templates',
        { template_key: tpl.key }
      );
      pushToast({
        title: `${tpl.name} activated`,
        description: res.run.summary,
        variant: res.run.status === 'triggered' ? 'info' : 'success',
      });
      await load();
      setActiveTab('rules');
      setExpandedRuleIds((prev) => ({ ...prev, [res.automation.id]: true }));
    } catch (err) {
      pushToast({
        title: 'Activation failed',
        description: err instanceof ApiError ? err.detail : 'Unable to activate template.',
        variant: 'error',
      });
    } finally {
      setActivatingTemplate(null);
    }
  };

  const handleRecoverJobs = async () => {
    setRecovering(true);
    try {
      const res = await apiClient.post<{
        recovered_running?: number;
        enqueued_overdue?: number;
        executed_runs?: number;
      }>('/automations/recover');
      pushToast({
        title: 'Recovery sweep complete',
        description: `${res.recovered_running ?? 0} interrupted job(s) reset · ${res.enqueued_overdue ?? 0} overdue rule(s) queued · ${res.executed_runs ?? 0} executed.`,
        variant: 'success',
      });
      await load();
    } catch (err) {
      pushToast({
        title: 'Recovery failed',
        description: err instanceof ApiError ? err.detail : 'Unable to recover overdue jobs.',
        variant: 'error',
      });
    } finally {
      setRecovering(false);
    }
  };

  const handleRetryJob = async (jobId: number) => {
    setJobActionId(jobId);
    try {
      await apiClient.post(`/automations/jobs/${jobId}/retry`);
      pushToast({ title: `Job #${jobId} re-queued`, variant: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Retry failed',
        description: err instanceof ApiError ? err.detail : 'Unable to retry job.',
        variant: 'error',
      });
    } finally {
      setJobActionId(null);
    }
  };

  const handleCancelJob = async (jobId: number) => {
    setJobActionId(jobId);
    try {
      await apiClient.post(`/automations/jobs/${jobId}/cancel`);
      pushToast({ title: `Job #${jobId} cancelled` });
      await load();
    } catch (err) {
      pushToast({
        title: 'Cancel failed',
        description: err instanceof ApiError ? err.detail : 'Unable to cancel job.',
        variant: 'error',
      });
    } finally {
      setJobActionId(null);
    }
  };

  const handleApprovalDecision = async (approval: AutomationApproval, decision: 'approved' | 'rejected') => {
    setDecidingApprovalId(approval.id);
    try {
      await apiClient.post(`/automations/approvals/${approval.id}/decision`, {
        decision,
        expected_payload_hash: approval.payload_hash,
      });
      pushToast({
        title: decision === 'approved' ? 'Action approved' : 'Action rejected',
        description: `${approval.title} (payload hash verified)`,
        variant: decision === 'approved' ? 'success' : 'info',
      });
      await load();
    } catch (err) {
      pushToast({
        title: 'Decision failed',
        description: err instanceof ApiError ? err.detail : 'Approval payload could not be verified.',
        variant: 'error',
      });
    } finally {
      setDecidingApprovalId(null);
    }
  };

  const handleCreateApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingApproval(true);
    try {
      const amountNum = Number(apAmountUsd);
      await apiClient.post('/automations/approvals', {
        title: apTitle.trim(),
        category: apCategory,
        action_type: apActionType,
        autonomy_level: apLevel,
        summary: apSummary.trim(),
        payload: {
          title: apTitle.trim(),
          category: apCategory,
          action_type: apActionType,
          ...(Number.isFinite(amountNum) && amountNum > 0 ? { amount_usd: amountNum } : {}),
        },
      });
      pushToast({ title: 'Approval request queued', description: apTitle.trim(), variant: 'success' });
      setApprovalModalOpen(false);
      setApTitle('');
      setApSummary('');
      setApAmountUsd('');
      await load();
    } catch (err) {
      pushToast({
        title: 'Request failed',
        description: err instanceof ApiError ? err.detail : 'Unable to create approval request.',
        variant: 'error',
      });
    } finally {
      setCreatingApproval(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await apiClient.put('/automations/settings', {
        timezone: tzInput.trim() || 'UTC',
        quiet_hours_start: quietStart,
        quiet_hours_end: quietEnd,
        default_autonomy_level: defaultAutonomy,
        daily_digest_enabled: dailyDigest,
        weekly_digest_enabled: weeklyDigest,
        auto_recover_on_start: autoRecover,
      });
      pushToast({ title: 'Automation settings saved', variant: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Save failed',
        description: err instanceof ApiError ? err.detail : 'Unable to update settings.',
        variant: 'error',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDispatchEvent = async () => {
    setDispatchingEvent(true);
    try {
      const res = await apiClient.post<{ matched_rules?: number; runs?: AutomationRunRecord[] }>(
        '/automations/events/dispatch',
        { event_name: dispatchEventName, payload: { source: 'control_centre', at: new Date().toISOString() } }
      );
      pushToast({
        title: `Event dispatched: ${dispatchEventName}`,
        description: `${res.runs?.length ?? 0} rule evaluation(s) recorded.`,
        variant: 'success',
      });
      await load();
    } catch (err) {
      pushToast({
        title: 'Dispatch failed',
        description: err instanceof ApiError ? err.detail : 'Unable to dispatch event.',
        variant: 'error',
      });
    } finally {
      setDispatchingEvent(false);
    }
  };

  const handleCategoryChange = (nextCategory: string) => {
    setCategory(nextCategory);
    setThresholdVal(getDefaultThresholdForCategory(nextCategory).defaultVal);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const meta = getDefaultThresholdForCategory(category);
      const numericThreshold = Number(thresholdVal);
      const config: Record<string, unknown> = Number.isFinite(numericThreshold)
        ? { [meta.key]: numericThreshold }
        : {};
      if (category === 'Balance Alerts' && Number.isFinite(numericThreshold)) {
        config.threshold_cents = Math.round(numericThreshold * 100);
      } else if (category === 'Transaction Alerts' && Number.isFinite(numericThreshold)) {
        config.limit_cents = Math.round(numericThreshold * 100);
      }

      await apiClient.post('/automations', {
        name,
        description,
        category,
        frequency,
        trigger_type: triggerType,
        event_name: triggerType === 'schedule' ? '' : eventName,
        autonomy_level: autonomyLevel,
        is_active: true,
        config_json: JSON.stringify(config),
      });
      pushToast({ title: 'Automation rule saved', description: name, variant: 'success' });
      setModalOpen(false);
      setName('');
      setDescription('');
      await load();
    } catch (err) {
      pushToast({
        title: 'Save failed',
        description: err instanceof ApiError ? err.detail : 'Unable to create rule.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const thresholdMeta = getDefaultThresholdForCategory(category);

  const tabs: Array<{ id: ControlTab; label: string; count?: number }> = [
    { id: 'rules', label: 'Rules', count: rules.length },
    { id: 'templates', label: 'Templates', count: templates.length },
    { id: 'approvals', label: 'Approvals', count: kpis.pendingApprovals || undefined },
    { id: 'jobs', label: 'Job Queue', count: kpis.queuedOrRetrying || kpis.deadLetter || undefined },
    { id: 'health', label: 'Events & Health' },
  ];

  return (
    <div className="space-y-6 pb-16">
      <PageHeader
        kicker="Persistent Automation Engine"
        title="Automation Control Centre"
        subtitle="SQLite-backed scheduler, idempotent event handlers, recovery queue, payload-hash approvals, and live ledger evaluators."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="emergency-pause-btn"
              disabled={togglingEmergency}
              onClick={() => void toggleEmergencyPause()}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors disabled:opacity-50 ${
                isEmergencyPaused
                  ? 'border-[#8F610C]/40 bg-[#8F610C]/10 text-[#8F610C] dark:text-[#E6BD72]'
                  : 'border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]'
              }`}
            >
              {isEmergencyPaused ? (
                <PlayCircle className="w-3.5 h-3.5" />
              ) : (
                <PauseCircle className="w-3.5 h-3.5 text-[#8F610C] dark:text-[#E6BD72]" />
              )}
              <span>{isEmergencyPaused ? 'Resume Automations' : 'Emergency Pause'}</span>
            </button>

            {rules.length > 0 && (
              <button
                type="button"
                data-testid="run-all-automations-btn"
                disabled={runningAll}
                onClick={() => void runAllRules(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-3.5 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-50"
              >
                {runningAll ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Zap className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
                )}
                <span>{runningAll ? 'Running All…' : 'Test Run All'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium hover:opacity-90 transition-opacity"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Automation</span>
            </button>
          </div>
        }
      />

      {isEmergencyPaused && (
        <div
          data-testid="emergency-pause-banner"
          className="rounded-[18px] border border-[#8F610C]/40 bg-[#8F610C]/10 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-center gap-2.5 text-[#8F610C] dark:text-[#E6BD72]">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              <strong>Emergency Pause active.</strong> Non-essential scheduled and event workflows are paused.
              Security Monitoring and System Health &amp; Backup checks remain active.
            </span>
          </div>
          <button
            type="button"
            disabled={togglingEmergency}
            onClick={() => void toggleEmergencyPause()}
            className="rounded-lg border border-[#8F610C]/40 px-3 py-1 font-medium text-[#8F610C] dark:text-[#E6BD72] hover:bg-[#8F610C]/10"
          >
            Resume Now
          </button>
        </div>
      )}

      {/* Summary KPI Strip */}
      <MotionSection delay={0.04} className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Active Rules</p>
          <p className="text-xl font-semibold font-mono-num tabular-nums mt-1">
            {kpis.active}
            <span className="text-xs font-normal text-[#636363] dark:text-[#A3A3A3]"> / {rules.length}</span>
          </p>
        </div>
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Pending Approvals</p>
          <p className="text-xl font-semibold font-mono-num tabular-nums mt-1 text-[#8F610C] dark:text-[#E6BD72]">
            {kpis.pendingApprovals}
          </p>
        </div>
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Queued / Retrying Jobs</p>
          <p className="text-xl font-semibold font-mono-num tabular-nums mt-1">{kpis.queuedOrRetrying}</p>
        </div>
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Triggered Alerts</p>
          <p className="text-xl font-semibold font-mono-num tabular-nums mt-1 text-[#8F610C] dark:text-[#E6BD72]">
            {kpis.triggered}
          </p>
        </div>
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Dead-Letter / Failed</p>
          <p
            className={`text-xl font-semibold font-mono-num tabular-nums mt-1 ${
              kpis.deadLetter > 0 ? 'text-[#B83232] dark:text-[#F07878]' : 'text-[#186F50] dark:text-[#54C99A]'
            }`}
          >
            {kpis.deadLetter}
          </p>
        </div>
      </MotionSection>

      {/* Tab Navigation */}
      <div className="flex flex-wrap items-center gap-1 border-b border-[#E6E6E3] dark:border-[#303030] pb-2">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors ${
                active
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white hover:bg-[#F5F5F3] dark:hover:bg-[#222222]'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={`font-mono-num text-[10px] ${
                    active ? 'opacity-80' : 'text-[#636363] dark:text-[#A3A3A3]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* RULES TAB */}
      {activeTab === 'rules' && (
        <div className="space-y-6">
          {rules.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#636363] dark:text-[#A3A3A3]">Category</span>
                <AppSelect
                  aria-label="Filter rules by category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs"
                >
                  <option value="ALL">All Categories ({rules.length})</option>
                  {AUTOMATION_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </AppSelect>
              </div>
              <span className="text-xs text-[#636363] dark:text-[#A3A3A3] font-mono-num">
                Showing {filteredRules.length} of {rules.length} rules
              </span>
            </div>
          )}

          {loading && rules.length === 0 ? (
            <CardGridSkeleton cards={4} />
          ) : filteredRules.length === 0 ? (
            <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-10 text-center space-y-2.5">
              <p className="text-sm font-semibold">
                {rules.length === 0 ? 'No automation rules configured yet' : 'No rules match this category'}
              </p>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] max-w-md mx-auto">
                Activate a vetted template or create a custom balance, invoice, anomaly, or backup monitoring rule.
              </p>
              <div className="pt-1 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('templates')}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Browse Templates</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Automation</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredRules.map((r, idx) => {
                const latest = r.latest_run;
                const statusInfo = latest ? STATUS_META[latest.status] : null;
                const StatusIcon = statusInfo?.icon;
                const isExpanded = Boolean(expandedRuleIds[r.id]);
                const isRunning = runningRuleId === r.id || runningAll;
                const failures = Number(r.consecutive_failures || 0);

                return (
                  <MotionCard
                    key={r.id}
                    index={idx}
                    hoverLift
                    className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                              {r.category} · {r.frequency}
                            </p>
                            {statusInfo && StatusIcon && (
                              <span
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-semibold ${statusInfo.badgeClass}`}
                              >
                                <StatusIcon className="w-3 h-3" />
                                <span>{statusInfo.label}</span>
                              </span>
                            )}
                          </div>
                          <h2 className="text-base font-semibold tracking-[-0.015em] mt-1">{r.name}</h2>
                          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                            {getAutonomyLevelLabel(r.autonomy_level ?? 1)} ·{' '}
                            <span className="capitalize">{r.trigger_type ?? 'schedule'}</span>
                            {r.event_name ? ` (${r.event_name})` : ''}
                          </p>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(r.is_active)}
                          aria-label={`Toggle ${r.name}`}
                          onClick={() => void toggleRule(r)}
                          className={`w-10 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                            r.is_active
                              ? 'bg-[#186F50] dark:bg-[#54C99A] justify-end'
                              : 'bg-[#E9E9E5] dark:bg-[#303030] justify-start'
                          }`}
                        >
                          <span className="w-4 h-4 rounded-full bg-white" />
                        </button>
                      </div>

                      <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                        {r.description}
                      </p>

                      {(failures > 0 || r.last_error) && (
                        <div className="rounded-xl border border-[#B83232]/30 bg-[#B83232]/8 px-3 py-2 text-[11px] text-[#B83232] dark:text-[#F07878]">
                          {failures > 0 && <strong>{failures} consecutive failure(s). </strong>}
                          {r.last_error || 'Inspect job queue for error details.'}
                        </div>
                      )}

                      {latest && (
                        <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3]/80 dark:border-[#303030] p-3.5 space-y-2.5 text-xs">
                          <p className="font-medium leading-snug">{latest.summary}</p>
                          {latest.metrics.length > 0 && (
                            <div className="grid grid-cols-2 gap-2">
                              {latest.metrics.map((m) => (
                                <div key={m.label}>
                                  <span className="block text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                                    {m.label}
                                  </span>
                                  <span className="font-mono-num tabular-nums font-semibold text-xs">
                                    {m.value}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {latest.findings.length > 0 && (
                            <div className="pt-1 border-t border-[#E6E6E3] dark:border-[#303030]">
                              <button
                                type="button"
                                onClick={() => toggleExpanded(r.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                              >
                                <span>
                                  {isExpanded ? 'Hide findings' : `View ${latest.findings.length} finding(s)`}
                                </span>
                                <ChevronDown
                                  className={`w-3.5 h-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                                />
                              </button>
                              {isExpanded && (
                                <div className="mt-2 space-y-1.5">
                                  {latest.findings.map((f, fIdx) => (
                                    <div
                                      key={`${f.title}-${fIdx}`}
                                      className="rounded-lg bg-white dark:bg-[#191919] px-2.5 py-2 border border-[#E6E6E3]/70 dark:border-[#303030]"
                                    >
                                      <p className="font-semibold text-[11px]">{f.title}</p>
                                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                                        {f.detail}
                                      </p>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="pt-4 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="text-[#636363] dark:text-[#A3A3A3] space-y-0.5">
                        <span className="block">
                          {r.is_active ? 'Active · Live engine' : 'Paused'}
                          {latest ? ` · ${latest.duration_ms}ms` : ''}
                        </span>
                        {r.last_executed_at && (
                          <span className="block text-[11px] font-mono-num">
                            Last: {formatRunTime(r.last_executed_at)} UTC
                          </span>
                        )}
                        {r.next_run_at && Boolean(r.is_active) && (
                          <span className="block text-[11px] font-mono-num">
                            Next: {formatRunTime(r.next_run_at)} UTC
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={() => void runNow(r)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-[11px] font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222] btn-tactile disabled:opacity-50"
                        >
                          {isRunning ? (
                            <RefreshCw className="w-3 h-3 animate-spin" />
                          ) : (
                            <Play className="w-3 h-3" />
                          )}
                          <span>{isRunning ? 'Running…' : 'Execute Now'}</span>
                        </button>
                        <SplitConfirmButton
                          label="Delete"
                          confirmLabel="Confirm"
                          pendingLabel="…"
                          icon={<Trash2 className="w-3.5 h-3.5" />}
                          onConfirm={() => deleteRule(r)}
                        />
                      </div>
                    </div>
                  </MotionCard>
                );
              })}
            </div>
          )}

          {/* Recent Execution History */}
          <MotionSection
            delay={0.06}
            className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4"
            data-testid="automation-execution-history"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
                <h2 className="text-base font-semibold tracking-[-0.015em]">Recent Execution History</h2>
              </div>
              <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] font-mono-num">
                {recentRuns.length} latest run(s)
              </span>
            </div>

            {recentRuns.length === 0 ? (
              <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] px-4 py-6 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
                Click <strong>Test Run All</strong> or <strong>Execute Now</strong> on any rule to verify it against your live ledger data.
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {recentRuns.map((run) => {
                  const meta = STATUS_META[run.status];
                  const Icon = meta.icon;
                  const sourceLabel = (run.trigger_source || run.executed_by || 'manual').replace('_', ' ');
                  return (
                    <div
                      key={run.id}
                      className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3]/80 dark:border-[#303030] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
                            <Icon className="w-2.5 h-2.5" />
                            {meta.label}
                          </span>
                          <span className="font-semibold">{run.automation_name}</span>
                          <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] capitalize">
                            ({sourceLabel}{run.attempt_number && run.attempt_number > 1 ? ` · attempt ${run.attempt_number}` : ''})
                          </span>
                        </div>
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] break-words">
                          {run.summary}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3] shrink-0">
                        <Clock className="w-3 h-3" />
                        <span>{formatRunTime(run.executed_at)} UTC</span>
                        <span>· {run.duration_ms}ms</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </MotionSection>
        </div>
      )}

      {/* TEMPLATES TAB */}
      {activeTab === 'templates' && (
        <div className="space-y-4">
          <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-5 py-4 text-xs text-[#636363] dark:text-[#A3A3A3]">
            Every template binds to a real SQLite evaluator. Activating a template creates the rule and runs an immediate baseline evaluation against your live USD ledger. No transfers or investment trades execute automatically.
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {templates.map((tpl) => {
              const alreadyExists = activeRuleNames.has(tpl.name.toLowerCase());
              const isActivating = activatingTemplate === tpl.key;
              return (
                <div
                  key={tpl.key}
                  className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                      <span>{tpl.category}</span>
                      <span className="capitalize">{tpl.trigger_type}</span>
                    </div>
                    <h3 className="text-sm font-semibold tracking-[-0.01em]">{tpl.name}</h3>
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                      {tpl.description}
                    </p>
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                      {tpl.frequency} · {getAutonomyLevelLabel(tpl.autonomy_level)}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E6E6E3] dark:border-[#303030]">
                    <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                      {alreadyExists ? 'Rule installed' : 'Ready to activate'}
                    </span>
                    <button
                      type="button"
                      data-testid={`activate-tpl-${tpl.key}`}
                      disabled={isActivating}
                      onClick={() => void activateTemplate(tpl)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-[11px] font-medium hover:opacity-90 disabled:opacity-50"
                    >
                      {isActivating ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
                      <span>{isActivating ? 'Activating…' : alreadyExists ? 'Add Another' : 'Activate Template'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* APPROVALS TAB */}
      {activeTab === 'approvals' && (
        <div className="space-y-4">
          <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold tracking-[-0.015em]">Approval Queue</h2>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                  Level 2 and Level 3 actions are bound by SHA-256 payload hashes so modified requests cannot be silently approved.
                </p>
              </div>
              <button
                type="button"
                data-testid="request-approval-btn"
                onClick={() => setApprovalModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-2 text-xs font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Request Approval</span>
              </button>
            </div>

            {approvals.length === 0 ? (
              <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] px-4 py-8 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
                No approval requests queued right now. Level 2 and Level 3 automation actions requiring human sign-off appear here.
              </div>
            ) : (
              <div className="space-y-2.5">
                {approvals.map((ap) => {
                  const deciding = decidingApprovalId === ap.id;
                  return (
                    <div
                      key={ap.id}
                      className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-lg px-2 py-0.5 text-[10px] font-semibold capitalize ${APPROVAL_STATUS_STYLE[ap.status]}`}>
                            {ap.status}
                          </span>
                          <span className="font-semibold">{ap.title}</span>
                          <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                            {ap.category} · {getAutonomyLevelLabel(ap.autonomy_level)}
                          </span>
                        </div>
                        {ap.summary && (
                          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{ap.summary}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                          <span>Hash: {ap.payload_hash.slice(0, 16)}…</span>
                          <span>Expires: {formatRunTime(ap.expires_at)} UTC</span>
                          {ap.reviewer_name && <span>Reviewed by {ap.reviewer_name}</span>}
                        </div>
                      </div>

                      {ap.status === 'pending' && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={deciding}
                            onClick={() => void handleApprovalDecision(ap, 'rejected')}
                            className="rounded-xl border border-[#B83232]/40 px-3 py-1.5 text-[11px] font-medium text-[#B83232] dark:text-[#F07878] hover:bg-[#B83232]/10 disabled:opacity-50"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            disabled={deciding}
                            onClick={() => void handleApprovalDecision(ap, 'approved')}
                            className="rounded-xl bg-[#186F50] dark:bg-[#54C99A] text-white dark:text-[#171717] px-3.5 py-1.5 text-[11px] font-medium hover:opacity-90 disabled:opacity-50"
                          >
                            Approve
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* JOB QUEUE TAB */}
      {activeTab === 'jobs' && (
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">Persistent Job Queue</h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                SQLite-persisted worker jobs with idempotency keys, exponential retry backoff, and dead-letter visibility.
              </p>
            </div>
            <button
              type="button"
              data-testid="recover-jobs-btn"
              disabled={recovering}
              onClick={() => void handleRecoverJobs()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-50"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${recovering ? 'animate-spin' : ''}`} />
              <span>{recovering ? 'Recovering…' : 'Recover Overdue Jobs'}</span>
            </button>
          </div>

          {jobs.length === 0 ? (
            <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] px-4 py-8 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
              No background jobs recorded yet. Scheduled sweeps, event dispatches, and recovery checks appear here.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#E6E6E3] dark:border-[#303030] text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                    <th className="py-2.5 pr-3 font-medium">ID</th>
                    <th className="py-2.5 pr-3 font-medium">Rule / Job</th>
                    <th className="py-2.5 pr-3 font-medium">Trigger</th>
                    <th className="py-2.5 pr-3 font-medium">Attempts</th>
                    <th className="py-2.5 pr-3 font-medium">Status</th>
                    <th className="py-2.5 pr-3 font-medium">Result / Error</th>
                    <th className="py-2.5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E6E3]/70 dark:divide-[#303030]">
                  {jobs.map((job) => {
                    const busy = jobActionId === job.id;
                    const canRetry = job.status === 'dead_letter' || job.status === 'retrying' || job.status === 'cancelled';
                    const canCancel = job.status === 'pending' || job.status === 'retrying';
                    return (
                      <tr key={job.id}>
                        <td className="py-3 pr-3 font-mono-num text-[#636363] dark:text-[#A3A3A3]">#{job.id}</td>
                        <td className="py-3 pr-3">
                          <span className="font-medium">{job.automation_name || job.job_type}</span>
                          {job.event_name && (
                            <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                              {job.event_name}
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-3 capitalize text-[#636363] dark:text-[#A3A3A3]">
                          {job.trigger_source.replace('_', ' ')}
                        </td>
                        <td className="py-3 pr-3 font-mono-num">
                          {job.attempts}/{job.max_attempts}
                        </td>
                        <td className="py-3 pr-3">
                          <span className={`inline-block rounded-lg px-2 py-0.5 text-[10px] font-semibold capitalize ${JOB_STATUS_STYLE[job.status]}`}>
                            {job.status.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-3 pr-3 max-w-xs truncate text-[#636363] dark:text-[#A3A3A3]" title={job.last_error || job.result_summary}>
                          {job.last_error || job.result_summary || `Next: ${formatRunTime(job.next_attempt_at)}`}
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canRetry && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRetryJob(job.id)}
                                className="rounded-lg border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 text-[11px] font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-50"
                              >
                                Retry
                              </button>
                            )}
                            {canCancel && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleCancelJob(job.id)}
                                className="rounded-lg border border-[#B83232]/30 px-2.5 py-1 text-[11px] font-medium text-[#B83232] dark:text-[#F07878] hover:bg-[#B83232]/10 disabled:opacity-50"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* EVENTS & HEALTH TAB */}
      {activeTab === 'health' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
              <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Next Scheduled Run</p>
              <p className="text-sm font-semibold font-mono-num mt-1.5">
                {engineHealth?.next_scheduled_run_at ? `${formatRunTime(engineHealth.next_scheduled_run_at)} UTC` : 'None queued'}
              </p>
            </div>
            <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
              <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Last Verified Backup</p>
              <p className="text-sm font-semibold font-mono-num mt-1.5">
                {engineHealth?.last_backup_at ? formatRunTime(engineHealth.last_backup_at) : 'No backup yet'}
              </p>
            </div>
            <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
              <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Events (24h)</p>
              <p className="text-xl font-semibold font-mono-num tabular-nums mt-1">
                {engineHealth?.recent_events_24h ?? 0}
              </p>
            </div>
            <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
              <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Dead-Letter Jobs</p>
              <p
                className={`text-xl font-semibold font-mono-num tabular-nums mt-1 ${
                  (engineHealth?.dead_letter_jobs ?? 0) > 0
                    ? 'text-[#B83232] dark:text-[#F07878]'
                    : 'text-[#186F50] dark:text-[#54C99A]'
                }`}
              >
                {engineHealth?.dead_letter_jobs ?? 0}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Persistent Automation Settings */}
            <form
              onSubmit={handleSaveSettings}
              className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4"
            >
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
                <h2 className="text-base font-semibold tracking-[-0.015em]">Engine Governance Settings</h2>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="auto-tz" className="block text-xs font-medium mb-1">
                    Timezone
                  </label>
                  <input
                    id="auto-tz"
                    value={tzInput}
                    onChange={(e) => setTzInput(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num"
                  />
                </div>
                <div>
                  <label htmlFor="auto-default-level" className="block text-xs font-medium mb-1">
                    Default Autonomy Level
                  </label>
                  <AppSelect
                    id="auto-default-level"
                    value={String(defaultAutonomy)}
                    onChange={(e) => setDefaultAutonomy(Number(e.target.value) as AutomationAutonomyLevel)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                  >
                    <option value="1">Level 1 · Fully Automatic</option>
                    <option value="2">Level 2 · Rule-Authorized</option>
                    <option value="3">Level 3 · Approval Required</option>
                  </AppSelect>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="quiet-start" className="block text-xs font-medium mb-1">
                    Quiet Hours Start
                  </label>
                  <input
                    id="quiet-start"
                    type="time"
                    value={quietStart}
                    onChange={(e) => setQuietStart(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num"
                  />
                </div>
                <div>
                  <label htmlFor="quiet-end" className="block text-xs font-medium mb-1">
                    Quiet Hours End
                  </label>
                  <input
                    id="quiet-end"
                    type="time"
                    value={quietEnd}
                    onChange={(e) => setQuietEnd(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-1 text-xs">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>Daily financial digest enabled</span>
                  <input
                    type="checkbox"
                    checked={dailyDigest}
                    onChange={(e) => setDailyDigest(e.target.checked)}
                    className="accent-[#186F50]"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>Weekly executive summary enabled</span>
                  <input
                    type="checkbox"
                    checked={weeklyDigest}
                    onChange={(e) => setWeeklyDigest(e.target.checked)}
                    className="accent-[#186F50]"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>Auto-recover interrupted jobs on startup</span>
                  <input
                    type="checkbox"
                    checked={autoRecover}
                    onChange={(e) => setAutoRecover(e.target.checked)}
                    className="accent-[#186F50]"
                  />
                </label>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium hover:opacity-90 disabled:opacity-50"
                >
                  {savingSettings ? 'Saving…' : 'Save Settings'}
                </button>
              </div>
            </form>

            {/* Event Dispatcher & Audit Log */}
            <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold tracking-[-0.015em]">Event Bus &amp; Audit Log</h2>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                  Dispatch an internal event to test matching event-driven rules without mutating financial records.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <AppSelect
                  aria-label="Event name to dispatch"
                  value={dispatchEventName}
                  onChange={(e) => setDispatchEventName(e.target.value)}
                  className="flex-1 min-w-[180px] rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                >
                  {AUTOMATION_EVENTS.map((ev) => (
                    <option key={ev} value={ev}>
                      {ev}
                    </option>
                  ))}
                </AppSelect>
                <button
                  type="button"
                  data-testid="dispatch-event-btn"
                  disabled={dispatchingEvent}
                  onClick={() => void handleDispatchEvent()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-2 text-xs font-medium disabled:opacity-50"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{dispatchingEvent ? 'Dispatching…' : 'Dispatch Event'}</span>
                </button>
              </div>

              {recentEvents.length === 0 ? (
                <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] px-4 py-6 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
                  No events logged yet. Creating transactions, payments, or dispatching above will record event audits here.
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {recentEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3]/80 dark:border-[#303030] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold font-mono-num">{ev.event_name}</span>
                        <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                          {ev.matched_rules} rule(s) matched · {ev.enqueued_jobs} job(s) logged
                        </span>
                      </div>
                      <span className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3] shrink-0">
                        {formatRunTime(ev.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* NEW AUTOMATION MODAL */}
      <AnimatePresence>
        {modalOpen && (
          <div className="fixed inset-0 z-[1100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setModalOpen(false)}
              className="fixed inset-0 bg-black/45"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.14 }}
              role="dialog"
              aria-modal="true"
              aria-label="New automation rule"
              className="relative z-10 w-full max-w-lg rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold tracking-[-0.015em]">New Automation Rule</h2>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Close"
                  className="p-1.5 rounded-lg hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                >
                  <X className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
                </button>
              </div>
              <form onSubmit={handleCreate} className="space-y-4">
                <div>
                  <label htmlFor="auto-name" className="block text-xs font-medium mb-1">
                    Rule Name
                  </label>
                  <input
                    id="auto-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Weekly Cash Sweep Reminder"
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="auto-cat" className="block text-xs font-medium mb-1">
                      Category
                    </label>
                    <AppSelect
                      id="auto-cat"
                      value={category}
                      onChange={(e) => handleCategoryChange(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      {AUTOMATION_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </AppSelect>
                  </div>
                  <div>
                    <label htmlFor="auto-threshold" className="block text-xs font-medium mb-1">
                      {thresholdMeta.label}
                    </label>
                    <input
                      id="auto-threshold"
                      type="number"
                      step="any"
                      min="0"
                      required
                      value={thresholdVal}
                      onChange={(e) => setThresholdVal(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="auto-trigger" className="block text-xs font-medium mb-1">
                      Trigger Type
                    </label>
                    <AppSelect
                      id="auto-trigger"
                      value={triggerType}
                      onChange={(e) => setTriggerType(e.target.value as AutomationTriggerType)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      <option value="schedule">Schedule</option>
                      <option value="event">Event</option>
                      <option value="condition">Condition</option>
                    </AppSelect>
                  </div>
                  <div>
                    <label htmlFor="auto-level" className="block text-xs font-medium mb-1">
                      Autonomy Level
                    </label>
                    <AppSelect
                      id="auto-level"
                      value={String(autonomyLevel)}
                      onChange={(e) => setAutonomyLevel(Number(e.target.value) as AutomationAutonomyLevel)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      <option value="1">Level 1 · Fully Automatic</option>
                      <option value="2">Level 2 · Rule-Authorized</option>
                      <option value="3">Level 3 · Approval Required</option>
                    </AppSelect>
                  </div>
                </div>
                {triggerType !== 'schedule' && (
                  <div>
                    <label htmlFor="auto-event" className="block text-xs font-medium mb-1">
                      Subscribed Event
                    </label>
                    <AppSelect
                      id="auto-event"
                      value={eventName}
                      onChange={(e) => setEventName(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      <option value="">None (schedule/manual only)</option>
                      {AUTOMATION_EVENTS.map((ev) => (
                        <option key={ev} value={ev}>
                          {ev}
                        </option>
                      ))}
                    </AppSelect>
                  </div>
                )}
                <div>
                  <label htmlFor="auto-freq" className="block text-xs font-medium mb-1">
                    Frequency
                  </label>
                  <input
                    id="auto-freq"
                    required
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="auto-desc" className="block text-xs font-medium mb-1">
                    Description
                  </label>
                  <textarea
                    id="auto-desc"
                    required
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                  />
                </div>
                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-xl px-4 py-2 text-xs border border-[#E6E6E3] dark:border-[#303030]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-xl px-5 py-2 text-xs font-medium bg-[#171717] text-white dark:bg-white dark:text-[#171717]"
                  >
                    {saving ? 'Saving…' : 'Save Rule'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* REQUEST APPROVAL MODAL */}
      <AnimatePresence>
        {approvalModalOpen && (
          <div className="fixed inset-0 z-[1100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setApprovalModalOpen(false)}
              className="fixed inset-0 bg-black/45"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.14 }}
              role="dialog"
              aria-modal="true"
              aria-label="Request automation approval"
              className="relative z-10 w-full max-w-md rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold tracking-[-0.015em]">Request Action Approval</h2>
                <button
                  type="button"
                  onClick={() => setApprovalModalOpen(false)}
                  aria-label="Close"
                  className="p-1.5 rounded-lg hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                >
                  <X className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
                </button>
              </div>
              <form onSubmit={handleCreateApproval} className="space-y-4">
                <div>
                  <label htmlFor="ap-title" className="block text-xs font-medium mb-1">
                    Action Title
                  </label>
                  <input
                    id="ap-title"
                    required
                    value={apTitle}
                    onChange={(e) => setApTitle(e.target.value)}
                    placeholder="Quarterly Reserve Transfer Review"
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="ap-category" className="block text-xs font-medium mb-1">
                      Category
                    </label>
                    <input
                      id="ap-category"
                      required
                      value={apCategory}
                      onChange={(e) => setApCategory(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="ap-level" className="block text-xs font-medium mb-1">
                      Autonomy Level
                    </label>
                    <AppSelect
                      id="ap-level"
                      value={String(apLevel)}
                      onChange={(e) => setApLevel(Number(e.target.value) as 2 | 3)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      <option value="2">Level 2 · Rule-Authorized</option>
                      <option value="3">Level 3 · Approval Required</option>
                    </AppSelect>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="ap-type" className="block text-xs font-medium mb-1">
                      Action Type
                    </label>
                    <input
                      id="ap-type"
                      required
                      value={apActionType}
                      onChange={(e) => setApActionType(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="ap-amt" className="block text-xs font-medium mb-1">
                      Reference USD (optional)
                    </label>
                    <input
                      id="ap-amt"
                      type="number"
                      min="0"
                      step="any"
                      value={apAmountUsd}
                      onChange={(e) => setApAmountUsd(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="ap-summary" className="block text-xs font-medium mb-1">
                    Summary
                  </label>
                  <textarea
                    id="ap-summary"
                    rows={2}
                    value={apSummary}
                    onChange={(e) => setApSummary(e.target.value)}
                    placeholder="Context for the approver before signing off."
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                  />
                </div>
                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setApprovalModalOpen(false)}
                    className="rounded-xl px-4 py-2 text-xs border border-[#E6E6E3] dark:border-[#303030]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creatingApproval}
                    className="rounded-xl px-5 py-2 text-xs font-medium bg-[#171717] text-white dark:bg-white dark:text-[#171717]"
                  >
                    {creatingApproval ? 'Submitting…' : 'Queue Approval'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
