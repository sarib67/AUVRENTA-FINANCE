import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Plus,
  MessageSquare,
  Clock,
  Trash2,
  X,
  ArrowRight,
  Search,
  CheckCircle2,
  Calendar,
  Activity,
  AlertTriangle,
  Check,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiClient, ApiError } from '../api/client';
import { wsService } from '../api/websocket';
import type { TaskColumn, TaskComment, TaskPriority, WorkspaceTask } from '../types';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { PulseConfirm } from '../components/MotionPrimitives';
import { WorkspaceBoardSkeleton } from '../components/Skeletons';
import { ReactionDock, SplitConfirmButton, type ReactionType } from '../components/OpticalGlass';
import { useDebounce, useMetricFlash } from '../hooks/usePerceivedPerf';
import { useScrollRestoration, useSessionState } from '../hooks/usePreservedListState';
import { matchesForgivingSearch, normalizeSearchQuery, useRecentSearches } from '../utils/search';
import { DisabledHint, FieldError, FieldLabel } from '../components/FormPrimitives';
import { PageHeader } from '../components/DesignPrimitives';
import { AppSelect } from '../components/AppSelect';

const COLUMNS: Array<{ id: TaskColumn; title: string }> = [
  { id: 'todo', title: 'To Do' },
  { id: 'in_progress', title: 'In Progress' },
  { id: 'review', title: 'Review' },
  { id: 'completed', title: 'Completed' },
];

const PRIORITY_COLORS: Record<TaskPriority, string> = {
  urgent: 'text-[#B83232] dark:text-[#F07878]',
  high: 'text-[#8F610C] dark:text-[#E6BD72]',
  medium: 'text-[#171717] dark:text-[#F5F5F5]',
  low: 'text-[#636363] dark:text-[#A3A3A3]',
};

