import { test, expect } from '@playwright/test';
import {
  FRONT_HANG,
  PRICE_SIGN,
  RACK_SIGN,
  TABLE_SIGN,
  TRAY_3X3,
  TRAY_3X5,
  accessoryFits,
  accessoryHosts,
  accessoryOptions,
  freeShelf,
  frontHangAt,
  frontHangX,
  hangBars,
  isAccessory,
  placeAccessories,
  roomFor,
} from '@/lib/accessories';
import { buildPartsList } from '@/lib/partsList';
import { findAsset } from '@/lib/assetCatalog';
import type { Accessory, InventoryItem } from '@/model/objects';
import type { Mm, Radians } from '@/model/units';

function item(assetRef: string | undefined, accessories: Accessory[] = [], modules?: string[]): InventoryItem {
  const asset = findAsset(assetRef);
  return {
    id: 'inv',
    type: 'inventory',
    name: asset?.name ?? 'Rack',
    assetRef,
    modules,
    accessories,
    position: { x: 0 as Mm, y: 0 as Mm },
    size: asset ? { ...asset.size } : { width: 2917 as Mm, depth: 517 as Mm, height: 2288 as Mm },
    rotation: 0 as Radians,
  };
}

test('each accessory belongs to its own fixtures', () => {
  const ids = (host: string) => accessoryOptions(host).map((o) => o.asset.id);
  for (const rack of ['105-06-001', '105-06-002', '105-06-010', '105-06-011', '105-06-013', '105-06-014', '105-06-014-700']) {
    expect(ids(rack)).toEqual([RACK_SIGN]);
  }
  expect(ids('105-17-007')).toEqual(['105-15-001']);
  expect(ids('105-99-010')).toEqual([TRAY_3X3, TRAY_3X5]);
  expect(ids('105-99-004')).toEqual([TRAY_3X3, TRAY_3X5]);
  expect(ids('105-17-001')).toEqual([TABLE_SIGN]);
  expect(ids('112-18-001')).toEqual([PRICE_SIGN]);
  expect(ids('112-18-002')).toEqual([PRICE_SIGN]);
  // Every wall unit with a sidehang bar takes front hangs; the shelf and screen units have no bar.
  for (const unit of ['105-99-003', '105-99-006', '105-99-007', '105-99-008', '105-99-011', '105-99-012']) expect(ids(unit)).toEqual([FRONT_HANG]);
  expect(ids('105-99-005')).toEqual([FRONT_HANG]);
  expect(ids('105-99-009')).toEqual([]);
  expect(isAccessory(FRONT_HANG)).toBe(true);
  expect(isAccessory(RACK_SIGN)).toBe(true);
  expect(isAccessory('105-06-001')).toBe(false);
});

test('the rack sign sits in the thick end, its holder on top of the posts', () => {
  const [p] = placeAccessories(item('105-06-001', [{ id: 'a', assetRef: RACK_SIGN }]));
  expect(p).toMatchObject({ x: -615, y: 0, z: 1508 - 95 });
  const [tall] = placeAccessories(item('105-06-014-700', [{ id: 'a', assetRef: RACK_SIGN }]));
  expect(tall).toMatchObject({ x: -360, z: 1708 - 95 });
  // One per rack.
  const host = accessoryHosts(item('105-06-001'))[0]!;
  expect(roomFor(item('105-06-001', [{ id: 'a', assetRef: RACK_SIGN }]), host, RACK_SIGN)).toBe(0);
});

test('signs on tables and in front of mannequins', () => {
  const signs = placeAccessories(
    item('105-17-001', [
      { id: 'a', assetRef: TABLE_SIGN },
      { id: 'b', assetRef: TABLE_SIGN },
    ]),
  );
  expect(signs.map((p) => [p.x, p.z])).toEqual([
    [-450, 816],
    [450, 816],
  ]);
  const [price] = placeAccessories(item('112-18-001', [{ id: 'a', assetRef: PRICE_SIGN }]));
  // Front edge of the mannequin (150) + 40 mm + half the sign's depth.
  expect(price!.y).toBeCloseTo(150 + 40 + 120.5);
  expect(price!.z).toBe(0);
});

