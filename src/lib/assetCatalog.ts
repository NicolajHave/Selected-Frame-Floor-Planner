import { mm } from '@/model/units';
import type { Size3D } from '@/model/geometry';

export type AssetCategory =
  | 'Wall Units'
  | 'Racks'
  | 'Podiums'
  | 'Tables'
  | 'Accessories'
  | 'Logos'
  | 'Screens'
  | 'Mannequins'
  | 'Carpets';

export const ASSET_CATEGORIES: readonly AssetCategory[] = [
  'Wall Units',
  'Racks',
  'Podiums',
  'Tables',
  'Accessories',
  'Logos',
  'Screens',
  'Mannequins',
  'Carpets',
] as const;

export interface AssetEntry {
  /** Stable id used as `InventoryItem.assetRef`. Unique, unlike `itemNumber`. */
  id: string;
  /** Item number exactly as printed in the SIS catalog ('' when it has none). */
  itemNumber: string;
  name: string;
  category: AssetCategory;
  /** 'wall' items snap flush to the nearest wall when placed or dragged. */
  mount: 'floor' | 'wall';
  /** Bottom edge height above the floor for wall-hung items, mm. */
  mountHeight?: number;
  /** Lowest wall height (mm) the item can be hung on; shown when it's placed. */
  minWallHeight?: number;
  /** Procedurally generated 3D model, loaded by the Three.js view. */
  glbUrl: string;
  /** Library card picture rendered from the model (scripts/blender/build.py --thumbs). */
  thumbUrl: string;
  /** Original CAD file under /public, when we have one. */
  stepUrl?: string;
  /** Bounding-box dimensions in mm (W × D × H) from the SIS catalog. */
  size: Size3D;
  material: string;
  /** Unit weight; undefined where the catalog leaves it blank. */
  weightKg?: number;
  hsCodes: string[];
  /** Garment hanging capacity, where the catalog states one. */
  hangerCount?: number;
  /** Shelf length for folded goods, metres (shelves × their width). */
  shelfMeters?: number;
}

const HS_STEEL = '94032080';
const HS_WOOD = '94036030';

interface Spec {
  itemNumber?: string;
  mount?: 'floor' | 'wall';
  mountHeight?: number;
  minWallHeight?: number;
  stepUrl?: string;
  material: string;
  weightKg?: number;
  hsCodes: string[];
  hangerCount?: number;
  shelfMeters?: number;
}

function entry(
  id: string,
  name: string,
  category: AssetCategory,
  [w, d, h]: [number, number, number],
  spec: Spec,
): AssetEntry {
  return {
    id,
    itemNumber: spec.itemNumber ?? id,
    name,
    category,
    mount: spec.mount ?? 'floor',
    mountHeight: spec.mountHeight,
    minWallHeight: spec.minWallHeight,
    glbUrl: `/assets/3d/${id}.glb`,
    thumbUrl: `/assets/thumbs/${id}.png`,
    stepUrl: spec.stepUrl,
    size: { width: mm(w), depth: mm(d), height: mm(h) },
    material: spec.material,
    weightKg: spec.weightKg,
    hsCodes: spec.hsCodes,
    hangerCount: spec.hangerCount,
    shelfMeters: spec.shelfMeters,
  };
}

const SS = 'Stainless Steel';

/** Logos hang with their bottom edge at 2.4 m and need walls of at least 2.6 m. */
const LOGO = { mount: 'wall', mountHeight: 2400, minWallHeight: 2600 } as const;
const SS_OAK = 'Stainless Steel, Oak';

/**
 * All items from the Selected Frame SIS catalog (rev 1, 2026-03-10).
 * Dimensions are the catalog's H × W × D, stored here as W × D × H — except
 * the 1400 wall units, which are 1506 mm wide after the &elements technical
 * drawings (1316 mm clear between two 95 mm pairs of uprights; the catalog
 * prints 1496). Models under /assets/3d/ are built by
 * `scripts/blender/build.py` to the same numbers.
 */
