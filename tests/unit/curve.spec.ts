import { test, expect } from '@playwright/test';
import { arcAt, arcThrough, curveFor, flatIndex, flatRoom, hasCurves, roomOutline, wallArc, wallBetween, wallCurve, wallMiddle, wallOf, wallPath, wallRun } from '@/geometry/curve';
import { polygonArea } from '@/geometry/polygon';
import { openingSpan, wallFrame } from '@/geometry/openings';
import type { RoomPolygon } from '@/model/objects';
import type { Mm } from '@/model/units';

const P = (x: number, y: number) => ({ x: x as Mm, y: y as Mm });

// 10 × 7 m, corners clockwise on the screen (the plan's y runs down): c0 top-left.
const room = (walls: RoomPolygon['walls'] = {}, extra: Partial<RoomPolygon> = {}): RoomPolygon => ({
  id: 'r',
  closed: true,
  wallThickness: 120 as Mm,
  wallHeight: 2700 as Mm,
  corners: [P(0, 0), P(10000, 0), P(10000, 7000), P(0, 7000)].map((point, i) => ({ id: `c${i}`, point })),
  openings: [],
  walls,
  ...extra,
});

const near = (p: { x: number; y: number }, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 4);
  expect(p.y).toBeCloseTo(y, 4);
};

test('an arc through two points goes by way of its middle, whichever side that is on', () => {
  for (const [bow, oy] of [[1000, -1], [1000, 1], [-1000, -1], [5000, 1]] as const) {
    const arc = arcThrough(P(0, 0), P(10000, 0), bow, 0, oy);
    near(arcAt(arc, 0).point, 0, 0);
    near(arcAt(arc, 1).point, 10000, 0);
    near(arcAt(arc, 0.5).point, 5000, oy * bow);
    near(arc.apex, 5000, oy * bow);
    // It runs from a towards b: at its middle, straight along the line between them.
    expect(arcAt(arc, 0.5).ux).toBeCloseTo(1, 6);
    // Longer than the straight line, and a half circle at most.
    expect(arc.length).toBeGreaterThan(10000);
    expect(arc.length).toBeLessThanOrEqual(Math.PI * 5000 + 1e-6);
  }
  // A bow of half the distance is a half circle: its radius is that half.
  const half = arcThrough(P(0, 0), P(10000, 0), 5000, 0, 1);
  expect(half.radius).toBeCloseTo(5000, 6);
  expect(half.length).toBeCloseTo(Math.PI * 5000, 4);
  // The well-known one: a metre's bow over ten metres is a circle of 13 m radius.
  expect(arcThrough(P(0, 0), P(10000, 0), 1000, 0, 1).radius).toBeCloseTo(13000, 6);
});

test('a wall bows out of the room when its curve is positive, into it when negative', () => {
  // The bottom wall (c2 → c3) bowed 1 m out: its middle is 1 m below the room.
  const out = room({ c2: { curve: 1000 as Mm } });
  expect(wallCurve(out, 2)).toBe(1000);
  near(wallMiddle(out, 2)!, 5000, 8000);
  // Into the room: 1 m above its straight line.
  near(wallMiddle(room({ c2: { curve: -1000 as Mm } }), 2)!, 5000, 6000);
  // The top wall the same way round: out is up.
  near(wallMiddle(room({ c0: { curve: 500 as Mm } }), 0)!, 5000, -500);
  // The same room drawn the other way round bows the same way.
  const reversed: RoomPolygon = { ...out, corners: [...out.corners].reverse(), walls: { c3: { curve: 1000 as Mm } } };
  near(wallMiddle(reversed, 0)!, 5000, 8000);

  // A straight wall is its straight line; a bow is never more than a half circle, and a hair of one is none.
  expect(wallCurve(out, 0)).toBe(0);
  expect(wallArc(out, 0)).toBeNull();
  near(wallMiddle(out, 0)!, 5000, 0);
  expect(wallRun(out, 0)).toBe(10000);
  expect(wallCurve(room({ c1: { curve: 9000 as Mm } }), 1)).toBe(3500);
  expect(wallCurve(room({ c1: { curve: 3 as Mm } }), 1)).toBe(0);
  expect(hasCurves(room())).toBe(false);
  expect(hasCurves(out)).toBe(true);
  // Along the wall it is longer than between its corners.
  expect(wallRun(out, 2)).toBeGreaterThan(10000);
  expect(Math.round(wallRun(out, 2))).toBe(10265);
  // On the plan it is one arc from corner to corner.
  expect(wallPath(out, 2)).toMatch(/^M10000,7000 A13000,13000 0 0 [01] 0,7000$/);
  expect(wallPath(out, 0)).toBe('M0,0 L10000,0');
});

