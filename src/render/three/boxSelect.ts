import type { Selection } from '@/model/objects';
import type { Project } from '@/model/project';
import { findAsset } from '@/lib/assetCatalog';

/** A rectangle on screen, px. */
export interface ScreenBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const screenBox = (a: { x: number; y: number }, b: { x: number; y: number }): ScreenBox => ({
  minX: Math.min(a.x, b.x),
  minY: Math.min(a.y, b.y),
  maxX: Math.max(a.x, b.x),
  maxY: Math.max(a.y, b.y),
});

/**
 * Fixtures and pillars whose middle shows inside the box drawn on the 3D
 * view. `toScreen` says where a point of the shop (plan x, y and height, mm)
 * is on screen, or null when it is behind the camera.
 */
export function membersInScreenBox(
  project: Pick<Project, 'inventory' | 'pillars'>,
  toScreen: (x: number, y: number, height: number) => { x: number; y: number } | null,
  box: ScreenBox,
): Selection[] {
  const inside = (x: number, y: number, height: number) => {
    const p = toScreen(x, y, height);
    return !!p && p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
  };
  return [
    ...project.inventory
      .filter((it) => inside(it.position.x, it.position.y, (findAsset(it.assetRef)?.mountHeight ?? 0) + it.size.height / 2))
      .map((it) => ({ kind: 'inventory' as const, id: it.id })),
    ...project.pillars
      .filter((p) => inside(p.position.x, p.position.y, p.size.height / 2))
      .map((p) => ({ kind: 'pillar' as const, id: p.id })),
  ];
}
