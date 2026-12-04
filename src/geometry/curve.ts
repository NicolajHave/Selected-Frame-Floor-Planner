import type { RoomPolygon, WallStyle } from '@/model/objects';
import type { Corner, Point } from '@/model/geometry';
import type { Mm } from '@/model/units';
import { polygonArea, signedArea } from './polygon';

/**
 * Curved walls. A wall may be an arc of a circle through its two corners
 * instead of the straight line between them (`WallStyle.curve`: how far its
 * middle bows out of the room, mm; negative into it).
 *
 * Everything that works a room out — where its inside face is, what stands
 * in a wall, the floor in 3D — does so on the room with its curves drawn as
 * short straight walls (`flatRoom`). Those walls start at corners of their
 * own, between the real ones, so a straight wall is in the flattened room
 * exactly as it is in the real one: same start corner, same length, and
 * with it every door, window and wall point on it.
 */

/** A wall shorter than this between its corners (mm) is not curved. */
const MIN_CHORD = 200;
/** A bow of less than this (mm) is a straight wall. */
const MIN_CURVE = 5;

const pt = (x: number, y: number): Point => ({ x: x as Mm, y: y as Mm });

/** Whether wall `index` (from corner `index` to the next) exists. */
function hasWall(room: RoomPolygon, index: number): boolean {
  const n = room.corners.length;
  return index >= 0 && index <= (room.closed ? n - 1 : n - 2);
}

/**
 * How far wall `index` bows from the straight line between its corners, mm:
 * + out of the room, − into it, 0 for a straight wall. Never more than a
 * half circle.
 */
export function wallCurve(room: RoomPolygon, index: number): number {
  const id = room.corners[index]?.id;
  const asked = Number(id ? room.walls?.[id]?.curve : 0) || 0;
  if (!asked || !hasWall(room, index)) return 0;
  const a = room.corners[index]!.point;
  const b = room.corners[(index + 1) % room.corners.length]!.point;
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  if (chord < MIN_CHORD) return 0;
  const s = Math.max(-chord / 2, Math.min(chord / 2, asked));
  return Math.abs(s) < MIN_CURVE ? 0 : s;
}

export const isCurved = (room: RoomPolygon, index: number): boolean => wallCurve(room, index) !== 0;
export const hasCurves = (room: RoomPolygon): boolean => room.corners.some((_, i) => isCurved(room, i));

/** An arc from `a` to `b`. */
export interface Arc {
  a: Point;
  b: Point;
  centre: Point;
  radius: number;
  /** The angle of `a` from the centre, and how far round the arc goes from there to `b` (signed), radians. */
  from: number;
  sweep: number;
  /** Its length along the curve, mm. */
  length: number;
  /** Its highest point over the line from `a` to `b`: the middle of the wall. */
  apex: Point;
}

/** The arc from `a` to `b` whose middle lies `bow` mm from the line between them, on the side (ox, oy) points to (a unit vector across that line). */
export function arcThrough(a: Point, b: Point, bow: number, ox: number, oy: number): Arc {
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  const s = Math.abs(bow);
  const dir = bow >= 0 ? 1 : -1;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const radius = (chord * chord) / (8 * s) + s / 2;
  const apex = pt(mx + ox * dir * s, my + oy * dir * s);
  const centre = pt(mx + ox * dir * (s - radius), my + oy * dir * (s - radius));
  const from = Math.atan2(a.y - centre.y, a.x - centre.x);
  const angle = 4 * Math.atan((2 * s) / chord);
  // Round by way of the apex: the side of a→b the apex is on says which way.
  const turn = (apex.x - a.x) * (b.y - a.y) - (apex.y - a.y) * (b.x - a.x) > 0 ? 1 : -1;
  return { a, b, centre, radius, from, sweep: turn * angle, length: radius * angle, apex };
}

/** The point a fraction `t` (0…1) of the way along an arc, and the way the arc runs there (a unit vector). */
export function arcAt(arc: Arc, t: number): { point: Point; ux: number; uy: number } {
  const angle = arc.from + arc.sweep * t;
  const dir = arc.sweep >= 0 ? 1 : -1;
  return {
    point: pt(arc.centre.x + Math.cos(angle) * arc.radius, arc.centre.y + Math.sin(angle) * arc.radius),
    ux: -Math.sin(angle) * dir,
    uy: Math.cos(angle) * dir,
  };
}

