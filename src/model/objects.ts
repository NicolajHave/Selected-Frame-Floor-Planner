import type { Mm, Radians } from './units';
import type { Corner, Point, Size3D } from './geometry';

export type ShapeType = 'rect' | 'round';

export interface RoomPolygon {
  id: string;
  corners: Corner[];     // ordered; closing edge is implicit
  closed: boolean;
  wallThickness: Mm;     // for 3D extrusion
  wallHeight: Mm;        // for 3D extrusion
  openings: Opening[];   // doors, passages and windows cut into the walls
  /**
   * Per-wall settings, keyed by the wall's start corner id (like openings,
   * so they follow the wall when corners are added or moved). Walls without
   * an entry are solid and `wallHeight` high.
   */
  walls?: Record<string, WallStyle>;
  /** What the shop is finished in (see lib/finishes); the planner's neutral look when absent. */
  finish?: RoomFinish;
}

/** A kind of floor (lib/finishes: wood, tiles, …) in one of its tones — or a colour of one's own, `#rrggbb`. */
export interface FloorFinish {
  kind: string;
  tone?: string;
  /** Laid the other way: a quarter turn (planks run across instead of along). */
  turned?: boolean;
}

export interface RoomFinish {
  floor?: FloorFinish;
  /** The colour of the walls, `#rrggbb`. A wall can have its own (`WallStyle.color`). */
  wall?: string;
}

export interface WallStyle {
  /** This wall's height; the room's `wallHeight` when absent. */
  height?: Mm;
  /** This wall's own colour, `#rrggbb`; the room's wall colour when absent. */
  color?: string;
  /**
   * An open side of the shop: there is no wall here. Dashed on the plan,
   * left out in 3D; customers walk in across it (the shop's entrance).
   */
  transparent?: boolean;
  /**
   * A curved wall (geometry/curve.ts): how far its middle bows from the
   * straight line between its two corners, mm — out of the room when
   * positive, into it when negative. It is an arc of a circle through both
   * corners. Absent or 0: a straight wall.
   */
  curve?: Mm;
  /**
   * An offset wall in front of this wall (geometry/curve.ts): a second wall
   * — cladding, a false wall — whose face stands this many mm in front of
   * the real wall's. Cut square where the wall ends; niches (openings of
   * kind 'niche') are recesses in it, back to the real wall.
   */
  lining?: Mm;
}

/** 'niche': a recess in a wall's offset wall (`WallStyle.lining`) — the real wall is not cut. */
export type OpeningKind = 'door' | 'double-door' | 'opening' | 'window' | 'niche';

/**
 * A hole in a wall. It is anchored to the wall's start corner rather than a
 * wall index, so it stays on the same wall when corners are added, moved or
 * the wall is resized.
 */
export interface Opening {
  id: string;
  kind: OpeningKind;
  /** The wall this opening sits in: the wall that starts at this corner. */
  wallStartCornerId: string;
  /** Distance along the wall from its start corner to the opening's centre. */
  offset: Mm;
  width: Mm;
  /** Top of the opening above the floor. */
  height: Mm;
  /** Bottom of the opening above the floor (0 for doors and passages). */
  sillHeight: Mm;
  /** Doors: hinge on the end nearest the wall's start or end corner. */
  hinge: 'start' | 'end';
  /** Doors: leaf swings into the room or out of it. */
  swing: 'in' | 'out';
}

/**
 * Pillars and inventory share a transform shape (centre + rotation +
 * 3D size). This mirrors how Three.js Object3D handles position and
 * rotation, so a 3D adapter can map fields one-to-one.
 */
interface PlacedObjectBase {
  id: string;
  position: Point;       // centre, world coords
  size: Size3D;
  rotation: Radians;     // around the vertical axis
  /**
   * The group it belongs to (lib/group.ts): everything with the same id is
   * selected, moved, turned and copied as one. A group of one is no group.
   */
  groupId?: string;
}

export interface Pillar extends PlacedObjectBase {
  type: 'pillar';
  /** 'round': a round pillar; its width and depth are its diameter. An interior wall is always 'rect'. */
  shape: ShapeType;
  /**
   * 'wall': an interior wall — a long, thin, free-standing piece of wall
   * drawn between two points (lib/partition.ts). Its width is its length,
   * its depth its thickness.
   */
  kind?: 'wall';
}

