import type { Accessory, InventoryItem } from '@/model/objects';
import { findAsset, type AssetEntry } from './assetCatalog';
import { SIDED, rackSlots } from './racks';

/**
 * Accessories belong to a fixture and are added from its panel, never placed
 * on their own: rack signs on floor racks, the leather tray on the Iconic
 * table, oak trays on shelf wall units, the A5 sign on the Volume table and
 * the floor price sign in front of a mannequin.
 *
 * Positions are measured on the Blender models (scripts/blender), in plan mm
 * around the host's centre (unrotated: back towards −y, front towards +y)
 * and mm above the floor.
 */

export const RACK_SIGN = '105-06-011-22-C';
export const LEATHER_TRAY = '105-15-001';
export const TRAY_3X3 = '105-15-003';
export const TRAY_3X5 = '105-15-004';
export const TABLE_SIGN = '105-13-023';
export const PRICE_SIGN = '105-18-001';
export const FRONT_HANG = 'front-hang';

export const ACCESSORY_IDS: readonly string[] = [RACK_SIGN, LEATHER_TRAY, TRAY_3X3, TRAY_3X5, TABLE_SIGN, PRICE_SIGN, FRONT_HANG];
export const isAccessory = (assetId: string | undefined) => !!assetId && ACCESSORY_IDS.includes(assetId);

/** Floor racks: the middle of the double post at the thick end, and its top. */
const RACK_POSTS: Record<string, { x: number; top: number }> = {
  '105-06-001': { x: -615, top: 1508 },
  '105-06-002': { x: -360, top: 1508 },
  '105-06-010': { x: -615, top: 1508 },
  '105-06-011': { x: -615, top: 1508 },
  '105-06-013': { x: -610, top: 1508 },
  '105-06-014': { x: -615, top: 1708 },
  '105-06-014-700': { x: -360, top: 1708 },
};
/** The sign's pin goes down between the two uprights; the holder rests on top. */
const RACK_SIGN_PIN = 95;

/**
 * Shelf wall units (&elements 105-99-010-A): shelves between the uprights
 * (95 mm each side), tops at 484 / 844 / 1204 / 1564 mm, 117–517 mm from the wall.
 */
const SHELF_UNITS: Record<string, { x0: number; x1: number }> = {
  '105-99-004': { x0: -653, x1: 653 },
  '105-99-010': { x0: -310, x1: 310 },
};
export const SHELF_TOPS = [484, 844, 1204, 1564] as const;
/** New trays go to the eye-level shelves first. */
const SHELF_FILL_ORDER = [2, 1, 3, 0];
/** Middle of the shelves front to back, from a unit's centre (517 deep: wall at −258.5, shelves 117–517 off it). */
const SHELF_Y = -517 / 2 + (117 + 517) / 2;
/** Clearance at the shelf ends and between trays, mm. */
const TRAY_GAP = 15;

/**
 * The slotted sidehang bars of the wall units that have one (scripts/blender/
 * wall_units.py): where each runs between the uprights, from the unit's
 * centre, and how high its middle is. Units with two levels have two.
 */
export interface HangBar {
  x0: number;
  x1: number;
  z: number;
  name: string;
}
const WIDE = { x0: -658, x1: 658 };
const NARROW = { x0: -310, x1: 310 };
const BAR_Z = 1865;
const UPPER_Z = 2219;
const LOWER_Z = 1140;
const HANG_BARS: Record<string, HangBar[]> = {
  '105-99-003': [{ ...WIDE, z: BAR_Z, name: 'Sidehang bar' }],
  '105-99-005': [{ ...WIDE, z: BAR_Z, name: 'Sidehang bar' }],
  '105-99-006': [{ ...WIDE, z: UPPER_Z, name: 'Upper bar' }, { ...WIDE, z: LOWER_Z, name: 'Lower bar' }],
  '105-99-007': [{ ...WIDE, z: BAR_Z, name: 'Sidehang bar' }],
  // The bar stops at the jeans unit, which takes the right-hand 872 mm.
  '105-99-008': [{ x0: -658, x1: -214, z: BAR_Z, name: 'Sidehang bar' }],
  '105-99-011': [{ ...NARROW, z: UPPER_Z, name: 'Upper bar' }, { ...NARROW, z: LOWER_Z, name: 'Lower bar' }],
  '105-99-012': [{ ...NARROW, z: BAR_Z, name: 'Sidehang bar' }],
};
/**
 * The bars of a wall unit a front hang can go on; none for units without a
 * sidehang bar. A unit built the other way round has its bars the other way
 * round too (the Category Library's short bar changes sides).
 */
export function hangBars(hostAssetId: string, mirrored = false): readonly HangBar[] {
  const bars = HANG_BARS[hostAssetId] ?? [];
  return mirrored ? bars.map((b) => ({ ...b, x0: -b.x1, x1: -b.x0 })) : bars;
}

