import type { Point } from '@/model/geometry';
import type { Mm } from '@/model/units';
import type { Polygon } from './footprint';

/**
 * Snapping a dragged fixture to the ones around it, one axis at a time:
 *  - align: an edge or the centre lines up with a neighbour's edge or centre;
 *  - gap:   it stands exactly `gap` mm (the minimum aisle) from a neighbour
 *           that is beside it, so aisles come out right without measuring;
 *  - row:   in line with two others, it stands as far from its neighbour as
 *           those two stand from each other — the first two of a row set its
 *           spacing, and the next ones fall into it. Between two, it stands
 *           as far from the one as from the other.
 * Works on the axis-aligned boxes of the outlines; fixtures turned at an odd
 * angle don't snap (their box isn't their shape).
 */

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type SnapGuide =
  | { kind: 'align'; axis: 'x' | 'y'; at: number; from: number; to: number }
  | { kind: 'gap'; from: Point; to: Point; distance: number };

export interface ObjectSnap {
  position: Point;
  guides: SnapGuide[];
}

export const boxOf = (poly: Polygon): Box => ({
  minX: Math.min(...poly.map((p) => p.x)),
  minY: Math.min(...poly.map((p) => p.y)),
  maxX: Math.max(...poly.map((p) => p.x)),
  maxY: Math.max(...poly.map((p) => p.y)),
});

/** Whether an angle is a whole number of quarter turns (within half a degree). */
export function squareAngle(rotation: number): boolean {
  const q = rotation / (Math.PI / 2);
  return Math.abs(q - Math.round(q)) < 0.0088;
}

interface Candidate {
  delta: number;
  guide: (moved: Box) => SnapGuide | SnapGuide[];
}

/**
 * What stands next to the box along `axis`, among what it is in line with:
 * the nearest before its middle and the nearest after it.
 */
function nextInLine(box: Box, others: readonly Box[], axis: 'x' | 'y'): Set<Box> {
  const lo = (b: Box) => (axis === 'x' ? b.minX : b.minY);
  const hi = (b: Box) => (axis === 'x' ? b.maxX : b.maxY);
  const sideLo = (b: Box) => (axis === 'x' ? b.minY : b.minX);
  const sideHi = (b: Box) => (axis === 'x' ? b.maxY : b.maxX);
  const mid = (b: Box) => (lo(b) + hi(b)) / 2;
  let before: Box | null = null;
  let after: Box | null = null;
  for (const o of others) {
    // In line: their spans meet on the other axis (touching counts, as for the aisle itself).
    if (Math.min(sideHi(o), sideHi(box)) < Math.max(sideLo(o), sideLo(box))) continue;
    if (mid(o) < mid(box)) {
      if (!before || hi(o) > hi(before)) before = o;
    } else if (!after || lo(o) < lo(after)) after = o;
  }
  return new Set([before, after].filter((b): b is Box => !!b));
}

/** Spacings wider than this (mm) are not a row's rhythm, just two things far apart. */
const ROW_REACH = 5000;

/**
 * Where the box would stand in step with a row along `axis`: after or
 * before two neighbours at their spacing, or midway between two.
 */
function rowCandidates(box: Box, others: readonly Box[], axis: 'x' | 'y'): Candidate[] {
  const lo = (b: Box) => (axis === 'x' ? b.minX : b.minY);
  const hi = (b: Box) => (axis === 'x' ? b.maxX : b.maxY);
  const sideLo = (b: Box) => (axis === 'x' ? b.minY : b.minX);
  const sideHi = (b: Box) => (axis === 'x' ? b.maxY : b.maxX);
  const inLine = (a: Box, b: Box) => Math.min(sideHi(a), sideHi(b)) - Math.max(sideLo(a), sideLo(b)) > 0;
  // What it stands in line with, in order along the row.
  const line = others.filter((o) => inLine(o, box)).sort((a, b) => lo(a) - lo(b));
  /** The gap between two of them, drawn where they face each other. */
  const mark = (a: Box, b: Box): SnapGuide => {
    const side = (Math.max(sideLo(a), sideLo(b)) + Math.min(sideHi(a), sideHi(b))) / 2;
    const from = axis === 'x' ? pt(hi(a), side) : pt(side, hi(a));
    const to = axis === 'x' ? pt(lo(b), side) : pt(side, lo(b));
    return { kind: 'gap', from, to, distance: lo(b) - hi(a) };
  };
  const out: Candidate[] = [];
  const length = hi(box) - lo(box);
  for (let k = 0; k + 1 < line.length; k++) {
    const a = line[k]!;
    const b = line[k + 1]!;
    const gap = lo(b) - hi(a);
    // Touching or overlapping: no spacing to repeat.
    if (gap < 1 || gap > ROW_REACH) continue;
    // On after the two, and before them, at their spacing.
    out.push({ delta: hi(b) + gap - lo(box), guide: (m) => [mark(a, b), mark(b, m)] });
    out.push({ delta: lo(a) - gap - hi(box), guide: (m) => [mark(m, a), mark(a, b)] });
    // Between the two, with as much air on one side as on the other.
    const air = gap - length;
    if (air > 2) out.push({ delta: hi(a) + air / 2 - lo(box), guide: (m) => [mark(a, m), mark(m, b)] });
  }
  return out;
}

