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

/** How deep an offset wall may be, mm; and the least that counts as one. */
export const MAX_LINING = 2000;
const MIN_LINING = 20;
/** Up to this angle inside the room at a corner (radians: 120°) an offset wall runs on to the wall beside it; over it, it ends square. */
const SQUARE_OVER = (120 * Math.PI) / 180;

/**
 * How far in front of wall `index` its offset wall stands, mm: a second
 * wall built in front of the real one (cladding, a false wall to set
 * niches into). 0 for a wall without one — and for a curved wall, an open
 * side, or a room that is not closed, which have none.
 */
export function wallLining(room: RoomPolygon, index: number): number {
  const id = room.corners[index]?.id;
  const style = id ? room.walls?.[id] : undefined;
  const asked = Number(style?.lining) || 0;
  if (asked < MIN_LINING || !room.closed || room.corners.length < 3 || !hasWall(room, index)) return 0;
  if (style?.transparent || wallCurve(room, index)) return 0;
  return Math.min(MAX_LINING, asked);
}

export const hasLinings = (room: RoomPolygon): boolean => room.corners.some((_, i) => wallLining(room, i) > 0);

/** What a wall of the flattened room is. */
export type PieceKind =
  /** A wall of the room as it is drawn, or one of the short pieces of a curved one. */
  | 'wall'
  /** The face of an offset wall. */
  | 'lining'
  /** The back of a niche: the real wall, in the recess. */
  | 'niche'
  /** A short side: the square end of an offset wall, or the side of a niche. */
  | 'return';

/** A stretch of a wall that doors, windows and wall points can be on, in the flattened room. */
interface Face {
  /** The corner of the flattened room it starts at. */
  id: string;
  /** From where to where along the real wall, mm from its start corner. */
  from: number;
  to: number;
}

/** A room flattened, and how its walls map back to the room as it is drawn. */
interface Flat {
  room: RoomPolygon;
  /** For every wall of the flattened room: the wall of the real room it is a piece of, and what it is. */
  parent: number[];
  kind: PieceKind[];
  /** For every wall of the real room: where its own stretch starts in the flattened room, and the corner it ends at. */
  start: number[];
  end: number[];
}

/** Two offset walls meet in a corner of their own when that is no further from the walls' corner than this many times the deeper one. */
const MEET_WITHIN = 3;

const shells = new WeakMap<RoomPolygon, Flat>();
const flats = new WeakMap<RoomPolygon, Flat>();

function same(room: RoomPolygon): Flat {
  const n = room.corners.length;
  const index = room.corners.map((_, i) => i);
  return { room, parent: index, kind: index.map(() => 'wall' as const), start: index, end: index.map((i) => (i + 1) % Math.max(1, n)) };
}

/** A wall's look, for the pieces it is drawn as: as high, the same colour, open if it is. Not its shape. */
function lookOf(room: RoomPolygon, id: string): WallStyle | null {
  const { curve: _curve, lining: _lining, ...look } = room.walls?.[id] ?? {};
  return Object.keys(look).length > 0 ? look : null;
}

