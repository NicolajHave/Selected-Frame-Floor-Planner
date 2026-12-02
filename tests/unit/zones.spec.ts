import { test, expect } from '@playwright/test';
import { clipToConvex, cutOutConvex } from '@/geometry/clip';
import { polygonArea } from '@/geometry/polygon';
import { pointInPolygon } from '@/geometry/footprint';
import { layoutIssues } from '@/lib/layout';
import { proposeLayout } from '@/lib/autoLayout';
import { convexOverlap } from '@/geometry/footprint';
import { rectCorners } from '@/geometry/transform';
import {
  STEP_RISE,
  cleanZone,
  floorHeightAt,
  levelInWords,
  stepsInWords,
  zoneArea,
  zoneCaption,
  zoneKeepOut,
  zoneLevel,
  zoneStairs,
  zoneStepLines,
  zoneTiers,
  zoneTop,
} from '@/lib/zones';
import type { Project } from '@/model/project';
import type { FloorZone, InventoryItem, RoomPolygon } from '@/model/objects';
import type { Mm, Radians } from '@/model/units';

const P = (x: number, y: number) => ({ x: x as Mm, y: y as Mm });

const room = (pts: [number, number][]): RoomPolygon => ({
  id: 'r',
  closed: true,
  wallThickness: 120 as Mm,
  wallHeight: 2700 as Mm,
  corners: pts.map(([x, y], i) => ({ id: `c${i}`, point: P(x, y) })),
  openings: [],
});
// 10 × 7 m.
const shop = room([[0, 0], [10000, 0], [10000, 7000], [0, 7000]]);

const zone = (x: number, y: number, w: number, d: number, extra: Partial<FloorZone> = {}): FloorZone => ({
  id: 'z',
  position: P(x, y),
  size: { width: w as Mm, depth: d as Mm },
  rotation: 0 as Radians,
  ...extra,
});

const item = (id: string, x: number, y: number, w: number, d: number, extra: Partial<InventoryItem> = {}): InventoryItem => ({
  id,
  type: 'inventory',
  name: id,
  position: P(x, y),
  size: { width: w as Mm, depth: d as Mm, height: 1500 as Mm },
  rotation: 0 as Radians,
  ...extra,
});

const project = (zones: FloorZone[], inventory: InventoryItem[] = []): Project => ({
  schemaVersion: 1,
  id: 'p',
  name: 'Test',
  createdAt: '',
  updatedAt: '',
  units: 'mm',
  room: shop,
  pillars: [],
  inventory,
  zones,
});

const bounds = (pts: { x: number; y: number }[]) => [
  Math.round(Math.min(...pts.map((p) => p.x))),
  Math.round(Math.min(...pts.map((p) => p.y))),
  Math.round(Math.max(...pts.map((p) => p.x))),
  Math.round(Math.max(...pts.map((p) => p.y))),
];

test('a polygon cut by a rectangle: the part inside it, and the pieces left outside it', () => {
  const floor = shop.corners.map((c) => c.point);
  const rect = [P(6000, -500), P(11000, -500), P(11000, 3000), P(6000, 3000)];
  // Inside: only what is on the floor, however far the rectangle reaches past the walls.
  const inside = clipToConvex(floor, rect);
  expect(bounds(inside)).toEqual([6000, 0, 10000, 3000]);
  expect(polygonArea(inside)).toBeCloseTo(4000 * 3000, 3);
  // Outside: the rest of the floor, nothing of it twice.
  const pieces = cutOutConvex(floor, rect);
  expect(pieces.reduce((n, p) => n + polygonArea(p), 0)).toBeCloseTo(10000 * 7000 - 4000 * 3000, 3);
  for (const piece of pieces) expect(pointInPolygon(P(8000, 1500), piece)).toBe(false);
  expect(pieces.some((piece) => pointInPolygon(P(2000, 1500), piece))).toBe(true);
  expect(pieces.some((piece) => pointInPolygon(P(8000, 5000), piece))).toBe(true);
  // A rectangle that is nowhere on the floor cuts nothing out and has nothing inside.
  const away = [P(20000, 0), P(21000, 0), P(21000, 1000), P(20000, 1000)];
  expect(clipToConvex(floor, away)).toEqual([]);
  expect(cutOutConvex(floor, away).reduce((n, p) => n + polygonArea(p), 0)).toBeCloseTo(10000 * 7000, 3);

  // An L-shaped floor keeps its inside corner.
  const ell = [P(0, 0), P(6000, 0), P(6000, 3000), P(3000, 3000), P(3000, 6000), P(0, 6000)];
  const cut = clipToConvex(ell, [P(2000, 2000), P(7000, 2000), P(7000, 7000), P(2000, 7000)]);
  expect(polygonArea(cut)).toBeCloseTo(4000 * 1000 + 1000 * 3000, 3);
});

