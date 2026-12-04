import { test, expect } from '@playwright/test';
import { faceDepth, flatEnd, flatIndex, flatRoom, hasLinings, liningEnds, liningFace, pieceKind, roomArea, roomOutline, shellRoom, wallLining, wallNiches, wallOf } from '@/geometry/curve';
import { openingSpan } from '@/geometry/openings';
import { snapToWall } from '@/geometry/wallSnap';
import { innerOutline, layoutIssues } from '@/lib/layout';
import { polygonArea } from '@/geometry/polygon';
import type { Project } from '@/model/project';
import type { InventoryItem, Opening, RoomPolygon } from '@/model/objects';
import type { Mm, Radians } from '@/model/units';

const P = (x: number, y: number) => ({ x: x as Mm, y: y as Mm });

const opening = (id: string, kind: Opening['kind'], corner: string, offset: number, width: number, extra: Partial<Opening> = {}): Opening => ({
  id,
  kind,
  wallStartCornerId: corner,
  offset: offset as Mm,
  width: width as Mm,
  height: 2400 as Mm,
  sillHeight: 0 as Mm,
  hinge: 'start',
  swing: 'in',
  ...extra,
});

// 10 × 7 m: c0 top-left, the top wall c0 → c1, then clockwise on the screen.
const room = (walls: RoomPolygon['walls'] = {}, openings: Opening[] = [], pts: [number, number][] = [[0, 0], [10000, 0], [10000, 7000], [0, 7000]]): RoomPolygon => ({
  id: 'r',
  closed: true,
  wallThickness: 120 as Mm,
  wallHeight: 2700 as Mm,
  corners: pts.map(([x, y], i) => ({ id: `c${i}`, point: P(x, y) })),
  openings,
  walls,
});

const xy = (r: RoomPolygon) => r.corners.map((c) => [Math.round(c.point.x), Math.round(c.point.y)]);

const item = (id: string, x: number, y: number, w: number, d: number): InventoryItem => ({
  id,
  type: 'inventory',
  name: id,
  position: P(x, y),
  size: { width: w as Mm, depth: d as Mm, height: 1500 as Mm },
  rotation: 0 as Radians,
});

const plan = (r: RoomPolygon, inventory: InventoryItem[] = []): Project => ({ schemaVersion: 1, id: 'p', name: 'T', createdAt: '', updatedAt: '', units: 'mm', room: r, pillars: [], inventory });

test('an offset wall stands that far in front of its wall; the room to stand in is that much smaller', () => {
  const r = room({ c0: { lining: 200 as Mm } });
  expect(wallLining(r, 0)).toBe(200);
  expect([wallLining(r, 1), wallLining(r, 2), wallLining(r, 3)]).toEqual([0, 0, 0]);
  expect(hasLinings(r)).toBe(true);
  // At square corners its face runs on to the walls beside it: the top of the room is simply 200 further in.
  const flat = flatRoom(r);
  expect(xy(flat)).toEqual([[0, 200], [10000, 200], [10000, 7000], [0, 7000]]);
  expect(flat.corners.map((c) => c.id)).toEqual(['c0', 'c1', 'c2', 'c3']);
  expect(flatRoom(r)).toBe(flat);
  expect(flatRoom(flat)).toBe(flat);
  expect([0, 1, 2, 3].map((i) => pieceKind(r, i))).toEqual(['lining', 'wall', 'wall', 'wall']);
  // Its inside face is 200 in front of where the wall's own was.
  expect(Math.min(...innerOutline(r)!.map((p) => p.y))).toBe(260);
  expect(Math.min(...innerOutline(room())!.map((p) => p.y))).toBe(60);
  // The room as it is built is as it was: its area is the room's, the floor to stand on is less.
  expect(shellRoom(r)).toBe(r);
  expect(roomArea(r)).toBe(70e6);
  expect(polygonArea(roomOutline(r))).toBe(10000 * 6800);

  // Too thin to be one, on an open side, on a curved wall or in a room that is not closed: none.
  expect(wallLining(room({ c0: { lining: 5 as Mm } }), 0)).toBe(0);
  expect(wallLining(room({ c0: { lining: 200 as Mm, transparent: true } }), 0)).toBe(0);
  expect(wallLining(room({ c0: { lining: 200 as Mm, curve: 500 as Mm } }), 0)).toBe(0);
  expect(wallLining({ ...r, closed: false }, 0)).toBe(0);
  expect(flatRoom(room())).toEqual(room());
});