function flatten(room: RoomPolygon, lined: boolean): Flat {
  const cache = lined ? flats : shells;
  const kept = cache.get(room);
  if (kept) return kept;
  const n = room.corners.length;
  const depth = room.corners.map((_, i) => (lined ? wallLining(room, i) : 0));
  const anyLining = depth.some((d) => d > 0);
  let flat: Flat;
  if (!anyLining && lined) {
    // No offset walls: the room to stand in is the room as it is built.
    flat = flatten(room, false);
  } else if (!anyLining && !hasCurves(room)) {
    flat = same(room);
  } else {
    const pts = room.corners.map((c) => c.point);
    const sign = signedArea(pts) >= 0 ? 1 : -1;
    const half = room.wallThickness / 2;
    // Each wall: where it starts, the way it runs, the way into the room across it, how long it is.
    const frames = room.corners.map((_, i) => {
      const a = pts[i]!;
      const b = pts[(i + 1) % n]!;
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const ux = (b.x - a.x) / length;
      const uy = (b.y - a.y) / length;
      return { a, length, ux, uy, nx: -uy * sign, ny: ux * sign };
    });
    const at = (i: number, along: number, into: number) => {
      const f = frames[i]!;
      return pt(f.a.x + f.ux * along + f.nx * into, f.a.y + f.uy * along + f.ny * into);
    };
    // The way a wall runs where it reaches its second corner, and where it leaves its first: along itself —
    // a curved one along its last and its first piece, which is what an offset wall beside it is cut to.
    const between = room.corners.map((_, i) => wallBetween(room, i));
    const turned = (i: number, from: Point, to: Point) => {
      const l = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      const ux = (to.x - from.x) / l;
      const uy = (to.y - from.y) / l;
      return { ...frames[i]!, ux, uy, nx: -uy * sign, ny: ux * sign };
    };
    const arriving = (i: number) => (between[i]!.length ? turned(i, between[i]![between[i]!.length - 1]!, pts[(i + 1) % n]!) : frames[i]!);
    const leaving = (i: number) => (between[i]!.length ? turned(i, pts[i]!, between[i]![0]!) : frames[i]!);

    // At every corner: the points the outline goes through there, and where the stretch of the wall that leaves it begins.
    interface Mark {
      id: string;
      point: Point;
      /** What starts here: a piece of which wall, of what kind. */
      parent: number;
      kind: PieceKind;
    }
    const groups: { marks: Mark[]; begins: number; prevEnds: number }[] = room.corners.map((c, j) => {
      const prev = (j - 1 + n) % n;
      const dp = depth[prev]!;
      const dn = depth[j]!;
      const own: PieceKind = dn > 0 ? 'lining' : 'wall';
      if (dp === 0 && dn === 0) return { marks: [{ id: c.id, point: c.point, parent: j, kind: own }], begins: 0, prevEnds: frames[prev]!.length };
      const p = arriving(prev);
      const f = leaving(j);
      // The angle inside the room at this corner.
      const inside = Math.PI - sign * Math.atan2(p.ux * f.uy - p.uy * f.ux, p.ux * f.ux + p.uy * f.uy);
      const cross = p.ux * f.uy - p.uy * f.ux;
      const both = dp > 0 && dn > 0;
      if (Math.abs(cross) > 1e-6 && (inside <= SQUARE_OVER || both)) {
        // The faces of the two walls meet: one corner, where they do. An offset wall and a wall at a right or sharp
        // corner; two offset walls at any corner (round an outside corner too).
        const p1 = { x: c.point.x + p.nx * dp, y: c.point.y + p.ny * dp };
        const p2 = { x: c.point.x + f.nx * dn, y: c.point.y + f.ny * dn };
        const t = ((p2.x - p1.x) * f.uy - (p2.y - p1.y) * f.ux) / cross;
        const x = pt(p1.x + p.ux * t, p1.y + p.uy * t);
        // (Two all but in line, one deeper than the other, would meet far off: those step, below.)
        if (inside <= SQUARE_OVER || Math.hypot(x.x - c.point.x, x.y - c.point.y) <= MEET_WITHIN * Math.max(dp, dn) + 1) {
          return {
            marks: [{ id: c.id, point: x, parent: j, kind: own }],
            begins: (x.x - c.point.x) * f.ux + (x.y - c.point.y) * f.uy,
            prevEnds: p.length + (x.x - c.point.x) * p.ux + (x.y - c.point.y) * p.uy,
          };
        }
      }
      if (both) {
        // Two offset walls in line: the one runs on as the other, with a step where one is deeper.
        const a = pt(c.point.x + p.nx * dp, c.point.y + p.ny * dp);
        const b = at(j, 0, dn);
        if (Math.abs(dp - dn) < 1) return { marks: [{ id: c.id, point: b, parent: j, kind: 'lining' as const }], begins: 0, prevEnds: p.length };
        return {
          marks: [
            { id: `${c.id}~p`, point: a, parent: prev, kind: 'return' as const },
            { id: c.id, point: b, parent: j, kind: 'lining' as const },
          ],
          begins: 0,
          prevEnds: p.length,
        };
      }
      // A wide corner: the offset wall ends square, at the end of its own wall.
      const marks: Mark[] = [];
      if (dp > 0) marks.push({ id: `${c.id}~p`, point: pt(c.point.x + p.nx * dp, c.point.y + p.ny * dp), parent: prev, kind: 'return' });
      if (dn > 0) {
        marks.push({ id: `${c.id}~c`, point: c.point, parent: j, kind: 'return' });
        marks.push({ id: c.id, point: at(j, 0, dn), parent: j, kind: 'lining' });
      } else {
        marks.push({ id: c.id, point: c.point, parent: j, kind: 'wall' });
      }
      return { marks, begins: 0, prevEnds: p.length };
    });

    const corners: Corner[] = [];
    const parent: number[] = [];
    const kind: PieceKind[] = [];
    const start: number[] = new Array(n).fill(0);
    const end: number[] = new Array(n).fill(0);
    const walls: Record<string, WallStyle> = {};
    const faces: Face[][] = room.corners.map(() => []);
    const put = (m: Mark, look: WallStyle | null) => {
      corners.push({ id: m.id, point: m.point });
      parent.push(m.parent);
      kind.push(m.kind);
      // An open side stays open only where it is the wall itself.
      if (look) walls[m.id] = m.kind === 'wall' ? look : (({ transparent: _open, ...rest }) => rest)(look);
    };
    room.corners.forEach((c, j) => {
      const g = groups[j]!;
      const prev = (j - 1 + n) % n;
      end[prev] = corners.length;
      for (const m of g.marks) {
        if (m.id === c.id) start[j] = corners.length;
        put(m, lookOf(room, room.corners[m.parent]!.id));
      }
      const look = lookOf(room, c.id);
      const from = g.begins;
      const to = groups[(j + 1) % n]!.prevEnds;
      const d = depth[j]!;
      if (d > 0) {
        // Its niches: the face steps back to the real wall and out again.
        const niches = room.openings
          // (One that starts above the floor is a recess in the offset wall only: the floor ends at its face.)
          .filter((o) => o.kind === 'niche' && o.wallStartCornerId === c.id && !(o.sillHeight > 0))
          // Its sides are walls like any other, drawn on their centre lines: half a wall's thickness outside the niche, so it is as wide as it says.
          .map((o) => ({ a: Math.max(from + 1, o.offset - o.width / 2 - half), b: Math.min(to - 1, o.offset + o.width / 2 + half) }))
          .filter((x) => x.b - x.a >= 50)
          .sort((p, q) => p.a - q.a);
        let faceId = c.id;
        let faceFrom = from;
        let k = 0;
        for (const x of niches) {
          if (x.a < faceFrom) continue; // one niche in another: the first counts
          faces[j]!.push({ id: faceId, from: faceFrom, to: x.a });
          put({ id: `${c.id}~n${k}a`, point: at(j, x.a, d), parent: j, kind: 'return' }, look);
          put({ id: `${c.id}~n${k}b`, point: at(j, x.a, 0), parent: j, kind: 'niche' }, look);
          put({ id: `${c.id}~n${k}c`, point: at(j, x.b, 0), parent: j, kind: 'return' }, look);
          faceId = `${c.id}~n${k}d`;
          faceFrom = x.b;
          put({ id: faceId, point: at(j, x.b, d), parent: j, kind: 'lining' }, look);
          k++;
        }
        faces[j]!.push({ id: faceId, from: faceFrom, to });
      } else {
        faces[j]!.push({ id: c.id, from, to });
        const next = (j + 1) % n;
        // (What of a curve lies behind the offset wall of the wall beside it is not the room's.)
        const behind = (w: number, corner: Point, q: Point) => depth[w]! > 0 && (q.x - corner.x) * frames[w]!.nx + (q.y - corner.y) * frames[w]!.ny <= depth[w]! + 1;
        between[j]!.forEach((point, k) => {
          if (behind(prev, c.point, point) || behind(next, pts[next]!, point)) return;
          put({ id: `${c.id}~${k + 1}`, point, parent: j, kind: 'wall' }, look);
        });
      }
    });
    // (The wall before the first corner ends where the outline began.)
    end[n - 1] = 0;

    // Doors and windows are on the stretch of face they stand in; a niche is the outline itself now.
    const openings = room.openings.flatMap((o) => {
      // (Without the offset walls a niche stays where it is: it is cut out of what is built in front of this.)
      if (o.kind === 'niche') return lined ? [] : [o];
      const j = room.corners.findIndex((c) => c.id === o.wallStartCornerId);
      const list = j >= 0 ? faces[j]! : [];
      const face = list.find((x) => o.offset >= x.from && o.offset <= x.to) ?? list[0];
      if (!face || (face.id === o.wallStartCornerId && face.from === 0)) return [o];
      return [{ ...o, wallStartCornerId: face.id, offset: (o.offset - face.from) as Mm }];
    });
    const out: RoomPolygon = { ...room, corners, walls, openings };
    flat = { room: out, parent, kind, start, end };
    // Flattening it again changes nothing.
    const again = same(out);
    shells.set(out, again);
    flats.set(out, again);
  }
  cache.set(room, flat);
  return flat;
}

