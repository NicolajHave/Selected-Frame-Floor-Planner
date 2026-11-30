import { test, expect } from '@playwright/test';
import { cornerAngles } from '@/geometry/corners';
import { wallLengths } from '@/geometry/walls';
import { MIN_WALL, slideWall } from '@/geometry/wallSlide';
import { fixturesAgainstWall, moveWall, snapWallMove } from '@/lib/wallMove';
import type { Corner } from '@/model/geometry';
import type { InventoryItem, Opening, RoomPolygon } from '@/model/objects';
import type { Project } from '@/model/project';
import type { Mm, Radians } from '@/model/units';

const outline = (pts: [number, number][]): Corner[] => pts.map(([x, y], i) => ({ id: `c${i}`, point: { x: x as Mm, y: y as Mm } }));
const points = (corners: Corner[]) => corners.map((c) => [Math.round(c.point.x * 10) / 10, Math.round(c.point.y * 10) / 10]);
const near = (got: number[], want: number[]) => {
  expect(got).toHaveLength(want.length);
  got.forEach((v, i) => expect(v, `number ${i + 1}`).toBeCloseTo(want[i]!, 1));
};
const IDS = ['new-start', 'new-end'] as const;

// 10 × 7 m, as it is drawn on the plan: wall 1 along the top, wall 2 down the right side.
const rect = outline([[0, 0], [10000, 0], [10000, 7000], [0, 7000]]);

test('a wall of a rectangle slides in or out; the walls beside it grow or shrink', () => {
  // The top wall runs to the right: to its left is up the plan, out of the room.
  const out = slideWall(rect, true, 0, -500, IDS)!;
  expect(points(out.corners)).toEqual([[0, -500], [10000, -500], [10000, 7000], [0, 7000]]);
  near(wallLengths(out.corners, true), [10000, 7500, 10000, 7500]);
  expect(out).toMatchObject({ index: 0, moved: -500, startShift: 0, added: {}, removed: {} });
  // The wall beside it starts at the corner that moved: 500 further back along it.
  expect(out.nextShift).toBeCloseTo(-500, 6);
  const inwards = slideWall(rect, true, 0, 800, IDS)!;
  expect(points(inwards.corners)).toEqual([[0, 800], [10000, 800], [10000, 7000], [0, 7000]]);
  near(cornerAngles(inwards.corners, true), [90, 90, 90, 90]);
  // The last wall ends in the first corner.
  const left = slideWall(rect, true, 3, -400, IDS)!;
  expect(points(left.corners)).toEqual([[-400, 0], [10000, 0], [10000, 7000], [-400, 7000]]);
  expect(left.index).toBe(3);
  // No wall, no move.
  expect(slideWall(rect, true, 4, 100, IDS)).toBeNull();
  expect(slideWall(rect, true, 0, 0, IDS)).toBeNull();
});

test('slanting neighbours are followed along their own lines: every corner keeps its angle', () => {
  // The top is 10 m, the bottom 14 m: the sides lean outwards.
  const trapezium = outline([[0, 0], [10000, 0], [12000, 6000], [-2000, 6000]]);
  const before = cornerAngles(trapezium, true);
  const slid = slideWall(trapezium, true, 0, 600, IDS)!;
  expect(points(slid.corners)).toEqual([[-200, 600], [10200, 600], [12000, 6000], [-2000, 6000]]);
  near(cornerAngles(slid.corners, true), before);
  // Its start went 200 back along the wall; the next wall's start 632 along that wall.
  expect(slid.startShift).toBeCloseTo(-200, 6);
  expect(slid.nextShift).toBeCloseTo(Math.hypot(200, 600), 6);
  // Out the other way the wall gets shorter, and the angles hold just the same.
  const outwards = slideWall(trapezium, true, 0, -1500, IDS)!;
  near(wallLengths(outwards.corners, true).slice(0, 1), [9000]);
  near(cornerAngles(outwards.corners, true), before);
  // An L: the wall in the inner corner moves, and the two walls it meets take it up.
  const ell = outline([[0, 0], [6000, 0], [6000, 3000], [3000, 3000], [3000, 6000], [0, 6000]]);
  const step = slideWall(ell, true, 2, 500, IDS)!;
  expect(points(step.corners)).toEqual([[0, 0], [6000, 0], [6000, 2500], [3000, 2500], [3000, 6000], [0, 6000]]);
  near(cornerAngles(step.corners, true), cornerAngles(ell, true));
});