test('trays fill a shelf left to right and go to the next shelf when full', () => {
  const unit = item('105-99-010');
  const host = accessoryHosts(unit)[0]!;
  // Eye level (shelf 3, 1204 mm) first.
  expect(freeShelf(unit, host, TRAY_3X3)).toBe(2);
  const two: Accessory[] = [
    { id: 'a', assetRef: TRAY_3X3, shelf: 2 },
    { id: 'b', assetRef: TRAY_3X3, shelf: 2 },
  ];
  const placed = placeAccessories(item('105-99-010', two));
  expect(placed.map((p) => p.z)).toEqual([1204, 1204]);
  expect(placed[1]!.x - placed[0]!.x).toBeCloseTo(287 + 15);
  // A 700 shelf takes two 3x3 trays, so the next goes to shelf 2.
  expect(freeShelf(item('105-99-010', two), host, TRAY_3X3)).toBe(1);
  // A 3x5 and a 3x3 don't fit side by side on a 700 shelf …
  expect(freeShelf(item('105-99-010', [{ id: 'a', assetRef: TRAY_3X5, shelf: 2 }]), host, TRAY_3X3)).toBe(1);
  // … but do on a 1400.
  const wide = item('105-99-004', [{ id: 'a', assetRef: TRAY_3X5, shelf: 2 }]);
  expect(freeShelf(wide, accessoryHosts(wide)[0]!, TRAY_3X3)).toBe(2);
});

test('wall rack units take their own accessories', () => {
  const modules = ['105-99-003', '105-99-004', '105-99-010'];
  const rack = item(undefined, [{ id: 'a', assetRef: TRAY_3X5, module: 1, shelf: 2 }], modules);
  const hosts = accessoryHosts(rack);
  expect(hosts.map((h) => h.module)).toEqual([0, 1, 2]);
  const [p] = placeAccessories(rack);
  // Just check it is on that unit (753 mm either side of its centre).
  expect(p!.x).toBeGreaterThan(hosts[1]!.x - 748);
  expect(p!.x).toBeLessThan(hosts[1]!.x + 748);
});

test('accessories count in the parts list', () => {
  const list = buildPartsList([
    item('105-06-001', [{ id: 'a', assetRef: RACK_SIGN }]),
    item('105-99-004', [
      { id: 'b', assetRef: TRAY_3X3, shelf: 2 },
      { id: 'c', assetRef: TRAY_3X3, shelf: 1 },
    ]),
  ]);
  const qty = (id: string) => list.rows.find((r) => r.itemNumber === findAsset(id)!.itemNumber)?.quantity;
  expect(qty(RACK_SIGN)).toBe(1);
  expect(qty(TRAY_3X3)).toBe(2);
  expect(qty('105-06-001')).toBe(1);
});

