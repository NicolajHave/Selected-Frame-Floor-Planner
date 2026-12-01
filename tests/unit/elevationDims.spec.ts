import { test, expect } from '@playwright/test';
import { wallDims } from '@/lib/elevationDims';
import type { Project } from '@/model/project';
import type { InventoryItem, Opening } from '@/model/objects';
import type { Mm, Radians } from '@/model/units';

const P = (x: number, y: number) => ({ x: x as Mm, y: y as Mm });

function item(id: string, assetRef: string, x: number, y: number, [w, d, h]: number[]): InventoryItem {
  return { id, type: 'inventory', name: id, assetRef, position: P(x, y), size: { width: w as Mm, depth: d as Mm, height: h as Mm }, rotation: 0 as Radians };
}

const door: Opening = { id: 'd', kind: 'door', wallStartCornerId: 'c0', offset: 7000 as Mm, width: 900 as Mm, height: 2100 as Mm, sillHeight: 0 as Mm, hinge: 'start', swing: 'in' };

// 10 × 7 m, walls 120 thick: the inside is 9880 × 6880. Wall 1 runs along the top (y = 0).
const project = (inventory: InventoryItem[], openings: Opening[] = [door]): Project => ({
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
  pillars: [],
  inventory,
});

const lengths = (segments: { from: number; to: number; solid: boolean }[]) => segments.map((s) => `${s.solid ? '#' : '.'}${Math.round(s.to - s.from)}`);

test('a wall is measured along its inside face, between its neighbours', () => {
  const d = wallDims(project([], []), 0)!;
  expect([d.start, d.end]).toEqual([60, 9940]);
  expect(d.rows).toEqual([{ kind: 'wall', segments: [{ from: 60, to: 9940, solid: false }] }]);
  // The side wall: 7 m corner to corner, 6880 between the walls.
  const side = wallDims(project([], []), 1)!;
  expect(side.end - side.start).toBe(6880);
  expect(wallDims(project([], []), 9)).toBeNull();
});

test('fixtures against the wall and the gaps between them add up to the wall', () => {
  const p = project([
    // Two wall units side by side from the corner, flush against the wall's face (y = 60).
    item('a', '105-99-004', 60 + 753, 60 + 258.5, [1506, 517, 2288]),
    item('b', '105-99-004', 60 + 1506 + 753, 60 + 258.5, [1506, 517, 2288]),
    // A third further along, and a logo hung over it: one stretch, as wide as the unit.
    item('c', '105-99-004', 6000, 60 + 258.5, [1506, 517, 2288]),
    item('logo', '105-13-001', 6000, 70, [1200, 20, 225]),
    // In the middle of the room, and against another wall: neither is on this wall's line.
    item('rack', '105-06-001', 5000, 3500, [1310, 500, 1758]),
    item('other', '105-99-004', 9000, 6940 - 258.5, [1506, 517, 2288]),
  ]);
  const d = wallDims(p, 0)!;
  expect(d.rows.map((r) => r.kind)).toEqual(['openings', 'fixtures', 'wall']);
  // Side by side stays two measures; the run starts at the corner with no gap before it.
  expect(lengths(d.rows[1]!.segments)).toEqual(['#1506', '#1506', '.2175', '#1506', '.3187']);
  expect(d.rows[1]!.segments.reduce((n, s) => n + s.to - s.from, 0)).toBe(9880);
  // The door: 900 wide, its middle 7 m from the wall's corner.
  expect(lengths(d.rows[0]!.segments)).toEqual(['.6490', '#900', '.2490']);
  // The far wall has its own unit and no door.
  const far = wallDims(p, 2)!;
  expect(far.rows.map((r) => r.kind)).toEqual(['fixtures', 'wall']);
  expect(lengths(far.rows[0]!.segments)).toEqual(['.187', '#1506', '.8187']);
});

test('what overlaps is one stretch; what sticks out past the wall is cut at its end', () => {
  const p = project(
    [
      item('a', '105-99-004', 2000, 60 + 258.5, [1506, 517, 2288]),
      item('b', '105-99-004', 2600, 60 + 258.5, [1506, 517, 2288]), // overlaps a by 906
      item('past', '105-99-004', 9900, 60 + 258.5, [1506, 517, 2288]), // runs 713 past the inside corner
    ],
    [],
  );
  const d = wallDims(p, 0)!;
  expect(lengths(d.rows[0]!.segments)).toEqual(['.1187', '#2106', '.5794', '#793']);
});

test('the stretches are whole millimetres and add up to the wall, also where things stand on half ones', () => {
  const p = project([item('a', '105-99-004', 2000.5, 60 + 258.5, [1506, 517, 2288]), item('b', '105-99-004', 6000.4, 60 + 258.5, [1505, 517, 2288])], []);
  const row = wallDims(p, 0)!.rows[0]!.segments;
  for (const s of row) expect(Number.isInteger(s.from) && Number.isInteger(s.to)).toBe(true);
  expect(row.reduce((n, s) => n + (s.to - s.from), 0)).toBe(9880);
  expect(row[0]!.from).toBe(60);
  expect(row.at(-1)!.to).toBe(9940);
});