test('it stops before a wall runs out', () => {
  // The sides are 7 m: the top wall can come down until 50 mm of them is left.
  const most = slideWall(rect, true, 0, 9000, IDS)!;
  expect(most.moved).toBeCloseTo(7000 - MIN_WALL, 6);
  near(wallLengths(most.corners, true), [10000, MIN_WALL, 10000, MIN_WALL]);
  // A triangle's side moving towards the far corner: all three get shorter, and the two beside it are down to 50 mm first.
  const triangle = outline([[0, 0], [6000, 0], [3000, 3000]]);
  const up = slideWall(triangle, true, 0, 5000, IDS)!;
  near(wallLengths(up.corners, true), [MIN_WALL * Math.SQRT2, MIN_WALL, MIN_WALL]);
  near(cornerAngles(up.corners, true), cornerAngles(triangle, true));
  // Away from it there is nothing to stop it.
  expect(slideWall(triangle, true, 0, -5000, IDS)!.moved).toBe(-5000);
});

test('a stretch of a straight wall slides out as a bay: the old corners stay and two short walls are added', () => {
  // Two corners added on the top wall: its middle stretch is wall 2.
  const room = outline([[0, 0], [3000, 0], [7000, 0], [10000, 0], [10000, 7000], [0, 7000]]);
  const bay = slideWall(room, true, 1, -800, IDS)!;
  expect(points(bay.corners)).toEqual([[0, 0], [3000, 0], [3000, -800], [7000, -800], [7000, 0], [10000, 0], [10000, 7000], [0, 7000]]);
  expect(bay.corners.map((c) => c.id)).toEqual(['c0', 'c1', 'new-start', 'new-end', 'c2', 'c3', 'c4', 'c5']);
  expect(bay).toMatchObject({ index: 2, moved: -800, startShift: 0, nextShift: 0, added: { start: 'new-start', end: 'new-end' } });
  near(cornerAngles(bay.corners, true), [90, 270, 90, 90, 270, 90, 90, 90]);
  // Too little to make a wall of: nothing happens.
  expect(slideWall(room, true, 1, -30, IDS)).toBeNull();
  // Straight on at one end only: a corner is added there, the other end follows its neighbour.
  const half = slideWall(room, true, 0, -600, IDS)!;
  expect(points(half.corners)).toEqual([[0, -600], [3000, -600], [3000, 0], [7000, 0], [10000, 0], [10000, 7000], [0, 7000]]);
  expect(half).toMatchObject({ index: 0, added: { end: 'new-end' } });
  // The last wall of the outline, with the first corner on a straight run: the new corner closes the outline.
  const turned = outline([[5000, 0], [10000, 0], [10000, 7000], [0, 7000], [0, 0]]);
  const last = slideWall(turned, true, 4, -600, IDS)!;
  expect(points(last.corners)).toEqual([[5000, -600], [5000, 0], [10000, 0], [10000, 7000], [0, 7000], [0, -600]]);
  expect(last.index).toBe(5);
  expect(last.corners[0]!.id).toBe('new-end');
});

test('a bay slid back into line with the wall is gone again', () => {
  const room = outline([[0, 0], [3000, 0], [7000, 0], [10000, 0], [10000, 7000], [0, 7000]]);
  const bay = slideWall(room, true, 1, -800, IDS)!.corners;
  const OTHER = ['x', 'y'] as const;
  // Back the 800: its two sides go, and the corners on the straight wall are what is left.
  const back = slideWall(bay, true, 2, 800, OTHER)!;
  expect(back.corners).toEqual(room);
  expect(back).toMatchObject({ index: 1, moved: 800, startShift: 0, added: {}, removed: { start: 'new-start', end: 'new-end' } });
  // It goes no further than that, and nearly there is there.
  expect(slideWall(bay, true, 2, 2500, OTHER)!.corners).toEqual(room);
  expect(slideWall(bay, true, 2, 770, OTHER)!.corners).toEqual(room);
  // Short of it, it is a shallower bay.
  const shallow = slideWall(bay, true, 2, 700, OTHER)!;
  expect(points(shallow.corners).slice(1, 5)).toEqual([[3000, 0], [3000, -100], [7000, -100], [7000, 0]]);
  expect(shallow.removed).toEqual({});
  // The inner wall of an L slid all the way down: the step is gone, and the room is a rectangle.
  const ell = outline([[0, 0], [6000, 0], [6000, 3000], [3000, 3000], [3000, 6000], [0, 6000]]);
  const flat = slideWall(ell, true, 2, -3500, OTHER)!;
  expect(points(flat.corners)).toEqual([[0, 0], [6000, 0], [6000, 6000], [3000, 6000], [0, 6000]]);
  expect(flat).toMatchObject({ index: 2, moved: -3000, removed: { end: 'c3' } });
  // A rectangle's wall meets no run going its own way: it stops short of the wall opposite, as ever.
  expect(slideWall(rect, true, 0, 9000, OTHER)!.removed).toEqual({});
});

