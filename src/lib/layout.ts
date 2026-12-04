import type { Point } from '@/model/geometry';
import type { Project } from '@/model/project';
import type { RoomPolygon } from '@/model/objects';
import type { Mm } from '@/model/units';
import { footprint } from '@/geometry/transform';
import { signedArea } from '@/geometry/polygon';
import { openingSpan } from '@/geometry/openings';
import { closestOnSegment, convexOverlap, edges, outlineGap, pointInPolygon, rayHit, segmentGap, type Gap, type Polygon, segmentCrosses } from '@/geometry/footprint';
import { wallStyle } from '@/geometry/wallStyle';
import { flatRoom, shellRoom } from '@/geometry/curve';
import { findAsset } from './assetCatalog';
import { itemMount } from './racks';
import { toZone, zoneInWords, zoneOutline, zoneSteps, zoneTopBox } from './zones';

export const DEFAULT_MIN_AISLE = 900;

/** Gaps below this are treated as "pushed together", not as an aisle. */
const TOUCHING = 100;
/** Items lower than this (trays, signs, carpets) sit on furniture or are walked over. */
const MIN_OBSTACLE_HEIGHT = 300;
const ICONIC_TABLE = '105-17-007';
/** Room to stand in front of a passage or out-swinging door. */
const DOOR_APPROACH = 900;

const pt = (x: number, y: number): Point => ({ x: x as Mm, y: y as Mm });

export interface Obstacle {
  kind: 'pillar' | 'inventory';
  id: string;
  name: string;
  outline: Polygon;
  /**
   * An interior wall: part of the room rather than something standing in
   * it. It may meet the room's walls and other interior walls, and the gap
   * it leaves to them is a doorway, not an aisle; fixtures still have to
   * keep clear of it.
   */
  partition?: boolean;
  /**
   * 'mannequin' | 'iconic-table': mannequins are styled together with the
   * Iconic Table — right at it, in the empty corners of its outline — and
   * with each other. That is one display, not fixtures in each other's way.
   */
  display?: 'mannequin' | 'iconic-table';
  /** For a fixture that stands against a wall (wall racks and units): the way it is turned, radians. */
  wallTurn?: number;
}

/** Whether `a` and `b` belong together as one display: mannequins with the Iconic Table, or with each other. */
const oneDisplay = (a: Obstacle, b: Obstacle): boolean =>
  (a.display === 'mannequin' && !!b.display) || (b.display === 'mannequin' && !!a.display);

/**
 * Whether `a` and `b` stand side by side against the same wall: turned the
 * same way and in line with each other. What is between them is a stretch
 * of wall, not somewhere to walk, however narrow it is.
 */
function besideOnWall(a: Obstacle, b: Obstacle): boolean {
  if (a.wallTurn === undefined || b.wallTurn === undefined) return false;
  const turn = Math.abs(Math.atan2(Math.sin(a.wallTurn - b.wallTurn), Math.cos(a.wallTurn - b.wallTurn)));
  if (turn > 0.02) return false;
  // Front to back (the fixtures' own depth axis), the two must largely cover the same stretch.
  const axis = { x: -Math.sin(a.wallTurn), y: Math.cos(a.wallTurn) };
  const span = (o: Obstacle) => {
    const ds = o.outline.map((p) => p.x * axis.x + p.y * axis.y);
    return [Math.min(...ds), Math.max(...ds)] as const;
  };
  const [a0, a1] = span(a);
  const [b0, b1] = span(b);
  return Math.min(a1, b1) - Math.max(a0, b0) > 0.5 * Math.min(a1 - a0, b1 - b0);
}

/** From this height up (mm), what hangs on a wall is over everyone's head. */
const OVERHEAD = 2000;

/** Things that stand on the floor and block movement. */
export function floorObstacles(project: Project): Obstacle[] {
  const out: Obstacle[] = project.pillars.map((p) => ({
    kind: 'pillar' as const,
    id: p.id,
    name: p.kind === 'wall' ? 'Interior wall' : 'Pillar',
    outline: footprint(p),
    ...(p.kind === 'wall' ? { partition: true } : {}),
  }));
  for (const it of project.inventory) {
    const asset = findAsset(it.assetRef);
    if (it.size.height < MIN_OBSTACLE_HEIGHT) continue;
    // Hangs on the wall above head height (a logo): nothing on the floor meets it. A screen hangs lower, and is in the way of what stands at its wall.
    if ((asset?.mountHeight ?? 0) >= OVERHEAD) continue;
    const display = asset?.category === 'Mannequins' ? 'mannequin' : asset?.id === ICONIC_TABLE ? 'iconic-table' : undefined;
    out.push({
      kind: 'inventory',
      id: it.id,
      name: it.name,
      outline: footprint(it),
      ...(display ? { display } : {}),
      ...(itemMount(it) === 'wall' ? { wallTurn: it.rotation } : {}),
    });
  }
  return out;
}