/** The way out of the room across wall `index`'s straight line (a unit vector), and the wall's ends. */
function outOf(room: RoomPolygon, index: number): { a: Point; b: Point; ox: number; oy: number } | null {
  if (!hasWall(room, index)) return null;
  const a = room.corners[index]!.point;
  const b = room.corners[(index + 1) % room.corners.length]!.point;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 1e-6) return null;
  // As wallFrame: the room is on the (-dy, dx) side for a positive signed area.
  const sign = signedArea(room.corners.map((c) => c.point)) >= 0 ? 1 : -1;
  return { a, b, ox: ((b.y - a.y) / len) * sign, oy: (-(b.x - a.x) / len) * sign };
}

/** The arc wall `index` follows, or null for a straight wall. */
export function wallArc(room: RoomPolygon, index: number): Arc | null {
  const bow = wallCurve(room, index);
  const w = bow ? outOf(room, index) : null;
  return w ? arcThrough(w.a, w.b, bow, w.ox, w.oy) : null;
}

/** How many straight pieces an arc is drawn with: one every 7.5° or so, and none longer than a metre. */
function pieces(arc: Arc): number {
  return Math.min(64, Math.max(4, Math.ceil(Math.abs(arc.sweep) / (Math.PI / 24)), Math.ceil(arc.length / 1000)));
}

/** The points of wall `index` between its two corners: none for a straight wall. */
export function wallBetween(room: RoomPolygon, index: number): Point[] {
  const arc = wallArc(room, index);
  if (!arc) return [];
  const k = pieces(arc);
  return Array.from({ length: k - 1 }, (_, i) => arcAt(arc, (i + 1) / k).point);
}

/** The length of wall `index` along the wall itself, mm. */
export function wallRun(room: RoomPolygon, index: number): number {
  const arc = wallArc(room, index);
  if (arc) return arc.length;
  const w = outOf(room, index);
  return w ? Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) : 0;
}

/** The middle of wall `index`: of the arc for a curved wall. */
export function wallMiddle(room: RoomPolygon, index: number): Point | null {
  const arc = wallArc(room, index);
  if (arc) return arc.apex;
  const w = outOf(room, index);
  return w ? pt((w.a.x + w.b.x) / 2, (w.a.y + w.b.y) / 2) : null;
}

/** Wall `index` as an SVG path, from its start corner to its end. */
export function wallPath(room: RoomPolygon, index: number): string {
  const w = outOf(room, index);
  if (!w) return '';
  const arc = wallArc(room, index);
  if (!arc) return `M${w.a.x},${w.a.y} L${w.b.x},${w.b.y}`;
  // Never more than a half circle: the small arc; which way round is the arc's own turn.
  return `M${w.a.x},${w.a.y} A${arc.radius},${arc.radius} 0 0 ${arc.sweep > 0 ? 1 : 0} ${w.b.x},${w.b.y}`;
}

/** The bow a wall has when its middle is dragged to `p`: how far `p` lies out of the room from the wall's straight line. */
export function curveFor(room: RoomPolygon, index: number, p: Point): number {
  const w = outOf(room, index);
  if (!w) return 0;
  const chord = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  const out = (p.x - (w.a.x + w.b.x) / 2) * w.ox + (p.y - (w.a.y + w.b.y) / 2) * w.oy;
  return Math.max(-chord / 2, Math.min(chord / 2, out));
}

/** A room with its curves drawn as straight walls, and how its walls map back. */
interface Flat {
  room: RoomPolygon;
  /** For every wall of the flattened room: the wall of the real room it is a piece of. */
  parent: number[];
  /** For every corner of the real room: where it is in the flattened room. */
  start: number[];
}

const flats = new WeakMap<RoomPolygon, Flat>();