test('dragging a wall by its middle sets its curve: how far out of the room the pointer is', () => {
  const r = room();
  expect(curveFor(r, 2, P(5000, 7800))).toBe(800);
  expect(curveFor(r, 2, P(2000, 6500))).toBe(-500);
  expect(curveFor(r, 0, P(5000, -300))).toBe(300);
  // No further than a half circle.
  expect(curveFor(r, 1, P(20000, 3500))).toBe(3500);
});

test('the flattened room draws a curve as short straight walls, and leaves the straight walls as they are', () => {
  const door = { id: 'o', kind: 'door' as const, wallStartCornerId: 'c0', offset: 3000 as Mm, width: 900 as Mm, height: 2100 as Mm, sillHeight: 0 as Mm, hinge: 'start' as const, swing: 'in' as const };
  const real = room({ c2: { curve: 1000 as Mm, transparent: true, height: 2400 as Mm }, c0: { color: '#aabbcc' } }, { openings: [door] });
  const flat = flatRoom(real);
  // The same room again, not another copy; flattening it again changes nothing.
  expect(flatRoom(real)).toBe(flat);
  expect(flatRoom(flat)).toBe(flat);
  expect(hasCurves(flat)).toBe(false);
  // A room without curves is itself.
  const straight = room();
  expect(flatRoom(straight)).toBe(straight);

  const between = wallBetween(real, 2);
  expect(between.length).toBeGreaterThanOrEqual(9);
  expect(flat.corners).toHaveLength(4 + between.length);
  // Its real corners are where they were, in order, the curve's points between c2 and c3.
  expect(flat.corners.map((c) => c.id).filter((id) => !id.includes('~'))).toEqual(['c0', 'c1', 'c2', 'c3']);
  expect([flatIndex(real, 0), flatIndex(real, 1), flatIndex(real, 2), flatIndex(real, 3)]).toEqual([0, 1, 2, 3 + between.length]);
  expect(wallOf(real, 2)).toBe(2);
  expect(wallOf(real, 2 + between.length)).toBe(2);
  expect(wallOf(real, 3 + between.length)).toBe(3);
  // Every piece is on the arc, and as its wall: open, and as high.
  for (let i = 3; i < 3 + between.length; i++) {
    const p = flat.corners[i]!.point;
    expect(Math.hypot(p.x - 5000, p.y - (8000 - 13000))).toBeCloseTo(13000, 3);
    expect(flat.walls![flat.corners[i]!.id]).toEqual({ transparent: true, height: 2400 });
  }
  expect(flat.walls!.c2).toEqual({ transparent: true, height: 2400 });
  expect(flat.walls!.c0).toEqual({ color: '#aabbcc' });
  // The floor has the bow in it.
  expect(polygonArea(roomOutline(real))).toBeGreaterThan(70e6 + 6e6);
  expect(polygonArea(roomOutline(real))).toBeLessThan(70e6 + 7e6);
  // The door on the straight top wall is where it was, in either room.
  const a = openingSpan(real, door)!;
  const b = openingSpan(flat, door)!;
  expect([b.center, b.p1, b.p2, b.length]).toEqual([a.center, a.p1, a.p2, a.length]);
  // And the wall before the curve ends where the curve begins.
  expect(wallFrame(flat, 1)!.length).toBe(7000);
});

// ---- what works a room out, on a room with a curved wall ----

import { nearestWall, placeOpening } from '@/geometry/openings';
import { wallAnchorAt } from '@/geometry/electrical';
import { snapToWall } from '@/geometry/wallSnap';
import { innerOutline, layoutIssues } from '@/lib/layout';
import { entrances, proposeLayout } from '@/lib/autoLayout';
import { wallDims } from '@/lib/elevationDims';
import { centreOnWallMove } from '@/lib/wallCentre';
import { roomArea, wallRuns } from '@/geometry/curve';
import { pointInPolygon } from '@/geometry/footprint';
import type { Project } from '@/model/project';
import type { InventoryItem } from '@/model/objects';
import type { Radians } from '@/model/units';