test('a zone lies as many steps up or down as it is given', () => {
  expect(zoneLevel(zone(0, 0, 1000, 1000))).toBe(0);
  expect(zoneLevel(zone(0, 0, 1000, 1000, { steps: 2 }))).toBe(2 * STEP_RISE);
  expect(zoneLevel(zone(0, 0, 1000, 1000, { steps: -3, rise: 150 as Mm }))).toBe(-450);
  expect(stepsInWords({ steps: 2 })).toBe('2 steps up');
  expect(stepsInWords({ steps: -1 })).toBe('1 step down');
  expect(levelInWords({ steps: 2 })).toBe('+340 mm');
  expect(levelInWords({ steps: -1, rise: 150 as Mm })).toBe('−150 mm');
  expect(zoneCaption(zone(0, 0, 1000, 1000, { steps: 2, floor: { kind: 'wood', tone: 'walnut' } }))).toEqual({
    title: 'Raised floor',
    lines: ['2 steps up · +340 mm', 'Wood · Walnut'],
  });
  expect(zoneCaption(zone(0, 0, 1000, 1000, { walkway: true, name: 'Main aisle' })).title).toBe('Main aisle');
  expect(zoneCaption(zone(0, 0, 1000, 1000, { walkway: true })).title).toBe('Walkway');
});

test('left to itself, a zone has its steps on the sides that are not at a wall', () => {
  // The back of the shop, wall to wall: only its front is open.
  const back = zone(5000, 1500, 10000, 3000, { steps: 2 });
  expect(zoneStairs(back, shop)).toEqual(['bottom']);
  // In a corner: the two sides into the shop.
  expect(zoneStairs(zone(8500, 1500, 3000, 3000, { steps: 2 }), shop)).toEqual(['bottom', 'left']);
  // In the middle of the floor: all four.
  expect(zoneStairs(zone(5000, 3500, 3000, 2000, { steps: 2 }), shop)).toEqual(['top', 'right', 'bottom', 'left']);
  // Chosen sides are kept as chosen — none at all too. Level with the floor there are none.
  expect(zoneStairs({ ...back, stairs: ['left', 'top'] }, shop)).toEqual(['top', 'left']);
  expect(zoneStairs({ ...back, stairs: [] }, shop)).toEqual([]);
  expect(zoneStairs(zone(5000, 3500, 3000, 2000), shop)).toEqual([]);
});