/**
 * The room to stand in: every curved wall as short straight walls, every
 * offset wall where its face is (with its niches stepping back to the real
 * wall). A room with neither is itself. Doors and windows are in it where
 * they are; a wall's index is not the same, though (see `wallOf`,
 * `flatIndex`).
 */
export const flatRoom = (room: RoomPolygon): RoomPolygon => flatten(room, true).room;

/** The room as it is built: its own walls, the curved ones as short straight walls. No offset walls. */
export const shellRoom = (room: RoomPolygon): RoomPolygon => flatten(room, false).room;

/** The outline of the floor one can stand on: inside the offset walls, with the curves, as points in order. */
export const roomOutline = (room: RoomPolygon): Point[] => flatRoom(room).corners.map((c) => c.point);

/** The outline of the room as it is built, with its curves. */
export const shellOutline = (room: RoomPolygon): Point[] => shellRoom(room).corners.map((c) => c.point);

/** The wall of the real room that wall `flatWall` of its flattened room (of `shellRoom` with `shell`) is a piece of. */
export const wallOf = (room: RoomPolygon, flatWall: number, shell = false): number => flatten(room, !shell).parent[flatWall] ?? flatWall;

/** What wall `flatWall` of the flattened room is: a wall, the face of an offset wall, the back of a niche or a short side. */
export const pieceKind = (room: RoomPolygon, flatWall: number): PieceKind => flatten(room, true).kind[flatWall] ?? 'wall';