const item = (id: string, x: number, y: number, w: number, d: number): InventoryItem => ({
  id,
  type: 'inventory',
  name: id,
  position: P(x, y),
  size: { width: w as Mm, depth: d as Mm, height: 1500 as Mm },
  rotation: 0 as Radians,
});

const plan = (r: RoomPolygon, inventory: InventoryItem[] = []): Project => ({
  schemaVersion: 1,
  id: 'p',
  name: 'Test',
  createdAt: '',
  updatedAt: '',
  units: 'mm',
  room: r,
  pillars: [],
  inventory,
});

test('lengths and area follow the curve', () => {
  const r = room({ c2: { curve: 1000 as Mm } });
  expect(wallRuns(r).map(Math.round)).toEqual([10000, 7000, 10265, 7000]);
  // The bow adds the segment of the circle to the floor: about two thirds of 10 m × 1 m.
  expect(Math.round(roomArea(r) / 1e4) / 100).toBeCloseTo(76.7, 0);
  expect(roomArea(room())).toBe(70e6);
  expect(roomArea({ ...room(), closed: false })).toBe(0);
});

test('the nearest wall is measured along a curve; doors, windows and wall points keep to straight walls', () => {
  const r = room({ c2: { curve: 1000 as Mm } });
  // Just inside the bow's middle, a metre below the straight line: on the curved wall, half way along it.
  const hit = nearestWall(r, P(5000, 7950))!;
  expect(hit.index).toBe(2);
  expect(hit.distance).toBeLessThan(60);
  expect(hit.along / hit.length).toBeCloseTo(0.5, 2);
  expect(Math.round(hit.length / 10)).toBe(Math.round(wallRuns(r)[2]! / 10));
  // Straight walls only: the nearest of those instead.
  expect(nearestWall(r, P(5000, 7950), 'straight')!.index).not.toBe(2);
  // A door there is turned down, and says why; on a straight wall it goes in as ever.
  expect(placeOpening(r, P(5000, 7950), 900, 600)).toEqual({ ok: false, index: 2, reason: 'curved' });
  expect(placeOpening(r, P(5000, 50), 900, 600)).toMatchObject({ ok: true, index: 0, cornerId: 'c0', offset: 5000 });
  expect(wallAnchorAt(r, P(5000, 7950), 600)).toBeNull();
  expect(wallAnchorAt(r, P(5000, 50), 600)).toMatchObject({ wallStartCornerId: 'c0', offset: 5000 });
});

test('the inside face of a curved wall is a curve: the layout check and wall snapping follow it', () => {
  const out = room({ c2: { curve: 1000 as Mm } });
  const inner = innerOutline(out)!;
  expect(inner.length).toBeGreaterThan(8);
  // In the bow is in the room; with the wall straight it would be outside it.
  expect(pointInPolygon(P(5000, 7700), inner)).toBe(true);
  expect(pointInPolygon(P(5000, 7700), innerOutline(room())!)).toBe(false);
  expect(layoutIssues(plan(out, [item('table', 5000, 7300, 1000, 600)]), 0)).toEqual([]);
  expect(layoutIssues(plan(room(), [item('table', 5000, 7300, 1000, 600)]), 0).map((i) => i.kind)).toEqual(['wall']);
  // Bowed into the room, the wall is in the way where a straight one would not be.
  const into = room({ c2: { curve: -1000 as Mm } });
  expect(layoutIssues(plan(into, [item('table', 5000, 6300, 1000, 600)]), 0).map((i) => i.kind)).toEqual(['wall']);
  expect(layoutIssues(plan(room(), [item('table', 5000, 6300, 1000, 600)]), 0)).toEqual([]);

  // Something put against the curve stands on it, turned the way the wall runs there.
  const snap = snapToWall(out, P(5000, 7700), 400)!;
  expect(snap.position.y).toBeGreaterThan(7600);
  expect(snap.position.y).toBeLessThan(8000);
  // There is no "middle of the wall" to centre on along a curve; along a straight wall there is.
  expect(centreOnWallMove(out, { position: snap.position, size: { width: 1000, depth: 400 }, rotation: snap.rotation })).toBeNull();
  const top = snapToWall(out, P(3000, 300), 400)!;
  expect(centreOnWallMove(out, { position: top.position, size: { width: 1000, depth: 400 }, rotation: top.rotation })).toMatchObject({ dx: 2000, edgeIndex: 0 });
});

