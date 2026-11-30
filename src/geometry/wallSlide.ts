import type { Corner } from '@/model/geometry';
import type { Mm } from '@/model/units';

/** No wall is left shorter than this by a slide, mm. */
export const MIN_WALL = 50;

/** Walls within this angle of each other count as running the same way. */
const STRAIGHT_ON = Math.sin((1 * Math.PI) / 180);

export interface WallSlide {
  corners: Corner[];
  /** Where the wall that moved now is in `corners` (one further on when a corner was added before it). */
  index: number;
  /** How far it went: what was asked, held back where a wall would have run out. */
  moved: number;
  /** How far its start went along the wall itself: what is measured from that corner shifts back by this. */
  startShift: number;
  /** How far the next wall's start went along that wall. */
  nextShift: number;
  /** The corners added where a neighbour runs straight on: the wall's new start, its new end. */
  added: { start?: string; end?: string };
  /**
   * The corners that went when the wall came back into line with the run beside it:
   * its own start (it now starts at the corner before), its own end (it now ends at the corner after).
   */
  removed: { start?: string; end?: string };
}

/**
 * Wall `index` (corner `index` to the next) moved sideways by `distance`
 * mm, to the left of the way it runs for a positive distance, staying
 * parallel to itself. Its two neighbours grow or shrink along their own
 * lines to meet it, so every corner keeps its angle.
 *
 * A neighbour that runs straight on from the wall cannot meet it that
 * way: there the old corner stays and a short wall is added, square to
 * both, so a stretch of a straight wall slides out as a bay or in as a
 * niche. `ids` names those two corners (the wall's new start, its new
 * end), the same through a whole drag.
 *
 * The other way round, the side of a bay is a neighbour that only joins
 * the wall to a run going the same way: slid back into line with that
 * run, the side is gone, and the wall starts (or ends) at the old corner
 * again.
 *
 * Otherwise the slide stops where the wall or a neighbour would become
 * shorter than MIN_WALL. Null when there is no such wall or nothing would
 * move.
 */
