import { z } from 'zod';

export type LearningLevel = 'beginner' | 'intermediate' | 'advanced';
export type TourStatus = 'not_started' | 'in_progress' | 'paused' | 'completed' | 'skipped';
export type WorkspaceOnboardingType = 'personal' | 'business' | 'freelance' | 'other';

export interface OnboardingEventRecord {
  type:
    | 'welcome_seen'
    | 'wizard_completed'
    | 'tour_started'
    | 'tour_paused'
    | 'tour_skipped'
    | 'tour_completed'
    | 'tutorial_completed'
    | 'tutorial_skipped'
    | 'help_search'
    | 'onboarding_reset';
  ref?: string;
  at: string;
}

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
  events: OnboardingEventRecord[];
  updated_at: string;
}

export interface OnboardingStore {
  workspaces: Record<string, WorkspaceOnboardingState>;
}

export const DEFAULT_WORKSPACE_ONBOARDING_STATE: WorkspaceOnboardingState = {
  welcome_seen: false,
  wizard_completed: false,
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
  events: [],
  updated_at: new Date(0).toISOString(),
};

export const onboardingPatchSchema = z.object({
  welcome_seen: z.boolean().optional(),
  wizard_completed: z.boolean().optional(),
  wizard_step: z.number().int().min(1).max(5).optional(),
  workspace_type: z.enum(['personal', 'business', 'freelance', 'other']).optional(),
  tour_status: z.enum(['not_started', 'in_progress', 'paused', 'completed', 'skipped']).optional(),
  tour_step: z.number().int().min(0).max(20).optional(),
  completed_tutorials: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  skipped_tutorials: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  dismissed_checklist_items: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  checklist_collapsed: z.boolean().optional(),
  checklist_dismissed: z.boolean().optional(),
  learning_level: z.enum(['beginner', 'intermediate', 'advanced']).optional(),
  last_visited_tutorial: z.string().trim().min(1).max(60).nullable().optional(),
  visited_modules: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  event: z
    .object({
      type: z.enum([
        'welcome_seen',
        'wizard_completed',
        'tour_started',
        'tour_paused',
        'tour_skipped',
        'tour_completed',
        'tutorial_completed',
        'tutorial_skipped',
        'help_search',
        'onboarding_reset',
      ]),
      ref: z.string().trim().max(80).optional(),
    })
    .optional(),
});

export type OnboardingPatch = z.infer<typeof onboardingPatchSchema>;

const dedupeStrings = (arr: string[]): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    const clean = item.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out.slice(0, 30);
};

export function parseOnboardingStore(raw: string | null | undefined): OnboardingStore {
  if (!raw || typeof raw !== 'string') return { workspaces: {} };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return { workspaces: {} };
    const candidate = parsed as { workspaces?: Record<string, unknown> };
    if (!candidate.workspaces || typeof candidate.workspaces !== 'object') {
      return { workspaces: {} };
    }
    return { workspaces: candidate.workspaces as Record<string, WorkspaceOnboardingState> };
  } catch {
    return { workspaces: {} };
  }
}