/** A front hang goes in this hole of the bar, counted from the end it is nearest. */
export const FRONT_HANG_HOLE = 10;
/** The bar's slots are about this far apart (as the models draw them: an even number along the bar). */
const SLOT_PITCH = 38;
/** The bar's front face, mm from the wall: the uprights stand 345 off it and the bar is in their plane. */
const BAR_FRONT = 386.5;

/** Where along the unit (mm from its centre) hole 10 of `bar` is, counted from `side`. */
export function frontHangX(bar: HangBar, side: 'left' | 'right'): number {
  const length = bar.x1 - bar.x0;
  const pitch = length / Math.max(2, Math.floor(length / SLOT_PITCH));
  const in_ = (FRONT_HANG_HOLE - 0.5) * pitch;
  return side === 'left' ? bar.x0 + in_ : bar.x1 - in_;
}

const ICONIC_TABLE = '105-17-007';
const VOLUME_TABLE = '105-17-001';
const MANNEQUINS = ['112-18-001', '112-18-002'];

interface Rule {
  hosts: readonly string[];
  /** Most per host unit; trays are limited by shelf room instead. */
  max: number;
}

const RULES: Record<string, Rule> = {
  [RACK_SIGN]: { hosts: Object.keys(RACK_POSTS), max: 1 },
  [LEATHER_TRAY]: { hosts: [ICONIC_TABLE], max: 1 },
  [TRAY_3X3]: { hosts: Object.keys(SHELF_UNITS), max: Infinity },
  [TRAY_3X5]: { hosts: Object.keys(SHELF_UNITS), max: Infinity },
  [TABLE_SIGN]: { hosts: [VOLUME_TABLE], max: 2 },
  [PRICE_SIGN]: { hosts: MANNEQUINS, max: 1 },
  // One at each end of each bar; `roomFor` counts the bars.
  [FRONT_HANG]: { hosts: Object.keys(HANG_BARS), max: 2 },
};

/** Most of an accessory a host unit takes. */
const mostOf = (assetRef: string, hostAssetId: string) =>
  assetRef === FRONT_HANG ? 2 * hangBars(hostAssetId).length : (RULES[assetRef]?.max ?? 0);

/** The accessories a catalog item takes, with how many of each. */
export function accessoryOptions(hostAssetId: string | undefined): { asset: AssetEntry; max: number }[] {
  if (!hostAssetId) return [];
  return ACCESSORY_IDS.filter((id) => RULES[id]!.hosts.includes(hostAssetId)).map((id) => ({
    asset: findAsset(id)!,
    max: mostOf(id, hostAssetId),
  }));
}

/** One place a fixture takes accessories: the fixture itself, or one unit of a wall rack. */
export interface AccessoryHost {
  /** Index of the wall rack unit; undefined for the fixture itself. */
  module?: number;
  asset: AssetEntry;
  /** Offset of this unit from the fixture's centre, plan mm. */
  x: number;
  y: number;
  /** The unit is built the other way round (lib/racks.ts SIDED). */
  mirrored?: boolean;
}

export function accessoryHosts(item: Pick<InventoryItem, 'assetRef' | 'modules' | 'mirrored'>): AccessoryHost[] {
  if (item.modules?.length) {
    return rackSlots(item.modules, item.mirrored)
      .map((slot, module) => ({ module, asset: slot.asset, x: slot.x, y: slot.y, mirrored: slot.mirrored }))
      .filter((h) => accessoryOptions(h.asset.id).length > 0);
  }
  const asset = findAsset(item.assetRef);
  return asset && accessoryOptions(asset.id).length > 0
    ? [{ asset, x: 0, y: 0, mirrored: !!item.mirrored?.[0] && !!SIDED[asset.id] }]
    : [];
}

export interface AccessoryPlacement {
  accessory: Accessory;
  asset: AssetEntry;
  /** Centre in plan mm around the fixture's centre (unrotated), bottom height above the floor. */
  x: number;
  y: number;
  z: number;
  /** Turn about the vertical axis, radians, in the fixture's frame (0 = as modelled). */
  rot: number;
}

/** The acrylic sign stands across the rack, not along it: a quarter turn from the model. */
const RACK_SIGN_TURN = Math.PI / 2;

const onHost = (a: Accessory, host: AccessoryHost) => (a.module ?? undefined) === host.module;

/**
 * Lays out trays shelf by shelf, left to right in the order they were added.
 * Returns their x centres, or null for a shelf that is over-full.
 */
function trayRow(unit: string, trays: Accessory[]): Map<string, number> | null {
  const span = SHELF_UNITS[unit];
  if (!span) return null;
  const out = new Map<string, number>();
  let cursor = span.x0 + TRAY_GAP;
  for (const t of trays) {
    const w = findAsset(t.assetRef)?.size.width ?? 0;
    if (cursor + w > span.x1 - TRAY_GAP + 0.5) return null;
    out.set(t.id, cursor + w / 2);
    cursor += w + TRAY_GAP;
  }
  return out;
}