test('an outline that is not closed: its loose ends just move with the wall', () => {
  const open = outline([[0, 0], [5000, 0], [5000, 4000]]);
  const first = slideWall(open, false, 0, 500, IDS)!;
  expect(points(first.corners)).toEqual([[0, 500], [5000, 500], [5000, 4000]]);
  const second = slideWall(open, false, 1, 300, IDS)!;
  expect(points(second.corners)).toEqual([[0, 0], [4700, 0], [4700, 4000]]);
  expect(slideWall(open, false, 2, 300, IDS)).toBeNull();
  // One wall alone.
  expect(points(slideWall(open.slice(0, 2), false, 0, -250, IDS)!.corners)).toEqual([[0, -250], [5000, -250]]);
});

// ---- the plan round the wall ----

const opening = (id: string, corner: string, offset: number, width = 1000): Opening => ({
  id,
  kind: 'window',
  wallStartCornerId: corner,
  offset: offset as Mm,
  width: width as Mm,
  height: 2100 as Mm,
  sillHeight: 900 as Mm,
  hinge: 'start',
  swing: 'in',
});
const fixture = (id: string, x: number, y: number, more: Partial<InventoryItem> = {}): InventoryItem => ({
  id,
  type: 'inventory',
  name: id,
  position: { x: x as Mm, y: y as Mm },
  size: { width: 1400 as Mm, depth: 500 as Mm, height: 2288 as Mm },
  rotation: 0 as Radians,
  ...more,
});
const plan = (corners: Corner[], more: Partial<RoomPolygon> = {}, rest: Partial<Project> = {}): Project => ({
  schemaVersion: 1,
  id: 'p',
  name: 'Plan',
  createdAt: '',
  updatedAt: '',
  units: 'mm',
  room: { id: 'room', corners, closed: true, wallThickness: 120 as Mm, wallHeight: 2800 as Mm, openings: [], ...more },
  pillars: [],
  inventory: [],
  ...rest,
});

test('outwards is away from the room, whichever way round it was drawn', () => {
  const a = moveWall(plan(rect), 'c0', 500, IDS)!;
  expect(points(a.room.corners)).toEqual([[0, -500], [10000, -500], [10000, 7000], [0, 7000]]);
  expect(a).toMatchObject({ wallId: 'c0', moved: 500 });
  // Drawn the other way round, the wall along the top starts at the third corner.
  const b = moveWall(plan([...rect].reverse()), 'c1', 500, IDS)!;
  expect(points(b.room.corners)).toEqual([[0, 7000], [10000, 7000], [10000, -500], [0, -500]]);
  expect(moveWall(plan(rect), 'c0', -9000, IDS)!.moved).toBeCloseTo(-(7000 - MIN_WALL), 6);
  expect(moveWall(plan(rect), 'nowhere', 500, IDS)).toBeNull();
  expect(moveWall({ ...plan(rect), room: null }, 'c0', 500, IDS)).toBeNull();
});

test('doors, windows and wall points stay where they are in the shop', () => {
  const trapezium = outline([[0, 0], [10000, 0], [12000, 6000], [-2000, 6000]]);
  const project = plan(
    trapezium,
    { openings: [opening('top', 'c0', 4000), opening('right', 'c1', 3000), opening('left', 'c3', 2000)], walls: { c0: { color: '#A8B399' } } },
    { electrical: [{ id: 'socket', kind: 'socket', wallStartCornerId: 'c1', offset: 1500 as Mm, height: 300 as Mm }, { id: 'box', kind: 'floor-box', position: { x: 1 as Mm, y: 2 as Mm }, height: 0 as Mm }] as Project['electrical'] },
  );
  // 600 mm in: the top wall's start goes 200 to the left, the right wall's start 632 along it.
  const moved = moveWall(project, 'c0', -600, IDS)!;
  const by = Object.fromEntries(moved.room.openings.map((o) => [o.id, o.offset]));
  expect(by.top).toBeCloseTo(4200, 6);
  expect(by.right).toBeCloseTo(3000 - Math.hypot(200, 600), 6);
  // The left wall still starts in the same corner.
  expect(by.left).toBe(2000);
  expect(moved.electrical![0]!.offset).toBeCloseTo(1500 - Math.hypot(200, 600), 6);
  expect(moved.electrical![1]).toEqual(project.electrical![1]);
  expect(moved.room.walls).toEqual({ c0: { color: '#A8B399' } });
  // What no longer fits is kept on its wall.
  const squeezed = moveWall(plan(rect, { openings: [opening('side', 'c1', 6000)] }), 'c0', -6500, IDS)!;
  expect(squeezed.room.openings[0]!.offset).toBe(250);
});

