import { test, expect } from '@playwright/test';
import { cleanMirrored, partSide, rackSlots } from '@/lib/racks';
import { FRONT_HANG, accessoryHosts, hangBars, placeAccessories } from '@/lib/accessories';
import { itemPlanShape, planShape } from '@/lib/planShapes';
import type { Accessory, InventoryItem } from '@/model/objects';
import type { Mm, Radians } from '@/model/units';

const MIRROR = '105-99-007';
const LIBRARY = '105-99-008';
const SHELVES = '105-99-004';

function rack(modules: string[], mirrored?: boolean[], accessories?: Accessory[]): InventoryItem {
  return { id: 'r', type: 'inventory', name: 'Rack', modules, mirrored, accessories, position: { x: 0 as Mm, y: 0 as Mm }, size: { width: 4328 as Mm, depth: 529.5 as Mm, height: 2288 as Mm }, rotation: 0 as Radians };
}

test('the mirror and the library section sit to one side; built the other way round, to the other', () => {
  expect(partSide(MIRROR, false)).toBe('left');
  expect(partSide(MIRROR, true)).toBe('right');
  expect(partSide(LIBRARY, false)).toBe('right');
  expect(partSide(LIBRARY, true)).toBe('left');
  // The shelves are the same both ways.
  expect(partSide(SHELVES, true)).toBeNull();
  expect(partSide(undefined, true)).toBeNull();

  // Only sided units are ever "mirrored", and a list of all-false is no list.
  expect(cleanMirrored([MIRROR, SHELVES, LIBRARY], [true, true, false])).toEqual([true, false, false]);
  expect(cleanMirrored([MIRROR, SHELVES], [false, true])).toBeUndefined();
  expect(cleanMirrored([MIRROR], undefined)).toBeUndefined();
  expect(cleanMirrored([undefined], [true])).toBeUndefined();

  // In a rack each unit keeps its own way round, where it stands.
  const slots = rackSlots([MIRROR, SHELVES, LIBRARY], [true, true, true]);
  expect(slots.map((s) => s.mirrored)).toEqual([true, false, true]);
  expect(rackSlots([MIRROR, SHELVES]).map((s) => s.mirrored)).toEqual([false, false]);
  expect(slots.map((s) => Math.round(s.x))).toEqual(rackSlots([MIRROR, SHELVES, LIBRARY]).map((s) => Math.round(s.x)));
});

test('the plan draws a unit built the other way round left for right', () => {
  const as = planShape(MIRROR)!;
  const one = (mirrored?: boolean[]): InventoryItem => ({ ...rack([]), modules: undefined, assetRef: MIRROR, mirrored });
  expect(itemPlanShape(one())).toEqual(as);
  const turned = itemPlanShape(one([true]))!;
  expect(turned.fill).toEqual(as.fill.map((r) => r.map(([x, y]) => [-x, y])));
  // The mirror box is off-centre, so it is not the same shape.
  expect(turned.fill).not.toEqual(as.fill);
  // In a rack: the unit's own shape turned about its own middle, where it stands.
  const [slot] = rackSlots([MIRROR, SHELVES], [true, false]);
  const inRack = itemPlanShape(rack([MIRROR, SHELVES], [true, false]))!;
  expect(inRack.fill.slice(0, as.fill.length)).toEqual(as.fill.map((r) => r.map(([x, y]) => [-x + slot!.x, y + slot!.y])));
});

test('a front hang is counted from the end of the bar as it is seen, also on a unit built the other way round', () => {
  // The Category Library's bar is the 444 mm beside the library section: on the left as drawn, on the right turned.
  const [bar] = hangBars(LIBRARY);
  const [turned] = hangBars(LIBRARY, true);
  expect([bar!.x0, bar!.x1]).toEqual([-658, -214]);
  expect([turned!.x0, turned!.x1]).toEqual([214, 658]);
  // A full-width bar is where it was.
  expect(hangBars(MIRROR, true)).toEqual(hangBars(MIRROR));

  const hang: Accessory[] = [{ id: 'a', assetRef: FRONT_HANG, module: 0, side: 'left' }];
  const [asDrawn] = placeAccessories(rack([LIBRARY], undefined, hang));
  const [otherWay] = placeAccessories(rack([LIBRARY], [true], hang));
  // "Left" is the bar's left end either way: 383.5 mm in from it.
  expect(asDrawn!.x).toBeCloseTo(-658 + 383.5, 0);
  expect(otherWay!.x).toBeCloseTo(214 + 383.5, 0);
  expect(accessoryHosts(rack([LIBRARY, MIRROR], [true, false])).map((h) => h.mirrored)).toEqual([true, false]);
});