export interface InventoryItem extends PlacedObjectBase {
  type: 'inventory';
  name: string;          // user label
  category?: string;     // future taxonomy ('frame' | 'shelf' | …)
  assetRef?: string;     // catalog entry (lib/assetCatalog)
  /**
   * A wall rack: catalog wall units standing side by side, left to right as
   * seen from the front. Size is their combined footprint; there is no
   * `assetRef`. See lib/racks.ts.
   */
  modules?: string[];
  /**
   * Wall units that are not the same from both sides (the mirror, the
   * Category Library): true where a unit is built the other way round. One
   * entry per unit of a wall rack; a single entry for a unit on its own.
   */
  mirrored?: boolean[];
  /**
   * 'round' for a round box (a placeholder that is not from the catalog): its
   * width and depth are its diameter. Catalog fixtures have their own shape.
   */
  shape?: ShapeType;
  /** Locked in place: it can't be moved, turned, resized or deleted until unlocked. */
  locked?: boolean;
  /** Signs and trays that belong to this fixture (lib/accessories.ts). */
  accessories?: Accessory[];
}

/** A catalog accessory on a fixture: placed by rule, not by hand. */
export interface Accessory {
  id: string;
  assetRef: string;
  /** On a wall rack: which unit (index into `modules`) it belongs to. */
  module?: number;
  /** Trays: which shelf, 0 = lowest. */
  shelf?: number;
  /** Front hangs: which end of the sidehang bar it is counted from, seen from the front. */
  side?: 'left' | 'right';
  /** Front hangs on a unit with two bars: 0 = the upper bar, 1 = the lower. */
  level?: number;
}

export type PlacedObject = Pillar | InventoryItem;

/** A side of a floor zone, as the zone lies on the plan before it is turned. */
export type ZoneSide = 'top' | 'right' | 'bottom' | 'left';

/**
 * A part of the shop's floor that is not like the rest (lib/zones.ts): some
 * steps up or down, laid in another floor, or a walkway. A rectangle on the
 * plan; where it reaches past the walls, only what is in the shop counts.
 */
export interface FloorZone {
  id: string;
  /** Its own name on the plan; what it is, in words, when absent. */
  name?: string;
  position: Point;       // centre, world coords
  size: Pick<Size3D, 'width' | 'depth'>;
  rotation: Radians;
  /** Steps up (+) or down (−) from the shop's floor. 0 or absent: level with it. */
  steps?: number;
  /** The height of one step, mm (lib/zones STEP_RISE when absent). */
  rise?: Mm;
  /**
   * The sides its steps are on. Absent: every side that is not at a wall.
   * The other sides are a straight edge the full height.
   */
  stairs?: ZoneSide[];
  /** Its own floor; the shop's when absent. */
  floor?: FloorFinish;
  /** A walkway: marked on the plan, and kept free of fixtures. */
  walkway?: boolean;
}

export type SelectionKind =
  | 'corner'
  | 'pillar'
  | 'inventory'
  | 'room'
  | 'opening'
  | 'wall'
  | 'electrical'
  | 'note'
  | 'zone';

export type ElectricalKind =
  | 'socket'
  | 'double-socket'
  | 'data'
  | 'logo-power'
  | 'screen-power'
  | 'switch'
  | 'floor-box';

/**
 * A point the electrician needs to know about. Wall points are anchored
 * like openings (start corner + distance along the wall) and sit on the
 * wall's inside face; floor boxes have a floor position instead.
 */
export interface ElectricalPoint {
  id: string;
  kind: ElectricalKind;
  wallStartCornerId?: string;
  offset?: Mm;
  /** Floor boxes only. */
  position?: Point;
  /** Centre above the floor (0 for floor boxes). */
  height: Mm;
  /** E.g. "hidden connection behind the logo". */
  note?: string;
}

/** A text note on the plan, optionally pointing at something. */
export interface PlanNote {
  id: string;
  position: Point;
  text: string;
  /** Tip of the arrow, if the note points at something. */
  target?: Point;
  /** The group it belongs to, as for fixtures and pillars. */
  groupId?: string;
}

export interface Selection {
  kind: SelectionKind;
  id: string;
}