/**
 * Where to put a fixture whose box would be `box` (centred on `centre`),
 * snapped to `others` within `reach` mm; `gap` is the aisle to keep.
 */
export function snapToObjects(centre: Point, box: Box, others: readonly Box[], reach: number, gap: number): ObjectSnap {
  const xs: Candidate[] = [];
  const ys: Candidate[] = [];
  const cx = (b: Box) => (b.minX + b.maxX) / 2;
  const cy = (b: Box) => (b.minY + b.maxY) / 2;
  // How far apart two intervals are (0 when they overlap).
  const apart = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.max(a0, b0) - Math.min(a1, b1));

  const nextAcross = nextInLine(box, others, 'x');
  const nextDown = nextInLine(box, others, 'y');

  for (const o of others) {
    // Only neighbours within a few metres matter.
    const near = Math.max(gap * 3, 3000);
    if (apart(box.minX, box.maxX, o.minX, o.maxX) > near || apart(box.minY, box.maxY, o.minY, o.maxY) > near) continue;

    // Align along x (vertical guide lines).
    for (const [mine, theirs] of [
      [box.minX, o.minX], [box.minX, o.maxX], [box.maxX, o.minX], [box.maxX, o.maxX], [cx(box), cx(o)],
    ] as const) {
      xs.push({
        delta: theirs - mine,
        guide: (m) => ({ kind: 'align', axis: 'x', at: theirs, from: Math.min(m.minY, o.minY), to: Math.max(m.maxY, o.maxY) }),
      });
    }
    for (const [mine, theirs] of [
      [box.minY, o.minY], [box.minY, o.maxY], [box.maxY, o.minY], [box.maxY, o.maxY], [cy(box), cy(o)],
    ] as const) {
      ys.push({
        delta: theirs - mine,
        guide: (m) => ({ kind: 'align', axis: 'y', at: theirs, from: Math.min(m.minX, o.minX), to: Math.max(m.maxX, o.maxX) }),
      });
    }

    // Keep the aisle to a neighbour beside it (their spans overlap on the other axis) —
    // to the one that stands next to it, not to something beyond that one.
    if (gap > 0) {
      const sideBySide = apart(box.minY, box.maxY, o.minY, o.maxY) === 0 && nextAcross.has(o);
      const aboveBelow = apart(box.minX, box.maxX, o.minX, o.maxX) === 0 && nextDown.has(o);
      if (sideBySide) {
        const y = (m: Box) => (Math.max(m.minY, o.minY) + Math.min(m.maxY, o.maxY)) / 2;
        xs.push({
          delta: o.maxX + gap - box.minX, // to its right
          guide: (m) => ({ kind: 'gap', from: pt(o.maxX, y(m)), to: pt(m.minX, y(m)), distance: gap }),
        });
        xs.push({
          delta: o.minX - gap - box.maxX, // to its left
          guide: (m) => ({ kind: 'gap', from: pt(m.maxX, y(m)), to: pt(o.minX, y(m)), distance: gap }),
        });
      }
      if (aboveBelow) {
        const x = (m: Box) => (Math.max(m.minX, o.minX) + Math.min(m.maxX, o.maxX)) / 2;
        ys.push({
          delta: o.maxY + gap - box.minY, // below it
          guide: (m) => ({ kind: 'gap', from: pt(x(m), o.maxY), to: pt(x(m), m.minY), distance: gap }),
        });
        ys.push({
          delta: o.minY - gap - box.maxY, // above it
          guide: (m) => ({ kind: 'gap', from: pt(x(m), m.maxY), to: pt(x(m), o.minY), distance: gap }),
        });
      }
    }
  }

  xs.push(...rowCandidates(box, others, 'x'));
  ys.push(...rowCandidates(box, others, 'y'));

  const best = (list: Candidate[]) => {
    let pick: Candidate | null = null;
    for (const c of list) if (Math.abs(c.delta) <= reach && (!pick || Math.abs(c.delta) < Math.abs(pick.delta) - 1e-6)) pick = c;
    return pick;
  };
  const bx = best(xs);
  const by = best(ys);
  const dx = bx?.delta ?? 0;
  const dy = by?.delta ?? 0;
  const moved: Box = { minX: box.minX + dx, maxX: box.maxX + dx, minY: box.minY + dy, maxY: box.maxY + dy };
  // Every candidate that lines up after the move shows its guide (several edges can agree).
  const guides: SnapGuide[] = [];
  for (const [pick, list] of [[bx, xs], [by, ys]] as const) {
    if (!pick) continue;
    for (const c of list) {
      if (Math.abs(c.delta - pick.delta) < 0.5) {
        for (const g of [c.guide(moved)].flat()) {
          if (!guides.some((h) => JSON.stringify(h) === JSON.stringify(g))) guides.push(g);
        }
      }
    }
  }
  return { position: pt(centre.x + dx, centre.y + dy), guides };
}

const pt = (x: number, y: number): Point => ({ x: x as Mm, y: y as Mm });