test('a front hang goes in hole 10 of the sidehang bar, from the left or from the right', () => {
  // A 1400 unit: the bar is 1316 long between the uprights, with 34 slots. Hole 10 is 9.5 slots in: 368 mm, a bit under a third.
  const [bar] = hangBars('105-99-003');
  expect(bar!.x1 - bar!.x0).toBe(1316);
  expect(frontHangX(bar!, 'left') - bar!.x0).toBeCloseTo(367.7, 1);
  expect(bar!.x1 - frontHangX(bar!, 'right')).toBeCloseTo(367.7, 1);
  expect((frontHangX(bar!, 'left') - bar!.x0) / 1316).toBeCloseTo(0.28, 2);
  // A 700 unit has the same holes on a shorter bar: 368 mm from either end of its 620.
  const [narrow] = hangBars('105-99-012');
  expect(frontHangX(narrow!, 'left') - narrow!.x0).toBeCloseTo(368.1, 1);
  // The Category Library's bar stops at the jeans unit.
  const [short] = hangBars('105-99-008');
  expect(short!.x1 - short!.x0).toBe(444);
  expect(frontHangX(short!, 'left')).toBeGreaterThan(short!.x0);
  expect(frontHangX(short!, 'left')).toBeLessThan(short!.x1);
  expect(hangBars('105-99-004')).toEqual([]);

  // On the unit: at the bar's height, its foot on the bar's front (386.5 mm from the wall), the arm reaching into the room.
  const unit = item('105-99-003', [
    { id: 'l', assetRef: FRONT_HANG, side: 'left' },
    { id: 'r', assetRef: FRONT_HANG, side: 'right' },
  ]);
  const [l, r] = placeAccessories(unit);
  expect(l!.x).toBeCloseTo(-658 + 367.7, 1);
  expect(r!.x).toBeCloseTo(658 - 367.7, 1);
  expect(l!.z).toBe(1865);
  expect(l!.y).toBeCloseTo(386.5 - 434 / 2, 6);
  // Its far end is 368 mm further out: well in front of the unit's own 434 mm.
  expect(l!.y + findAsset(FRONT_HANG)!.size.depth).toBeGreaterThan(434 / 2 + 300);
  const [host] = accessoryHosts(unit);
  expect(frontHangAt(unit, host!, 'left')?.id).toBe('l');
  expect(frontHangAt(unit, host!, 'right', 1)).toBeUndefined();
  expect(roomFor(unit, host!, FRONT_HANG)).toBe(0);
  // One without a side has no place.
  expect(placeAccessories(item('105-99-003', [{ id: 'x', assetRef: FRONT_HANG }]))).toEqual([]);
});

test('a unit with two bars takes a front hang at each end of each', () => {
  const bars = hangBars('105-99-006');
  expect(bars.map((b) => b.name)).toEqual(['Upper bar', 'Lower bar']);
  const unit = item('105-99-006', [
    { id: 'a', assetRef: FRONT_HANG, side: 'left' },
    { id: 'b', assetRef: FRONT_HANG, side: 'left', level: 1 },
  ]);
  const [host] = accessoryHosts(unit);
  expect(roomFor(unit, host!, FRONT_HANG)).toBe(2);
  expect(placeAccessories(unit).map((p) => p.z)).toEqual([2219, 1140]);
  // In a rack it sits on its own unit, measured from the rack's back; swapped onto a unit with one bar, the lower one has no place.
  const rack = item(undefined, [{ id: 'c', assetRef: FRONT_HANG, module: 1, side: 'right', level: 1 }], ['105-99-004', '105-99-006']);
  const [p] = placeAccessories(rack);
  const slot = accessoryHosts(rack).find((h) => h.module === 1)!;
  expect(p!.x).toBeCloseTo(slot.x + 658 - 367.7, 1);
  expect(p!.y).toBeCloseTo(386.5 - 542 / 2, 6);
  expect(accessoryFits(rack.accessories![0]!, '105-99-006')).toBe(true);
  expect(accessoryFits(rack.accessories![0]!, '105-99-003')).toBe(false);
  expect(accessoryFits({ id: 'd', assetRef: FRONT_HANG, side: 'left' }, '105-99-003')).toBe(true);
  expect(accessoryFits({ id: 'e', assetRef: FRONT_HANG, side: 'left' }, '105-99-004')).toBe(false);
  expect(accessoryFits({ id: 'f', assetRef: TRAY_3X3, shelf: 1 }, '105-99-004')).toBe(true);
  expect(accessoryFits({ id: 'g', assetRef: TRAY_3X3 }, undefined)).toBe(false);
});

test('front hangs count in the parts list, with no item number or price yet', () => {
  const list = buildPartsList([item('105-99-003', [{ id: 'l', assetRef: FRONT_HANG, side: 'left' }, { id: 'r', assetRef: FRONT_HANG, side: 'right' }])]);
  const row = list.rows.find((r) => r.name === 'Front Hang')!;
  expect(row.quantity).toBe(2);
  expect(row.itemNumber).toBe('');
  expect(row.unitPriceEur).toBeUndefined();
  expect(list.unitsWithoutPrice).toBe(2);
});