function flatten(room: RoomPolygon): Flat {
  const kept = flats.get(room);
  if (kept) return kept;
  let flat: Flat;
  if (!hasCurves(room)) {
    const same = room.corners.map((_, i) => i);
    flat = { room, parent: same, start: same };
  } else {
    const corners: Corner[] = [];
    const parent: number[] = [];
    const start: number[] = [];
    const walls: Record<string, WallStyle> = {};
    room.corners.forEach((c, i) => {
      start.push(corners.length);
      corners.push(c);
      parent.push(i);
      const { curve: _curve, ...style } = room.walls?.[c.id] ?? {};
      const styled = Object.keys(style).length > 0;
      if (styled) walls[c.id] = style;
      wallBetween(room, i).forEach((point, k) => {
        const id = `${c.id}~${k + 1}`;
        corners.push({ id, point });
        parent.push(i);
        // Each piece is as the wall it is a piece of: as high, the same colour, open if it is.
        if (styled) walls[id] = style;
      });
    });
    const out: RoomPolygon = { ...room, corners, walls };
    flat = { room: out, parent, start };
    // Flattening it again changes nothing.
    flats.set(out, { room: out, parent: out.corners.map((_, i) => i), start: out.corners.map((_, i) => i) });
  }
  flats.set(room, flat);
  return flat;
}

/**
 * The room with every curved wall drawn as short straight walls. A room
 * without curves is itself. Its straight walls are the real ones (same
 * start corner, same length), so openings and wall points are on them as
 * before; a wall's index is not the same, though (see `wallOf`, `flatIndex`).
 */
export const flatRoom = (room: RoomPolygon): RoomPolygon => flatten(room).room;

/** The room's outline with its curves, as points in order. */
export const roomOutline = (room: RoomPolygon): Point[] => flatRoom(room).corners.map((c) => c.point);

/** The wall of the real room that wall `flatWall` of its flattened room is (a piece of). */
export const wallOf = (room: RoomPolygon, flatWall: number): number => flatten(room).parent[flatWall] ?? flatWall;

/** Where the real room's corner `index` — the start of its wall `index` — is in the flattened room. */
export const flatIndex = (room: RoomPolygon, index: number): number => flatten(room).start[index] ?? index;

/** The length of every wall along the wall itself, mm, in corner order. */
export function wallRuns(room: RoomPolygon): number[] {
  const walls = room.closed ? room.corners.length : room.corners.length - 1;
  return Array.from({ length: Math.max(0, walls) }, (_, i) => wallRun(room, i));
}

/** The room's floor area with its curves, mm² (0 for a room that is not closed). */
export const roomArea = (room: RoomPolygon): number => (room.closed ? polygonArea(roomOutline(room)) : 0);

/** A corner rounded off: where its curve leaves each wall, and the curve itself. */
export interface Fillet {
  /** Where the curve starts, on the wall that arrives at the corner; and ends, on the wall that leaves it. */
  a: Point;
  b: Point;
  /** How far along each wall, from the corner, the curve takes up, mm. */
  tangent: number;
  /** How far the curve's middle lies from the straight line between `a` and `b`, towards the corner, mm. */
  bow: number;
  /** The largest radius that fits: the curve then takes up all of the shorter wall. */
  largest: number;
}

/**
 * Rounding the corner at `corner` (between the walls to `prev` and to
 * `next`) with a curve of `radius`: an arc that runs smoothly into both
 * walls. Null where there is no corner to round (the walls run straight on,
 * or fold back on each other).
 */
export function fillet(prev: Point, corner: Point, next: Point, radius: number): Fillet | null {
  const l1 = Math.hypot(prev.x - corner.x, prev.y - corner.y);
  const l2 = Math.hypot(next.x - corner.x, next.y - corner.y);
  if (l1 < 1 || l2 < 1 || !(radius > 0)) return null;
  const u1 = { x: (prev.x - corner.x) / l1, y: (prev.y - corner.y) / l1 };
  const u2 = { x: (next.x - corner.x) / l2, y: (next.y - corner.y) / l2 };
  // The angle between the two walls at the corner.
  const angle = Math.acos(Math.max(-1, Math.min(1, u1.x * u2.x + u1.y * u2.y)));
  if (angle < 0.02 || angle > Math.PI - 0.02) return null;
  const tangent = radius / Math.tan(angle / 2);
  return {
    a: pt(corner.x + u1.x * tangent, corner.y + u1.y * tangent),
    b: pt(corner.x + u2.x * tangent, corner.y + u2.y * tangent),
    tangent,
    bow: radius * (1 - Math.sin(angle / 2)),
    largest: Math.min(l1, l2) * Math.tan(angle / 2),
  };
}

/** The bow of a wall `chord` mm long between its corners when it is an arc of `radius`: a half circle at most. */
export function bowForRadius(chord: number, radius: number): number {
  const r = Math.max(chord / 2, radius);
  return r - Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2));
}