test('two offset walls meet in the corner; each is as deep as it is given', () => {
  const r = room({ c0: { lining: 200 as Mm }, c3: { lining: 300 as Mm } });
  // The left wall (c3 → c0) 300, the top 200: the corner of the room to stand in is where their faces meet.
  expect(xy(flatRoom(r))).toEqual([[300, 200], [10000, 200], [10000, 7000], [300, 7000]]);
});

test('a niche steps the offset wall back to the real wall; doors stay where they are', () => {
  const niche = opening('n', 'niche', 'c0', 5000, 1600);
  const door = opening('d', 'door', 'c0', 8000, 900, { height: 2100 as Mm });
  const r = room({ c0: { lining: 200 as Mm } }, [niche, door]);
  const flat = flatRoom(r);
  // (Its sides are drawn on their centre lines, half a wall's thickness outside it: between their faces it is the 1600 it says.)
  expect(xy(flat)).toEqual([[0, 200], [4140, 200], [4140, 0], [5860, 0], [5860, 200], [10000, 200], [10000, 7000], [0, 7000]]);
  const inside = innerOutline(r)!.map((p) => [Math.round(p.x), Math.round(p.y)]);
  expect(inside.slice(1, 5)).toEqual([[4200, 260], [4200, 60], [5800, 60], [5800, 260]]);
  // The walls as built, behind it all.
  expect(innerOutline(r, true)!.map((p) => [Math.round(p.x), Math.round(p.y)])).toEqual([[60, 60], [9940, 60], [9940, 6940], [60, 6940]]);
  expect(flat.corners.map((_, i) => pieceKind(r, i))).toEqual(['lining', 'return', 'niche', 'return', 'lining', 'wall', 'wall', 'wall']);
  expect(flat.corners.map((_, i) => wallOf(r, i))).toEqual([0, 0, 0, 0, 0, 1, 2, 3]);
  // The top wall's own stretch runs from its corner to the next wall's.
  expect([flatIndex(r, 0), flatEnd(r, 0), flatIndex(r, 1), flatEnd(r, 3)]).toEqual([0, 5, 5, 0]);
  // The niche is the outline now, not a hole; the door is in the face, where it was along the wall.
  expect(flat.openings.map((o) => o.id)).toEqual(['d']);
  const span = openingSpan(flat, flat.openings[0]!)!;
  expect([Math.round(span.center.x), Math.round(span.center.y)]).toEqual([8000, 200]);
  expect(openingSpan(r, door)!.center).toEqual(P(8000, 0));
  // What the niche is, for drawing it: from where to where, and how high.
  expect(wallNiches(r, 0)).toEqual([{ id: 'n', from: 4200, to: 5800, bottom: 0, top: 2400 }]);
  expect([faceDepth(r, 0, 1000), faceDepth(r, 0, 5000), faceDepth(r, 1, 1000)]).toEqual([200, 0, 0]);
  // One that starts above the floor is a recess in the offset wall only: the floor ends at its face.
  const high = room({ c0: { lining: 200 as Mm } }, [opening('n', 'niche', 'c0', 5000, 1600, { sillHeight: 900 as Mm, height: 2100 as Mm })]);
  expect(xy(flatRoom(high))).toEqual([[0, 200], [10000, 200], [10000, 7000], [0, 7000]]);
  expect(wallNiches(high, 0)).toEqual([{ id: 'n', from: 4200, to: 5800, bottom: 900, top: 2100 }]);
  expect(faceDepth(high, 0, 5000)).toBe(200);
  // What it takes to build: the face from side wall to side wall, less the niche and the door.
  const face = liningFace(r, 0, 2700)!;
  expect(Math.round(face.length)).toBe(10000);
  expect(face.panel).toBeCloseTo((10000 * 2700 - 1600 * 2400 - 900 * 2100) / 1e6, 6);
  expect(face.floor).toBeCloseTo(2, 6);
  expect(liningFace(r, 1, 2700)).toBeNull();
  // On a wall without an offset wall a niche is nothing.
  expect(wallNiches(room({}, [niche]), 0)).toEqual([]);
  expect(xy(flatRoom(room({}, [niche])))).toEqual([[0, 0], [10000, 0], [10000, 7000], [0, 7000]]);
});

