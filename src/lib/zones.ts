import type { FloorZone, RoomPolygon, ZoneSide } from '@/model/objects';
import type { Project } from '@/model/project';
import type { Point } from '@/model/geometry';
import type { Mm } from '@/model/units';
import { rectCorners } from '@/geometry/transform';
import { clipToConvex } from '@/geometry/clip';
import { roomOutline } from '@/geometry/curve';
import { polygonArea, polygonCentroid } from '@/geometry/polygon';
import { closestPointOnPolygon } from '@/geometry/insert';
import { pointInPolygon } from '@/geometry/footprint';
import { resolveFloor, type ResolvedFloor } from './finishes';

/**
 * Floor zones: parts of the shop's floor that are not like the rest. A zone
 * can lie some steps up or down, be laid in a floor of its own, or be a
 * walkway — or more than one of these at once.
 *
 * A zone is a rectangle on the plan. Its steps are inside it, along the
 * sides they are on: the rectangle is all of the floor that is not as the
 * rest, and what is left inside the steps is the level floor to stand
 * fixtures on.
 */

/** The height of one step when none is given, mm. */
export const STEP_RISE = 170;
/** How deep a step is, front to back, mm. */
export const STEP_TREAD = 300;
export const MAX_STEPS = 12;
/** No side of a zone is shorter than this, mm. */
export const MIN_ZONE = 300;

export const ZONE_SIDES: readonly ZoneSide[] = ['top', 'right', 'bottom', 'left'];

const pt = (x: number, y: number): Point => ({ x: x as Mm, y: y as Mm });

/** Steps up (+) or down (−), a whole number within what a zone may have. */
export const zoneSteps = (z: Pick<FloorZone, 'steps'>): number => {
  const n = Math.trunc(Number(z.steps) || 0);
  return Math.max(-MAX_STEPS, Math.min(MAX_STEPS, n));
};

export const zoneRise = (z: Pick<FloorZone, 'rise'>): number => (z.rise && z.rise >= 50 && z.rise <= 400 ? z.rise : STEP_RISE);

/** How far above (+) or below (−) the shop's floor it lies, mm. */
export const zoneLevel = (z: Pick<FloorZone, 'steps' | 'rise'>): number => zoneSteps(z) * zoneRise(z);

/** The zone's rectangle on the plan. */
export const zoneOutline = (z: FloorZone): Point[] => rectCorners(z.position, z.size, z.rotation);

/** The shop's floor: what a zone can lie on. */
export const floorOf = (room: RoomPolygon | null | undefined): Point[] | null =>
  room && room.closed && room.corners.length >= 3 ? roomOutline(room) : null;