export function WorkspacePage() {
  const [tasks, setTasks] = useState<WorkspaceTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [dragOverCol, setDragOverCol] = useState<TaskColumn | null>(null);
  const [assigneeFilter, setAssigneeFilter] = useSessionState<string>('workspace.assignee', 'all');
  const [priorityFilter, setPriorityFilter] = useSessionState<string>('workspace.priority', 'all');
  const [searchQuery, setSearchQuery] = useSessionState<string>('workspace.search', '');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<WorkspaceTask | null>(null);

  const { user } = useAuth();
  const defaultAssignee = user?.full_name || 'Workspace Owner';

  const [title, setTitle] = useState('');
  const [titleTouched, setTitleTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [statusCol, setStatusCol] = useState<TaskColumn>('todo');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [categoryLabel, setCategoryLabel] = useState('Treasury');
  const [assigneeName, setAssigneeName] = useState(defaultAssignee);
  const [dueDate, setDueDate] = useState(() => new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10));
  const [progressPct, setProgressPct] = useState(25);
  const [commentText, setCommentText] = useState('');
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [saving, setSaving] = useState(false);
  const [taskReactions, setTaskReactions] = useState<Record<string, Set<ReactionType>>>({});

  const debouncedSearch = useDebounce(searchQuery, 120);
  const normalizedSearch = normalizeSearchQuery(debouncedSearch);
  const { recent: recentSearches, recordSearch, clearRecent } = useRecentSearches('workspace');
  const metricsFlashing = useMetricFlash(tasks);

  useScrollRestoration('workspace', !loading);

  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const { pushToast } = useToast();

  const loadReactions = useCallback(async () => {
    try {
      const res = await apiClient.get<{
        reactions: Array<{ target_id: string; reaction: ReactionType }>;
      }>('/reactions?target_type=task');
      const nextMap: Record<string, Set<ReactionType>> = {};
      for (const row of res.reactions) {
        if (!nextMap[row.target_id]) nextMap[row.target_id] = new Set<ReactionType>();
        nextMap[row.target_id].add(row.reaction);
      }
      setTaskReactions(nextMap);
    } catch {
      // Non-blocking fallback
    }
  }, []);

  const loadTasks = useCallback(async () => {
    setLoadError('');
    try {
      const res = await apiClient.get<{ tasks: WorkspaceTask[] }>('/workspace/tasks');
      setTasks(res.tasks);
    } catch (err) {
      const msg = err instanceof ApiError ? err.detail : 'Unable to load workspace tasks.';
      setLoadError(msg);
      pushToast({ title: 'Workspace load error', description: msg, variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadTasks();
    loadReactions();
    return wsService.subscribe('workspace.task_updated', loadTasks);
  }, [loadTasks, loadReactions]);

  const handleTaskReaction = async (
    targetType: 'ai_message' | 'task' | 'notification' | 'watchlist',
    targetId: string,
    reaction: ReactionType
  ) => {
    const prevSet = new Set(taskReactions[targetId] || []);
    const nextSet = new Set(prevSet);
    if (nextSet.has(reaction)) nextSet.delete(reaction);
    else nextSet.add(reaction);

    setTaskReactions((prev) => ({ ...prev, [targetId]: nextSet }));
    try {
      await apiClient.post('/reactions', {
        target_type: targetType,
        target_id: targetId,
        reaction,
      });
    } catch {
      setTaskReactions((prev) => ({ ...prev, [targetId]: prevSet }));
      pushToast({ title: 'Could not save task marker', variant: 'error' });
    }
  };

  const parseComments = (raw: string): TaskComment[] => {
    try {
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  };

  const openCreate = (col: TaskColumn = 'todo') => {
    setEditingTask(null);
    setTitle('');
    setTitleTouched(false);
    setDescription('');
    setStatusCol(col);
    setPriority('medium');
    setCategoryLabel('Treasury');
    setAssigneeName(defaultAssignee);
    setDueDate(new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10));
    setProgressPct(col === 'completed' ? 100 : 20);
    setComments([]);
    setCommentText('');
    setModalOpen(true);
  };

  const openEdit = (task: WorkspaceTask) => {
    setEditingTask(task);
    setTitle(task.title);
    setTitleTouched(false);
    setDescription(task.description);
    setStatusCol(task.status_column);
    setPriority(task.priority);
    setCategoryLabel(task.category_label);
    setAssigneeName(task.assignee_name);
    setDueDate(task.due_date);
    setProgressPct(task.progress_pct);
    setComments(parseComments(task.comments_json));
    setCommentText('');
    setModalOpen(true);
  };

  const taskTitleError = titleTouched && title.trim().length < 2 ? 'Enter a task title (at least 2 characters).' : '';
  const taskSaveDisabledReason = !title.trim() ? 'Enter a task title above to save this card.' : null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setTitleTouched(true);
    if (title.trim().length < 2) return;
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        description,
        status_column: statusCol,
        priority,
        category_label: categoryLabel,
        assignee_name: assigneeName,
        due_date: dueDate,
        progress_pct: statusCol === 'completed' ? 100 : progressPct,
        comments_json: JSON.stringify(comments),
      };
      if (editingTask) {
        await apiClient.put(`/workspace/tasks/${editingTask.id}`, payload);
        pushToast({ title: 'Task updated', description: title });
      } else {
        await apiClient.post('/workspace/tasks', payload);
        pushToast({ title: 'Task added to board', description: title });
      }
      setModalOpen(false);
      await loadTasks();
    } catch (err) {
      pushToast({
        title: 'Save failed',
        description: err instanceof ApiError ? err.detail : 'Unable to save task.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const moveTaskToColumn = async (taskId: number, targetCol: TaskColumn) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.status_column === targetCol) return;

    const nextProgress =
      targetCol === 'completed'
        ? 100
        : targetCol === 'review'
          ? Math.max(80, task.progress_pct)
          : targetCol === 'in_progress'
            ? Math.max(40, task.progress_pct)
            : task.progress_pct;

    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, status_column: targetCol, progress_pct: nextProgress } : t))
    );

    try {
      await apiClient.put(`/workspace/tasks/${taskId}`, {
        status_column: targetCol,
        progress_pct: nextProgress,
      });
      pushToast({
        title: targetCol === 'completed' ? 'Task marked completed' : 'Task stage updated',
        description: task.title,
      });
    } catch {
      await loadTasks();
      pushToast({ title: 'Could not move task', variant: 'error' });
    }
  };

  const deleteTask = async (taskId: number) => {
    try {
      await apiClient.delete(`/workspace/tasks/${taskId}`);
      if (editingTask?.id === taskId) setModalOpen(false);
      pushToast({ title: 'Task deleted' });
      await loadTasks();
    } catch {
      pushToast({ title: 'Unable to delete task', variant: 'error' });
    }
  };

  const addComment = () => {
    if (!commentText.trim()) return;
    setComments((prev) => [
      ...prev,
      {
        id: String(Date.now()),
        author: assigneeName || defaultAssignee,
        text: commentText.trim(),
        createdAt: new Date().toISOString(),
      },
    ]);
    setCommentText('');
  };

  const todayIso = new Date().toISOString().slice(0, 10);
  const totalCount = tasks.length;
  const pendingCount = tasks.filter((t) => t.status_column === 'todo' || t.status_column === 'review').length;
  const inProgressCount = tasks.filter((t) => t.status_column === 'in_progress').length;
  const completedCount = tasks.filter((t) => t.status_column === 'completed').length;
  const overdueCount = tasks.filter((t) => t.status_column !== 'completed' && t.due_date < todayIso).length;
  const pctDone = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  useEffect(() => {
    if (normalizedSearch.length >= 2) {
      recordSearch(normalizedSearch);
    }
  }, [normalizedSearch, recordSearch]);

  const assignees = Array.from(new Set(tasks.map((t) => t.assignee_initials)));
  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (assigneeFilter !== 'all' && t.assignee_initials !== assigneeFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (
        normalizedSearch &&
        !matchesForgivingSearch(normalizedSearch, [
          t.title,
          t.description,
          t.category_label,
          t.assignee_name,
          t.assignee_initials,
        ])
      ) {
        return false;
      }
      return true;
    });
  }, [tasks, assigneeFilter, priorityFilter, normalizedSearch]);

  const stageChartData = COLUMNS.map((col) => ({
    stage: col.title,
    tasks: tasks.filter((t) => t.status_column === col.id).length,
  }));

  const upcomingDeadlines = useMemo(
    () =>
      [...tasks]
        .filter((t) => t.status_column !== 'completed')
        .sort((a, b) => a.due_date.localeCompare(b.due_date))
        .slice(0, 5),
    [tasks]
  );

  const teamUpdates = useMemo(() => {
    const entries: Array<{ id: string; author: string; text: string; taskTitle: string; date: string }> = [];
    for (const t of tasks) {
      const list = parseComments(t.comments_json);
      for (const c of list) {
        entries.push({
          id: `${t.id}-${c.id}`,
          author: c.author,
          text: c.text,
          taskTitle: t.title,
          date: c.createdAt.slice(0, 10),
        });
      }
    }
    return entries.slice(0, 5);
  }, [tasks]);

  const overviewCards = [
    { label: 'Total Tasks', value: totalCount, sub: 'Tracked across 4 stages', dark: true },
    { label: 'Pending Tasks', value: pendingCount, sub: 'To Do & Review queue', dark: false },
    { label: 'In Progress', value: inProgressCount, sub: 'Active execution', dark: false },
    { label: 'Completed Tasks', value: completedCount, sub: `${pctDone}% completion rate`, dark: false },
    { label: 'Overdue Tasks', value: overdueCount, sub: overdueCount > 0 ? 'Requires attention' : 'All timelines current', dark: false },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Operations Close"
        title="Workspace"
        subtitle="Manage financial operations, coordinate tasks and monitor your team's progress."
        actions={
          <button
            type="button"
            onClick={() => openCreate('todo')}
            className="inline-flex items-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium hover:opacity-90 transition-opacity"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add task</span>
          </button>
        }
      />

      {/* 5 Overview KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {overviewCards.map((card, i) => (
          <motion.div
            key={card.label}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, delay: i * 0.04 }}
            className={`rounded-[18px] p-5 border ${
              card.dark
                ? 'bg-[#171717] dark:bg-[#191919] text-white border-[#262626] dark:border-[#303030]'
                : 'bg-white dark:bg-[#191919] border-[#E6E6E3] dark:border-[#303030]'
            } ${metricsFlashing ? 'metric-flash-active' : ''}`}
          >
            <p className={`text-xs font-medium ${card.dark ? 'text-[#A3A3A3]' : 'text-[#636363] dark:text-[#A3A3A3]'}`}>
              {card.label}
            </p>
            <p className="text-2xl font-semibold font-mono-num tabular-nums mt-2">
              <AnimatedNumber value={card.value} formatter={(v) => String(Math.round(v))} />
            </p>
            <p className={`text-[11px] mt-1.5 ${card.dark ? 'text-[#929292]' : 'text-[#636363] dark:text-[#A3A3A3]'}`}>
              {card.sub}
            </p>
          </motion.div>
        ))}
      </div>

      {loadError && (
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#B83232]/40 dark:border-[#F07878]/40 p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-xs text-[#B83232] dark:text-[#F07878]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={loadTasks}
            className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-xs font-medium"
          >
            Retry
          </button>
        </div>
      )}

      {/* Search & Filter Strip */}
      <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tasks, category, or owner..."
                aria-label="Search workspace tasks"
                className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] pl-9 pr-9 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear workspace search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-lg inline-flex items-center justify-center text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <AppSelect
              aria-label="Filter by priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-1.5 text-xs"
            >
              <option value="all">All Priorities</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </AppSelect>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-[#636363] dark:text-[#A3A3A3]">Owner:</span>
              <button
                type="button"
                aria-pressed={assigneeFilter === 'all'}
                onClick={() => setAssigneeFilter('all')}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  assigneeFilter === 'all'
                    ? 'bg-[#171717] text-white dark:bg-white dark:text-[#171717] border-[#171717] dark:border-white ring-2 ring-[#171717]/15 dark:ring-white/20'
                    : 'bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3] border-transparent'
                }`}
              >
                {assigneeFilter === 'all' && <Check className="w-3 h-3" />}
                <span>All</span>
              </button>
              {assignees.map((initials) => {
                const selected = assigneeFilter === initials;
                return (
                  <button
                    key={initials}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setAssigneeFilter(selected ? 'all' : initials)}
                    aria-label={`Filter by ${initials}`}
                    className={`min-w-[32px] h-8 px-2 rounded-lg text-[11px] font-semibold border transition-colors inline-flex items-center justify-center gap-1 ${
                      selected
                        ? 'bg-[#171717] text-white dark:bg-white dark:text-[#171717] border-[#171717] dark:border-white ring-2 ring-[#171717]/15 dark:ring-white/20'
                        : 'bg-[#E9E9E5] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5] border-transparent'
                    }`}
                  >
                    {selected && <Check className="w-2.5 h-2.5" />}
                    <span>{initials}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <PulseConfirm triggerKey={completedCount} className="flex items-center gap-2">
            <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
              <circle cx="14" cy="14" r="11" fill="none" stroke="rgba(133,133,133,0.22)" strokeWidth="3" />
              <circle
                cx="14"
                cy="14"
                r="11"
                fill="none"
                stroke={isDark ? '#54C99A' : '#186F50'}
                strokeWidth="3"
                strokeDasharray={`${(pctDone / 100) * 69.1} 69.1`}
                transform="rotate(-90 14 14)"
              />
            </svg>
            <div className="text-xs">
              <span className="font-semibold font-mono-num tabular-nums">{pctDone}%</span>{' '}
              <span className="text-[#636363] dark:text-[#A3A3A3]">
                ({completedCount} of {totalCount} done)
              </span>
            </div>
          </PulseConfirm>
        </div>

        {(recentSearches.length > 0 || (filteredTasks.length === 0 && tasks.length > 0)) && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1 border-t border-[#E6E6E3]/70 dark:border-[#303030]/70">
            <div className="flex flex-wrap items-center gap-1.5">
              {recentSearches.length > 0 && (
                <>
                  <span className="text-[#636363] dark:text-[#A3A3A3]">Recent:</span>
                  {recentSearches.map((term) => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => setSearchQuery(term)}
                      className="rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-0.5 hover:border-[#171717] dark:hover:border-white/40"
                    >
                      {term}
                    </button>
                  ))}
                  <button type="button" onClick={clearRecent} className="text-[#636363] dark:text-[#A3A3A3] hover:underline ml-1">
                    Clear
                  </button>
                </>
              )}
            </div>
            {(assigneeFilter !== 'all' || priorityFilter !== 'all' || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setAssigneeFilter('all');
                  setPriorityFilter('all');
                  setSearchQuery('');
                }}
                className="font-medium text-[#171717] dark:text-[#F5F5F5] hover:underline"
              >
                Reset board filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* 4-Column Kanban Board */}
      {loading ? (
        <WorkspaceBoardSkeleton />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {COLUMNS.map((col, colIdx) => {
            const colTasks = filteredTasks.filter((t) => t.status_column === col.id);
            const isDropTarget = dragOverCol === col.id;
            const nextCol = COLUMNS[colIdx + 1]?.id;

            return (
              <div
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverCol(col.id);
                }}
                onDragLeave={() => setDragOverCol(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverCol(null);
                  const id = Number(e.dataTransfer.getData('text/plain') || draggingId);
                  if (id) moveTaskToColumn(id, col.id);
                  setDraggingId(null);
                }}
                className={`rounded-[18px] p-4 border transition-colors min-h-[420px] ${
                  isDropTarget
                    ? 'bg-[#E9E9E5] dark:bg-[#222222] border-[#171717] dark:border-white'
                    : 'bg-[#E9E9E5]/55 dark:bg-[#191919]/80 border-[#E6E6E3] dark:border-[#303030]'
                }`}
              >
                <div className="flex items-center justify-between px-1 pb-3">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold tracking-[-0.015em]">{col.title}</h2>
                    <span className="text-xs font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">{colTasks.length}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openCreate(col.id)}
                    aria-label={`Add task to ${col.title}`}
                    className="p-1 rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-3">
                  {colTasks.map((task) => {
                    const taskComments = parseComments(task.comments_json);
                    const isOverdue = task.status_column !== 'completed' && task.due_date < todayIso;
                    return (
                      <motion.div
                        key={task.id}
                        layout
                        draggable
                        onDragStart={(e) => {
                          setDraggingId(task.id);
                          (e as unknown as React.DragEvent).dataTransfer?.setData('text/plain', String(task.id));
                        }}
                        onDragEnd={() => {
                          setDraggingId(null);
                          setDragOverCol(null);
                        }}
                        className="rounded-xl bg-white dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-4 cursor-grab active:cursor-grabbing hover:border-[#171717]/30 dark:hover:border-white/25 transition-colors"
                      >
                        <div className="flex items-center justify-between text-[11px] text-[#636363] dark:text-[#A3A3A3] mb-1.5">
                          <span>{task.category_label}</span>
                          <span className={`capitalize font-medium ${PRIORITY_COLORS[task.priority]}`}>
                            {task.priority}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => openEdit(task)}
                          className="text-left w-full text-sm font-semibold text-[#171717] dark:text-[#F5F5F5] leading-snug hover:underline underline-offset-4"
                        >
                          {task.title}
                        </button>

                        {task.description && (
                          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1.5 line-clamp-2">
                            {task.description}
                          </p>
                        )}

                        <div className="mt-3">
                          <div className="flex items-center justify-between text-[11px] text-[#636363] dark:text-[#A3A3A3] mb-1">
                            <span>Progress</span>
                            <span className="font-mono-num">{task.progress_pct}%</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[#F5F5F3] dark:bg-[#191919] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#171717] dark:bg-[#F5F5F5] transition-all duration-300"
                              style={{ width: `${task.progress_pct}%` }}
                            />
                          </div>
                        </div>

                        <div className="mt-3.5 pt-2.5 border-t border-[#E6E6E3] dark:border-[#303030] flex items-center justify-between text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                          <div className="flex items-center gap-2">
                            <span
                              title={task.assignee_name}
                              className="w-6 h-6 rounded-full bg-[#E9E9E5] dark:bg-[#303030] text-[#171717] dark:text-[#F5F5F5] font-semibold flex items-center justify-center text-[10px]"
                            >
                              {task.assignee_initials}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 font-mono-num ${
                                isOverdue ? 'text-[#B83232] dark:text-[#F07878] font-medium' : ''
                              }`}
                            >
                              <Clock className="w-3 h-3" />
                              {task.due_date.slice(5)}
                            </span>
                            <span className="inline-flex items-center gap-0.5 font-mono-num">
                              <MessageSquare className="w-3 h-3" />
                              {taskComments.length}
                            </span>
                          </div>

                          <div className="flex items-center gap-1">
                            {task.status_column !== 'completed' && (
                              <button
                                type="button"
                                onClick={() => moveTaskToColumn(task.id, 'completed')}
                                aria-label={`Mark "${task.title}" completed`}
                                title="Mark completed"
                                className="p-1 rounded-md hover:bg-[#F5F5F3] dark:hover:bg-[#303030] text-[#186F50] dark:text-[#54C99A] btn-tactile"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {nextCol && (
                              <button
                                type="button"
                                onClick={() => moveTaskToColumn(task.id, nextCol)}
                                aria-label={`Move "${task.title}" to ${COLUMNS[colIdx + 1].title}`}
                                title={`Advance to ${COLUMNS[colIdx + 1].title}`}
                                className="p-1 rounded-md hover:bg-[#F5F5F3] dark:hover:bg-[#303030] text-[#171717] dark:text-[#F5F5F5] btn-tactile"
                              >
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="mt-2.5 flex justify-end">
                          <ReactionDock
                            targetType="task"
                            targetId={String(task.id)}
                            activeReactions={taskReactions[String(task.id)] || new Set()}
                            onToggle={handleTaskReaction}
                            options={['acknowledge', 'bookmark', 'flag']}
                            compact
                          />
                        </div>
                      </motion.div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => openCreate(col.id)}
                    className="w-full py-2 rounded-xl text-xs font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white hover:bg-white/60 dark:hover:bg-[#222222]/60 transition-colors"
                  >
                    + Add card
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Workspace Progress Chart, Deadlines & Team Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6">
          <h2 className="text-base font-semibold tracking-[-0.015em]">Workspace Stage Distribution</h2>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5 mb-4">Task throughput across planning stages</p>
          {tasks.length === 0 ? (
            <div className="h-52 rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6">
              <p className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">No workspace tasks yet</p>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1">
                Create tasks on the board above to view planning stage distribution.
              </p>
            </div>
          ) : (
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stageChartData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isDark ? '#2A2A2A' : '#E6E6E3'} />
                <XAxis dataKey="stage" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: isDark ? '#929292' : '#636363' }} />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: isDark ? '#929292' : '#636363' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: `1px solid ${isDark ? '#303030' : '#E6E6E3'}`,
                    backgroundColor: isDark ? '#191919' : '#FFFFFF',
                    color: isDark ? '#F5F5F5' : '#171717',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="tasks" name="Tasks" fill={isDark ? '#54C99A' : '#186F50'} radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          )}
        </div>

        <div className="lg:col-span-4 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold tracking-[-0.015em]">Upcoming Deadlines</h2>
            <Calendar className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
          </div>
          <div className="space-y-3">
            {upcomingDeadlines.length === 0 ? (
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">All tasks are completed.</p>
            ) : (
              upcomingDeadlines.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => openEdit(t)}
                  className="w-full text-left flex items-center justify-between gap-3 rounded-xl bg-[#F5F5F3]/70 dark:bg-[#222222]/70 px-3.5 py-2.5 hover:bg-[#E9E9E5] dark:hover:bg-[#2A2A2A] transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{t.title}</p>
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{t.assignee_name}</p>
                  </div>
                  <span className="text-[11px] font-mono-num shrink-0 text-[#636363] dark:text-[#A3A3A3]">{t.due_date}</span>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-3 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold tracking-[-0.015em]">Team Activity</h2>
            <Activity className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
          </div>
          <div className="space-y-3">
            {teamUpdates.length === 0 ? (
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">Open any task card to post review notes.</p>
            ) : (
              teamUpdates.map((u) => (
                <div key={u.id} className="rounded-xl bg-[#F5F5F3]/70 dark:bg-[#222222]/70 p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{u.author}</span>
                    <span className="text-[10px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">{u.date}</span>
                  </div>
                  <p className="text-[#636363] dark:text-[#A3A3A3] line-clamp-2">{u.text}</p>
                  <p className="text-[10px] font-medium truncate">{u.taskTitle}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Task Edit/Create Modal */}
      <AnimatePresence>
        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setModalOpen(false)}
              className="fixed inset-0 bg-black/45"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              role="dialog"
              aria-modal="true"
              aria-label={editingTask ? 'Edit workspace task' : 'Create workspace task'}
              className="relative z-10 w-full max-w-lg rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl max-h-[88vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold tracking-[-0.015em]">{editingTask ? 'Edit Task' : 'New Planning Task'}</h2>
                <button type="button" onClick={() => setModalOpen(false)} aria-label="Close" className="p-1.5 rounded-lg hover:bg-[#F5F5F3] dark:hover:bg-[#222222]">
                  <X className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
                </button>
              </div>

              <form noValidate onSubmit={handleSave} className="space-y-4">
                <div>
                  <FieldLabel htmlFor="task-title" required>
                    Task Title
                  </FieldLabel>
                  <input
                    id="task-title"
                    value={title}
                    aria-invalid={Boolean(taskTitleError)}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      if (!titleTouched) setTitleTouched(true);
                    }}
                    placeholder="Reconcile treasury accounts"
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                  />
                  <FieldError message={taskTitleError} />
                </div>

                <div>
                  <FieldLabel htmlFor="task-desc" optional>
                    Description
                  </FieldLabel>
                  <textarea
                    id="task-desc"
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="task-col" className="block text-xs font-medium mb-1">
                      Column
                    </label>
                    <AppSelect
                      id="task-col"
                      value={statusCol}
                      onChange={(e) => setStatusCol(e.target.value as TaskColumn)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      {COLUMNS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </AppSelect>
                  </div>
                  <div>
                    <label htmlFor="task-prio" className="block text-xs font-medium mb-1">
                      Priority
                    </label>
                    <AppSelect
                      id="task-prio"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as TaskPriority)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </AppSelect>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="task-cat" className="block text-xs font-medium mb-1">
                      Category
                    </label>
                    <input
                      id="task-cat"
                      value={categoryLabel}
                      onChange={(e) => setCategoryLabel(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="task-assignee" className="block text-xs font-medium mb-1">
                      Assignee
                    </label>
                    <input
                      id="task-assignee"
                      value={assigneeName}
                      onChange={(e) => setAssigneeName(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="task-due" className="block text-xs font-medium mb-1">
                      Deadline
                    </label>
                    <input
                      id="task-due"
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="task-prog" className="block text-xs font-medium mb-1">
                    Completion Progress ({progressPct}%)
                  </label>
                  <input
                    id="task-prog"
                    type="range"
                    min={0}
                    max={100}
                    value={progressPct}
                    onChange={(e) => setProgressPct(Number(e.target.value))}
                    className="w-full accent-[#171717] dark:accent-white"
                  />
                </div>

                <div className="pt-2 border-t border-[#E6E6E3] dark:border-[#303030]">
                  <p className="text-xs font-medium mb-2">Notes &amp; Comments ({comments.length})</p>
                  <div className="space-y-2 max-h-28 overflow-y-auto mb-2">
                    {comments.map((c) => (
                      <div key={c.id} className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] px-3 py-2 text-xs">
                        <span className="font-semibold">{c.author}: </span>
                        <span>{c.text}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Add review comment..."
                      className="flex-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={addComment}
                      className="rounded-xl px-3 py-1.5 text-xs font-medium border border-[#E6E6E3] dark:border-[#303030]"
                    >
                      Post
                    </button>
                  </div>
                </div>

                <div className="pt-2 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {editingTask ? (
                      <SplitConfirmButton
                        label="Delete task"
                        confirmLabel="Confirm delete"
                        pendingLabel="Deleting…"
                        icon={<Trash2 className="w-3.5 h-3.5" />}
                        onConfirm={() => deleteTask(editingTask.id)}
                      />
                    ) : (
                      <span />
                    )}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setModalOpen(false)}
                        className="rounded-xl px-4 py-2 text-xs border border-[#E6E6E3] dark:border-[#303030]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={saving || title.trim().length < 2}
                        className="rounded-xl px-5 py-2 text-xs font-medium bg-[#171717] text-white dark:bg-white dark:text-[#171717] disabled:opacity-50"
                      >
                        {saving ? 'Saving...' : 'Save Task'}
                      </button>
                    </div>
                  </div>
                  <DisabledHint reason={taskSaveDisabledReason} className="justify-end w-full" />
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