/** Where each of a fixture's accessories sits. Ones that no longer fit are left out. */
export function placeAccessories(
  item: Pick<InventoryItem, 'assetRef' | 'modules' | 'accessories' | 'mirrored'>,
): AccessoryPlacement[] {
  const list = item.accessories ?? [];
  if (!list.length) return [];
  const out: AccessoryPlacement[] = [];
  for (const host of accessoryHosts(item)) {
    const mine = list.filter((a) => onHost(a, host));
    const hostId = host.asset.id;
    // Shelves: pack each one separately.
    const trays = mine.filter((a) => a.assetRef === TRAY_3X3 || a.assetRef === TRAY_3X5);
    const rows = SHELF_TOPS.map((_, shelf) => trayRow(hostId, trays.filter((t) => (t.shelf ?? 0) === shelf)));
    let tableSigns = 0;
    for (const a of mine) {
      const asset = findAsset(a.assetRef);
      if (!asset || !RULES[a.assetRef]?.hosts.includes(hostId)) continue;
      let p: { x: number; y: number; z: number; rot?: number } | null = null;
      if (a.assetRef === RACK_SIGN) {
        const post = RACK_POSTS[hostId]!;
        p = { x: post.x, y: 0, z: post.top - RACK_SIGN_PIN, rot: RACK_SIGN_TURN };
      } else if (a.assetRef === LEATHER_TRAY) {
        // Over the table's foot, where the top is thickest.
        p = { x: 65, y: 76, z: 650 };
      } else if (a.assetRef === TABLE_SIGN) {
        // On the upper shelf: first the left half, then the right.
        p = { x: tableSigns++ === 0 ? -450 : 450, y: 0, z: 816 };
      } else if (a.assetRef === PRICE_SIGN) {
        // On the floor just in front of the mannequin.
        p = { x: 0, y: host.asset.size.depth / 2 + 40 + asset.size.depth / 2, z: 0 };
      } else if (a.assetRef === FRONT_HANG) {
        // Hooked on the bar's front, in hole 10 from its end, reaching into the room.
        const bar = hangBars(hostId, host.mirrored)[a.level ?? 0];
        if (bar && a.side) p = { x: frontHangX(bar, a.side), y: BAR_FRONT - host.asset.size.depth / 2, z: bar.z };
      } else {
        const shelf = a.shelf ?? 0;
        const x = rows[shelf]?.get(a.id);
        if (x !== undefined) p = { x, y: SHELF_Y, z: SHELF_TOPS[shelf]! };
      }
      if (p) out.push({ accessory: a, asset, x: p.x + host.x, y: p.y + host.y, z: p.z, rot: p.rot ?? 0 });
    }
  }
  return out;
}

/**
 * The shelf a new tray of `assetRef` fits on (eye level first), or null
 * when the unit's shelves are full.
 */
export function freeShelf(
  item: Pick<InventoryItem, 'assetRef' | 'modules' | 'accessories'>,
  host: AccessoryHost,
  assetRef: string,
  shelves: readonly number[] = SHELF_FILL_ORDER,
): number | null {
  const trays = (item.accessories ?? []).filter(
    (a) => onHost(a, host) && (a.assetRef === TRAY_3X3 || a.assetRef === TRAY_3X5),
  );
  for (const shelf of shelves) {
    const row = [...trays.filter((t) => (t.shelf ?? 0) === shelf), { id: '?', assetRef, shelf }];
    if (trayRow(host.asset.id, row)) return shelf;
  }
  return null;
}

/** How many more of `assetRef` the host takes (Infinity for trays: shelf room decides). */
export function roomFor(
  item: Pick<InventoryItem, 'accessories'>,
  host: AccessoryHost,
  assetRef: string,
): number {
  const rule = RULES[assetRef];
  if (!rule?.hosts.includes(host.asset.id)) return 0;
  const used = (item.accessories ?? []).filter((a) => onHost(a, host) && a.assetRef === assetRef).length;
  return mostOf(assetRef, host.asset.id) - used;
}

/** The front hang at one end of one bar of the host, if there is one. */
export function frontHangAt(
  item: Pick<InventoryItem, 'accessories'>,
  host: AccessoryHost,
  side: 'left' | 'right',
  level = 0,
): Accessory | undefined {
  return (item.accessories ?? []).find((a) => onHost(a, host) && a.assetRef === FRONT_HANG && a.side === side && (a.level ?? 0) === level);
}

/** Whether an accessory still has its place on a unit of this kind (a rack's units can be swapped). */
export function accessoryFits(a: Accessory, hostAssetId: string | undefined): boolean {
  if (!hostAssetId || !RULES[a.assetRef]?.hosts.includes(hostAssetId)) return false;
  return a.assetRef !== FRONT_HANG || (!!a.side && (a.level ?? 0) < hangBars(hostAssetId).length);
}