/** A point on the plan, in the zone's own frame: x across its width, y down its depth, from its centre. */
export function toZone(z: FloorZone, p: Point): { x: number; y: number } {
  const c = Math.cos(-z.rotation);
  const s = Math.sin(-z.rotation);
  const dx = p.x - z.position.x;
  const dy = p.y - z.position.y;
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

/** A point in the zone's own frame, on the plan. */
export function fromZone(z: FloorZone, x: number, y: number): Point {
  const c = Math.cos(z.rotation);
  const s = Math.sin(z.rotation);
  return pt(z.position.x + x * c - y * s, z.position.y + x * s + y * c);
}

/** A rectangle in the zone's own frame, on the plan. Empty when it has no size. */
function inZone(z: FloorZone, x0: number, y0: number, x1: number, y1: number): Point[] {
  if (x1 - x0 < 1 || y1 - y0 < 1) return [];
  return [fromZone(z, x0, y0), fromZone(z, x1, y0), fromZone(z, x1, y1), fromZone(z, x0, y1)];
}

/** The middle of a side of the zone, on the plan. */
export function sideMiddle(z: FloorZone, side: ZoneSide): Point {
  const hw = z.size.width / 2;
  const hd = z.size.depth / 2;
  return side === 'top' ? fromZone(z, 0, -hd) : side === 'bottom' ? fromZone(z, 0, hd) : side === 'left' ? fromZone(z, -hw, 0) : fromZone(z, hw, 0);
}

/** Whether a side of the zone lies at one of the shop's walls (or outside the shop): there are no steps there. */
function atWall(z: FloorZone, side: ZoneSide, room: RoomPolygon | null | undefined): boolean {
  const floor = floorOf(room);
  if (!floor || !room) return false;
  const m = sideMiddle(z, side);
  if (!pointInPolygon(m, floor)) return true;
  const near = closestPointOnPolygon(floor, m, true);
  return !!near && near.distance <= room.wallThickness / 2 + 150;
}

/**
 * The sides the zone's steps are on: the ones chosen for it, or — left to
 * itself — every side that is not at a wall. A zone level with the floor
 * has none.
 */
export function zoneStairs(z: FloorZone, room: RoomPolygon | null | undefined): ZoneSide[] {
  if (!zoneSteps(z)) return [];
  if (Array.isArray(z.stairs)) return ZONE_SIDES.filter((s) => z.stairs!.includes(s));
  return ZONE_SIDES.filter((s) => !atWall(z, s, room));
}

/**
 * How deep each step is in this zone: the usual tread, less where the zone
 * is too small for all its steps (some level floor is always left).
 */
export function zoneTread(z: FloorZone, stairs: readonly ZoneSide[]): number {
  const between = Math.abs(zoneSteps(z)) - 1;
  if (between < 1) return 0;
  const across = (stairs.includes('left') ? 1 : 0) + (stairs.includes('right') ? 1 : 0);
  const down = (stairs.includes('top') ? 1 : 0) + (stairs.includes('bottom') ? 1 : 0);
  const room = (size: number, sides: number) => (sides ? (size - MIN_ZONE) / (sides * between) : Infinity);
  return Math.max(0, Math.min(STEP_TREAD, room(z.size.width, across), room(z.size.depth, down)));
}

/** A rectangle in the zone's own frame. */
export interface ZoneBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The zone's rectangle with `by` mm taken off each side its steps are on, in its own frame. */
function insetBox(z: FloorZone, stairs: readonly ZoneSide[], by: number): ZoneBox {
  const hw = z.size.width / 2;
  const hd = z.size.depth / 2;
  const on = (s: ZoneSide) => (stairs.includes(s) ? by : 0);
  return { x0: -hw + on('left'), y0: -hd + on('top'), x1: hw - on('right'), y1: hd - on('bottom') };
}

function inset(z: FloorZone, stairs: readonly ZoneSide[], by: number): Point[] {
  const b = insetBox(z, stairs, by);
  return inZone(z, b.x0, b.y0, b.x1, b.y1);
}

/** The level part of a zone, inside its steps — the floor that is all the way up (or down) — in the zone's own frame. */
export function zoneTopBox(z: FloorZone, room: RoomPolygon | null | undefined): ZoneBox {
  const stairs = zoneStairs(z, room);
  return insetBox(z, stairs, Math.max(0, Math.abs(zoneSteps(z)) - 1) * zoneTread(z, stairs));
}

/** The level part of a zone, on the plan. */
export function zoneTop(z: FloorZone, room: RoomPolygon | null | undefined): Point[] {
  const b = zoneTopBox(z, room);
  return inZone(z, b.x0, b.y0, b.x1, b.y1);
}

/** A block the zone is built of: what it covers on the plan, and from what height to what, mm. */
export interface ZoneTier {
  outline: Point[];
  from: number;
  to: number;
}

/**
 * The blocks a zone that is not level with the floor is built of.
 *
 * Raised: one slab per step, each a tread smaller than the one under it on
 * the sides the steps are on. Lowered: its floor is the whole rectangle,
 * `zoneLevel` down; the blocks are the steps that stand on that floor along
 * the sides they are on, the highest nearest the edge.
 */
export function zoneTiers(z: FloorZone, room: RoomPolygon | null | undefined): ZoneTier[] {
  const n = zoneSteps(z);
  if (!n) return [];
  const rise = zoneRise(z);
  const stairs = zoneStairs(z, room);
  const tread = zoneTread(z, stairs);
  const out: ZoneTier[] = [];
  if (n > 0) {
    for (let k = 1; k <= n; k++) {
      const outline = inset(z, stairs, (k - 1) * tread);
      if (outline.length) out.push({ outline, from: (k - 1) * rise, to: k * rise });
    }
    return out;
  }
  const hw = z.size.width / 2;
  const hd = z.size.depth / 2;
  for (const s of stairs) {
    for (let j = 1; j < -n; j++) {
      const a = (j - 1) * tread;
      const b = j * tread;
      const outline =
        s === 'left'
          ? inZone(z, -hw + a, -hd, -hw + b, hd)
          : s === 'right'
            ? inZone(z, hw - b, -hd, hw - a, hd)
            : s === 'top'
              ? inZone(z, -hw, -hd + a, hw, -hd + b)
              : inZone(z, -hw, hd - b, hw, hd - a);
      if (outline.length) out.push({ outline, from: n * rise, to: -j * rise });
    }
  }
  return out;
}

/** The front edges of the steps, as lines on the plan: one per step between the zone's edge and its level floor. */
export function zoneStepLines(z: FloorZone, room: RoomPolygon | null | undefined): [Point, Point][] {
  const stairs = zoneStairs(z, room);
  const tread = zoneTread(z, stairs);
  const lines: [Point, Point][] = [];
  if (tread <= 0) return lines;
  for (let k = 1; k < Math.abs(zoneSteps(z)); k++) {
    const r = inset(z, stairs, k * tread);
    if (r.length !== 4) continue;
    const [tl, tr, br, bl] = r as [Point, Point, Point, Point];
    if (stairs.includes('top')) lines.push([tl, tr]);
    if (stairs.includes('right')) lines.push([tr, br]);
    if (stairs.includes('bottom')) lines.push([br, bl]);
    if (stairs.includes('left')) lines.push([bl, tl]);
  }
  return lines;
}

/** What a zone is resized by on the plan: one of its sides, or a corner (two sides at once). */
export type ZoneHandle = ZoneSide | 'top-left' | 'top-right' | 'bottom-right' | 'bottom-left';

export const ZONE_HANDLES: readonly ZoneHandle[] = ['top-left', 'top', 'top-right', 'right', 'bottom-right', 'bottom', 'bottom-left', 'left'];

/** Where a handle sits, in the zone's own frame. */
export function handleAt(z: FloorZone, handle: ZoneHandle): { x: number; y: number } {
  const hw = z.size.width / 2;
  const hd = z.size.depth / 2;
  return {
    x: handle.includes('left') ? -hw : handle.includes('right') ? hw : 0,
    y: handle.includes('top') ? -hd : handle.includes('bottom') ? hd : 0,
  };
}

/**
 * The zone with a handle dragged to `p`: the sides the handle is on follow
 * the pointer, the others stay where they are. No side gets shorter than
 * MIN_ZONE.
 */
export function resizedZone(z: FloorZone, handle: ZoneHandle, p: Point): Pick<FloorZone, 'position' | 'size'> {
  const l = toZone(z, p);
  let x0 = -z.size.width / 2;
  let x1 = z.size.width / 2;
  let y0 = -z.size.depth / 2;
  let y1 = z.size.depth / 2;
  if (handle.includes('left')) x0 = Math.min(l.x, x1 - MIN_ZONE);
  if (handle.includes('right')) x1 = Math.max(l.x, x0 + MIN_ZONE);
  if (handle.includes('top')) y0 = Math.min(l.y, y1 - MIN_ZONE);
  if (handle.includes('bottom')) y1 = Math.max(l.y, y0 + MIN_ZONE);
  return {
    position: fromZone(z, (x0 + x1) / 2, (y0 + y1) / 2),
    size: { width: (x1 - x0) as Mm, depth: (y1 - y0) as Mm },
  };
}

/**
 * Where nothing should stand because of a zone, as rectangles on the plan:
 * all of a walkway; and for a zone that is not level with the floor, its
 * steps and a narrow strip along each of its edges — anything across an
 * edge would stand on two levels. A side that lies at a wall has no strip:
 * what stands against that wall stands on the zone.
 */
export function zoneKeepOut(z: FloorZone, room: RoomPolygon | null | undefined): Point[][] {
  const out: Point[][] = [];
  if (z.walkway) out.push(zoneOutline(z));
  const n = Math.abs(zoneSteps(z));
  if (!n) return out;
  const stairs = zoneStairs(z, room);
  const run = (n - 1) * zoneTread(z, stairs);
  const hw = z.size.width / 2;
  const hd = z.size.depth / 2;
  const edge = 20;
  for (const side of ZONE_SIDES) {
    if (atWall(z, side, room)) continue;
    const deep = stairs.includes(side) ? run + edge : edge;
    const strip =
      side === 'left'
        ? inZone(z, -hw - edge, -hd, -hw + deep, hd)
        : side === 'right'
          ? inZone(z, hw - deep, -hd, hw + edge, hd)
          : side === 'top'
            ? inZone(z, -hw, -hd - edge, hw, -hd + deep)
            : inZone(z, -hw, hd - deep, hw, hd + edge);
    if (strip.length) out.push(strip);
  }
  return out;
}

/** Whether a point on the plan is in the zone's rectangle (to within `slack` mm). */
export function inZoneRect(z: FloorZone, p: Point, slack = 0): boolean {
  const l = toZone(z, p);
  return Math.abs(l.x) <= z.size.width / 2 + slack && Math.abs(l.y) <= z.size.depth / 2 + slack;
}

/**
 * How high the floor is at a point on the plan, mm from the shop's floor:
 * 0 outside every raised or lowered zone, the zone's level on its level
 * part, and the height of the step on its steps. Of zones lying over each
 * other, the one put there last counts.
 */
export function floorHeightAt(zones: readonly FloorZone[] | undefined, room: RoomPolygon | null | undefined, p: Point): number {
  if (!zones?.length) return 0;
  for (let i = zones.length - 1; i >= 0; i--) {
    const z = zones[i]!;
    const n = zoneSteps(z);
    if (!n || !inZoneRect(z, p)) continue;
    const tiers = zoneTiers(z, room).filter((t) => pointInPolygon(p, t.outline));
    if (n > 0) return tiers.length ? Math.max(...tiers.map((t) => t.to)) : 0;
    return tiers.length ? Math.max(...tiers.map((t) => t.to)) : zoneLevel(z);
  }
  return 0;
}

/** The part of a zone that is in the shop. All of it when there is no room to be in. */
export function zoneInRoom(outline: Point[], room: RoomPolygon | null | undefined): Point[] {
  const floor = floorOf(room);
  if (!floor || outline.length < 3) return outline;
  return clipToConvex(floor, outline);
}

/** The zone's floor area in the shop, mm². */
export const zoneArea = (z: FloorZone, room: RoomPolygon | null | undefined): number => polygonArea(zoneInRoom(zoneOutline(z), room));

/** The floor a zone is laid in: its own, or the shop's. `own`: whether it is its own. */
export function zoneFloor(z: FloorZone, room: RoomPolygon | null | undefined): ResolvedFloor & { own: boolean } {
  return { ...resolveFloor(z.floor ?? room?.finish?.floor), own: !!z.floor };
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "2 steps up", "1 step down", or nothing for a zone level with the floor. */
export function stepsInWords(z: Pick<FloorZone, 'steps'>): string {
  const n = zoneSteps(z);
  return n ? `${plural(Math.abs(n), 'step')} ${n > 0 ? 'up' : 'down'}` : '';
}

/** "+340 mm" / "−170 mm": how far the zone lies from the shop's floor. */
export function levelInWords(z: Pick<FloorZone, 'steps' | 'rise'>): string {
  const level = zoneLevel(z);
  return level ? `${level > 0 ? '+' : '−'}${Math.abs(level)} mm` : '';
}

/** What a zone is, when it has no name of its own. */
export function zoneKind(z: FloorZone): string {
  if (z.walkway) return 'Walkway';
  const n = zoneSteps(z);
  if (n) return n > 0 ? 'Raised floor' : 'Lowered floor';
  return 'Floor zone';
}

export const zoneName = (z: FloorZone): string => z.name?.trim() || zoneKind(z);

/** The zone in a sentence: its own name in quotes, or "the raised floor". */
export const zoneInWords = (z: FloorZone): string => (z.name?.trim() ? `"${z.name.trim()}"` : `the ${zoneKind(z).toLowerCase()}`);

/**
 * What is written on a zone on the plan: its name, and under it what sets
 * it apart — its steps and level, its own floor.
 */
export function zoneCaption(z: FloorZone): { title: string; lines: string[] } {
  const lines: string[] = [];
  if (zoneSteps(z)) lines.push(`${stepsInWords(z)} · ${levelInWords(z)}`);
  if (z.floor) lines.push(resolveFloor(z.floor).label);
  return { title: zoneName(z), lines };
}

/** A zone's caption on one line: "Raised floor · 2 steps up · +340 mm". */
export const zoneTagText = (z: FloorZone): string => {
  const c = zoneCaption(z);
  return [c.title, ...c.lines].join(' · ');
};

/**
 * Where a zone's tag sits on the plan. A zone level with the floor has it in
 * its middle. One that is raised or lowered has it at the edge its steps are
 * on (little stands there), just outside the zone: `out` is the way out of
 * the zone across that edge, for the tag to be moved along by its own height.
 */
export function zoneTagAnchor(z: FloorZone, room: RoomPolygon | null | undefined): { at: Point; out: { x: number; y: number } | null } {
  const floor = floorOf(room);
  const visible = zoneInRoom(zoneOutline(z), room);
  const middle = polygonCentroid(visible.length ? visible : zoneOutline(z)) ?? z.position;
  if (!zoneSteps(z)) return { at: middle, out: null };
  const edge = sideMiddle(z, zoneStairs(z, room)[0] ?? 'bottom');
  if (floor && !pointInPolygon(edge, floor)) return { at: middle, out: null };
  const d = Math.hypot(edge.x - z.position.x, edge.y - z.position.y) || 1;
  return { at: edge, out: { x: (edge.x - z.position.x) / d, y: (edge.y - z.position.y) / d } };
}

/** A zone a plan may hold, from something that came from outside; null when it is not one. */
export function cleanZone(raw: unknown): FloorZone | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<FloorZone>;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (typeof r.id !== 'string' || !r.position || !num(r.position.x) || !num(r.position.y)) return null;
  if (!r.size || !num(r.size.width) || !num(r.size.depth) || r.size.width <= 0 || r.size.depth <= 0) return null;
  const z: FloorZone = {
    id: r.id,
    position: pt(r.position.x, r.position.y),
    size: { width: r.size.width, depth: r.size.depth },
    rotation: (num(r.rotation) ? r.rotation : 0) as FloorZone['rotation'],
  };
  if (typeof r.name === 'string' && r.name.trim()) z.name = r.name.slice(0, 80);
  if (zoneSteps(r)) z.steps = zoneSteps(r);
  if (num(r.rise) && zoneRise(r) === r.rise) z.rise = r.rise;
  if (Array.isArray(r.stairs)) z.stairs = ZONE_SIDES.filter((s) => r.stairs!.includes(s));
  if (r.floor && typeof r.floor === 'object' && typeof r.floor.kind === 'string') {
    z.floor = { kind: r.floor.kind, ...(typeof r.floor.tone === 'string' ? { tone: r.floor.tone } : {}), ...(r.floor.turned === true ? { turned: true } : {}) };
  }
  if (r.walkway === true) z.walkway = true;
  return z;
}

/** The zones of a plan, in the order they lie (none when the plan has none). */
export const zonesOf = (project: Pick<Project, 'zones'>): FloorZone[] => project.zones ?? [];