test('at a wide corner an offset wall ends square, where its own wall ends', () => {
  // The top right corner cut off at 45°: the corners at either end of the top wall… the right one is 135° wide.
  const r = room({ c0: { lining: 200 as Mm } }, [], [[0, 0], [8000, 0], [10000, 2000], [10000, 7000], [0, 7000]]);
  const flat = flatRoom(r);
  // Square corner on the left (the face runs on to the left wall); on the right the offset wall ends square at the wall's end,
  // and the real corner is still a corner of the room.
  expect(xy(flat)).toEqual([[0, 200], [8000, 200], [8000, 0], [10000, 2000], [10000, 7000], [0, 7000]]);
  expect(flat.corners.map((c) => c.id)).toEqual(['c0', 'c1~p', 'c1', 'c2', 'c3', 'c4']);
  expect(flat.corners.map((_, i) => pieceKind(r, i))).toEqual(['lining', 'return', 'wall', 'wall', 'wall', 'wall']);
  // The slanted wall given one too: the two meet in a corner of their own; the slanted one still ends square at the far end.
  const slanted = room({ c0: { lining: 200 as Mm }, c1: { lining: 200 as Mm } }, [], [[0, 0], [8000, 0], [10000, 2000], [10000, 7000], [0, 7000]]);
  const both = flatRoom(slanted);
  expect(both.corners.map((c) => c.id)).toEqual(['c0', 'c1', 'c2~p', 'c2', 'c3', 'c4']);
  expect(xy(both)[1]).toEqual([7917, 200]);
  expect(both.corners.map((_, i) => pieceKind(slanted, i))).toEqual(['lining', 'lining', 'return', 'wall', 'wall', 'wall']);
  expect(polygonArea(roomOutline(slanted))).toBeLessThan(roomArea(slanted));
});

test('where an offset wall begins and ends: against a wall, against another offset wall, or square', () => {
  const round = (e: ReturnType<typeof liningEnds>) => e && { back: e.back.map(Math.round), front: e.front.map(Math.round), square: e.square };
  // Between two walls at right angles: from face to face of those. On the plan, from their lines.
  const one = room({ c0: { lining: 200 as Mm } });
  expect(round(liningEnds(one, 0))).toEqual({ back: [60, 9940], front: [60, 9940], square: [false, false] });
  expect(round(liningEnds(one, 0, true))).toEqual({ back: [0, 10000], front: [0, 10000], square: [false, false] });
  expect(liningEnds(one, 1)).toBeNull();
  // Two in a corner: a mitre, from where the walls' faces meet to where their own do.
  const two = room({ c0: { lining: 200 as Mm }, c3: { lining: 300 as Mm } });
  expect(round(liningEnds(two, 0))).toEqual({ back: [60, 9940], front: [360, 9940], square: [false, false] });
  expect(round(liningEnds(two, 3))).toEqual({ back: [60, 6940], front: [60, 6740], square: [false, false] });
  expect(round(liningEnds(two, 0, true))).toEqual({ back: [0, 10000], front: [360, 10000], square: [false, false] });
  // At a wide corner with a wall that has none: square, where its own wall ends.
  const wide = room({ c0: { lining: 200 as Mm } }, [], [[0, 0], [8000, 0], [10000, 2000], [10000, 7000], [0, 7000]]);
  expect(round(liningEnds(wide, 0))).toEqual({ back: [60, 8060], front: [60, 8060], square: [false, true] });
  expect(round(liningEnds(wide, 0, true))).toEqual({ back: [0, 8000], front: [0, 8000], square: [false, true] });
  // At a sharp corner it is cut along the wall beside it.
  const sharp = room({ c0: { lining: 200 as Mm } }, [], [[0, 0], [10000, 0], [7000, 3000], [7000, 7000], [0, 7000]]);
  expect(round(liningEnds(sharp, 0))).toEqual({ back: [60, 9855], front: [60, 9655], square: [false, false] });

  // An L-shaped room, the corner that sticks into it clad on both sides: the two go round it and meet.
  const ell = room({ c2: { lining: 200 as Mm }, c3: { lining: 200 as Mm } }, [], [[0, 0], [10000, 0], [10000, 4000], [6000, 4000], [6000, 7000], [0, 7000]]);
  const flat = flatRoom(ell);
  expect(flat.corners.map((c) => c.id)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'c5']);
  expect(xy(flat)).toEqual([[0, 0], [10000, 0], [10000, 3800], [5800, 3800], [5800, 7000], [0, 7000]]);
  expect(round(liningEnds(ell, 2))).toEqual({ back: [60, 4060], front: [60, 4260], square: [false, false] });
  expect(round(liningEnds(ell, 3))).toEqual({ back: [-60, 2940], front: [-260, 2940], square: [false, false] });

  // A wall in two stretches, in line: the offset wall runs on; where one stretch is deeper, there is a step.
  const line = (a: number, b: number) => room({ c0: { lining: a as Mm }, c1: { lining: b as Mm } }, [], [[0, 0], [5000, 0], [10000, 0], [10000, 7000], [0, 7000]]);
  expect(xy(flatRoom(line(200, 200)))).toEqual([[0, 200], [5000, 200], [10000, 200], [10000, 7000], [0, 7000]]);
  expect(flatRoom(line(200, 200)).corners.map((c) => c.id)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4']);
  expect(round(liningEnds(line(200, 200), 0))).toEqual({ back: [60, 5000], front: [60, 5000], square: [false, false] });
  expect(xy(flatRoom(line(300, 100)))).toEqual([[0, 300], [5000, 300], [5000, 100], [10000, 100], [10000, 7000], [0, 7000]]);
  expect(flatRoom(line(300, 100)).corners.map((c) => c.id)).toEqual(['c0', 'c1~p', 'c1', 'c2', 'c3', 'c4']);
  expect(round(liningEnds(line(300, 100), 0))).toEqual({ back: [60, 5060], front: [60, 5060], square: [false, true] });
  expect(round(liningEnds(line(300, 100), 1))).toEqual({ back: [60, 4940], front: [60, 4940], square: [false, false] });
});

