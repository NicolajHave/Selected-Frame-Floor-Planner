import { test, expect } from '@playwright/test';
import { snapToObjects, squareAngle, type Box } from '@/geometry/objectSnap';
import type { Mm } from '@/model/units';

const P = (x: number, y: number) => ({ x: x as Mm, y: y as Mm });
/** A box of size w × d centred on (x, y). */
const B = (x: number, y: number, w: number, d: number): Box => ({ minX: x - w / 2, maxX: x + w / 2, minY: y - d / 2, maxY: y + d / 2 });

const rack = B(0, 0, 1400, 500);

test('keeps the aisle to a neighbour beside it', () => {
  // 1400 wide at x ≈ 2330: its left edge is 930 from the rack's right edge → 900.
  const r = snapToObjects(P(2330, 10), B(2330, 10, 1400, 500), [rack], 50, 900);
  expect(r.position.x).toBe(700 + 900 + 700);
  // …and lines up with it as well (top, centre and bottom edges agree).
  expect(r.position.y).toBe(0);
  expect(r.guides.some((g) => g.kind === 'gap' && g.distance === 900)).toBe(true);
  expect(r.guides.some((g) => g.kind === 'align' && g.axis === 'y')).toBe(true);
});

test('lines up edges and centres; out of reach nothing moves', () => {
  // Below the rack, left edges 30 mm apart → they line up.
  const r = snapToObjects(P(-270, 2000), B(-270, 2000, 800, 500), [rack], 50, 900);
  expect(r.position.x).toBe(-700 + 400);
  expect(r.guides[0]).toMatchObject({ kind: 'align', axis: 'x', at: -700 });
  const far = snapToObjects(P(-100, 2000), B(-100, 2000, 800, 500), [rack], 50, 900);
  expect(far.position).toEqual(P(-100, 2000));
  expect(far.guides).toEqual([]);
});

test('the gap above or below works the same way', () => {
  // Under the rack: top edge 880 below its bottom edge → 900.
  const r = snapToObjects(P(0, 1380), B(0, 1380, 1400, 500), [rack], 50, 900);
  expect(r.position.y).toBe(250 + 900 + 250);
});

test('only square angles snap', () => {
  expect(squareAngle(0)).toBe(true);
  expect(squareAngle(Math.PI / 2)).toBe(true);
  expect(squareAngle(-Math.PI)).toBe(true);
  expect(squareAngle(0.3)).toBe(false);
});

// ---- rows: the first two set the spacing, the next fall into it ----

test('in line with two others, a third stands as far from its neighbour as they stand from each other', () => {
  // Floor racks turned along a wall, one below the other: 500 wide, 1310 long, 169 apart.
  const a = B(250, 1000, 500, 1310);
  const b = B(250, 1000 + 1310 + 169, 500, 1310);
  // The third is let go 190 below the second: it falls into the 169.
  const want = b.maxY + 169 + 655;
  const r = snapToObjects(P(250, want + 21), B(250, want + 21, 500, 1310), [a, b], 50, 900);
  expect(r.position.y).toBe(want);
  // Both gaps are shown, the one that set the spacing and the new one, and they are the same.
  const gaps = r.guides.filter((g) => g.kind === 'gap');
  expect(gaps.map((g) => Math.round((g as { distance: number }).distance))).toEqual([169, 169]);
  // Above the first one as well.
  const before = a.minY - 169 - 655;
  expect(snapToObjects(P(250, before - 30), B(250, before - 30, 500, 1310), [a, b], 50, 900).position.y).toBe(before);
  // Across the plan it works the same way.
  const c = B(0, 0, 1310, 500);
  const d = B(1310 + 240, 0, 1310, 500);
  const next = d.maxX + 240 + 655;
  expect(snapToObjects(P(next - 35, 0), B(next - 35, 0, 1310, 500), [c, d], 50, 900).position.x).toBe(next);
});

test('out of reach of the spacing, or out of line with the row, nothing pulls', () => {
  const a = B(250, 1000, 500, 1310);
  const b = B(250, 1000 + 1310 + 169, 500, 1310);
  const want = b.maxY + 169 + 655;
  // 300 mm off the spacing: left where it is (no aisle to snap to either: 0 asked for).
  const far = snapToObjects(P(250, want + 300), B(250, want + 300, 500, 1310), [a, b], 50, 0);
  expect(far.position.y).toBe(want + 300);
  // Beside the row, not in it: the row's spacing means nothing to it.
  const beside = snapToObjects(P(3000, want + 21), B(3000, want + 21, 500, 1310), [a, b], 50, 0);
  expect(beside.guides.filter((g) => g.kind === 'gap')).toEqual([]);
  // Two that touch set no spacing.
  const touching = B(250, 1000 + 1310, 500, 1310);
  const r = snapToObjects(P(250, touching.maxY + 655 + 20), B(250, touching.maxY + 655 + 20, 500, 1310), [a, touching], 50, 0);
  expect(r.guides.filter((g) => g.kind === 'gap')).toEqual([]);
});

test('between two, it stands as far from the one as from the other', () => {
  const left = B(0, 0, 1000, 500);
  const right = B(5000, 0, 1000, 500);
  // 4000 between them, the box 1000 wide: 1500 either side, its middle at 2500.
  const r = snapToObjects(P(2530, 0), B(2530, 0, 1000, 500), [left, right], 50, 0);
  expect(r.position.x).toBe(2500);
  expect(r.guides.filter((g) => g.kind === 'gap').map((g) => (g as { distance: number }).distance)).toEqual([1500, 1500]);
});

test('the aisle is kept to what stands next to it, not to something beyond that', () => {
  // Three in a column, 169 apart: the third is 838 below the first. The 900 mm aisle to the first one
  // (62 mm further down) is beside the point: the second stands between them.
  const a = B(250, 1000, 500, 500);
  const b = B(250, 1000 + 500 + 169, 500, 500);
  const want = b.maxY + 169 + 250;
  const near900 = a.maxY + 900 + 250; // where the aisle to the first would put it
  const r = snapToObjects(P(250, near900 - 5), B(250, near900 - 5, 500, 500), [a, b], 100, 900);
  expect(r.position.y).toBe(want);
  expect(r.guides.filter((g) => g.kind === 'gap').map((g) => (g as { distance: number }).distance)).toEqual([169, 169]);
  // To the one next to it the aisle still holds.
  const alone = snapToObjects(P(250, a.maxY + 900 + 250 + 20), B(250, a.maxY + 900 + 250 + 20, 500, 500), [a], 100, 900);
  expect(alone.position.y).toBe(a.maxY + 900 + 250);
});
