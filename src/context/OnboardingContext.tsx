import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { apiClient } from '../api/client';
import { useAuth } from './AuthContext';
import {
  DEFAULT_CLIENT_ONBOARDING_STATE,
  MODULE_TUTORIAL_BY_ID,
  TOUR_STEPS,
  type LearningLevel,
  type WorkspaceOnboardingState,
} from '../data/onboardingContent';

export const OPEN_ONBOARDING_EVENT = 'aurelis:open-onboarding';
export const OPEN_WELCOME_EVENT = 'auvrenta:open-welcome';
export const START_TOUR_EVENT = 'auvrenta:start-tour';
export const OPEN_TUTORIAL_EVENT = 'auvrenta:open-tutorial';

interface OnboardingContextValue {
  state: WorkspaceOnboardingState;
  loading: boolean;
  welcomeOpen: boolean;
  wizardOpen: boolean;
  tourActive: boolean;
  activeTutorialId: string | null;
  helpOpen: boolean;
  openWelcome: () => void;
  closeWelcome: (markSeen?: boolean) => void;
  openWizard: () => void;
  closeWizard: () => void;
  startTour: (fromStep?: number) => void;
  pauseTour: () => void;
  resumeTour: () => void;
  skipTour: () => void;
  completeTour: () => void;
  nextTourStep: () => void;
  prevTourStep: () => void;
  goToTourStep: (index: number) => void;
  openTutorial: (moduleId: string) => void;
  closeTutorial: () => void;
  completeTutorial: (moduleId: string) => void;
  skipTutorial: (moduleId: string) => void;
  setLearningLevel: (level: LearningLevel) => void;
  dismissChecklistItem: (itemId: string) => void;
  toggleChecklistCollapsed: () => void;
  dismissChecklist: () => void;
  restoreChecklist: () => void;
  markModuleVisited: (moduleId: string) => void;
  resetOnboarding: (scope?: 'tour' | 'full') => Promise<void>;
  refreshState: () => Promise<void>;
  openHelp: () => void;
  closeHelp: () => void;
  toggleHelp: () => void;
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

function dedupe(arr: string[]): string[] {
  return Array.from(new Set(arr.filter(Boolean)));
}

export function OnboardingProvider({ children }: { children: React.ReactNode }) {
  const { user, workspace } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [state, setState] = useState<WorkspaceOnboardingState>(DEFAULT_CLIENT_ONBOARDING_STATE);
  const [loading, setLoading] = useState(true);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [tourActive, setTourActive] = useState(false);
  const [activeTutorialId, setActiveTutorialId] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const autoOpenedForRef = useRef<string | null>(null);

  const scopeKey = `${user?.id ?? 'anon'}:${workspace?.id ?? 'default'}`;

  const patchRemote = useCallback(
    async (patch: Partial<WorkspaceOnboardingState> & { event?: { type: string; ref?: string } }) => {
      if (!user) return;
      try {
        const res = await apiClient.patch<{ state: WorkspaceOnboardingState }>(
          '/users/onboarding/state',
          patch
        );
        if (res?.state) {
          setState(res.state);
        }
      } catch {
        // Keep optimistic UI state cleanly even if offline
      }
    },
    [user]
  );

  const refreshState = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiClient.get<{
        onboarding_completed: boolean;
        state: WorkspaceOnboardingState;
      }>('/users/onboarding/state');
      if (res?.state) {
        setState(res.state);
        if (
          autoOpenedForRef.current !== scopeKey &&
          res.onboarding_completed === false &&
          !res.state.welcome_seen
        ) {
          autoOpenedForRef.current = scopeKey;
          setWelcomeOpen(true);
        }
      }
    } catch {
      if (user.onboarding_completed === 0 && autoOpenedForRef.current !== scopeKey) {
        autoOpenedForRef.current = scopeKey;
        setWelcomeOpen(true);
      }
    } finally {
      setLoading(false);
    }
  }, [user, scopeKey]);

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  // Listen to global custom events (backward-compatible with SetupChecklistCard & Settings)
  useEffect(() => {
    const onOpenWizard = () => {
      setWelcomeOpen(false);
      setTourActive(false);
      setHelpOpen(false);
      setWizardOpen(true);
    };
    const onOpenWelcome = () => {
      setWizardOpen(false);
      setTourActive(false);
      setHelpOpen(false);
      setWelcomeOpen(true);
    };
    const onStartTour = () => {
      setWelcomeOpen(false);
      setWizardOpen(false);
      setHelpOpen(false);
      setState((prev) => ({ ...prev, tour_status: 'in_progress', tour_step: 0 }));
      setTourActive(true);
      if (TOUR_STEPS[0]?.route && location.pathname !== TOUR_STEPS[0].route) {
        navigate(TOUR_STEPS[0].route);
      }
      void patchRemote({
        tour_status: 'in_progress',
        tour_step: 0,
        welcome_seen: true,
        event: { type: 'tour_started', ref: 'event' },
      });
    };
    const onOpenTut = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (id && MODULE_TUTORIAL_BY_ID[id]) {
        setHelpOpen(false);
        setActiveTutorialId(id);
      }
    };

    window.addEventListener(OPEN_ONBOARDING_EVENT, onOpenWizard);
    window.addEventListener(OPEN_WELCOME_EVENT, onOpenWelcome);
    window.addEventListener(START_TOUR_EVENT, onStartTour);
    window.addEventListener(OPEN_TUTORIAL_EVENT, onOpenTut);
    return () => {
      window.removeEventListener(OPEN_ONBOARDING_EVENT, onOpenWizard);
      window.removeEventListener(OPEN_WELCOME_EVENT, onOpenWelcome);
      window.removeEventListener(START_TOUR_EVENT, onStartTour);
      window.removeEventListener(OPEN_TUTORIAL_EVENT, onOpenTut);
    };
  }, [location.pathname, navigate, patchRemote]);

  const openWelcome = useCallback(() => {
    setWizardOpen(false);
    setTourActive(false);
    setHelpOpen(false);
    setWelcomeOpen(true);
  }, []);

  const closeWelcome = useCallback(
    (markSeen = true) => {
      setWelcomeOpen(false);
      if (markSeen) {
        setState((prev) => ({ ...prev, welcome_seen: true }));
        void patchRemote({ welcome_seen: true, event: { type: 'welcome_seen' } });
      }
    },
    [patchRemote]
  );

  const openWizard = useCallback(() => {
    setWelcomeOpen(false);
    setTourActive(false);
    setHelpOpen(false);
    setWizardOpen(true);
  }, []);

  const closeWizard = useCallback(() => {
    setWizardOpen(false);
  }, []);

  const startTour = useCallback(
    (fromStep = 0) => {
      const clamped = Math.max(0, Math.min(TOUR_STEPS.length - 1, fromStep));
      setWelcomeOpen(false);
      setWizardOpen(false);
      setHelpOpen(false);
      setActiveTutorialId(null);
      setState((prev) => ({
        ...prev,
        welcome_seen: true,
        tour_status: 'in_progress',
        tour_step: clamped,
      }));
      setTourActive(true);
      const targetRoute = TOUR_STEPS[clamped]?.route;
      if (targetRoute && location.pathname !== targetRoute && clamped === 0) {
        navigate(targetRoute);
      }
      void patchRemote({
        welcome_seen: true,
        tour_status: 'in_progress',
        tour_step: clamped,
        event: { type: 'tour_started', ref: String(clamped + 1) },
      });
    },
    [location.pathname, navigate, patchRemote]
  );

  const pauseTour = useCallback(() => {
    setTourActive(false);
    setState((prev) => ({ ...prev, tour_status: 'paused' }));
    void patchRemote({
      tour_status: 'paused',
      tour_step: state.tour_step,
      event: { type: 'tour_paused', ref: String(state.tour_step + 1) },
    });
  }, [patchRemote, state.tour_step]);

  const resumeTour = useCallback(() => {
    startTour(state.tour_step);
  }, [startTour, state.tour_step]);

  const skipTour = useCallback(() => {
    setTourActive(false);
    setState((prev) => ({ ...prev, tour_status: 'skipped' }));
    void patchRemote({
      tour_status: 'skipped',
      event: { type: 'tour_skipped', ref: String(state.tour_step + 1) },
    });
  }, [patchRemote, state.tour_step]);

  const completeTour = useCallback(() => {
    setTourActive(false);
    setState((prev) => ({
      ...prev,
      tour_status: 'completed',
      tour_step: TOUR_STEPS.length - 1,
    }));
    void patchRemote({
      tour_status: 'completed',
      tour_step: TOUR_STEPS.length - 1,
      event: { type: 'tour_completed' },
    });
  }, [patchRemote]);

  const goToTourStep = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(TOUR_STEPS.length - 1, index));
      setState((prev) => ({ ...prev, tour_status: 'in_progress', tour_step: clamped }));
      void patchRemote({ tour_status: 'in_progress', tour_step: clamped });
    },
    [patchRemote]
  );

  const nextTourStep = useCallback(() => {
    if (state.tour_step >= TOUR_STEPS.length - 1) {
      completeTour();
      return;
    }
    goToTourStep(state.tour_step + 1);
  }, [state.tour_step, completeTour, goToTourStep]);

  const prevTourStep = useCallback(() => {
    goToTourStep(Math.max(0, state.tour_step - 1));
  }, [state.tour_step, goToTourStep]);

  const openTutorial = useCallback(
    (moduleId: string) => {
      if (!MODULE_TUTORIAL_BY_ID[moduleId]) return;
      setHelpOpen(false);
      setTourActive(false);
      setActiveTutorialId(moduleId);
      setState((prev) => ({ ...prev, last_visited_tutorial: moduleId }));
      void patchRemote({ last_visited_tutorial: moduleId });
    },
    [patchRemote]
  );

  const closeTutorial = useCallback(() => {
    setActiveTutorialId(null);
  }, []);

  const completeTutorial = useCallback(
    (moduleId: string) => {
      setState((prev) => {
        const nextCompleted = dedupe([...prev.completed_tutorials, moduleId]);
        const nextSkipped = prev.skipped_tutorials.filter((id) => id !== moduleId);
        void patchRemote({
          completed_tutorials: nextCompleted,
          skipped_tutorials: nextSkipped,
          last_visited_tutorial: moduleId,
          event: { type: 'tutorial_completed', ref: moduleId },
        });
        return {
          ...prev,
          completed_tutorials: nextCompleted,
          skipped_tutorials: nextSkipped,
          last_visited_tutorial: moduleId,
        };
      });
    },
    [patchRemote]
  );

  const skipTutorial = useCallback(
    (moduleId: string) => {
      setActiveTutorialId(null);
      setState((prev) => {
        if (prev.completed_tutorials.includes(moduleId)) return prev;
        const nextSkipped = dedupe([...prev.skipped_tutorials, moduleId]);
        void patchRemote({
          skipped_tutorials: nextSkipped,
          event: { type: 'tutorial_skipped', ref: moduleId },
        });
        return { ...prev, skipped_tutorials: nextSkipped };
      });
    },
    [patchRemote]
  );

  const setLearningLevel = useCallback(
    (level: LearningLevel) => {
      setState((prev) => ({ ...prev, learning_level: level }));
      void patchRemote({ learning_level: level });
    },
    [patchRemote]
  );

  const dismissChecklistItem = useCallback(
    (itemId: string) => {
      setState((prev) => {
        const next = dedupe([...prev.dismissed_checklist_items, itemId]);
        void patchRemote({ dismissed_checklist_items: next });
        return { ...prev, dismissed_checklist_items: next };
      });
    },
    [patchRemote]
  );

  const toggleChecklistCollapsed = useCallback(() => {
    setState((prev) => {
      const next = !prev.checklist_collapsed;
      void patchRemote({ checklist_collapsed: next });
      return { ...prev, checklist_collapsed: next };
    });
  }, [patchRemote]);

  const dismissChecklist = useCallback(() => {
    setState((prev) => ({ ...prev, checklist_dismissed: true }));
    void patchRemote({ checklist_dismissed: true });
  }, [patchRemote]);

  const restoreChecklist = useCallback(() => {
    setState((prev) => ({
      ...prev,
      checklist_dismissed: false,
      checklist_collapsed: false,
      dismissed_checklist_items: [],
    }));
    void patchRemote({
      checklist_dismissed: false,
      checklist_collapsed: false,
      dismissed_checklist_items: [],
    });
  }, [patchRemote]);

  const markModuleVisited = useCallback(
    (moduleId: string) => {
      setState((prev) => {
        if (prev.visited_modules.includes(moduleId)) return prev;
        const next = dedupe([...prev.visited_modules, moduleId]);
        void patchRemote({ visited_modules: next });
        return { ...prev, visited_modules: next };
      });
    },
    [patchRemote]
  );

  const resetOnboarding = useCallback(
    async (scope: 'tour' | 'full' = 'tour') => {
      try {
        const res = await apiClient.post<{ state: WorkspaceOnboardingState }>(
          '/users/onboarding/reset',
          { scope }
        );
        if (res?.state) setState(res.state);
      } catch {
        // Ignore offline errors
      }
      if (scope === 'full') {
        setWelcomeOpen(true);
      } else {
        setState((prev) => ({ ...prev, tour_status: 'in_progress', tour_step: 0 }));
        setTourActive(true);
        if (location.pathname !== '/') navigate('/');
      }
    },
    [location.pathname, navigate]
  );

  const openHelp = useCallback(() => setHelpOpen(true), []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  const toggleHelp = useCallback(() => setHelpOpen((v) => !v), []);

  const value = useMemo<OnboardingContextValue>(
    () => ({
      state,
      loading,
      welcomeOpen,
      wizardOpen,
      tourActive,
      activeTutorialId,
      helpOpen,
      openWelcome,
      closeWelcome,
      openWizard,
      closeWizard,
      startTour,
      pauseTour,
      resumeTour,
      skipTour,
      completeTour,
      nextTourStep,
      prevTourStep,
      goToTourStep,
      openTutorial,
      closeTutorial,
      completeTutorial,
      skipTutorial,
      setLearningLevel,
      dismissChecklistItem,
      toggleChecklistCollapsed,
      dismissChecklist,
      restoreChecklist,
      markModuleVisited,
      resetOnboarding,
      refreshState,
      openHelp,
      closeHelp,
      toggleHelp,
    }),
    [
      state,
      loading,
      welcomeOpen,
      wizardOpen,
      tourActive,
      activeTutorialId,
      helpOpen,
      openWelcome,
      closeWelcome,
      openWizard,
      closeWizard,
      startTour,
      pauseTour,
      resumeTour,
      skipTour,
      completeTour,
      nextTourStep,
      prevTourStep,
      goToTourStep,
      openTutorial,
      closeTutorial,
      completeTutorial,
      skipTutorial,
      setLearningLevel,
      dismissChecklistItem,
      toggleChecklistCollapsed,
      dismissChecklist,
      restoreChecklist,
      markModuleVisited,
      resetOnboarding,
      refreshState,
      openHelp,
      closeHelp,
      toggleHelp,
    ]
  );

  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export function useOnboarding(): OnboardingContextValue {
  const ctx = useContext(OnboardingContext);
  if (!ctx) {
    throw new Error('useOnboarding must be used inside OnboardingProvider');
  }
  return ctx;
}