test('a wall after a curved one is measured between its own corners in the elevations', () => {
  // The left wall (c3 → c0) comes after the curved bottom wall: its inside face still runs between the top and bottom walls' faces.
  const r = room({ c2: { curve: 1000 as Mm } });
  const dims = wallDims(plan(r), 3)!;
  const straight = wallDims(plan(room()), 3)!;
  expect(dims.end - dims.start).toBeGreaterThan(6800);
  expect(Math.abs(dims.end - dims.start - (straight.end - straight.start))).toBeLessThan(80);
});

test('a curved open side is one way in, across the middle of its curve; the proposal stays in the room', () => {
  const r = room({ c2: { curve: 1000 as Mm, transparent: true } });
  const ways = entrances(r);
  expect(ways).toHaveLength(1);
  expect(ways[0]!.center.x).toBeCloseTo(5000, 3);
  expect(ways[0]!.center.y).toBeCloseTo(8000, 3);
  const { inventory } = proposeLayout(plan(r), { aisle: 900, style: 'brand', wallRacks: true });
  expect(inventory.length).toBeGreaterThan(3);
  // Nothing in a wall or out of the room, with the room's real shape.
  expect(layoutIssues(plan(r, inventory), 0).filter((i) => i.kind === 'wall')).toEqual([]);
});

// ---- rounding a corner ----

import { bowForRadius, fillet } from '@/geometry/curve';

test('a corner is rounded with a curve that runs smoothly into both walls', () => {
  // A square corner at (0, 0): walls along +x and +y. Radius 1000.
  const f = fillet(P(5000, 0), P(0, 0), P(0, 4000), 1000)!;
  near(f.a, 1000, 0);
  near(f.b, 0, 1000);
  expect(f.tangent).toBeCloseTo(1000, 6);
  // A quarter circle: its middle is r(1 − √½) from the straight line between its ends.
  expect(f.bow).toBeCloseTo(1000 * (1 - Math.SQRT1_2), 6);
  // The largest that fits takes up all of the shorter wall.
  expect(f.largest).toBeCloseTo(4000, 6);
  // The arc through a and b with that bow, towards the corner, has the radius asked for and touches both walls.
  const arc = arcThrough(f.a, f.b, f.bow, -Math.SQRT1_2, -Math.SQRT1_2);
  expect(arc.radius).toBeCloseTo(1000, 6);
  near(arc.centre, 1000, 1000);
  expect(arc.length).toBeCloseTo((Math.PI / 2) * 1000, 4);
  // It leaves a along the wall: straight towards the corner there.
  expect(Math.abs(arcAt(arc, 0).ux)).toBeCloseTo(1, 6);

  // A wider corner (135° between the walls) needs less of each wall for the same radius.
  const wide = fillet(P(5000, 0), P(0, 0), P(-3000, 3000), 1000)!;
  expect(wide.tangent).toBeCloseTo(1000 / Math.tan((135 * Math.PI) / 360), 6);
  expect(wide.bow).toBeLessThan(f.bow);
  // Walls that run straight on have no corner to round; nor has no radius.
  expect(fillet(P(-1000, 0), P(0, 0), P(1000, 0), 500)).toBeNull();
  expect(fillet(P(5000, 0), P(0, 0), P(0, 4000), 0)).toBeNull();
});

test('a wall as an arc of a given radius: its bow, and a half circle at most', () => {
  expect(bowForRadius(10000, 13000)).toBeCloseTo(1000, 6);
  expect(bowForRadius(2000, 1000)).toBeCloseTo(1000, 6);
  // A radius too small to reach from corner to corner is the half circle.
  expect(bowForRadius(2000, 400)).toBeCloseTo(1000, 6);
});
