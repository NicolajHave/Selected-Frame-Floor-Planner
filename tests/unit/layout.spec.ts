import { test, expect } from '@playwright/test';
import { convexOverlap, outlineGap, pointInPolygon, rayHit } from '@/geometry/footprint';
import { clearanceGuides, innerOutline, layoutIssues, moveForDistance } from '@/lib/layout';
import { footprint, rectCorners, roundOutline } from '@/geometry/transform';
import type { Project } from '@/model/project';
import type { InventoryItem, Opening, Pillar } from '@/model/objects';
import type { Mm, Radians } from '@/model/units';

const P = (x: number, y: number) => ({ x: x as Mm, y: y as Mm });
const box = (cx: number, cy: number, w: number, d: number, rot = 0) =>
  rectCorners(P(cx, cy), { width: w as Mm, depth: d as Mm }, rot as Radians);

function item(id: string, x: number, y: number, w: number, d: number, extra: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id,
    type: 'inventory',
    name: id,
    position: P(x, y),
    size: { width: w as Mm, depth: d as Mm, height: 1800 as Mm },
    rotation: 0 as Radians,
    ...extra,
  };
}

function project(inventory: InventoryItem[], openings: Opening[] = [], pillars: Pillar[] = []): Project {
  return {
    schemaVersion: 1,
    id: 'p',
    name: 'Test',
    createdAt: '',
    updatedAt: '',
    units: 'mm',
    room: {
      id: 'r',
      closed: true,
      wallThickness: 120 as Mm,
      wallHeight: 2700 as Mm,
      corners: [P(0, 0), P(10000, 0), P(10000, 7000), P(0, 7000)].map((point, i) => ({ id: `c${i}`, point })),
      openings,
    },
    pillars,
    inventory,
  };
}

test.describe('footprint geometry', () => {
  test('overlap: touching is not overlapping, rotated boxes are handled', () => {
    expect(convexOverlap(box(0, 0, 1000, 1000), box(1000, 0, 1000, 1000))).toBe(false);
    expect(convexOverlap(box(0, 0, 1000, 1000), box(900, 0, 1000, 1000))).toBe(true);
    // A 45° box (half-diagonal 283 mm) whose corner reaches past x = 500.
    expect(convexOverlap(box(0, 0, 1000, 1000), box(750, 0, 400, 400, Math.PI / 4))).toBe(true);
    expect(convexOverlap(box(0, 0, 1000, 1000), box(800, 0, 400, 400, Math.PI / 4))).toBe(false);
  });

  test('outlineGap returns the distance and closest points', () => {
    const g = outlineGap(box(0, 0, 1000, 1000), box(2000, 0, 1000, 1000));
    expect(g.distance).toBeCloseTo(1000);
    expect(g.from.x).toBeCloseTo(500);
    expect(g.to.x).toBeCloseTo(1500);
  });

  test('pointInPolygon and rayHit', () => {
    const sq = box(0, 0, 2000, 2000);
    expect(pointInPolygon(P(0, 0), sq)).toBe(true);
    expect(pointInPolygon(P(1500, 0), sq)).toBe(false);
    expect(rayHit(P(0, 0), 1, 0, [[P(700, -100), P(700, 100)]])).toBeCloseTo(700);
    expect(rayHit(P(0, 0), -1, 0, [[P(700, -100), P(700, 100)]])).toBe(Infinity);
  });
});

test('innerOutline sits half a wall inside', () => {
  const inner = innerOutline(project([]).room!)!;
  expect(inner.map((p) => [Math.round(p.x), Math.round(p.y)])).toEqual([
    [60, 60], [9940, 60], [9940, 6940], [60, 6940],
  ]);
});