test('a raised zone is built of one slab per step, a tread smaller each on the sides with steps', () => {
  const z = zone(5000, 1500, 10000, 3000, { steps: 3 });
  const tiers = zoneTiers(z, shop);
  expect(tiers.map((t) => [t.from, t.to])).toEqual([[0, 170], [170, 340], [340, 510]]);
  expect(tiers.map((t) => bounds(t.outline))).toEqual([
    [0, 0, 10000, 3000],
    [0, 0, 10000, 2700],
    [0, 0, 10000, 2400],
  ]);
  // The level floor is what is left inside the steps, and the plan shows a line per step.
  expect(bounds(zoneTop(z, shop))).toEqual([0, 0, 10000, 2400]);
  expect(zoneStepLines(z, shop).map((l) => bounds(l))).toEqual([[0, 2700, 10000, 2700], [0, 2400, 10000, 2400]]);
  // How high the floor is, anywhere: the shop's floor, each step, the level part.
  const h = (x: number, y: number) => floorHeightAt([z], shop, P(x, y));
  expect([h(5000, 5000), h(5000, 2850), h(5000, 2550), h(5000, 1000)]).toEqual([0, 170, 340, 510]);

  // One step up is one slab: no steps to draw, the whole of it level.
  const one = zone(5000, 3500, 2000, 2000, { steps: 1 });
  expect(zoneTiers(one, shop)).toHaveLength(1);
  expect(zoneStepLines(one, shop)).toEqual([]);
  expect(bounds(zoneTop(one, shop))).toEqual([4000, 2500, 6000, 4500]);

  // Too small for all its steps at full depth: the steps are made shallower, and some level floor is left.
  const tight = zone(5000, 3500, 900, 900, { steps: 4 });
  const top = bounds(zoneTop(tight, shop));
  expect(top[2]! - top[0]!).toBe(300);
});

test('a lowered zone is a pit with its steps standing in it along the sides they are on', () => {
  const z = zone(5000, 5500, 4000, 3000, { steps: -3, stairs: ['top'] });
  const tiers = zoneTiers(z, shop);
  // Two steps between the floor and the pit's floor: the one at the edge is the higher.
  expect(tiers.map((t) => [t.from, t.to, ...bounds(t.outline)])).toEqual([
    [-510, -170, 3000, 4000, 7000, 4300],
    [-510, -340, 3000, 4300, 7000, 4600],
  ]);
  const h = (x: number, y: number) => floorHeightAt([z], shop, P(x, y));
  expect([h(5000, 3000), h(5000, 4100), h(5000, 4400), h(5000, 6000)]).toEqual([0, -170, -340, -510]);
  expect(bounds(zoneTop(z, shop))).toEqual([3000, 4600, 7000, 7000]);
});

test('a turned zone is measured in its own frame', () => {
  // A quarter turn: its width runs down the plan.
  const z = zone(5000, 3500, 4000, 2000, { steps: 2, stairs: ['bottom'], rotation: (Math.PI / 2) as Radians });
  expect(bounds(zoneTiers(z, shop)[0]!.outline)).toEqual([4000, 1500, 6000, 5500]);
  // Its "bottom" side now faces left on the plan: the step is there.
  expect(bounds(zoneTop(z, shop))).toEqual([4300, 1500, 6000, 5500]);
  expect(floorHeightAt([z], shop, P(4100, 3500))).toBe(170);
  expect(floorHeightAt([z], shop, P(5000, 3500))).toBe(340);
});

test('only the part of a zone that is in the shop counts', () => {
  // Dragged out past two walls.
  expect(zoneArea(zone(9000, 500, 4000, 3000), shop)).toBeCloseTo(3000 * 2000, 3);
  expect(zoneArea(zone(5000, 3500, 2000, 1000), null)).toBeCloseTo(2000 * 1000, 3);
});

test('the layout check: a fixture half on a raised floor, on its steps, or in a walkway', () => {
  const raised = zone(5000, 1500, 10000, 3000, { steps: 2 });
  const kinds = (inventory: InventoryItem[], zones = [raised]) => layoutIssues(project(zones, inventory), 0).map((i) => [i.kind, i.message]);
  // All of it on the level part, or all of it on the shop's floor: nothing to say.
  expect(kinds([item('up', 5000, 1300, 1310, 500), item('down', 5000, 5000, 1310, 500)])).toEqual([]);
  expect(kinds([item('rack', 5000, 3000, 1310, 500)])).toEqual([['level', 'rack stands across the edge of the raised floor.']]);
  expect(kinds([item('rack', 5000, 2700, 1310, 500)])).toEqual([['level', 'rack stands on the steps of the raised floor.']]);
  // A carpet is not something that stands; a named zone is called by its name.
  expect(kinds([item('carpet', 5000, 3000, 2000, 2000, { size: { width: 2000 as Mm, depth: 2000 as Mm, height: 12 as Mm } })])).toEqual([]);
  expect(kinds([item('rack', 5000, 3000, 1310, 500)], [{ ...raised, name: 'Stage' }])[0]![1]).toBe('rack stands across the edge of "Stage".');

  const walkway = zone(5000, 5000, 10000, 1500, { walkway: true });
  expect(kinds([item('table', 5000, 5600, 1800, 1280)], [walkway])).toEqual([['walkway', 'table stands in the walkway.']]);
  expect(kinds([item('table', 5000, 3000, 1800, 1280)], [walkway])).toEqual([]);
  // A zone that is only another floor is no rule to break.
  expect(kinds([item('table', 5000, 5600, 1800, 1280)], [zone(5000, 5000, 10000, 1500, { floor: { kind: 'wood' } })])).toEqual([]);
});