/**
 * The room's inner outline: each wall's inside face, i.e. the polygon edges
 * moved half a wall thickness into the room, mitred at the corners.
 *
 * A curved wall is in it as the short straight walls it is drawn with
 * (geometry/curve): the outline's corners are those of the flattened room,
 * so a wall's index into it is `flatIndex`, not the wall's own.
 */
export function innerOutline(real: RoomPolygon, shell = false): Polygon | null {
  // `shell`: the faces of the walls as built, behind any offset walls.
  const room = shell ? shellRoom(real) : flatRoom(real);
  const n = room.corners.length;
  if (!room.closed || n < 3) return null;
  const pts = room.corners.map((c) => c.point);
  const sign = signedArea(pts) >= 0 ? 1 : -1;
  const h = room.wallThickness / 2;
  const normal = (a: Point, b: Point) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (sign * -(b.y - a.y)) / len, y: (sign * (b.x - a.x)) / len };
  };
  return pts.map((p, i) => {
    const prev = pts[(i - 1 + n) % n]!;
    const next = pts[(i + 1) % n]!;
    const n1 = normal(prev, p);
    const n2 = normal(p, next);
    // Mitre: move along the bisector so both adjacent faces sit h inside.
    const bx = n1.x + n2.x;
    const by = n1.y + n2.y;
    const dot = n1.x * n2.x + n1.y * n2.y;
    if (1 + dot < 1e-6) return pt(p.x + n1.x * h, p.y + n1.y * h); // hairpin
    const k = h / (1 + dot);
    return pt(p.x + bx * k, p.y + by * k);
  });
}

/** 'level': half on a raised or lowered floor, or on its steps. 'walkway': standing in a walkway. */
export type IssueKind = 'overlap' | 'wall' | 'door' | 'aisle' | 'level' | 'walkway';

export interface LayoutIssue {
  key: string;
  kind: IssueKind;
  message: string;
  /** Objects involved, for highlighting and click-to-select. */
  objectIds: string[];
  /** Where to point at on the plan. */
  at: Point;
  /** For aisles: the narrowest gap. */
  gap?: Gap;
}

const fmt = (mm: number) => `${Math.round(mm).toLocaleString('da-DK')} mm`;

function centroid(poly: Polygon): Point {
  return pt(
    poly.reduce((s, p) => s + p.x, 0) / poly.length,
    poly.reduce((s, p) => s + p.y, 0) / poly.length,
  );
}

/** Clear zone a door or passage needs on the room side. */
export function doorZones(room: RoomPolygon): { id: string; name: string; zone: Polygon }[] {
  const h = room.wallThickness / 2;
  return room.openings.flatMap((o) => {
    // Nothing is walked through a window — or a niche, which is a recess in an offset wall.
    if (o.kind === 'window' || o.kind === 'niche') return [];
    const s = openingSpan(room, o);
    if (!s) return [];
    const swingsIn = (o.kind === 'door' || o.kind === 'double-door') && o.swing === 'in';
    const leaf = o.kind === 'double-door' ? s.width / 2 : s.width;
    const depth = swingsIn ? Math.max(leaf, DOOR_APPROACH) : DOOR_APPROACH;
    const at = (p: Point, d: number) => pt(p.x + s.nx * d, p.y + s.ny * d);
    const name = o.kind === 'opening' ? 'passage' : 'door';
    return [{ id: o.id, name, zone: [at(s.p1, h), at(s.p2, h), at(s.p2, h + depth), at(s.p1, h + depth)] }];
  });
}

/**
 * Checks the layout for overlapping objects, objects in or through walls,
 * blocked doors and aisles narrower than `minAisle`.
 */