test.describe('layoutIssues', () => {
  test('a clean layout has no issues', () => {
    expect(layoutIssues(project([item('a', 3000, 3000, 1300, 500), item('b', 6000, 3000, 1300, 500)]))).toEqual([]);
  });

  test('overlapping objects', () => {
    const issues = layoutIssues(project([item('a', 3000, 3000, 1300, 500), item('b', 3500, 3100, 1300, 500)]));
    expect(issues.map((i) => i.kind)).toEqual(['overlap']);
    expect(issues[0]!.objectIds).toEqual(['a', 'b']);
  });

  test('object through a wall', () => {
    const issues = layoutIssues(project([item('a', 200, 3000, 1300, 500)]));
    expect(issues.map((i) => i.kind)).toEqual(['wall']);
  });

  test('flush against the wall is fine, a 400 mm gap is a narrow aisle', () => {
    expect(layoutIssues(project([item('a', 3000, 60 + 250, 1300, 500)]))).toEqual([]);
    const issues = layoutIssues(project([item('a', 3000, 3000, 1300, 500), item('b', 4700, 3000, 1300, 500)]));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: 'aisle', message: 'Only 400 mm between a and b.' });
    expect(issues[0]!.gap!.distance).toBeCloseTo(400);
  });

  test('the minimum aisle is configurable', () => {
    const p = project([item('a', 3000, 3000, 1300, 500), item('b', 5000, 3000, 1300, 500)]); // 700 mm
    expect(layoutIssues(p, 900).map((i) => i.kind)).toEqual(['aisle']);
    expect(layoutIssues(p, 600)).toEqual([]);
  });

  test('the gap between two wall racks side by side on a wall is wall, not a narrow aisle', () => {
    // Two racks of three units against the top wall, 500 mm apart.
    const rack = (id: string, x: number, extra: Partial<InventoryItem> = {}) =>
      item(id, x, 60 + 258, 4328, 517, { modules: ['105-99-005', '105-99-005', '105-99-005'], ...extra });
    expect(layoutIssues(project([rack('a', 2500), rack('b', 2500 + 4328 + 500)]))).toEqual([]);
    // A floor rack as near to a wall rack is in the way, as before …
    const floor = item('floor', 2500 + 2164 + 500 + 650, 60 + 258, 1300, 500);
    expect(layoutIssues(project([rack('a', 2500), floor])).map((i) => i.kind)).toEqual(['aisle']);
    // … and so is a wall rack round the corner, which is not beside the first but across from its end.
    const side = item('side', 10000 - 60 - 258, 2000, 2917, 517, { modules: ['105-99-005', '105-99-005'], rotation: (Math.PI / 2) as Radians });
    const near = rack('a', 10000 - 60 - 517 - 400 - 2164);
    expect(layoutIssues(project([near, side])).map((i) => i.kind)).toEqual(['aisle']);
    // Two racks that overlap are still an overlap.
    expect(layoutIssues(project([rack('a', 2500), rack('b', 2500 + 4000)])).map((i) => i.kind)).toEqual(['overlap']);
  });

  test('low items and wall-hung logos are not obstacles', () => {
    const tray = item('tray', 3000, 3000, 420, 275, { size: { width: 420 as Mm, depth: 275 as Mm, height: 28 as Mm } });
    const table = item('table', 3000, 3000, 1800, 1280);
    const logo = item('logo', 3000, 3000, 1200, 20, { assetRef: '105-13-015' });
    expect(layoutIssues(project([tray, table, logo]))).toEqual([]);
    // A screen on the wall hangs lower than a logo: it is in the way of what stands where it hangs.
    const screen = item('screen', 3000, 3000, 765, 90, { assetRef: 'wall-screen-55' });
    expect(layoutIssues(project([table, screen])).map((i) => i.kind)).toEqual(['overlap']);
  });

  test('blocking the swing of a door', () => {
    const door: Opening = {
      id: 'd', kind: 'door', wallStartCornerId: 'c0', offset: 5000 as Mm, width: 900 as Mm,
      height: 2100 as Mm, sillHeight: 0 as Mm, hinge: 'start', swing: 'in',
    };
    const issues = layoutIssues(project([item('rack', 5000, 600, 1300, 500)], [door]));
    expect(issues.map((i) => i.kind)).toContain('door');
  });
});