test('only what a zone may hold is taken from a file', () => {
  expect(cleanZone(null)).toBeNull();
  expect(cleanZone({ id: 'z', position: { x: 0, y: 0 } })).toBeNull();
  expect(cleanZone({ id: 'z', position: { x: 1, y: 2 }, size: { width: 0, depth: 100 } })).toBeNull();
  expect(
    cleanZone({
      id: 'z',
      position: { x: 1, y: 2 },
      size: { width: 3000, depth: 2000, height: 5 },
      rotation: 0.5,
      steps: 99,
      rise: 5,
      stairs: ['left', 'nowhere', 'top'],
      floor: { kind: 'wood', tone: 'walnut', extra: 1 },
      walkway: 'yes',
      evil: '<script>',
    }),
  ).toEqual({
    id: 'z',
    position: { x: 1, y: 2 },
    size: { width: 3000, depth: 2000 },
    rotation: 0.5,
    steps: 12,
    stairs: ['top', 'left'],
    floor: { kind: 'wood', tone: 'walnut' },
  });
});

test('where nothing should stand because of a zone: a walkway, the steps, a strip along each open edge', () => {
  // The back of the shop, three steps up: only its front is open — the two steps and a little either side of the edge.
  const back = zone(5000, 1500, 10000, 3000, { steps: 3 });
  expect(zoneKeepOut(back, shop).map(bounds)).toEqual([[0, 2380, 10000, 3020]]);
  // One step up in the middle of the floor: a strip along all four edges.
  expect(zoneKeepOut(zone(5000, 3500, 2000, 2000, { steps: 1 }), shop)).toHaveLength(4);
  // A walkway is kept clear altogether; a zone that is only another floor keeps nothing clear.
  expect(zoneKeepOut(zone(5000, 5000, 10000, 1500, { walkway: true }), shop).map(bounds)).toEqual([[0, 4250, 10000, 5750]]);
  expect(zoneKeepOut(zone(5000, 5000, 10000, 1500, { floor: { kind: 'wood' } }), shop)).toEqual([]);
});

test('the proposal keeps the walkways free and puts nothing across a step', () => {
  const walkway = zone(5000, 3500, 10000, 1400, { id: 'walk', walkway: true });
  const raised = zone(5000, 1000, 10000, 2000, { id: 'up', steps: 2 });
  const withDoor: RoomPolygon = { ...shop, walls: { c2: { transparent: true } } };
  const plan = { ...project([walkway, raised]), room: withDoor };
  const { inventory } = proposeLayout(plan, { aisle: 900, style: 'brand', wallRacks: true });
  expect(inventory.length).toBeGreaterThan(3);
  const proposed = { ...plan, inventory };
  expect(layoutIssues(proposed, 0).filter((i) => i.kind === 'walkway' || i.kind === 'level')).toEqual([]);
  // And without the zones something would have stood where the walkway is.
  const free = proposeLayout({ ...plan, zones: [] }, { aisle: 900, style: 'brand', wallRacks: true }).inventory;
  const strip = rectCorners(walkway.position, walkway.size, walkway.rotation);
  expect(free.some((it) => it.size.height >= 300 && convexOverlap(strip, rectCorners(it.position, it.size, it.rotation), 10))).toBe(true);
});