export const ASSET_CATALOG: readonly AssetEntry[] = [
  // ---- Wall units ----
  entry('105-99-003', 'Wall Unit Sidehang', 'Wall Units', [1506, 434, 2288],
    { mount: 'wall', material: SS, weightKg: 34, hsCodes: [HS_STEEL], hangerCount: 35 }),
  entry('105-99-004', 'Wall Unit 1400 - Shelves', 'Wall Units', [1506, 517, 2288],
    { shelfMeters: 5.22, mount: 'wall', material: SS_OAK, weightKg: 71.3, hsCodes: [HS_STEEL, HS_WOOD] }),
  entry('105-99-005', 'Wall Unit 1400 - Single Shelf Sidehang', 'Wall Units', [1506, 517, 2288],
    { shelfMeters: 1.31, mount: 'wall', material: SS_OAK, weightKg: 50.4, hsCodes: [HS_STEEL, HS_WOOD], hangerCount: 35 }),
  entry('105-99-006', 'Wall Unit 1400 - 2-level Sidehang', 'Wall Units', [1506, 542, 2288],
    { mount: 'wall', material: SS, weightKg: 37.5, hsCodes: [HS_STEEL], hangerCount: 40 }),
  entry('105-99-007', 'Wall Unit 1400 - Mirror Sidehang', 'Wall Units', [1506, 434, 2288],
    { mount: 'wall', material: SS, weightKg: 58.6, hsCodes: [HS_STEEL], hangerCount: 28 }),
  entry('105-99-008', 'Wall Unit - Category Library', 'Wall Units', [1506, 529.5, 2288],
    { shelfMeters: 3.55, mount: 'wall', material: SS, weightKg: 172, hsCodes: [HS_STEEL], hangerCount: 10 }),
  entry('105-99-009', 'Wall Unit 1400 - Screen', 'Wall Units', [1506, 445, 2288],
    { mount: 'wall', material: SS, weightKg: 317.6, hsCodes: [HS_STEEL] }),
  entry('105-99-010', 'Wall Unit 700 - Shelf', 'Wall Units', [810, 517, 2288],
    { shelfMeters: 2.48, mount: 'wall', material: SS_OAK, weightKg: 48.2, hsCodes: [HS_STEEL, HS_WOOD] }),
  entry('105-99-011', 'Wall Unit 700 - 2-Level Sidehang', 'Wall Units', [810, 389, 2288],
    { mount: 'wall', material: SS, weightKg: 31.7, hsCodes: [HS_STEEL], hangerCount: 26 }),
  entry('105-99-012', 'Wall Unit 700 - Sidehang', 'Wall Units', [810, 389, 2288],
    { mount: 'wall', material: SS, weightKg: 31.9, hsCodes: [HS_STEEL], hangerCount: 13 }),

  // ---- Racks ----
  // 1500 and 1700 mm racks (+ 8 mm feet), measured from the &elements STEP;
  // the catalog's 1758 included the A5 sign, which is its own item.
  entry('105-06-001', 'Floor Rack 1400', 'Racks', [1310, 500, 1508],
    { material: SS, weightKg: 16.3, hsCodes: [HS_STEEL], hangerCount: 50,
      stepUrl: '/assets/3d/105-06-001-E.step' }),
  entry('105-06-002', 'Floor Rack 700', 'Racks', [800, 500, 1508],
    { material: SS, weightKg: 15.4, hsCodes: [HS_STEEL], hangerCount: 25 }),
  entry('105-06-010', 'Single Shelf Floor Rack', 'Racks', [1310, 500, 1508],
    { shelfMeters: 1.68, material: SS_OAK, weightKg: 27.4, hsCodes: [HS_STEEL, HS_WOOD], hangerCount: 25 }),
  entry('105-06-011', 'Double Shelf Floor Rack', 'Racks', [1310, 500, 1508],
    { shelfMeters: 3.28, material: SS_OAK, weightKg: 37.7, hsCodes: [HS_STEEL, HS_WOOD], hangerCount: 10 }),
  entry('105-06-013', 'Triple Shelf Floor Rack', 'Racks', [1300, 500, 1508],
    { shelfMeters: 4.8, material: SS_OAK, weightKg: 45.8, hsCodes: [HS_STEEL, HS_WOOD] }),
  entry('105-06-014', 'Floor Rack 1400 H1700', 'Racks', [1310, 500, 1708],
    { material: SS, weightKg: 17.5, hsCodes: [HS_STEEL], hangerCount: 50 }),
  // The catalog prints 105-06-014 for both H1700 racks; the id is ours.
  entry('105-06-014-700', 'Floor Rack 700 H1700', 'Racks', [800, 500, 1708],
    { itemNumber: '105-06-014', material: SS, weightKg: 16.1, hsCodes: [HS_STEEL], hangerCount: 25 }),
  entry('105-06-011-22-C', 'Floor Rack Acrylic Sign', 'Racks', [148.5, 19.6, 324.9],
    { material: SS, weightKg: 0.5, hsCodes: [HS_STEEL] }),

  // ---- Podiums ----
  entry('105-09-001', 'Iconic Podium', 'Podiums', [450, 450, 750],
    { material: 'MDF', weightKg: 11, hsCodes: [HS_WOOD] }),
  entry('105-09-002', 'Tall Oak Podium', 'Podiums', [400, 400, 550],
    { material: 'Oak', weightKg: 62, hsCodes: [HS_WOOD], stepUrl: '/assets/3d/105-09-002-A.step' }),
  entry('105-09-003', 'Short Oak Podium', 'Podiums', [400, 400, 400],
    { material: 'Oak', weightKg: 42, hsCodes: [HS_WOOD] }),

  // ---- Tables ----
  entry('105-17-001', 'Volume Table', 'Tables', [1800, 1280, 815],
    { material: SS_OAK, weightKg: 343.9, hsCodes: [HS_STEEL, HS_WOOD] }),
  entry('105-17-007', 'Iconic Table', 'Tables', [1265, 1200, 650],
    { material: 'MDF', weightKg: 447, hsCodes: [HS_WOOD], stepUrl: '/assets/3d/105-17-007-01-A.step' }),

  // ---- Accessories ----
  entry('105-15-002', 'Accessories Rack', 'Accessories', [756.2, 500, 1508],
    { material: SS, weightKg: 56.6, hsCodes: [HS_STEEL] }),
  entry('105-15-001', 'Leather Tray', 'Accessories', [420, 275, 28],
    { material: 'Leather', weightKg: 2.5, hsCodes: ['42021190'] }),
  entry('105-15-003', 'Accessories Tray 3x3', 'Accessories', [287, 287, 70],
    { material: 'Oak', weightKg: 0.9, hsCodes: [HS_WOOD] }),
  entry('105-15-004', 'Accessories Tray 3x5', 'Accessories', [469, 287, 70],
    { material: 'Oak', weightKg: 1.4, hsCodes: [HS_WOOD] }),
  entry('105-13-023', 'Table Sign A5', 'Accessories', [148, 50, 210],
    { material: SS, weightKg: 1.2, hsCodes: [HS_STEEL] }),
  entry('105-18-001', 'Floor Price Sign A5', 'Accessories', [180, 241, 51.2],
    { material: SS, weightKg: 0.9, hsCodes: [HS_STEEL] }),
  // Not in the catalog and no drawing yet: modelled after the photo of one in a shop.
  entry('front-hang', 'Front Hang', 'Accessories', [44, 368, 64],
    { itemNumber: '', material: SS, hsCodes: [] }),

  // ---- Logos (wall-mounted; catalog leaves weight blank) ----
  entry('105-13-001', 'Corona Light Logo', 'Logos', [1200, 20, 225],
    { ...LOGO, material: SS, hsCodes: [HS_STEEL] }),
  entry('105-13-015', 'Stainless Steel Logo', 'Logos', [1200, 6, 225],
    { ...LOGO, material: SS, hsCodes: [HS_STEEL] }),
  entry('105-13-LED', 'LED Logo', 'Logos', [1200, 25, 225],
    { ...LOGO, itemNumber: '', material: 'LED', hsCodes: ['9405618020'] }),

  // ---- Wall screens in a steel frame (not in the catalog and no drawing yet:
  //      an upright 16:9 panel in a 40 mm surround, 90 mm deep, after the photo
  //      of one in a shop; hung with its middle at eye height, 1.5 m) ----
  entry('wall-screen-55', 'Wall Screen 55" - Steel Frame', 'Screens', [765, 90, 1298],
    { mount: 'wall', mountHeight: 851, minWallHeight: 2200, itemNumber: '', material: SS, hsCodes: [] }),
  entry('wall-screen-65', 'Wall Screen 65" - Steel Frame', 'Screens', [889, 90, 1519],
    { mount: 'wall', mountHeight: 740, minWallHeight: 2300, itemNumber: '', material: SS, hsCodes: [] }),
  entry('wall-screen-75', 'Wall Screen 75" - Steel Frame', 'Screens', [1014, 90, 1740],
    { mount: 'wall', mountHeight: 630, minWallHeight: 2400, itemNumber: '', material: SS, hsCodes: [] }),

  // ---- Mannequins (not in the catalog: the footprints are those of our models) ----
  entry('112-18-001', 'Long Torso Female', 'Mannequins', [444, 300, 1493],
    { itemNumber: '112_18_001', material: '', hsCodes: ['96180000'] }),
  entry('112-18-002', 'Long Torso Male', 'Mannequins', [510, 300, 1523],
    { itemNumber: '112_18_002', material: '', hsCodes: ['96180000'] }),

  // ---- Carpets ----
  entry('105-19-001', 'Carpet Size 1', 'Carpets', [2424, 2809, 25],
    { material: '', hsCodes: ['5703.90.80 90'] }),
];

/** assetRefs written by earlier versions of the planner. */
const LEGACY_IDS: Record<string, string> = {
  '105-06-001-E': '105-06-001',
  '105-09-002-A': '105-09-002',
  '105-17-007-01-A': '105-17-007',
};

export function findAsset(id: string | undefined): AssetEntry | undefined {
  if (!id) return undefined;
  const resolved = LEGACY_IDS[id] ?? id;
  return ASSET_CATALOG.find((a) => a.id === resolved);
}