/** Where the real room's wall `index` starts in the flattened room: the corner its own stretch begins at. */
export const flatIndex = (room: RoomPolygon, index: number): number => flatten(room, true).start[index] ?? index;

/** The corner of the flattened room at which the real room's wall `index` ends. */
export const flatEnd = (room: RoomPolygon, index: number): number => flatten(room, true).end[index] ?? (index + 1) % Math.max(1, room.corners.length);

/** A niche in wall `index`'s offset wall: from where to where along the wall, and from what height to what. */
export interface NicheSpan {
  id: string;
  from: number;
  to: number;
  bottom: number;
  top: number;
}

/** The niches cut into wall `index`'s offset wall, in order along it. None for a wall without one. */
export function wallNiches(room: RoomPolygon, index: number): NicheSpan[] {
  if (!wallLining(room, index)) return [];
  const id = room.corners[index]!.id;
  const a = room.corners[index]!.point;
  const b = room.corners[(index + 1) % room.corners.length]!.point;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return room.openings
    .filter((o) => o.kind === 'niche' && o.wallStartCornerId === id)
    .map((o) => ({ id: o.id, from: Math.max(0, o.offset - o.width / 2), to: Math.min(length, o.offset + o.width / 2), bottom: Math.max(0, o.sillHeight), top: o.height }))
    .filter((x) => x.to - x.from >= 50)
    .sort((p, q) => p.from - q.from);
}

/** How far in front of the real wall `index` its face is at `along` mm, at the floor: the offset wall's depth, or 0 in a niche that goes down to the floor (and on a wall without one). */
export function faceDepth(room: RoomPolygon, index: number, along: number): number {
  const d = wallLining(room, index);
  if (!d) return 0;
  return wallNiches(room, index).some((x) => x.bottom <= 0 && along >= x.from && along <= x.to) ? 0 : d;
}

/** Where an offset wall begins and ends along its wall, mm from the wall's start. */
export interface LiningEnds {
  /** At the wall: from where to where. */
  back: [number, number];
  /** At its own face. */
  front: [number, number];
  /** Whether it ends in a square end of its own there (start, end), not against a wall or another offset wall. */
  square: [boolean, boolean];
}

/**
 * Where wall `index`'s offset wall begins and ends. Against a wall at a right or sharp corner it is cut along
 * that wall's face; two offset walls meet in a mitre, at any corner; at a wide corner with a wall that has
 * none it ends square, where its own wall ends. As it is built — or, with `plan`, as the plan draws it: walls
 * as lines on their centres, with only the offset wall's face where it really is. Null for a wall without one.
 */
