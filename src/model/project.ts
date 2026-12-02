import type { Mm } from './units';
import type { RoomPolygon, Pillar, InventoryItem, ElectricalPoint, PlanNote, FloorZone } from './objects';
import type { Point } from './geometry';

/**
 * View state lives in the store but is **never serialised** in the
 * exported JSON. It is a UI concern and varies per user / session.
 */
export type ViewMode = '2d' | '3d';

export interface ViewState {
  zoom: number;                       // pixels per mm
  pan: { x: number; y: number };      // screen px
  showGrid: boolean;
  snapToGrid: boolean;
  gridSize: Mm;                       // 100 mm default
  viewMode: ViewMode;                 // 2D plan or 3D view; both edit the same project
  showLayoutCheck: boolean;           // draw layout issues on the plan
}

/**
 * Always recomputed from the room polygon. Kept as its own type so
 * exports and panels share one shape.
 */
export interface DerivedMetrics {
  wallLengths: number[];   // mm, in corner order: between a wall's two corners
  /** mm, in corner order: along each wall — longer than `wallLengths` for a curved wall. */
  wallRuns: number[];
  cornerAngles: number[];  // degrees, in corner order
  area: number;            // mm²
}

/**
 * A scanned or exported floor plan (PDF page or image) drawn under the
 * room so it can be traced. The picture itself is kept outside the plan
 * (lib/assets): `src` is a reference to it, `asset:<id>`. In a saved file,
 * and in plans from before, it is the picture inline as a data URL.
 */
export interface PlanUnderlay {
  src: string;             // `asset:<id>`, or a JPEG/PNG data URL
  fileName: string;
  position: Point;         // top-left corner, world mm
  width: Mm;               // world width; height = width * aspect
  aspect: number;          // image height / image width
  opacity: number;         // 0..1
  locked: boolean;         // locked underlays ignore the pointer
  calibrated: boolean;     // scale set from a known distance
  /** PDFs: which page it is (1-based), of how many, and whether only part of it was kept. */
  page?: number;
  pageCount?: number;
  cropped?: boolean;
  /** Drawn from a DWG/DXF: the scale comes from the drawing itself. */
  fromCad?: boolean;
  /**
   * Locked in place by the user: it can't be moved, rescaled, replaced or
   * removed until unlocked (its opacity can still change). `locked` above
   * only means "not being dragged right now".
   */
  pinned?: boolean;
}

/** A kept measurement: a dimension line on the plan (and in the PDF). */
export interface PlanDimension {
  id: string;
  a: Point;
  b: Point;
}

/** One fixture layout of the shop (see src/lib/variants.ts). */
export interface LayoutVariant {
  id: string;
  name: string;
  /** Fixtures of a layout that isn't active; the active one's are `Project.inventory`. */
  inventory?: InventoryItem[];
}

export interface Project {
  schemaVersion: 1;
  id: string;
  name: string;
  createdAt: string;       // ISO
  updatedAt: string;       // ISO
  units: 'mm';             // explicit, future-proof
  room: RoomPolygon | null;
  pillars: Pillar[];
  inventory: InventoryItem[];
  /** Parts of the floor that are raised, lowered, in another floor, or a walkway; later ones lie over earlier ones. */
  zones?: FloorZone[];
  underlay?: PlanUnderlay | null;
  /** Narrowest acceptable aisle, mm. Defaults to 900 when absent. */
  minAisle?: Mm;
  /** Free text for the PDF's "Notes for this draft". */
  notes?: string;
  /** What the fixtures may cost, euro (compared with the parts list total). */
  budgetEur?: number;
  /** Sockets, data, logo power… for the electrical plan. */
  electrical?: ElectricalPoint[];
  /** Notes written on the plan. */
  annotations?: PlanNote[];
  /**
   * The floor layout is locked: walls, corners, doors, windows and pillars
   * stay as they are; only the fixtures (and notes, electrical) move.
   */
  layoutLocked?: boolean;
  dimensions?: PlanDimension[];
  /** Fixture layouts (A, B, …) sharing this room; absent with just one layout. */
  variants?: LayoutVariant[];
  activeVariantId?: string;
}

/** Shape produced by the export action. Includes derived metrics so
 *  downstream consumers (3D, quote engine) don't need to recompute. */
export interface ExportPayload {
  project: Project;
  derived: DerivedMetrics | null;
  exportedAt: string;
}
