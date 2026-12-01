import { test, expect } from '@playwright/test';
import {
  alignPositions,
  distributePositions,
  groupOf,
  membersInBox,
  regrouper,
  rotatePositions,
  tidyGroups,
  unitsOf,
  wholeGroup,
  withGroups,
} from '@/lib/group';
import { makeClip, placeClip } from '@/lib/clipboard';
import { membersInScreenBox, screenBox } from '@/render/three/boxSelect';
import type { Project } from '@/model/project';
import type { InventoryItem, Selection } from '@/model/objects';
import type { Mm, Radians } from '@/model/units';

const P = (x: number, y: number) => ({ x: x as Mm, y: y as Mm });

function item(id: string, x: number, y: number, w = 1000, d = 500): InventoryItem {
  return {
    id,
    type: 'inventory',
    name: id,
    position: P(x, y),
    size: { width: w as Mm, depth: d as Mm, height: 1800 as Mm },
    rotation: 0 as Radians,
  };
}

const project = (inventory: InventoryItem[]): Project => ({
  schemaVersion: 1,
  id: 'p',
  name: 'T',
  createdAt: '',
  updatedAt: '',
  units: 'mm',
  room: null,
  pillars: [],
  inventory,
  annotations: [{ id: 'n', position: P(9000, 9000), text: 'x' }],
});

const sel = (...ids: string[]): Selection[] => ids.map((id) => ({ kind: 'inventory', id }));

test('align edges and centres by each footprint', () => {
  const p = project([item('a', 1000, 1000), item('b', 4000, 2000, 2000), item('c', 2000, 3000)]);
  const left = alignPositions(p, sel('a', 'b', 'c'), 'left');
  // Leftmost edge is a's at 500: b (2000 wide) centres at 1500, c at 1000.
  expect([...left.values()].map((q) => q.x)).toEqual([1000, 1500, 1000]);
  const top = alignPositions(p, sel('a', 'b', 'c'), 'top');
  expect([...top.values()].map((q) => q.y)).toEqual([1000, 1000, 1000]);
  const mid = alignPositions(p, sel('a', 'b'), 'center-y');
  expect([...mid.values()].map((q) => q.y)).toEqual([1500, 1500]);
});

test('distribute leaves equal gaps between footprints', () => {
  const p = project([item('a', 500, 0), item('b', 1600, 0), item('c', 9500, 0)]);
  // Span 0..10000, three 1000-wide items: gaps of 3500.
  const out = distributePositions(p, sel('c', 'a', 'b'), 'x');
  expect(out.get('a')!.x).toBe(500);
  expect(out.get('b')!.x).toBe(5000);
  expect(out.get('c')!.x).toBe(9500);
  expect(distributePositions(p, sel('a', 'b'), 'x').size).toBe(0);
});

test('rotating a group turns it as one piece around its middle', () => {
  const p = project([item('a', 0, 0), item('b', 2000, 0)]);
  const out = rotatePositions(p, sel('a', 'b'), Math.PI / 2);
  expect(out.get('a')).toEqual({ position: { x: 1000, y: -1000 }, rotation: Math.PI / 2 });
  expect(out.get('b')).toEqual({ position: { x: 1000, y: 1000 }, rotation: Math.PI / 2 });
});

test('box select picks what has its centre inside', () => {
  const p = project([item('a', 1000, 1000), item('b', 5000, 5000)]);
  expect(membersInBox(p, { minX: 0, minY: 0, maxX: 2000, maxY: 2000 })).toEqual([{ kind: 'inventory', id: 'a' }]);
  expect(membersInBox(p, { minX: 0, minY: 0, maxX: 10000, maxY: 10000 })).toHaveLength(3); // + the note
});

// ---- groups: what is grouped is taken whole ----

const grouped = (it: InventoryItem, groupId: string): InventoryItem => ({ ...it, groupId });

test('one of a group brings the group; a group of one is no group', () => {
  const p = project([grouped(item('a', 0, 0), 'g'), grouped(item('b', 2000, 0), 'g'), item('c', 4000, 0), grouped(item('d', 6000, 0), 'lonely')]);
  p.annotations![0]!.groupId = 'g';
  // The note is in the group too: fixtures, pillars and notes group alike.
  expect(groupOf(p, { kind: 'inventory', id: 'a' })).toEqual([...sel('a', 'b'), { kind: 'note', id: 'n' }]);
  expect(groupOf(p, { kind: 'inventory', id: 'c' })).toEqual(sel('c'));
  expect(groupOf(p, { kind: 'inventory', id: 'd' })).toEqual(sel('d'));
  // Selecting b and c takes a (and the note) along, once each.
  expect(withGroups(p, sel('b', 'c'))).toEqual([...sel('a', 'b'), { kind: 'note', id: 'n' }, ...sel('c')]);
  expect(wholeGroup(p, groupOf(p, { kind: 'inventory', id: 'b' }))).toBe('g');
  expect(wholeGroup(p, sel('a', 'b'))).toBeNull(); // the note is missing
  expect(wholeGroup(p, sel('a', 'c'))).toBeNull();
  expect(wholeGroup(p, sel('d'))).toBeNull();
});

