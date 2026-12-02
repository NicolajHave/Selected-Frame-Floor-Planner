'use client';

import { useMemo } from 'react';
import { usePlannerStore } from './plannerStore';
import { wallLengths } from '@/geometry/walls';
import { cornerAngles } from '@/geometry/corners';
import { roomArea, wallRuns } from '@/geometry/curve';
import type { DerivedMetrics } from '@/model/project';
import { DEFAULT_MIN_AISLE, layoutIssues, type LayoutIssue } from '@/lib/layout';

/**
 * One derived snapshot per render. Recomputes whenever the room's
 * corner array reference changes (immer guarantees a fresh array
 * after any structural edit).
 */
export function useDerivedMetrics(): DerivedMetrics | null {
  const room = usePlannerStore((s) => s.project.room);
  return useMemo<DerivedMetrics | null>(() => {
    if (!room) return null;
    const lengths = wallLengths(room.corners, room.closed);
    const angles = cornerAngles(room.corners, room.closed);
    return { wallLengths: lengths, wallRuns: wallRuns(room), cornerAngles: angles, area: roomArea(room) };
  }, [room]);
}

/** Layout problems in the current project, recomputed when it changes. */
export function useLayoutIssues(): LayoutIssue[] {
  const project = usePlannerStore((s) => s.project);
  return useMemo(() => layoutIssues(project, project.minAisle ?? DEFAULT_MIN_AISLE), [project]);
}