test('clearanceGuides measure to walls and neighbours', () => {
  const p = project([item('a', 3000, 3000, 1000, 1000), item('b', 6000, 3000, 1000, 1000)]);
  const guides = clearanceGuides(p, box(3000, 3000, 1000, 1000), 'a');
  const byDir = Object.fromEntries(
    guides.map((g) => [
      g.to.x > g.from.x ? 'right' : g.to.x < g.from.x ? 'left' : g.to.y > g.from.y ? 'down' : 'up',
      Math.round(g.distance),
    ]),
  );
  // left wall face at 60, right neighbour at 5500, top face at 60, bottom face at 6940
  expect(byDir).toEqual({ right: 2000, left: 2440, down: 3440, up: 2440 });
});

test('mannequins styled with the Iconic Table are one display: no overlap or aisle between them', () => {
  // As it is styled in the shop: two mannequins tucked into a corner of the table's outline, overlapping it and each other.
  const table = item('table', 5000, 3500, 1265, 1200, { assetRef: '105-17-007', name: 'Iconic Table' });
  const female = item('female', 4600, 2875, 444, 300, { assetRef: '112-18-001', name: 'Long Torso Female' });
  const male = item('male', 4340, 3100, 504, 300, { assetRef: '112-18-002', name: 'Long Torso Male' });
  expect(layoutIssues(project([table, female, male]))).toEqual([]);
  // Standing a little way off the table is not a "narrow aisle" either.
  const near = { ...female, position: P(5000, 2500) };
  expect(layoutIssues(project([table, near]))).toEqual([]);

  // A mannequin in any other fixture is still a problem — a Volume Table, a rack …
  const volume = item('volume', 5000, 3500, 1800, 1280, { assetRef: '105-17-001', name: 'Volume Table' });
  expect(layoutIssues(project([volume, female])).map((i) => i.kind)).toEqual(['overlap']);
  const rack = item('rack', 4600, 2875, 1310, 500, { assetRef: '105-06-001', name: 'Floor Rack 1400' });
  expect(layoutIssues(project([table, female, rack])).map((i) => i.kind).sort()).toEqual(['overlap', 'overlap']);
  // … and so is a mannequin too close to a wall.
  const atWall = { ...female, position: P(700, 3500) };
  expect(layoutIssues(project([table, atWall])).map((i) => i.kind)).toEqual(['aisle']);
});


// ---- round pillars and boxes ----

test('a round outline is measured as a circle: its outermost points are on the plan\'s axes', () => {
  const round = footprint({ position: P(3000, 3000), size: { width: 1000 as Mm, depth: 1000 as Mm }, rotation: 0.7 as Radians, shape: 'round' });
  expect(round).toHaveLength(48);
  const xs = round.map((p) => p.x);
  const ys = round.map((p) => p.y);
  // Exactly its radius either way, however it is turned.
  expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map((v) => Math.round(v * 1000) / 1000)).toEqual([2500, 3500, 2500, 3500]);
  for (const p of round) expect(Math.hypot(p.x - 3000, p.y - 3000)).toBeCloseTo(500, 6);
  // Without the shape it is its rectangle, as before.
  expect(footprint({ position: P(3000, 3000), size: { width: 1000 as Mm, depth: 600 as Mm }, rotation: 0 as Radians })).toEqual(box(3000, 3000, 1000, 600));
  // Wider than deep, it is an oval that turns with the object.
  const oval = roundOutline(P(0, 0), { width: 2000 as Mm, depth: 1000 as Mm }, (Math.PI / 2) as Radians);
  expect(Math.max(...oval.map((p) => p.y))).toBeCloseTo(1000, 6);
  expect(Math.max(...oval.map((p) => p.x))).toBeCloseTo(500, 6);
});

