import type { Project } from '@/model/project';
import type { ElectricalPoint, InventoryItem, RoomPolygon } from '@/model/objects';
import type { Mm } from '@/model/units';
import { clampOffset, wallFrame } from '@/geometry/openings';
import { rectCorners } from '@/geometry/transform';
import { slideWall } from '@/geometry/wallSlide';

/** A fixture this near the wall's inside face (mm) stands against it, and moves with it. */
const AGAINST = 30;

export interface WallMove {
  room: RoomPolygon;
  electrical: ElectricalPoint[] | undefined;
  inventory: InventoryItem[];
  /** The start corner of the wall that moved: the old one, or a new one where a corner was added before it. */
  wallId: string;
  /** How far it went outwards, mm: what was asked, held back where a wall would have run out. */
  moved: number;
  /** How many fixtures went with it. */
  followed: number;
}

/**
 * How far out the wall should go to land on the grid: a wall that runs
 * along the grid lands on a grid line, any other moves in whole steps.
 */
export function snapWallMove(room: RoomPolygon, index: number, out: number, grid: number): number {
  const w = wallFrame(room, index);
  if (!w || !(grid > 0)) return out;
  const along = Math.abs(w.ux) < 1e-6 || Math.abs(w.uy) < 1e-6;
  if (!along) return Math.round(out / grid) * grid;
  // Where the wall's line lies, measured outwards.
  const at = -(w.a.x * w.nx + w.a.y * w.ny);
  return Math.round((at + out) / grid) * grid - at;
}

/** The fixtures standing against wall `index`: their near edge at its inside face, somewhere along its length. */
export function fixturesAgainstWall(project: Pick<Project, 'room' | 'inventory'>, index: number): InventoryItem[] {
  const room = project.room;
  const w = room ? wallFrame(room, index) : null;
  if (!room || !w) return [];
  const face = room.wallThickness / 2;
  return project.inventory.filter((it) => {
    const pts = rectCorners(it.position, it.size, it.rotation);
    const off = pts.map((p) => (p.x - w.a.x) * w.nx + (p.y - w.a.y) * w.ny - face);
    const along = pts.map((p) => (p.x - w.a.x) * w.ux + (p.y - w.a.y) * w.uy);
    const near = Math.min(...off);
    return near <= AGAINST && near >= -face - AGAINST && Math.max(...along) > 0 && Math.min(...along) < w.length;
  });
}

/**
 * The plan with the wall that starts at `cornerId` moved `out` mm outwards
 * (inwards when negative), parallel to itself: its neighbours follow along
 * their own lines, so every corner keeps its angle (geometry/wallSlide).
 *
 * What is on the walls stays where it is in the shop: doors, windows and
 * wall points keep their place although the corners they are measured from
 * have moved. Fixtures standing against the wall go with it, unless they
 * are locked. Null when nothing moves.
 *
 * `ids` names the corners that are added where a neighbour runs straight on.
 */
export function moveWall(project: Project, cornerId: string, out: number, ids: readonly [string, string]): WallMove | null {
  const room = project.room;
  if (!room) return null;
  const index = room.corners.findIndex((c) => c.id === cornerId);
  const w = wallFrame(room, index);
  if (!w) return null;
  // The slide is measured to the left of the way the wall runs; the room's inside is on one side or the other.
  const leftIsIn = w.nx * -w.uy + w.ny * w.ux > 0;
  const slide = slideWall(room.corners, room.closed, index, leftIsIn ? -out : out, ids);
  if (!slide) return null;
  const moved = leftIsIn ? -slide.moved : slide.moved;
  const n = room.corners.length;
  const beforeId = room.corners[(index - 1 + n) % n]!.id;
  const nextId = room.corners[(index + 1) % n]!.id;
  const afterNextId = room.corners[(index + 2) % n]!.id;
  const wallId = slide.corners[slide.index]!.id;

  const lengthFrom = (id: string) => {
    const i = slide.corners.findIndex((c) => c.id === id);
    const a = slide.corners[i]?.point;
    const b = slide.corners[(i + 1) % slide.corners.length]?.point;
    return a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  };
  /** Where something on a wall is now measured from, and how far: its place in the shop is the same. */
  const anchor = (startId: string, offset: number) => {
    if (startId === cornerId) return { id: wallId, offset: offset - slide.startShift };
    // The side of a bay that is gone: what was on it ends up at that end of the wall it led to.
    if (startId === nextId && slide.removed.end) return { id: afterNextId, offset: 0 };
    if (startId === beforeId && slide.removed.start) return { id: wallId, offset: 0 };
    if (startId === nextId && !slide.added.end) return { id: startId, offset: offset - slide.nextShift };
    return { id: startId, offset };
  };

  const walls = room.walls ? { ...room.walls } : undefined;
  const style = room.walls?.[cornerId];
  if (walls) {
    // The short walls added beside it look like the wall they came from.
    if (style && slide.added.start) walls[slide.added.start] = style;
    if (style && slide.added.end) walls[slide.added.end] = style;
    // Back in line, the wall starts where its side did, and keeps its own looks.
    if (slide.removed.start) {
      delete walls[cornerId];
      if (style) walls[wallId] = style;
      else delete walls[wallId];
    }
    if (slide.removed.end) delete walls[nextId];
  }

  const openings = room.openings.map((o) => {
    const at = anchor(o.wallStartCornerId, o.offset);
    return { ...o, wallStartCornerId: at.id, offset: clampOffset(lengthFrom(at.id), o.width, at.offset) as Mm };
  });
  const electrical = project.electrical?.map((e) => {
    if (e.wallStartCornerId === undefined || e.offset === undefined) return e;
    const at = anchor(e.wallStartCornerId, e.offset);
    return { ...e, wallStartCornerId: at.id, offset: Math.max(0, Math.min(lengthFrom(at.id), at.offset)) as Mm };
  });

  const against = new Set(fixturesAgainstWall(project, index).filter((it) => !it.locked).map((it) => it.id));
  const dx = -w.nx * moved;
  const dy = -w.ny * moved;
  const inventory = project.inventory.map((it) =>
    against.has(it.id) ? { ...it, position: { x: (it.position.x + dx) as Mm, y: (it.position.y + dy) as Mm } } : it,
  );

  return {
    room: { ...room, corners: slide.corners, openings, ...(walls ? { walls } : {}) },
    electrical,
    inventory,
    wallId,
    moved,
    followed: against.size,
  };
}