test('beside a curved wall an offset wall is cut to the curve, and the room keeps a clean outline', () => {
  // The right wall bows 450 out of the room; the top wall has an offset wall.
  const bowed = (depth: number) => room({ c0: { lining: depth as Mm }, c1: { curve: 450 as Mm } });
  const r = bowed(250);
  expect(wallLining(r, 0)).toBe(250);
  const flat = flatRoom(r);
  // Its face meets the curve where the curve is, a little outside the straight line between the corners …
  const corner = flat.corners.find((c) => c.id === 'c1')!.point;
  expect(Math.round(corner.y)).toBe(250);
  expect(corner.x).toBeGreaterThan(10000);
  expect(corner.x).toBeLessThan(10000 + 80);
  // … and nothing of the room lies behind it.
  expect(Math.min(...flat.corners.map((c) => c.point.y))).toBeGreaterThanOrEqual(250 - 0.5);
  // As built, its end is cut along the curved wall: longer at its face than at the wall.
  const ends = liningEnds(r, 0)!;
  expect(ends.square).toEqual([false, false]);
  expect(ends.front[1]).toBeGreaterThan(ends.back[1] + 20);
  expect(ends.back[1]).toBeGreaterThan(9900);
  expect(ends.front[1]).toBeLessThan(10100);
  // A deep one reaches past the curve's first piece: the pieces behind it are left out, and the outline goes on round.
  const deep = flatRoom(bowed(1500));
  expect(Math.min(...deep.corners.map((c) => c.point.y))).toBeGreaterThanOrEqual(1500 - 0.5);
  expect(deep.corners.length).toBeLessThan(flatRoom(room({ c1: { curve: 450 as Mm } })).corners.length);
  const xs = deep.corners.filter((c) => c.id.startsWith('c1')).map((c) => c.point.y);
  expect(xs).toEqual([...xs].sort((a, b) => a - b));
  // The floor to stand on is the room's less the strip the offset wall stands on.
  const strip = roomArea(r) - polygonArea(roomOutline(r));
  expect(strip).toBeGreaterThan(250 * 10000);
  expect(strip).toBeLessThan(250 * 10100);
});

test('what stands at a wall stands at its offset wall — or in a niche, at the real wall', () => {
  const r = room({ c0: { lining: 200 as Mm } }, [opening('n', 'niche', 'c0', 5000, 1600)]);
  // In the offset wall is in a wall; in front of it, or in the niche, is in the room.
  const kinds = (it: InventoryItem) => layoutIssues(plan(r, [it]), 0).map((i) => i.kind);
  expect(kinds(item('a', 2000, 200, 1000, 300))).toEqual(['wall']);
  expect(kinds(item('a', 2000, 500, 1000, 300))).toEqual([]);
  expect(kinds(item('a', 5000, 250, 1400, 300))).toEqual([]);
  expect(layoutIssues(plan(room(), [item('a', 2000, 250, 1000, 300)]), 0)).toEqual([]);

  // A wall unit snaps to the offset wall's face; in the niche, to the real wall behind it.
  const onFace = snapToWall(r, P(2000, 600), 400)!;
  expect(Math.round(onFace.position.y)).toBe(200 + 60 + 200);
  const inNiche = snapToWall(r, P(5000, 500), 400)!;
  expect(Math.round(inNiche.position.y)).toBe(60 + 200);
  // Never onto the side of the niche, however near it is.
  // A fixture as wide as the niche fits in it.
  expect(kinds(item('a', 5000, 210, 1600, 300))).toEqual([]);
  expect(kinds(item('a', 5000, 210, 1700, 300))).toEqual(['wall']);
  const atSide = snapToWall(r, P(4300, 150), 400)!;
  expect(Math.round(atSide.rotation * 100)).toBe(Math.round(inNiche.rotation * 100));
});