test('lining up and spacing out move a group as one piece among other things', () => {
  // a and b are a group 3000 wide (500…3500); c stands alone further down and to the right.
  const p = project([grouped(item('a', 1000, 1000), 'g'), grouped(item('b', 3000, 1400), 'g'), item('c', 6000, 4000)]);
  expect(unitsOf(p, sel('a', 'b', 'c')).map((u) => u.map((m) => m.id))).toEqual([['a', 'b'], ['c']]);
  const right = alignPositions(p, sel('a', 'b', 'c'), 'right');
  // The group's right edge (3500) goes to 6500: both members move 3000, and keep their places to each other.
  expect(right.get('a')).toEqual({ x: 4000, y: 1000 });
  expect(right.get('b')).toEqual({ x: 6000, y: 1400 });
  expect(right.get('c')).toEqual({ x: 6000, y: 4000 });
  // Two pieces are too few to space out, although three things are selected.
  expect(distributePositions(p, sel('a', 'b', 'c'), 'x').size).toBe(0);

  // The group alone: its members are tidied one by one, as before.
  expect(unitsOf(p, sel('a', 'b'))).toHaveLength(2);
  const top = alignPositions(p, sel('a', 'b'), 'top');
  expect([top.get('a')!.y, top.get('b')!.y]).toEqual([1000, 1000]);

  // Three pieces, one of them a group: equal gaps between the pieces.
  const q = project([item('a', 500, 0), grouped(item('b', 1600, 0), 'g'), grouped(item('c', 2600, 300), 'g'), item('d', 9500, 0)]);
  const out = distributePositions(q, sel('a', 'b', 'c', 'd'), 'x');
  // Span 0…10000; pieces 1000 + 2000 + 1000 wide: gaps of 3000. The group starts at 4000.
  expect(out.get('b')!.x).toBe(4500);
  expect(out.get('c')!.x).toBe(5500);
  expect(out.get('c')!.y).toBe(300);
  expect(out.get('d')!.x).toBe(9500);
});

test('copies of a group are a group of their own; what is left alone is no group', () => {
  let n = 0;
  const fresh = regrouper(() => `new${++n}`);
  expect([fresh('g'), fresh('h'), fresh('g'), fresh(undefined)]).toEqual(['new1', 'new2', 'new1', undefined]);

  const a = grouped(item('a', 0, 0), 'g');
  const b = grouped(item('b', 2000, 0), 'g');
  const c = grouped(item('c', 4000, 0), 'h'); // its mate is not copied
  const pasted = placeClip(makeClip([a, b, c], [], [])!, { x: 0 as Mm, y: 0 as Mm });
  const [pa, pb, pc] = pasted.inventory;
  expect(pa!.groupId).toBeTruthy();
  expect(pa!.groupId).not.toBe('g');
  expect(pb!.groupId).toBe(pa!.groupId);
  expect(pc!.groupId).toBeUndefined();

  const p = project([a, { ...b }, { ...c }]);
  p.inventory = p.inventory.filter((x) => x.id !== 'b');
  tidyGroups(p);
  expect(p.inventory.map((x) => x.groupId)).toEqual([undefined, undefined]);
});

test('a box drawn on the 3D view takes what shows inside it', () => {
  const p = { inventory: [item('a', 1000, 1000), item('b', 5000, 1000)], pillars: [] };
  // A stand-in camera: plan mm to px at 1:10, and nothing beyond x = 8000 is in front of it.
  const toScreen = (x: number, y: number) => (x > 8000 ? null : { x: x / 10, y: y / 10 });
  expect(screenBox({ x: 300, y: 200 }, { x: 0, y: 0 })).toEqual({ minX: 0, minY: 0, maxX: 300, maxY: 200 });
  expect(membersInScreenBox(p, toScreen, screenBox({ x: 0, y: 0 }, { x: 300, y: 200 }))).toEqual(sel('a'));
  expect(membersInScreenBox(p, toScreen, screenBox({ x: 600, y: 200 }, { x: 0, y: 0 }))).toEqual(sel('a', 'b'));
  expect(membersInScreenBox({ ...p, inventory: [item('far', 9000, 1000)] }, toScreen, screenBox({ x: 0, y: 0 }, { x: 2000, y: 2000 }))).toEqual([]);
});
