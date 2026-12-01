import { test, expect } from '@playwright/test';
import { pushToWalls, turnAlongWall } from '@/geometry/wallSnap';
import { centreOnWallMove } from '@/lib/wallCentre';
import { innerOutline } from '@/lib/layout';
import type { RoomPolygon } from '@/model/objects';
import type { Mm, Radians } from '@/model/units';

const P = (x: number, y: number) => ({ x: x as Mm, y: y as Mm });
// 10 × 7 m, walls 120 thick: the inside runs 60…9940 across and 60…6940 down.
const room: RoomPolygon = {
  id: 'r',
  closed: true,
  wallThickness: 120 as Mm,
  wallHeight: 2700 as Mm,
  corners: [P(0, 0), P(10000, 0), P(10000, 7000), P(0, 7000)].map((point, i) => ({ id: `c${i}`, point })),
  openings: [],
};
const inner = innerOutline(room)!;
const rack = { width: 1310, depth: 500 };
const deg = (r: number | null) => (r === null ? null : Math.round((r * 180) / Math.PI));
/** The rotation a rack at `at`, turned `rotation`, takes from the walls it touches. */
const turned = (at: { x: number; y: number }, rotation: number, size = rack) =>
  deg(turnAlongWall(inner, pushToWalls(inner, P(at.x, at.y), size, rotation, 20).faces, size, rotation));

test('a floor rack moved against a wall turns to lie along it: 90° at a wall down the plan, 0° at one across it', () => {
  // Lying across the plan, its end comes up to the left wall: it turns to 90°.
  expect(turned({ x: 60 + 655 + 10, y: 3000 }, 0)).toBe(90);
  // And at the right wall the same.
  expect(turned({ x: 9940 - 655 - 10, y: 3000 }, 0)).toBe(90);
  // Standing down the plan, its end comes up to the top wall, or the bottom one: back to 0°.
  expect(turned({ x: 4000, y: 60 + 655 + 10 }, Math.PI / 2)).toBe(0);
  expect(turned({ x: 4000, y: 6940 - 655 - 10 }, Math.PI / 2)).toBe(0);
  // Already along the wall it touches: left as it is, whichever way round it lies.
  expect(turned({ x: 4000, y: 60 + 250 + 5 }, 0)).toBeNull();
  expect(turned({ x: 4000, y: 60 + 250 + 5 }, Math.PI)).toBeNull();
  expect(turned({ x: 60 + 250 + 5, y: 3000 }, Math.PI / 2)).toBeNull();
  // In the open, nothing turns it.
  expect(turned({ x: 5000, y: 3500 }, 0)).toBeNull();
  expect(turned({ x: 5000, y: 3500 }, 0.4)).toBeNull();
  // In a corner, along one wall and with its end at the other: it stays along the one.
  expect(turned({ x: 60 + 655, y: 60 + 250 }, 0)).toBeNull();
});

test('of the two ways round it can lie, it takes the one nearer to how it was turned', () => {
  // Turned 20° it goes to 0°, turned 160° to 180°; upside down (180°) at a side wall, either is a quarter turn: 90°.
  // (Turned 20°, a 1310 × 500 rack reaches 459 mm up from its middle: here it is 10 mm short of the top wall.)
  expect(turned({ x: 4000, y: 60 + 459 + 10 }, (20 * Math.PI) / 180)).toBe(0);
  expect(turned({ x: 4000, y: 60 + 459 + 10 }, (160 * Math.PI) / 180)).toBe(180);
  expect(turned({ x: 60 + 655 + 10, y: 3000 }, Math.PI)).toBe(90);
  expect(turned({ x: 60 + 459 + 10, y: 3000 }, (250 * Math.PI) / 180)).toBe(270);
  // Something deeper than it is wide lies along the wall with its depth.
  expect(turned({ x: 4000, y: 60 + 655 + 10 }, 0, { width: 500, depth: 1310 })).toBe(90);
});

test('a fixture on a wall is centred on the wall\'s inside face; one that is not on a wall has nothing to centre on', () => {
  const unit = { width: 1506, depth: 517 };
  // On the top wall, its back on the wall's face, 2 m from the left: the middle of the inside is x = 5000.
  const onTop = { position: P(2000, 60 + 517 / 2), size: unit, rotation: 0 as Radians };
  expect(centreOnWallMove(room, onTop)).toEqual({ dx: 3000, dy: 0, edgeIndex: 0 });
  // On the right wall (turned to it): along that wall, to y = 3500.
  const onRight = { position: P(9940 - 517 / 2, 1200), size: unit, rotation: (Math.PI / 2) as Radians };
  const move = centreOnWallMove(room, onRight)!;
  expect(move.edgeIndex).toBe(1);
  expect(move.dx).toBeCloseTo(0, 6);
  expect(move.dy).toBeCloseTo(2300, 6);
  // Already in the middle: nothing to move.
  expect(centreOnWallMove(room, { ...onTop, position: P(5000, 60 + 517 / 2) })).toEqual({ dx: 0, dy: 0, edgeIndex: 0 });
  // 300 mm off the wall, or at the wall but turned otherwise: not on it.
  expect(centreOnWallMove(room, { ...onTop, position: P(2000, 60 + 517 / 2 + 300) })).toBeNull();
  expect(centreOnWallMove(room, { ...onTop, rotation: (Math.PI / 2) as Radians })).toBeNull();
  expect(centreOnWallMove(null, onTop)).toBeNull();
});
