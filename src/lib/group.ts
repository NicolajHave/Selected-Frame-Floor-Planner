import type { Point } from '@/model/geometry';
import type { Selection } from '@/model/objects';
import type { Project } from '@/model/project';
import type { Mm, Radians } from '@/model/units';
import { rectCorners } from '@/geometry/transform';
import { normalizeAngle } from '@/geometry/wallSnap';

/** Kinds that can be selected, moved and grouped together. */
export const GROUPABLE = ['pillar', 'inventory', 'note'] as const;
export type Groupable = (typeof GROUPABLE)[number];

export const isGroupable = (s: Selection): s is Selection & { kind: Groupable } =>
  (GROUPABLE as readonly string[]).includes(s.kind);

interface Placed {
  position: Point;
  rotation: number;
  /** Footprint corners (a note is just its anchor point). */
  outline: Point[];
}

export function placed(project: Project, s: Selection): Placed | null {
  if (s.kind === 'pillar' || s.kind === 'inventory') {
    const o =
      s.kind === 'pillar'
        ? project.pillars.find((x) => x.id === s.id)
        : project.inventory.find((x) => x.id === s.id);
    return o ? { position: o.position, rotation: o.rotation, outline: rectCorners(o.position, o.size, o.rotation) } : null;
  }
  if (s.kind === 'note') {
    const n = project.annotations?.find((x) => x.id === s.id);
    return n ? { position: n.position, rotation: 0, outline: [n.position] } : null;
  }
  return null;
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function boxOf(points: Point[]): Box {
  return {
    minX: Math.min(...points.map((p) => p.x)),
    minY: Math.min(...points.map((p) => p.y)),
    maxX: Math.max(...points.map((p) => p.x)),
    maxY: Math.max(...points.map((p) => p.y)),
  };
}

const pt = (x: number, y: number): Point => ({ x: x as Mm, y: y as Mm });

export type AlignMode = 'left' | 'right' | 'top' | 'bottom' | 'center-x' | 'center-y';

/** The group an object belongs to, if it has one. */
export function groupIdOf(project: Project, s: Selection): string | undefined {
  if (s.kind === 'inventory') return project.inventory.find((x) => x.id === s.id)?.groupId;
  if (s.kind === 'pillar') return project.pillars.find((x) => x.id === s.id)?.groupId;
  if (s.kind === 'note') return project.annotations?.find((x) => x.id === s.id)?.groupId;
  return undefined;
}

/** Everything that carries group `id`. */
export function groupMembers(project: Project, id: string): Selection[] {
  return [
    ...project.inventory.filter((x) => x.groupId === id).map((x) => ({ kind: 'inventory' as const, id: x.id })),
    ...project.pillars.filter((x) => x.groupId === id).map((x) => ({ kind: 'pillar' as const, id: x.id })),
    ...(project.annotations ?? []).filter((x) => x.groupId === id).map((x) => ({ kind: 'note' as const, id: x.id })),
  ];
}

/** `s` and everything grouped with it; just `s` when it is in no group (a group of one is none). */
export function groupOf(project: Project, s: Selection): Selection[] {
  const id = groupIdOf(project, s);
  if (!id) return [s];
  const all = groupMembers(project, id);
  return all.length > 1 ? all : [s];
}

const same = (a: Selection, b: Selection) => a.kind === b.kind && a.id === b.id;

/** The members, each with the rest of its group: a group is taken whole or not at all. */
export function withGroups(project: Project, members: Selection[]): Selection[] {
  const out: Selection[] = [];
  for (const m of members) {
    for (const g of groupOf(project, m)) if (!out.some((o) => same(o, g))) out.push(g);
  }
  return out;
}

/** The group's id when the members are one whole group and nothing else. */
export function wholeGroup(project: Project, members: Selection[]): string | null {
  const first = members[0];
  const id = first && groupIdOf(project, first);
  if (!id || members.length < 2) return null;
  const all = groupMembers(project, id);
  return all.length === members.length && members.every((m) => all.some((a) => same(a, m))) ? id : null;
}

/**
 * What lining up and spacing out treat as one piece: a group among other
 * things keeps its own arrangement. Members of one group alone (or of none)
 * are each their own piece, so a group can still be tidied inside.
 */
export function unitsOf(project: Project, members: Selection[]): Selection[][] {
  if (wholeGroup(project, members)) return members.map((m) => [m]);
  const units: Selection[][] = [];
  const byGroup = new Map<string, Selection[]>();
  for (const m of members) {
    const id = groupOf(project, m).length > 1 ? groupIdOf(project, m) : undefined;
    const unit = id ? byGroup.get(id) : undefined;
    if (unit) unit.push(m);
    else {
      const fresh = [m];
      units.push(fresh);
      if (id) byGroup.set(id, fresh);
    }
  }
  return units;
}

interface Unit {
  members: { m: Selection; p: Placed }[];
  box: Box;
}

function placedUnits(project: Project, members: Selection[]): Unit[] {
  return unitsOf(project, members)
    .map((unit) => unit.map((m) => ({ m, p: placed(project, m) })).filter((x) => x.p) as { m: Selection; p: Placed }[])
    .filter((unit) => unit.length > 0)
    .map((unit) => ({ members: unit, box: boxOf(unit.flatMap((x) => x.p.outline)) }));
}

/**
 * New centres that line the pieces up on one edge (or centre line) of the
 * selection's bounding box, each by its own footprint. A group among other
 * things moves as one piece.
 */
export function alignPositions(project: Project, members: Selection[], mode: AlignMode): Map<string, Point> {
  const units = placedUnits(project, members);
  const out = new Map<string, Point>();
  if (!units.length) return out;
  const all = boxOf(units.flatMap((u) => [pt(u.box.minX, u.box.minY), pt(u.box.maxX, u.box.maxY)]));
  for (const { members: unit, box: b } of units) {
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = all.minX - b.minX;
    if (mode === 'right') dx = all.maxX - b.maxX;
    if (mode === 'top') dy = all.minY - b.minY;
    if (mode === 'bottom') dy = all.maxY - b.maxY;
    if (mode === 'center-x') dx = (all.minX + all.maxX) / 2 - (b.minX + b.maxX) / 2;
    if (mode === 'center-y') dy = (all.minY + all.maxY) / 2 - (b.minY + b.maxY) / 2;
    for (const { m, p } of unit) out.set(m.id, pt(p.position.x + dx, p.position.y + dy));
  }
  return out;
}

/**
 * Equal gaps between pieces along x or y; the first and last stay where
 * they are. Needs three or more.
 */
export function distributePositions(project: Project, members: Selection[], axis: 'x' | 'y'): Map<string, Point> {
  const items = placedUnits(project, members);
  const out = new Map<string, Point>();
  if (items.length < 3) return out;
  const lo = (b: Box) => (axis === 'x' ? b.minX : b.minY);
  const hi = (b: Box) => (axis === 'x' ? b.maxX : b.maxY);
  items.sort((a, b) => lo(a.box) - lo(b.box));
  const span = hi(items.at(-1)!.box) - lo(items[0]!.box);
  const sizes = items.reduce((n, x) => n + hi(x.box) - lo(x.box), 0);
  const gap = (span - sizes) / (items.length - 1);
  let cursor = lo(items[0]!.box);
  for (const { members: unit, box: b } of items) {
    const shift = cursor - lo(b);
    for (const { m, p } of unit) {
      out.set(m.id, axis === 'x' ? pt(p.position.x + shift, p.position.y) : pt(p.position.x, p.position.y + shift));
    }
    cursor += hi(b) - lo(b) + gap;
  }
  return out;
}

/** Turns the members as one piece around the centre of their bounding box. */
export function rotatePositions(
  project: Project,
  members: Selection[],
  delta: number,
): Map<string, { position: Point; rotation: Radians }> {
  const items = members.map((m) => ({ m, p: placed(project, m) })).filter((x) => x.p) as { m: Selection; p: Placed }[];
  const all = boxOf(items.flatMap((x) => x.p.outline));
  const cx = (all.minX + all.maxX) / 2;
  const cy = (all.minY + all.maxY) / 2;
  const c = Math.cos(delta);
  const s = Math.sin(delta);
  const out = new Map<string, { position: Point; rotation: Radians }>();
  for (const { m, p } of items) {
    const dx = p.position.x - cx;
    const dy = p.position.y - cy;
    out.set(m.id, {
      position: pt(Math.round(cx + dx * c - dy * s), Math.round(cy + dx * s + dy * c)),
      rotation: normalizeAngle(p.rotation + delta),
    });
  }
  return out;
}

/** Members whose centre lies inside the box. */
export function membersInBox(project: Project, box: Box): Selection[] {
  const inside = (p: Point) => p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
  return [
    ...project.inventory.filter((x) => inside(x.position)).map((x) => ({ kind: 'inventory' as const, id: x.id })),
    ...project.pillars.filter((x) => inside(x.position)).map((x) => ({ kind: 'pillar' as const, id: x.id })),
    ...(project.annotations ?? []).filter((x) => inside(x.position)).map((x) => ({ kind: 'note' as const, id: x.id })),
  ];
}

/**
 * Maps group ids to fresh ones, the same old id to the same new one: copies
 * form groups of their own beside the originals, across fixtures, pillars
 * and notes alike.
 */
export function regrouper(newId: () => string): (groupId: string | undefined) => string | undefined {
  const ids = new Map<string, string>();
  return (groupId) => {
    if (!groupId) return undefined;
    let id = ids.get(groupId);
    if (!id) ids.set(groupId, (id = newId()));
    return id;
  };
}

/** Clears the group id of anything left alone in its group. */
export function tidyGroups(project: Project): void {
  const count = new Map<string, number>();
  const all = [...project.inventory, ...project.pillars, ...(project.annotations ?? [])];
  for (const o of all) if (o.groupId) count.set(o.groupId, (count.get(o.groupId) ?? 0) + 1);
  for (const o of all) if (o.groupId && (count.get(o.groupId) ?? 0) < 2) delete o.groupId;
}
