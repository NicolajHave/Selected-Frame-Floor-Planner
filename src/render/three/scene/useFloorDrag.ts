'use client';

import { useRef } from 'react';
import * as THREE from 'three';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Point } from '@/model/geometry';
import type { Mm } from '@/model/units';
import type { SelectionKind } from '@/model/objects';
import { selectedMembers, usePlannerStore } from '@/store/plannerStore';
import { MM } from '../units';
import { isLocked } from '@/lib/locks';

const FLOOR = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/** World mm point under the pointer on the floor plane, or null. */
export function floorPoint(ray: THREE.Ray): Point | null {
  const hit = ray.intersectPlane(FLOOR, new THREE.Vector3());
  if (!hit) return null;
  return { x: (hit.x / MM) as Mm, y: (hit.z / MM) as Mm };
}

interface Capturable {
  setPointerCapture(id: number): void;
  releasePointerCapture(id: number): void;
}

/** What a press on an object turned into. */
type Drag =
  /** The object alone, held by where it was grabbed. */
  | { mode: 'one'; dx: number; dy: number }
  /** Everything selected (several, or a group), moved by how far the pointer goes. */
  | { mode: 'all'; last: Point }
  /** A shift-click that added it to (or took it out of) the selection: nothing moves. */
  | { mode: 'pick' };

/**
 * Select-and-drag along the floor for a 3D object, as in the plan: a click
 * selects it (and its group), shift-click adds or removes it, and dragging
 * one of several selected moves them all. The whole drag is one undo step;
 * orbiting is paused while it runs.
 */
export function useFloorDrag(
  kind: Extract<SelectionKind, 'pillar' | 'inventory'>,
  id: string,
  position: Point,
  onMove: (p: Point, freeMove: boolean) => void,
) {
  const controls = useThree((s) => s.controls) as OrbitControls | null;
  const gl = useThree((s) => s.gl);
  const drag = useRef<Drag | null>(null);

  const isSelectTool = () => usePlannerStore.getState().tool === 'select';

  return {
    onPointerDown: (e: ThreeEvent<PointerEvent>) => {
      // With a placement tool armed, let the click fall through to the floor.
      if (e.button !== 0 || !isSelectTool()) return;
      e.stopPropagation();
      const store = usePlannerStore.getState();
      const hold = (d: Drag) => {
        drag.current = d;
        (e.target as unknown as Capturable).setPointerCapture(e.pointerId);
        // Shift-drag would otherwise slide the camera along.
        if (controls) controls.enabled = false;
      };
      if (e.nativeEvent.shiftKey) {
        store.toggleSelected({ kind, id });
        hold({ mode: 'pick' });
        return;
      }
      // One of several selected keeps the selection; anything else is selected, its group with it.
      const among = selectedMembers(store);
      if (!(among.length > 1 && among.some((m) => m.kind === kind && m.id === id))) store.setSelection({ kind, id });
      if (store.readOnly) return; // viewers can inspect, not move
      const all = selectedMembers(usePlannerStore.getState()).length > 1;
      // Locked: selected, but a drag orbits the view as if on empty floor.
      if (!all && isLocked(store.project, { kind, id })) return;
      const hit = floorPoint(e.ray);
      if (!hit) return;
      store.beginGesture();
      hold(all ? { mode: 'all', last: hit } : { mode: 'one', dx: hit.x - position.x, dy: hit.y - position.y });
      gl.domElement.style.cursor = 'grabbing';
    },
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      const d = drag.current;
      if (!d || d.mode === 'pick') return;
      e.stopPropagation();
      const hit = floorPoint(e.ray);
      if (!hit) return;
      if (d.mode === 'all') {
        usePlannerStore.getState().translateSelected(hit.x - d.last.x, hit.y - d.last.y);
        d.last = hit;
      } else {
        onMove({ x: (hit.x - d.dx) as Mm, y: (hit.y - d.dy) as Mm }, e.nativeEvent.altKey);
      }
    },
    onPointerUp: (e: ThreeEvent<PointerEvent>) => {
      const d = drag.current;
      if (!d) return;
      e.stopPropagation();
      drag.current = null;
      (e.target as unknown as Capturable).releasePointerCapture(e.pointerId);
      if (controls) controls.enabled = true;
      if (d.mode === 'pick') return;
      gl.domElement.style.cursor = 'grab';
      usePlannerStore.getState().endGesture();
      usePlannerStore.getState().clearSnapGuides();
    },
    // Keep the floor's click handler from deselecting what we just selected.
    onClick: (e: ThreeEvent<MouseEvent>) => {
      if (isSelectTool()) e.stopPropagation();
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      if (!isSelectTool()) return;
      e.stopPropagation();
      if (!drag.current) gl.domElement.style.cursor = usePlannerStore.getState().readOnly ? 'pointer' : 'grab';
    },
    onPointerOut: () => {
      if (!drag.current) gl.domElement.style.cursor = '';
    },
  };
}