export function layoutIssues(project: Project, minAisle = DEFAULT_MIN_AISLE): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  const obstacles = floorObstacles(project);
  // With its curves as short straight walls: each has its face, and is open or not as its wall is.
  const room = project.room ? flatRoom(project.room) : null;
  const inner = room ? innerOutline(room) : null;
  const faces = inner ? edges(inner) : [];

  // Objects in or through walls / outside the room
  if (inner) {
    for (const o of obstacles) {
      if (o.partition) continue;
      const outside = o.outline.some(
        (p) => !pointInPolygon(p, inner) && faces.every(([a, b]) => dist(p, closestOnSegment(p, a, b)) > 2),
      );
      if (outside) {
        issues.push({
          key: `wall:${o.id}`,
          kind: 'wall',
          message: `${o.name} sticks into a wall or out of the room.`,
          objectIds: [o.id],
          at: centroid(o.outline),
        });
      }
    }
  }

  // Overlaps and narrow gaps between objects
  const partitions = obstacles.filter((o) => o.partition);
  for (let i = 0; i < obstacles.length; i++) {
    for (let j = i + 1; j < obstacles.length; j++) {
      const a = obstacles[i]!;
      const b = obstacles[j]!;
      if (a.partition && b.partition) continue;
      if (oneDisplay(a, b)) continue;
      if (convexOverlap(a.outline, b.outline)) {
        issues.push({
          key: `overlap:${a.id}:${b.id}`,
          kind: 'overlap',
          message: `${a.name} and ${b.name} overlap.`,
          objectIds: [a.id, b.id],
          at: centroid([...a.outline, ...b.outline]),
        });
        continue;
      }
      const gap = outlineGap(a.outline, b.outline);
      // Fixtures either side of an interior wall have the wall between them, not an aisle;
      // nor is the gap between two racks side by side on a wall.
      const walled = partitions.some((w) => w !== a && w !== b && segmentCrosses(gap.from, gap.to, w.outline));
      if (gap.distance > TOUCHING && gap.distance < minAisle && !walled && !besideOnWall(a, b)) {
        issues.push({
          key: `aisle:${a.id}:${b.id}`,
          kind: 'aisle',
          message: `Only ${fmt(gap.distance)} between ${a.name} and ${b.name}.`,
          objectIds: [a.id, b.id],
          at: mid(gap.from, gap.to),
          gap,
        });
      }
    }
  }

  // Narrow gaps between objects and walls (narrowest per object). An open
  // side is no wall: there is nothing there to leave an aisle to.
  const solidFaces = room ? faces.filter((_, i) => !wallStyle(room, i).transparent) : faces;
  for (const o of obstacles) {
    if (o.partition) continue;
    if (issues.some((x) => x.kind === 'wall' && x.objectIds[0] === o.id)) continue;
    let best: Gap | null = null;
    for (const [a, b] of solidFaces) {
      const g = segmentGap(o.outline, a, b);
      if (!best || g.distance < best.distance) best = g;
    }
    if (best && best.distance > TOUCHING && best.distance < minAisle) {
      issues.push({
        key: `aisle:${o.id}:wall`,
        kind: 'aisle',
        message: `Only ${fmt(best.distance)} between ${o.name} and the wall.`,
        objectIds: [o.id],
        at: mid(best.from, best.to),
        gap: best,
      });
    }
  }

  // Blocked doors and passages
  if (room) {
    for (const d of doorZones(room)) {
      for (const o of obstacles) {
        if (convexOverlap(d.zone, o.outline)) {
          issues.push({
            key: `door:${d.id}:${o.id}`,
            kind: 'door',
            message: `${o.name} blocks a ${d.name}.`,
            objectIds: [o.id, d.id],
            at: centroid(d.zone),
          });
        }
      }
    }
  }

  // Floor zones: a fixture half on a raised or lowered floor or on its steps, or standing in a walkway.
  for (const z of project.zones ?? []) {
    const stepped = zoneSteps(z) !== 0;
    if (!stepped && !z.walkway) continue;
    const outline = zoneOutline(z);
    const top = zoneTopBox(z, room);
    for (const o of obstacles) {
      if (o.kind !== 'inventory' || !convexOverlap(outline, o.outline, ZONE_SLACK)) continue;
      const local = o.outline.map((p) => toZone(z, p));
      const within = (x0: number, y0: number, x1: number, y1: number) =>
        local.every((p) => p.x >= x0 - ZONE_SLACK && p.x <= x1 + ZONE_SLACK && p.y >= y0 - ZONE_SLACK && p.y <= y1 + ZONE_SLACK);
      if (z.walkway) {
        issues.push({
          key: `walkway:${z.id}:${o.id}`,
          kind: 'walkway',
          message: `${o.name} stands in ${zoneInWords(z)}.`,
          objectIds: [o.id],
          at: centroid(o.outline),
        });
      }
      // All of it on the level part: it stands there as on any floor.
      if (!stepped || within(top.x0, top.y0, top.x1, top.y1)) continue;
      const onSteps = within(-z.size.width / 2, -z.size.depth / 2, z.size.width / 2, z.size.depth / 2);
      issues.push({
        key: `level:${z.id}:${o.id}`,
        kind: 'level',
        message: onSteps ? `${o.name} stands on the steps of ${zoneInWords(z)}.` : `${o.name} stands across the edge of ${zoneInWords(z)}.`,
        objectIds: [o.id],
        at: centroid(o.outline),
      });
    }
  }

  return issues;
}