export function sanitizeWorkspaceState(
  raw: Partial<WorkspaceOnboardingState> | undefined,
  fallbackCompleted = false
): WorkspaceOnboardingState {
  const base = DEFAULT_WORKSPACE_ONBOARDING_STATE;
  if (!raw || typeof raw !== 'object') {
    return {
      ...base,
      welcome_seen: fallbackCompleted,
      wizard_completed: fallbackCompleted,
      updated_at: new Date().toISOString(),
    };
  }
  return {
    welcome_seen: typeof raw.welcome_seen === 'boolean' ? raw.welcome_seen : fallbackCompleted,
    wizard_completed: typeof raw.wizard_completed === 'boolean' ? raw.wizard_completed : fallbackCompleted,
    wizard_step:
      typeof raw.wizard_step === 'number' && Number.isInteger(raw.wizard_step)
        ? Math.min(5, Math.max(1, raw.wizard_step))
        : 1,
    workspace_type:
      raw.workspace_type === 'personal' ||
      raw.workspace_type === 'business' ||
      raw.workspace_type === 'freelance' ||
      raw.workspace_type === 'other'
        ? raw.workspace_type
        : 'business',
    tour_status:
      raw.tour_status === 'not_started' ||
      raw.tour_status === 'in_progress' ||
      raw.tour_status === 'paused' ||
      raw.tour_status === 'completed' ||
      raw.tour_status === 'skipped'
        ? raw.tour_status
        : 'not_started',
    tour_step:
      typeof raw.tour_step === 'number' && Number.isInteger(raw.tour_step)
        ? Math.min(20, Math.max(0, raw.tour_step))
        : 0,
    completed_tutorials: Array.isArray(raw.completed_tutorials)
      ? dedupeStrings(raw.completed_tutorials.filter((v): v is string => typeof v === 'string'))
      : [],
    skipped_tutorials: Array.isArray(raw.skipped_tutorials)
      ? dedupeStrings(raw.skipped_tutorials.filter((v): v is string => typeof v === 'string'))
      : [],
    dismissed_checklist_items: Array.isArray(raw.dismissed_checklist_items)
      ? dedupeStrings(raw.dismissed_checklist_items.filter((v): v is string => typeof v === 'string'))
      : [],
    checklist_collapsed: Boolean(raw.checklist_collapsed),
    checklist_dismissed: Boolean(raw.checklist_dismissed),
    learning_level:
      raw.learning_level === 'beginner' ||
      raw.learning_level === 'intermediate' ||
      raw.learning_level === 'advanced'
        ? raw.learning_level
        : 'beginner',
    last_visited_tutorial:
      typeof raw.last_visited_tutorial === 'string' && raw.last_visited_tutorial.trim().length > 0
        ? raw.last_visited_tutorial.trim().slice(0, 60)
        : null,
    visited_modules: Array.isArray(raw.visited_modules)
      ? dedupeStrings(raw.visited_modules.filter((v): v is string => typeof v === 'string'))
      : [],
    events: Array.isArray(raw.events) ? raw.events.slice(-30) : [],
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : new Date().toISOString(),
  };
}

export function mergeWorkspaceOnboardingState(
  current: WorkspaceOnboardingState,
  patch: OnboardingPatch
): WorkspaceOnboardingState {
  const now = new Date().toISOString();
  const nextCompletedTutorials =
    patch.completed_tutorials !== undefined
      ? dedupeStrings(patch.completed_tutorials)
      : current.completed_tutorials;
  const nextSkippedTutorials =
    patch.skipped_tutorials !== undefined
      ? dedupeStrings(patch.skipped_tutorials)
      : current.skipped_tutorials;

  // Completing a tutorial automatically removes it from skipped list
  const completedSet = new Set(nextCompletedTutorials);
  const filteredSkipped = nextSkippedTutorials.filter((id) => !completedSet.has(id));

  const nextEvents = patch.event
    ? [...current.events, { type: patch.event.type, ref: patch.event.ref, at: now }].slice(-30)
    : current.events;

  return {
    welcome_seen: patch.welcome_seen ?? current.welcome_seen,
    wizard_completed: patch.wizard_completed ?? current.wizard_completed,
    wizard_step: patch.wizard_step ?? current.wizard_step,
    workspace_type: patch.workspace_type ?? current.workspace_type,
    tour_status: patch.tour_status ?? current.tour_status,
    tour_step: patch.tour_step ?? current.tour_step,
    completed_tutorials: nextCompletedTutorials,
    skipped_tutorials: filteredSkipped,
    dismissed_checklist_items:
      patch.dismissed_checklist_items !== undefined
        ? dedupeStrings(patch.dismissed_checklist_items)
        : current.dismissed_checklist_items,
    checklist_collapsed: patch.checklist_collapsed ?? current.checklist_collapsed,
    checklist_dismissed: patch.checklist_dismissed ?? current.checklist_dismissed,
    learning_level: patch.learning_level ?? current.learning_level,
    last_visited_tutorial:
      patch.last_visited_tutorial !== undefined
        ? patch.last_visited_tutorial
        : current.last_visited_tutorial,
    visited_modules:
      patch.visited_modules !== undefined
        ? dedupeStrings(patch.visited_modules)
        : current.visited_modules,
    events: nextEvents,
    updated_at: now,
  };
}

export function getWorkspaceKey(workspaceId: number | string | null | undefined): string {
  const num = Number(workspaceId);
  if (Number.isFinite(num) && num > 0) return `ws_${num}`;
  return 'default';
}
