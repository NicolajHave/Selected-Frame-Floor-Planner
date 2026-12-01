'use client';

import { create } from 'zustand';

/**
 * How this browser's planner behaves, apart from any plan: kept in the
 * browser, not in the plan, so changing it never changes a plan.
 */
interface Prefs {
  /** A floor rack moved against a wall turns to lie along it. */
  turnToWall: boolean;
  setTurnToWall: (on: boolean) => void;
  /** Reads what was chosen before; called once the planner is on screen. */
  load: () => void;
}

const TURN_KEY = 'sf-planner:turn-to-wall';

export const usePrefs = create<Prefs>()((set) => ({
  turnToWall: true,
  setTurnToWall: (on) => {
    set({ turnToWall: on });
    try {
      localStorage.setItem(TURN_KEY, on ? '1' : '0');
    } catch {
      // Not remembered, then: it still holds for as long as the planner is open.
    }
  },
  load: () => {
    try {
      const saved = localStorage.getItem(TURN_KEY);
      if (saved !== null) set({ turnToWall: saved !== '0' });
    } catch {
      // The default stands.
    }
  },
}));