export function slideWall(
  corners: Corner[],
  closed: boolean,
  index: number,
  distance: number,
  ids: readonly [string, string],
): WallSlide | null {
  const n = corners.length;
  const lastWall = closed ? n - 1 : n - 2;
  if (n < 2 || index < 0 || index > lastWall || !Number.isFinite(distance)) return null;
  const iB = (index + 1) % n;
  const A = corners[index]!.point;
  const B = corners[iB]!.point;
  const length = Math.hypot(B.x - A.x, B.y - A.y);
  if (length < 1e-6) return null;
  const ux = (B.x - A.x) / length;
  const uy = (B.y - A.y) / length;
  // To the left of the way the wall runs.
  const nx = -uy;
  const ny = ux;

  /** A neighbour: its length, the way it runs (towards the wall's start, or on from its end), and how it lies to the wall. */
  const neighbour = (from: number, to: number) => {
    const p = corners[from]!.point;
    const q = corners[to]!.point;
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len < 1e-6) return null;
    const dx = (q.x - p.x) / len;
    const dy = (q.y - p.y) / len;
    return { len, dx, dy, cross: ux * dy - uy * dx, along: ux * dx + uy * dy };
  };
  // With three corners in a closed room both neighbours end in the same far corner: still two walls.
  const before = closed || index > 0 ? neighbour((index - 1 + n) % n, index) : null;
  const after = closed || iB < n - 1 ? neighbour(iB, (iB + 1) % n) : null;
  const meetsBefore = !!before && Math.abs(before.cross) >= STRAIGHT_ON;
  const meetsAfter = !!after && Math.abs(after.cross) >= STRAIGHT_ON;

  // The side of a bay: beyond it the outline runs on the way the wall does. It may shrink to nothing.
  const runsOn = (from: number, to: number) => {
    const w = neighbour(from, to);
    return !!w && Math.abs(w.cross) < STRAIGHT_ON && w.along > 0;
  };
  const iP = (index - 1 + n) % n;
  const iN = (iB + 1) % n;
  const spare = closed ? n - 3 : n - 2;
  const foldBefore = meetsBefore && spare >= 1 && (closed || index >= 2) && runsOn((index - 2 + n) % n, iP);
  const foldAfter = meetsAfter && spare >= (foldBefore ? 2 : 1) && (closed || iB + 2 <= n - 1) && runsOn(iN, (iB + 2) % n);

  // How far it may go: every limit is a straight line in the distance.
  let lo = -Infinity;
  let hi = Infinity;
  const atLeast = (slope: number, room: number) => {
    // slope · d + room ≥ 0
    if (Math.abs(slope) < 1e-12) return;
    const bound = -room / slope;
    if (slope > 0) lo = Math.max(lo, bound);
    else hi = Math.min(hi, bound);
  };
  if (meetsBefore) atLeast(1 / before!.cross, before!.len - (foldBefore ? 0 : MIN_WALL));
  if (meetsAfter) atLeast(-1 / after!.cross, after!.len - (foldAfter ? 0 : MIN_WALL));
  atLeast((meetsAfter ? after!.along / after!.cross : 0) - (meetsBefore ? before!.along / before!.cross : 0), length - MIN_WALL);
  // A wall that is already too short does not stop the others from moving away from it.
  lo = Math.min(lo, 0);
  hi = Math.max(hi, 0);
  let d = Math.max(lo, Math.min(hi, distance));
  // Nearly back in line is back in line: no sliver of a side is left standing.
  const flushBefore = foldBefore ? -before!.len * before!.cross : NaN;
  const flushAfter = foldAfter ? after!.len * after!.cross : NaN;
  if (foldBefore && before!.len + d / before!.cross < MIN_WALL) d = flushBefore;
  else if (foldAfter && after!.len - d / after!.cross < MIN_WALL) d = flushAfter;
  // The wall added at a straight neighbour is as long as the slide: no slivers there either.
  const jogs = (!!before && !meetsBefore) || (!!after && !meetsAfter);
  if (jogs && Math.abs(d) < MIN_WALL) d = 0;
  if (Math.abs(d) < 1e-6) return null;

  const t = meetsBefore ? d / before!.cross : 0;
  const s = meetsAfter ? d / after!.cross : 0;
  const dropStart = foldBefore && before!.len + t < 1e-6;
  const dropEnd = foldAfter && after!.len - s < 1e-6;
  const start = dropStart
    ? corners[iP]!.point
    : meetsBefore
      ? { x: A.x + before!.dx * t, y: A.y + before!.dy * t }
      : { x: A.x + nx * d, y: A.y + ny * d };
  const end = dropEnd
    ? corners[iN]!.point
    : meetsAfter
      ? { x: B.x + after!.dx * s, y: B.y + after!.dy * s }
      : { x: B.x + nx * d, y: B.y + ny * d };
  const at = (p: { x: number; y: number }) => ({ x: p.x as Mm, y: p.y as Mm });

  const addStart = !!before && !meetsBefore;
  const addEnd = !!after && !meetsAfter;
  const startId = dropStart ? corners[iP]!.id : addStart ? ids[0] : corners[index]!.id;
  // Corner by corner, in their order: the last wall of a closed room ends in the
  // first corner, and its new end then stands first, which is where the outline closes.
  const out: Corner[] = [];
  corners.forEach((c, j) => {
    if (j === index) {
      if (dropStart) return;
      if (addStart) out.push(c, { id: ids[0], point: at(start) });
      else out.push({ ...c, point: at(start) });
    } else if (j === iB) {
      if (dropEnd) return;
      if (addEnd) out.push({ id: ids[1], point: at(end) }, c);
      else out.push({ ...c, point: at(end) });
    } else {
      out.push(c);
    }
  });

  return {
    corners: out,
    index: out.findIndex((c) => c.id === startId),
    moved: d,
    startShift: (start.x - A.x) * ux + (start.y - A.y) * uy,
    nextShift: s,
    added: { ...(addStart ? { start: ids[0] } : {}), ...(addEnd ? { end: ids[1] } : {}) },
    removed: { ...(dropStart ? { start: corners[index]!.id } : {}), ...(dropEnd ? { end: corners[iB]!.id } : {}) },
  };
}