test('a bay takes the wall’s windows and looks with it', () => {
  const room = outline([[0, 0], [3000, 0], [7000, 0], [10000, 0], [10000, 7000], [0, 7000]]);
  const project = plan(room, { openings: [opening('w', 'c1', 2000), opening('next', 'c2', 1500)], walls: { c1: { height: 2400 as Mm } } });
  const bay = moveWall(project, 'c1', 800, IDS)!;
  expect(bay.wallId).toBe('new-start');
  expect(bay.room.openings.map((o) => [o.id, o.wallStartCornerId, o.offset])).toEqual([['w', 'new-start', 2000], ['next', 'c2', 1500]]);
  expect(bay.room.walls).toEqual({ c1: { height: 2400 }, 'new-start': { height: 2400 }, 'new-end': { height: 2400 } });
  // Back in line: the wall starts at its old corner again, with its window and its own height.
  const back = moveWall({ ...project, room: bay.room }, 'new-start', -800, ['x', 'y'])!;
  expect(back.wallId).toBe('c1');
  expect(back.room.corners).toEqual(room);
  expect(back.room.openings.map((o) => [o.id, o.wallStartCornerId, o.offset])).toEqual([['w', 'c1', 2000], ['next', 'c2', 1500]]);
  expect(back.room.walls).toEqual({ c1: { height: 2400 } });
});

test('fixtures standing against the wall go with it; the others, and locked ones, stay', () => {
  const project = plan(rect, {}, {
    inventory: [
      // A wall unit with its back at the top wall's inside face (60 mm in).
      fixture('unit', 3000, 60 + 250),
      // A logo hung on it: 20 mm deep.
      fixture('logo', 6000, 70, { size: { width: 1200 as Mm, depth: 20 as Mm, height: 225 as Mm } }),
      // A rack standing with its end to the wall.
      fixture('rack', 8000, 60 + 700, { rotation: (Math.PI / 2) as Radians }),
      fixture('locked', 1200, 60 + 250, { locked: true }),
      // Half a metre off the wall, and one in the middle of the floor.
      fixture('near', 5000, 60 + 250 + 500),
      fixture('table', 5000, 3500),
      // Against the right-hand wall: another wall's business.
      fixture('side', 10000 - 60 - 250, 3000, { rotation: (Math.PI / 2) as Radians }),
    ],
  });
  expect(fixturesAgainstWall(project, 0).map((f) => f.id)).toEqual(['unit', 'logo', 'rack', 'locked']);
  expect(fixturesAgainstWall(project, 1).map((f) => f.id)).toEqual(['side']);
  const moved = moveWall(project, 'c0', 400, IDS)!;
  expect(moved.followed).toBe(3);
  expect(Object.fromEntries(moved.inventory.map((f) => [f.id, [f.position.x, f.position.y]]))).toEqual({
    unit: [3000, -90],
    logo: [6000, -330],
    rack: [8000, 360],
    locked: [1200, 310],
    near: [5000, 810],
    table: [5000, 3500],
    side: [9690, 3000],
  });
});

test('with the grid on, a wall along the grid lands on a grid line; a slanting one moves in whole steps', () => {
  const off = plan(outline([[0, 30], [10000, 30], [10000, 7000], [0, 7000]])).room!;
  // The top wall lies at y = 30: 480 out would be y = −450, and the nearest line is −500.
  expect(snapWallMove(off, 0, 480, 100)).toBe(530);
  expect(snapWallMove(off, 0, -40, 100)).toBe(-70);
  const slanting = plan(outline([[0, 0], [10000, 2000], [10000, 7000], [0, 7000]])).room!;
  expect(snapWallMove(slanting, 0, 480, 100)).toBe(500);
  expect(snapWallMove(slanting, 9, 480, 100)).toBe(480);
});
