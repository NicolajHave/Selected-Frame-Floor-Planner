import type { Project } from '@/model/project';
import type { Point } from '@/model/geometry';
import { rectCorners } from '@/geometry/transform';
import { wallFrame } from '@/geometry/openings';
import { findAsset } from './assetCatalog';
import { innerOutline } from './layout';
import { flatIndex } from '@/geometry/curve';

/**
 * The measures along a wall, for its elevation: where the doors and windows
 * are, where the fixtures against it stand, and how much wall there is
 * between them.
 *
 * Everything is measured along the wall from its start corner, in mm, like
 * the offsets of openings and electrical points. The run that is measured
 * is the wall's inside face, from the neighbouring wall's inside face to
 * the other neighbour's: what a tape between the finished walls shows, and
 * what the fixtures' widths and the gaps between them add up to.
 */
export interface DimSegment {
  from: number;
  to: number;
  /** Something is there (a fixture, a door); false: the stretch of wall between. */
  solid: boolean;
}

export interface DimRow {
  /** What the row measures, for its caption. */
  kind: 'openings' | 'fixtures' | 'wall';
  segments: DimSegment[];
}

export interface WallDims {
  /** Where the inside face starts and ends along the wall. */
  start: number;
  end: number;
  /** Doors and windows (when there are any), fixtures (when any), and last the whole run. */
  rows: DimRow[];
}

/** How far from the wall's face (mm) something still counts as standing against it. */
const AGAINST = 80;
/** Stretches shorter than this (mm) are not measures of their own. */
const SLIVER = 1;

/** Intervals in order, overlapping ones as one; ones that only touch stay apart. */
function merge(spans: { from: number; to: number }[]): { from: number; to: number }[] {
  const sorted = spans.filter((s) => s.to - s.from >= SLIVER).sort((a, b) => a.from - b.from || a.to - b.to);
  const out: { from: number; to: number }[] = [];
  for (const s of sorted) {
    const last = out.at(-1);
    if (last && s.from < last.to - SLIVER) last.to = Math.max(last.to, s.to);
    else out.push({ ...s });
  }
  return out;
}

/** The run from `start` to `end` cut into what is there and the wall between. */
function chain(spans: { from: number; to: number }[], start: number, end: number): DimSegment[] {
  const solid = merge(spans.map((s) => ({ from: Math.max(start, s.from), to: Math.min(end, s.to) })));
  const out: DimSegment[] = [];
  let at = start;
  for (const s of solid) {
    if (s.from - at >= SLIVER) out.push({ from: at, to: s.from, solid: false });
    out.push({ from: Math.max(at, s.from), to: s.to, solid: true });
    at = Math.max(at, s.to);
  }
  if (end - at >= SLIVER) out.push({ from: at, to: end, solid: false });
  return out;
}

export function wallDims(project: Project, wallIndex: number): WallDims | null {
  const room = project.room;
  const w = room ? wallFrame(room, wallIndex) : null;
  if (!room || !w) return null;
  const n = room.corners.length;
  const along = (p: Point) => (p.x - w.a.x) * w.ux + (p.y - w.a.y) * w.uy;
  const inner = innerOutline(room);
  // Whole millimetres from the start: the stretches then add up to the wall exactly, as written.
  // The inside outline has the points of curved walls in it: this wall's ends are where its corners are in that.
  const start = Math.round(inner ? along(inner[flatIndex(room, wallIndex)]!) : 0);
  const end = Math.round(inner ? along(inner[flatIndex(room, (wallIndex + 1) % n)]!) : w.length);
  if (end - start < SLIVER) return null;

  const openings = room.openings
    .filter((o) => o.wallStartCornerId === room.corners[wallIndex]!.id)
    .map((o) => ({ from: Math.round(o.offset - o.width / 2), to: Math.round(o.offset + o.width / 2) }));

  // Against the wall: its back within a hand's width of the wall's face, and beside it, not past its ends.
  const face = room.wallThickness / 2;
  const fixtures: { from: number; to: number }[] = [];
  const consider = (outline: Point[]) => {
    const depths = outline.map((p) => (p.x - w.a.x) * w.nx + (p.y - w.a.y) * w.ny);
    const alongs = outline.map(along);
    if (Math.min(...depths) > face + AGAINST || Math.max(...depths) < 0) return;
    const from = Math.round(Math.min(...alongs));
    const to = Math.round(Math.max(...alongs));
    if (to > start + SLIVER && from < end - SLIVER) fixtures.push({ from, to });
  };
  for (const it of project.inventory) {
    // A carpet lies on the floor: it is not something that stands at the wall.
    if (findAsset(it.assetRef)?.category === 'Carpets') continue;
    consider(rectCorners(it.position, it.size, it.rotation));
  }
  for (const p of project.pillars) consider(rectCorners(p.position, p.size, p.rotation));

  const rows: DimRow[] = [];
  if (openings.length) rows.push({ kind: 'openings', segments: chain(openings, start, end) });
  if (fixtures.length) rows.push({ kind: 'fixtures', segments: chain(fixtures, start, end) });
  rows.push({ kind: 'wall', segments: [{ from: start, to: end, solid: false }] });
  return { start, end, rows };
}
