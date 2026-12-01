'use client';

import { create } from 'zustand';
import { usePlannerStore } from '@/store/plannerStore';
import { TOUR_GROUP, tourScene, type TourScene } from './demo';
import { TOUR_STEPS } from './steps';

/**
 * Where the guided tour is. Going to a step puts the planner in that step's
 * state: the demo shop at its moment, the plan or the 3D view. The same
 * shop stays on screen between steps that share a moment, so nothing
 * flickers or resets while the tour talks about it.
 */
interface TourState {
  /** The step on screen, or null when the tour is not running. */
  at: number | null;
  /** The demo's moment on screen. */
  scene: TourScene | null;
  start: () => void;
  go: (i: number) => void;
  next: () => void;
  back: () => void;
  end: () => void;
}

export const useTour = create<TourState>()((set, get) => ({
  at: null,
  scene: null,
  start: () => get().go(0),
  go: (i) => {
    const step = TOUR_STEPS[i];
    if (!step) return;
    const planner = usePlannerStore.getState();
    if (get().scene !== step.scene || !planner.demo) planner.showDemo(tourScene(step.scene));
    // What the step talks about is selected; one of a group brings the group.
    const inventory = usePlannerStore.getState().project.inventory;
    const picked = step.group
      ? inventory.find((i) => i.groupId === TOUR_GROUP)
      : step.fixture
        ? inventory.find((i) => i.name === step.fixture && !i.groupId)
        : null;
    planner.setSelection(picked ? { kind: 'inventory', id: picked.id } : null);
    planner.setTool('select');
    if (planner.view.viewMode !== step.view) planner.setViewMode(step.view);
    planner.setSpin(!!step.spin);
    set({ at: i, scene: step.scene });
  },
  next: () => {
    const at = get().at;
    if (at === null) return;
    if (at >= TOUR_STEPS.length - 1) get().end();
    else get().go(at + 1);
  },
  back: () => {
    const at = get().at;
    if (at !== null && at > 0) get().go(at - 1);
  },
  end: () => {
    usePlannerStore.getState().setSpin(false);
    set({ at: null });
  },
}));

/** Whether this page was opened as the guided tour (`/?tour=1`). */
export const isTourUrl = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('tour');

/** Opens the guided tour. The plan on screen is saved first, and is there again when the planner is opened afterwards. */
export function openTour() {
  if (usePlannerStore.getState().demo) {
    useTour.getState().start();
    return;
  }
  window.__sfFlushAutosave?.();
  window.location.assign('/?tour=1');
}