/** How far (mm) a fixture may reach over a zone's edge and still count as on one side of it. */
const ZONE_SLACK = 10;

export interface Guide {
  from: Point;
  to: Point;
  distance: number;
  /** Which way it goes from the object, on the plan. */
  side: GuideSide;
}

export type GuideSide = 'right' | 'left' | 'down' | 'up';

/** How far to move an object (plan mm) so the distance its guide measures becomes `wanted`. */
export function moveForDistance(guide: Guide, wanted: number): { dx: number; dy: number } {
  const [ux, uy] = DIRECTIONS[SIDES.indexOf(guide.side)]!;
  // Towards what it measures to when the distance is to shrink, away from it to grow.
  const by = guide.distance - Math.max(0, wanted);
  // (+ 0: no negative zero for the way it does not move.)
  return { dx: ux * by + 0, dy: uy * by + 0 };
}

const DIRECTIONS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
/** The same four, by name: the plan's y runs down. */
const SIDES: readonly GuideSide[] = ['right', 'left', 'down', 'up'];

/** Guides longer than this are clutter, not information. */
const MAX_GUIDE = 15000;

/** How far in from a face's ends (mm) its outermost rays start: beside what stands flush with the face's end, not along its edge. */
const INSET = 2;

/**
 * Distance from an object's outline to the nearest wall face or other floor
 * object straight left, right, up and down on the plan. Rays start at the
 * outline's corners and edge midpoints that face each direction; the
 * shortest hit per direction becomes a guide.
 *
 * A side something stands right up against has no distance: there is no
 * guide for it, rather than one to whatever comes after.
 */
export function clearanceGuides(project: Project, outline: Polygon, excludeId: string): Guide[] {
  const room = project.room;
  const inner = room ? innerOutline(room) : null;
  const others = floorObstacles(project).filter((o) => o.id !== excludeId);
  const segments: [Point, Point][] = [...(inner ? edges(inner) : []), ...others.flatMap((o) => edges(o.outline))];
  if (segments.length === 0) return [];

  const sides = edges(outline);
  const guides: Guide[] = [];
  for (const [k, [dx, dy]] of DIRECTIONS.entries()) {
    const side = SIDES[k]!;
    const extreme = Math.max(...outline.map((p) => p.x * dx + p.y * dy));
    const out = (p: Point) => p.x * dx + p.y * dy;
    const leads = (p: Point) => extreme - out(p) < 1;
    // Origins: points on the outline's leading face in this direction.
    const origins: Point[] = [];
    // An edge that faces squarely this way: the distance is the same from all of it.
    const square = sides.filter(([a, b]) => leads(a) && leads(b) && Math.abs(out(a) - out(b)) < 1e-6);
    for (const [a, b] of square) {
      // From just inside its ends, and its middle: its corners themselves are on the neighbouring edges' lines.
      const len = dist(a, b);
      const f = len > 0 ? Math.min(INSET, len / 4) / len : 0;
      origins.push(pt(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f), mid(a, b), pt(b.x + (a.x - b.x) * f, b.y + (a.y - b.y) * f));
    }
    const corner = (p: Point) => square.some(([a, b]) => p === a || p === b);
    for (const edge of sides) {
      if (square.includes(edge)) continue;
      const [a, b] = edge;
      for (const p of [a, mid(a, b), b]) if (leads(p) && !corner(p)) origins.push(p);
    }
    // Something stands against this side (or in it): a millimetre out from the face is inside it.
    if (origins.some((o) => others.some((x) => pointInPolygon(pt(o.x + dx, o.y + dy), x.outline)))) continue;
    let best: Guide | null = null;
    for (const o of origins) {
      const t = rayHit(o, dx, dy, segments);
      if (t < MAX_GUIDE && (!best || t < best.distance)) {
        best = { from: o, to: pt(o.x + dx * t, o.y + dy * t), distance: t, side };
      }
    }
    if (best && best.distance >= 1) guides.push(best);
  }
  return guides;
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function mid(a: Point, b: Point): Point {
  return pt((a.x + b.x) / 2, (a.y + b.y) / 2);
}