export function liningEnds(room: RoomPolygon, index: number, plan = false): LiningEnds | null {
  const depth = wallLining(room, index);
  if (!depth) return null;
  const n = room.corners.length;
  const pts = room.corners.map((c) => c.point);
  const sign = signedArea(pts) >= 0 ? 1 : -1;
  const half = room.wallThickness / 2;
  const wrap = (i: number) => ((i % n) + n) % n;
  // The way wall `i` runs: along itself — a curved one, `at` one of its corners, along its piece there.
  const dir = (i: number, at?: 'start' | 'end') => {
    let a = pts[wrap(i)]!;
    let b = pts[wrap(i + 1)]!;
    const between = at ? wallBetween(room, wrap(i)) : [];
    if (between.length && at === 'start') b = between[0]!;
    if (between.length && at === 'end') a = between[between.length - 1]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / length;
    const uy = (b.y - a.y) / length;
    return { ux, uy, nx: -uy * sign, ny: ux * sign, length };
  };
  const f = dir(index);
  // One end: how far from the corner there, going `way` along this wall, it begins — at the wall and at its face.
  const end = (other: number, way: 1 | -1): { back: number; front: number; square: boolean } => {
    const o = dir(other, way === 1 ? 'end' : 'start');
    const od = wallLining(room, wrap(other));
    const ax = f.ux * way;
    const ay = f.uy * way;
    const turn = ax * o.uy - ay * o.ux;
    // The angle inside the room between the two walls.
    const inside = Math.PI - sign * Math.atan2(way === 1 ? o.ux * f.uy - o.uy * f.ux : f.ux * o.uy - f.uy * o.ux, o.ux * f.ux + o.uy * f.uy);
    // Where the line `oInto` mm in front of the other wall crosses the line `into` mm in front of this one.
    const meet = (into: number, oInto: number) => (oInto * (o.nx * o.uy - o.ny * o.ux) - into * (f.nx * o.uy - f.ny * o.ux)) / turn;
    if (Math.abs(turn) > 1e-6 && (inside <= SQUARE_OVER || od > 0)) {
      if (inside <= SQUARE_OVER || Math.hypot(meet(depth, od), depth) <= MEET_WITHIN * Math.max(depth, od) + 1) {
        return { back: plan ? 0 : meet(half, half), front: meet(half + depth, od > 0 ? half + od : plan ? 0 : half), square: false };
      }
    }
    if (od > 0) {
      // In line with another: they change over at the corner — half a wall's thickness to the shallower one's side, as built.
      const at = plan || Math.abs(od - depth) < 1 ? 0 : depth > od ? -half : half;
      return { back: at, front: at, square: depth > od + 1 };
    }
    // A wide corner: square, where the wall ends (as built its end is a face like any other, half a wall's thickness out).
    return { back: plan ? 0 : -half, front: plan ? 0 : -half, square: true };
  };
  const a = end(index - 1, 1);
  const b = end(index + 1, -1);
  return { back: [a.back, f.length - b.back], front: [a.front, f.length - b.front], square: [a.square, b.square] };
}

/** What it takes to build wall `index`'s offset wall. */
export interface LiningFace {
  /** How long its face is, mm: from where it meets the wall (or offset wall) beside it to where it ends. */
  length: number;
  /** The face's area, m², with its niches, doors and windows taken out: the panel it is clad in. */
  panel: number;
  /** The floor it stands on, m². */
  floor: number;
}

/** The measure of wall `index`'s offset wall, `height` mm high. Null for a wall without one. */
export function liningFace(room: RoomPolygon, index: number, height: number): LiningFace | null {
  const depth = wallLining(room, index);
  if (!depth) return null;
  const flat = flatten(room, true);
  const pts = flat.room.corners;
  let length = 0;
  pts.forEach((c, i) => {
    if (flat.parent[i] !== index) return;
    const kind = flat.kind[i];
    // The back of a niche is where the face would be: it counts for the length, its hole is taken out below.
    if (kind !== 'lining' && kind !== 'niche') return;
    const d = pts[(i + 1) % pts.length]!.point;
    length += Math.hypot(d.x - c.point.x, d.y - c.point.y);
  });
  const id = room.corners[index]!.id;
  const holes = room.openings
    .filter((o) => o.wallStartCornerId === id)
    .reduce((sum, o) => sum + o.width * Math.max(0, Math.min(height, o.height) - Math.max(0, o.sillHeight)), 0);
  return { length, panel: Math.max(0, length * height - holes) / 1e6, floor: (length * depth) / 1e6 };
}

/** The length of every wall along the wall itself, mm, in corner order. */
export function wallRuns(room: RoomPolygon): number[] {
  const walls = room.closed ? room.corners.length : room.corners.length - 1;
  return Array.from({ length: Math.max(0, walls) }, (_, i) => wallRun(room, i));
}

/** The room's floor area with its curves, mm² (0 for a room that is not closed): of the room as it is built, offset walls or not. */
export const roomArea = (room: RoomPolygon): number => (room.closed ? polygonArea(shellOutline(room)) : 0);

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