test('a round pillar is in the way only where it is: its corners are not there', () => {
  const pillar = (shape: 'rect' | 'round'): Pillar => ({ id: 'pil', type: 'pillar', shape, position: P(5000, 3500), size: { width: 1000 as Mm, depth: 1000 as Mm, height: 2700 as Mm }, rotation: 0 as Radians });
  // A table whose corner reaches into the pillar's square by 100 mm each way, but stays 66 mm clear of its circle.
  const table = item('table', 5900, 4400, 1000, 1000);
  expect(layoutIssues(project([table], [], [pillar('rect')]), 0).map((i) => i.kind)).toEqual(['overlap']);
  expect(layoutIssues(project([table], [], [pillar('round')]), 0)).toEqual([]);
  // Pushed in until it meets the circle, it overlaps again.
  expect(layoutIssues(project([item('table', 5800, 4300, 1000, 1000)], [], [pillar('round')]), 0).map((i) => i.kind)).toEqual(['overlap']);

  // The distances round it are from its outermost points: centre less radius, to the wall's inside face.
  const guides = clearanceGuides(project([], [], [pillar('round')]), footprint(pillar('round')), 'pil');
  const by = Object.fromEntries(guides.map((g) => [g.side, Math.round(g.distance)]));
  expect(by).toEqual({ left: 5000 - 500 - 60, right: 10000 - 60 - 5500, up: 3500 - 500 - 60, down: 7000 - 60 - 4000 });
  // A round box is measured the same way.
  const roundBox = item('box', 2000, 2000, 800, 800, { shape: 'round' });
  const round = clearanceGuides(project([roundBox]), footprint(roundBox), 'box');
  expect(Math.round(round.find((g) => g.side === 'left')!.distance)).toBe(2000 - 400 - 60);
});

test('a typed distance says how far to move: towards what it measures to when it shrinks', () => {
  const p = project([item('a', 3000, 3000, 1000, 1000), item('b', 6000, 3000, 1000, 1000)]);
  const guides = clearanceGuides(p, box(3000, 3000, 1000, 1000), 'a');
  const side = (s: string) => guides.find((g) => g.side === s)!;
  expect(side('left').distance).toBeCloseTo(2440);
  // 2440 to the left wall now; 500 wanted: 1940 to the left.
  expect(moveForDistance(side('left'), 500)).toEqual({ dx: -1940, dy: 0 });
  // 2000 to the neighbour on the right; 2500 wanted: 500 away from it.
  expect(moveForDistance(side('right'), 2500)).toEqual({ dx: -500, dy: 0 });
  expect(moveForDistance(side('right'), 900)).toEqual({ dx: 1100, dy: 0 });
  // Up the plan is towards smaller y.
  expect(moveForDistance(side('up'), 1000)).toEqual({ dx: 0, dy: -1440 });
  expect(moveForDistance(side('down'), 0).dy).toBeCloseTo(7000 - 60 - 3500, 6);
  // Less than nothing is nothing: flush against it.
  expect(moveForDistance(side('left'), -50)).toEqual({ dx: -2440, dy: 0 });
});

test('a side something stands right up against has no distance, and the other sides are not measured along its edge', () => {
  // Two racks back to back, as the proposal stands them: b touches a's lower side along all of it.
  const a = item('a', 3000, 3000, 1310, 500);
  const b = item('b', 3000, 3500, 1310, 500);
  const left = item('left', 1000, 3000, 1000, 500);
  const sidesOf = (moved: InventoryItem) =>
    Object.fromEntries(clearanceGuides(project([moved, b, left]), footprint(moved), 'a').map((g) => [g.side, Math.round(g.distance)]));
  // Nothing down: not b's depth, as if the distance were to its far side. Left is to the neighbour there, right and up to the walls.
  expect(sidesOf(a)).toEqual({ left: 3000 - 655 - 1500, right: 10000 - 60 - 3655, up: 3000 - 250 - 60 });
  // Moved 400 along its partner, it still touches it — and the distance to the left is to the neighbour, 400 more, not to the partner's end.
  expect(sidesOf({ ...a, position: P(3400, 3000) })).toEqual({ left: 3400 - 655 - 1500, right: 10000 - 60 - 4055, up: 3000 - 250 - 60 });
  // A hand's width off it, the distance down is that.
  expect(sidesOf({ ...a, position: P(3000, 2900) }).down).toBe(100);
  // Standing in it, there is none either.
  expect(sidesOf({ ...a, position: P(3000, 3100) }).down).toBeUndefined();
});
