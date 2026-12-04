'use client';

import type { jsPDF as JsPdf } from 'jspdf';
import { activeVariantName } from './variants';
import type { Point } from '@/model/geometry';
import type { Project } from '@/model/project';
import type { ElectricalPoint, RoomPolygon } from '@/model/objects';
import type { Mm } from '@/model/units';
import { footprint, rectCorners } from '@/geometry/transform';
import { openingSpan, wallFrame } from '@/geometry/openings';
import { polygonArea } from '@/geometry/polygon';
import { wallLengths } from '@/geometry/walls';
import { arcAt, hasLinings, roomArea, roomOutline, wallArc, wallCurve, wallLining, wallMiddle, wallRun, wallRuns } from '@/geometry/curve';
import { findAsset } from './assetCatalog';
import { electricalType } from './electricalTypes';
import { electricalAnchor } from '@/geometry/electrical';
import { rackContents } from './racks';
import { placedPlanShape } from './planShapes';
import { activePriceList } from './prices';
import { wallHeightOf, wallStyle } from '@/geometry/wallStyle';
import { isColor, roomFloor, roomWallColor, wallColorName } from '@/lib/finishes';
import { buildPartsList, type PartsList } from './partsList';
import { DEFAULT_MIN_AISLE, innerOutline, layoutIssues } from './layout';
import { elevationShots, overviewShots, wallLabels, type ElevationSpec, type ViewSpec } from './views';
import { wallDims } from './elevationDims';
import { INK, MARGIN, MUTED, PAGE_H, PAGE_W, SAGE, fit, font, num, today } from './pdf/style';
import { resolveSrc } from './assets';
import { zoneFloor, zoneInRoom, zoneOutline, zoneStepLines, zoneSteps, zoneTagAnchor, zoneTagText, zonesOf } from './zones';
import {
  VIEW_BOX,
  drawApprovedStamp,
  drawConceptPage,
  drawCover,
  drawElevationPages,
  drawViewPage,
  elevationLayout,
  numberPages,
  pageFrame,
  type Approved,
  type DocInfo,
} from './pdf/pages';

/** Standard architectural scales, finest first. */
const SCALES = [20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000];

const COLUMN = 92; // right-hand legend / title block
const GUTTER = 8;
const HEADER = 14;
const FOOTER = 14;
/** Paper space around the plan for wall dimensions. */
const DIM_SPACE = 14;

const WALL: [number, number, number] = [43, 46, 49];
/** An offset wall: built in front of the shop's own wall. */
const LINING: [number, number, number] = [207, 207, 203];
const EL_INK: [number, number, number] = [180, 83, 9];
const ITEM_FILL: [number, number, number] = [233, 235, 227];
const FLOOR: [number, number, number] = [246, 244, 238];

const pt = (x: number, y: number): Point => ({ x: x as Mm, y: y as Mm });

/** Pixels per paper mm for the 3D pictures (≈ 120 dpi). */
const PX_PER_MM = 4.8;

export interface PdfOptions {
  /** Draw the imported plan faintly under the drawing. */
  includeUnderlay: boolean;
  /** The plan's live 3D view, printed on the cover with a QR code. */
  liveUrl?: string | null;
  /** 3D views, an isometric and wall elevations (rendered with WebGL). */
  views?: boolean;
  /** Unit and total prices in the parts list (internal: off by default). */
  prices?: boolean;
  /** The plan being printed is the one that was approved: it is stamped, with who and when. */
  approved?: Approved | null;
  onProgress?: (message: string) => void;
}

/**
 * Builds the A3 presentation PDF: cover (with the live 3D link), concept
 * and site readiness with the draft's notes, 3D views from four sides, an
 * isometric, the plan to scale, an elevation of every wall with heights,
 * then the parts list and layout check.
 */
export async function buildPlanPdf(project: Project, opts: PdfOptions): Promise<JsPdf> {
  const progress = opts.onProgress ?? (() => {});
  const { jsPDF, GState } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3', compress: true });
  const variant = activeVariantName(project);
  const title = `${project.name || 'Untitled plan'}${variant ? ` · ${variant}` : ''}`;
  doc.setProperties({ title: `${title} — shop plan`, creator: 'Selected Frame Shop Planner' });
  const info: DocInfo = { name: title, date: today(), liveUrl: opts.liveUrl ?? null, approved: opts.approved ?? null };

  const parts = buildPartsList(project.inventory);
  // Fixtures are numbered by parts-list row; wall racks are R1, R2, …
  const numberOf = new Map<string, string>();
  const racks = project.inventory.filter((it) => it.modules?.length);
  racks.forEach((it, k) => numberOf.set(it.id, `R${k + 1}`));
  parts.rows.forEach((r, i) => r.itemIds.forEach((id) => numberOf.has(id) || numberOf.set(id, String(i + 1))));

  // Pictures first: the slow part, and it can fail without WebGL.
  const extraNotes: string[] = [];
  let overview: ViewSpec[] = [];
  let elevations: ElevationSpec[] = [];
  let images: Record<string, string> = {};
  const layout = elevationLayout(project);
  if (opts.views !== false) {
    overview = overviewShots(project, VIEW_BOX.w / VIEW_BOX.h);
    elevations = elevationShots(project, layout.imgW / layout.imgH);
    if (overview.length + elevations.length > 0) {
      progress('Rendering 3D views…');
      try {
        const { renderShots } = await import('@/render/three/offscreen');
        const everything = [...project.inventory.map((it) => it.id), ...project.pillars.map((p) => p.id)];
        images = await renderShots(project, [
          ...overview.map((v) => ({ spec: v.shot, width: px(VIEW_BOX.w), height: px(VIEW_BOX.h) })),
          // An elevation: the wall alone with what stands at it, then the rest of the shop faintly over that.
          ...elevations.map((v) => {
            const atWall = new Set(v.atWall);
            return {
              spec: v.shot,
              width: px(layout.imgW),
              height: px(layout.imgH),
              takes: (() => {
                const wall = { onlyWall: v.wallIndex, frontLight: true, hidden: new Set(everything.filter((id) => !atWall.has(id))) };
                const shop = { onlyWall: v.wallIndex, frontLight: true, hidden: new Set(v.behindViewer) };
                return [
                  { stage: wall, alpha: 1 },
                  { stage: shop, alpha: ELEVATION.shop, lines: ELEVATION.shopLines },
                  { stage: wall, alpha: 0, lines: ELEVATION.wallLines },
                ];
              })(),
            };
          }),
        ]);
      } catch (e) {
        console.warn('3D pictures failed', e);
        extraNotes.push('The 3D pictures could not be rendered in this browser; open the live link to see the shop in 3D.');
        overview = [];
        elevations = [];
      }
    }
  }

  progress('Building PDF…');
  let qr = null;
  if (info.liveUrl) {
    const QR = await import('qrcode');
    qr = QR.create(info.liveUrl, { errorCorrectionLevel: 'M' }).modules;
  }
  drawCover(doc, info, qr);
  doc.addPage('a3', 'landscape');
  drawConceptPage(doc, info, project, extraNotes);

  for (const v of overview) {
    doc.addPage('a3', 'landscape');
    drawViewPage(
      doc,
      info,
      v.shot.kind === 'ortho' ? 'Isometric View' : '3D View',
      images[v.shot.id],
      // The walls' numbers, as on the plan.
      images[v.shot.id] ? wallLabels(project, v.shot, VIEW_BOX.w / VIEW_BOX.h) : [],
    );
  }

  doc.addPage('a3', 'landscape');
  drawPlanPage(doc, info, project, parts, numberOf, opts, GState);
  const elLabels = electricalLabels(project);
  if (elLabels.size > 0) {
    doc.addPage('a3', 'landscape');
    drawPlanPage(doc, info, project, parts, numberOf, opts, GState, elLabels);
  }
  drawElevationPages(doc, info, elevations, images, layout, (spec) =>
    (project.electrical ?? [])
      .filter((e) => e.wallStartCornerId === spec.wallStartCornerId && !e.position)
      .map((e) => ({
        x: spec.sign * ((e.offset ?? 0) - spec.length / 2),
        height: e.height,
        label: elLabels.get(e.id) ?? '',
      })),
    (spec) => wallDims(project, spec.wallIndex),
  );
  drawListPages(doc, info, project, parts, !!opts.prices);
  numberPages(doc);
  return doc;
}

const px = (paperMm: number) => Math.round(paperMm * PX_PER_MM);

/**
 * An elevation: the wall and what stands at it in full and in firm line;
 * what stands further into the shop faintly over that, in light line.
 */
const ELEVATION = { shop: 0.38, shopLines: 0.28, wallLines: 0.85 };

export async function downloadPlanPdf(project: Project, opts: PdfOptions): Promise<void> {
  const doc = await buildPlanPdf(project, opts);
  const variant = activeVariantName(project);
  const base = `${project.name || 'plan'}${variant ? ` ${variant}` : ''}`.trim().replace(/\s+/g, '-').toLowerCase();
  doc.save(`${base}-plan.pdf`);
}

// ---------------------------------------------------------------------------
// Page 1: the drawing
// ---------------------------------------------------------------------------

type GStateCtor = typeof import('jspdf').GState;

function drawPlanPage(
  doc: JsPdf,
  info: DocInfo,
  project: Project,
  parts: PartsList,
  numberOf: Map<string, string>,
  opts: PdfOptions,
  GState: GStateCtor,
  /** The electrical plan: fixtures faint, outlets numbered E1…, their legend in the column. */
  electrical: Map<string, string> | null = null,
) {
  const room = project.room;
  const area = {
    x: MARGIN,
    y: MARGIN + HEADER,
    w: PAGE_W - 2 * MARGIN - COLUMN - GUTTER,
    h: PAGE_H - 2 * MARGIN - HEADER - FOOTER,
  };

  // The title block in the column carries the brand.
  pageFrame(doc, info, electrical ? 'Electrical Plan' : 'Plan View', { brand: false });
  const column = (scale: number | null) =>
    electrical
      ? drawColumn(doc, project, parts, scale, {
          heading: 'ELECTRICAL',
          rows: electricalLegend(project, electrical),
          empty: 'No electrical points.',
          more: 'see the elevations',
        })
      : drawColumn(doc, project, parts, scale, undefined, info.approved ?? null);

  // World extent of everything that gets drawn
  const pts: Point[] = [];
  if (room) {
    const h = room.wallThickness;
    // With the curves of its walls: a wall that bows out is part of the drawing.
    for (const c of roomOutline(room)) {
      pts.push(pt(c.x - h, c.y), pt(c.x + h, c.y), pt(c.x, c.y - h), pt(c.x, c.y + h));
    }
  }
  for (const it of project.inventory) pts.push(...rectCorners(it.position, it.size, it.rotation));
  for (const p of project.pillars) pts.push(...rectCorners(p.position, p.size, p.rotation));
  // The plan sets the scale; an underlay only fills in around it (clipped
  // below), unless it is the only thing there is.
  const u = opts.includeUnderlay ? project.underlay : null;
  if (u && pts.length === 0) {
    pts.push(u.position, pt(u.position.x + u.width, u.position.y + u.width * u.aspect));
  }

  if (pts.length === 0) {
    doc.setFontSize(12);
    doc.text('Nothing to draw yet — draw the room and place fixtures first.', area.x, area.y + 20);
    column(null);
    return;
  }

  const minX = Math.min(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const worldW = Math.max(...pts.map((p) => p.x)) - minX;
  const worldH = Math.max(...pts.map((p) => p.y)) - minY;
  const availW = area.w - 2 * DIM_SPACE;
  const availH = area.h - 2 * DIM_SPACE;
  const scale =
    SCALES.find((s) => worldW / s <= availW && worldH / s <= availH) ??
    Math.ceil(Math.max(worldW / availW, worldH / availH) / 100) * 100;

  const ox = area.x + (area.w - worldW / scale) / 2;
  const oy = area.y + (area.h - worldH / scale) / 2;
  const X = (x: number) => ox + (x - minX) / scale;
  const Y = (y: number) => oy + (y - minY) / scale;
  const P = (p: Point) => [X(p.x), Y(p.y)] as const;

  // Underlay, faint and clipped to the drawing area
  const underlaySrc = resolveSrc(u?.src);
  if (u && underlaySrc) {
    doc.saveGraphicsState();
    doc.rect(area.x, area.y, area.w, area.h, null);
    doc.clip();
    doc.discardPath();
    doc.setGState(new GState({ opacity: 0.22 }));
    doc.addImage(underlaySrc, 'JPEG', X(u.position.x), Y(u.position.y), u.width / scale, (u.width * u.aspect) / scale);
    doc.restoreGraphicsState();
  }

  if (room?.closed) {
    const inner = innerOutline(room);
    // Offset walls: what lies between the walls as built and the floor one can stand on.
    const built = hasLinings(room) ? innerOutline(room, true) : null;
    if (built) polygon(doc, built.map(P), LINING, null);
    if (inner) polygon(doc, inner.map(P), FLOOR, built ? WALL : null, 0.15);
    drawZones(doc, project, P, GState);
    drawWalls(doc, room, P);
    drawOpenings(doc, room, P, scale);
    drawWallDimensions(doc, room, P, scale);
    drawWallNumbers(doc, room, P);
  } else if (room) {
    doc.setDrawColor(...WALL);
    doc.setLineWidth(0.5);
    for (let i = 0; i + 1 < room.corners.length; i++) {
      doc.line(...P(room.corners[i]!.point), ...P(room.corners[i + 1]!.point));
    }
  }

  for (const p of project.pillars) {
    polygon(doc, footprint(p).map(P), [85, 88, 92], null);
  }

  for (const it of project.inventory) {
    const corners = rectCorners(it.position, it.size, it.rotation).map(P);
    // The model seen from above where there is one, else the footprint.
    const shape = placedPlanShape(it);
    // On the electrical plan fixtures are only there for orientation.
    const fill: [number, number, number] = electrical ? [250, 250, 248] : ITEM_FILL;
    const edge: [number, number, number] = electrical ? [190, 192, 186] : [70, 74, 66];
    if (shape) {
      planShapePath(doc, shape.fill.map((r) => r.map(P)), fill, edge, 0.18);
      if (!electrical && shape.lines.length) {
        doc.setDrawColor(...SAGE);
        doc.setLineWidth(0.08);
        for (const l of shape.lines) {
          const pts = l.map(P);
          doc.lines(pts.slice(1).map(([x, y], i) => [x - pts[i]![0], y - pts[i]![1]]), pts[0]![0], pts[0]![1], [1, 1], 'S', false);
        }
      }
      // Signs and trays on top.
      for (const r of shape.extra) planShapePath(doc, [r.map(P)], fill, edge, 0.12);
      continue;
    }
    // A box that is not from the catalog: its rectangle, or its round outline.
    polygon(doc, it.shape === 'round' ? footprint(it).map(P) : corners, fill, electrical ? [190, 192, 186] : SAGE, 0.2);
    if (electrical || it.shape === 'round') continue;
    // Back edge: the side that goes against a wall.
    doc.setDrawColor(...SAGE);
    doc.setLineWidth(0.6);
    doc.line(...corners[0]!, ...corners[1]!);
  }
  drawZoneTags(doc, project, P);
  if (electrical) {
    drawElectricalPoints(doc, project, electrical, P);
  } else {
    // Numbers last so they sit on top of everything.
    for (const it of project.inventory) {
      const n = numberOf.get(it.id);
      if (n !== undefined) badge(doc, X(it.position.x), Y(it.position.y), n);
    }
    drawKeptDimensions(doc, project, P, scale);
    drawPlanNotes(doc, project, P);
  }

  drawScaleBar(doc, scale, area.x, PAGE_H - MARGIN - 4);
  column(scale);
}

/** Electrical points numbered along the walls (wall 1 first, from its start), floor boxes last. */
export function electricalLabels(project: Project): Map<string, string> {
  const room = project.room;
  const order = (e: ElectricalPoint) => {
    const i = room && e.wallStartCornerId ? room.corners.findIndex((c) => c.id === e.wallStartCornerId) : -1;
    return i < 0 ? 1e9 : i * 1e6 + (e.offset ?? 0);
  };
  const sorted = [...(project.electrical ?? [])].sort((a, b) => order(a) - order(b));
  return new Map(sorted.map((e, k) => [e.id, `E${k + 1}`]));
}

function electricalLegend(project: Project, labels: Map<string, string>): LegendRow[] {
  const room = project.room;
  return [...(project.electrical ?? [])]
    .sort((a, b) => Number(labels.get(a.id)!.slice(1)) - Number(labels.get(b.id)!.slice(1)))
    .map((e) => {
      const t = electricalType(e.kind);
      const a = electricalAnchor(room, e);
      const where = a?.index != null ? `wall ${a.index + 1} · ${num(e.height)} mm up` : 'in the floor';
      return { badge: labels.get(e.id)!, title: t.name, sub: e.note ? `${where} · ${e.note}` : where };
    });
}

function drawElectricalPoints(
  doc: JsPdf,
  project: Project,
  labels: Map<string, string>,
  P: (p: Point) => readonly [number, number],
) {
  for (const e of project.electrical ?? []) {
    const a = electricalAnchor(project.room, e);
    if (!a) continue;
    const [x, y] = P(a.point);
    // Badge just inside the room, a tick to the wall.
    const bx = x + a.nx * 4;
    const by = y + a.ny * 4;
    doc.setDrawColor(...EL_INK);
    doc.setLineWidth(0.3);
    if (a.index !== null) doc.line(x, y, bx, by);
    doc.setFillColor(255, 248, 238);
    doc.circle(bx, by, 2.6, 'FD');
    font(doc, 6, 'bold', EL_INK);
    doc.text(labels.get(e.id) ?? '', bx, by, { align: 'center', baseline: 'middle' });
  }
}

/** Notes written on the plan: a boxed text and an arrow. */
function drawPlanNotes(doc: JsPdf, project: Project, P: (p: Point) => readonly [number, number]) {
  for (const n of project.annotations ?? []) {
    if (!n.text.trim()) continue;
    const [x, y] = P(n.position);
    font(doc, 7);
    const lines = n.text.split('\n').flatMap((l) => doc.splitTextToSize(l, 48) as string[]);
    const w = Math.max(...lines.map((l) => doc.getTextWidth(l))) + 4;
    const h = lines.length * 3.1 + 2.4;
    if (n.target) {
      const [tx, ty] = P(n.target);
      const len = Math.hypot(tx - x, ty - y) || 1;
      const ux = (tx - x) / len;
      const uy = (ty - y) / len;
      doc.setDrawColor(...INK);
      doc.setFillColor(...INK);
      doc.setLineWidth(0.25);
      doc.line(x, y, tx - ux * 1.8, ty - uy * 1.8);
      doc.triangle(tx, ty, tx - ux * 1.8 - uy * 0.8, ty - uy * 1.8 + ux * 0.8, tx - ux * 1.8 + uy * 0.8, ty - uy * 1.8 - ux * 0.8, 'F');
    }
    doc.setFillColor(255, 253, 247);
    doc.setDrawColor(...INK);
    doc.setLineWidth(0.25);
    doc.rect(x - w / 2, y - h / 2, w, h, 'FD');
    font(doc, 7);
    lines.forEach((l, i) => doc.text(l, x, y - h / 2 + 3.4 + i * 3.1, { align: 'center' }));
  }
}

/** Several closed rings as one path, filled even-odd (holes stay open) and outlined. */
function planShapePath(
  doc: JsPdf,
  rings: (readonly [number, number])[][],
  fill: [number, number, number],
  stroke: [number, number, number],
  lineWidth: number,
) {
  const ops: { op: string; c: number[] }[] = [];
  for (const r of rings) {
    if (r.length < 3) continue;
    ops.push({ op: 'm', c: [r[0]![0], r[0]![1]] });
    for (const p of r.slice(1)) ops.push({ op: 'l', c: [p[0], p[1]] });
    ops.push({ op: 'h', c: [] });
  }
  if (!ops.length) return;
  doc.setFillColor(...fill);
  doc.setDrawColor(...stroke);
  doc.setLineWidth(lineWidth);
  doc.path(ops);
  doc.fillStrokeEvenOdd();
}

function polygon(
  doc: JsPdf,
  pts: (readonly [number, number])[],
  fill: [number, number, number] | null,
  stroke: [number, number, number] | null,
  lineWidth = 0.2,
) {
  if (pts.length < 3) return;
  const [x0, y0] = pts[0]!;
  const deltas = pts.slice(1).map(([x, y], i) => [x - pts[i]![0], y - pts[i]![1]]);
  if (fill) doc.setFillColor(...fill);
  if (stroke) {
    doc.setDrawColor(...stroke);
    doc.setLineWidth(lineWidth);
  }
  doc.lines(deltas, x0, y0, [1, 1], fill && stroke ? 'FD' : fill ? 'F' : 'S', true);
}

const WALKWAY: [number, number, number] = [154, 123, 63];

const hexRgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0) as [number, number, number];

/**
 * The floor zones, on the floor and under the walls and fixtures: a tint
 * of a zone's own floor, lighter where the floor is higher and darker where
 * it is lower, a walkway hatched, a line for every step. Only what is in
 * the shop.
 */
function drawZones(doc: JsPdf, project: Project, P: (p: Point) => readonly [number, number], GState: GStateCtor) {
  const room = project.room;
  for (const z of zonesOf(project)) {
    const visible = zoneInRoom(zoneOutline(z), room);
    if (visible.length < 3) continue;
    const pts = visible.map(P);
    const steps = zoneSteps(z);
    const floor = zoneFloor(z, room);
    const tint: [number, number, number] = floor.own ? hexRgb(floor.color) : steps < 0 ? [22, 24, 26] : !steps && z.walkway ? WALKWAY : [255, 255, 255];
    const opacity = floor.own ? 0.4 : steps > 0 ? 0.7 : steps < 0 ? 0.1 : z.walkway ? 0.12 : 0.4;

    doc.saveGraphicsState();
    doc.setGState(new GState({ opacity }));
    polygon(doc, pts, tint, null);
    doc.restoreGraphicsState();

    // Inside it, cut off at its edge: the hatching of a walkway, the fronts of the steps.
    doc.saveGraphicsState();
    doc.lines(pts.slice(1).map(([x, y], i) => [x - pts[i]![0], y - pts[i]![1]]), pts[0]![0], pts[0]![1], [1, 1], null, true);
    doc.clip();
    doc.discardPath();
    if (z.walkway) {
      const xs = pts.map((q) => q[0]);
      const ys = pts.map((q) => q[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      doc.setDrawColor(...WALKWAY);
      doc.setLineWidth(0.12);
      for (let x = x0 - (y1 - y0); x < x1; x += 2.2) doc.line(x, y1, x + (y1 - y0), y0);
    }
    doc.setDrawColor(70, 74, 66);
    doc.setLineWidth(0.15);
    for (const [a, b] of zoneStepLines(z, room)) doc.line(...P(a), ...P(b));
    doc.restoreGraphicsState();

    // Its edge: solid where the floor steps up or down, dashed where it only changes.
    if (!steps) doc.setLineDashPattern([1.4, 0.9], 0);
    polygon(doc, pts, null, !steps && z.walkway ? WALKWAY : [70, 74, 66], steps ? 0.3 : 0.2);
    doc.setLineDashPattern([], 0);
  }
}

/** What each zone is, in a small tag on it, over the fixtures. */
function drawZoneTags(doc: JsPdf, project: Project, P: (p: Point) => readonly [number, number]) {
  for (const z of zonesOf(project)) {
    if (zoneInRoom(zoneOutline(z), project.room).length < 3) continue;
    // The standard PDF fonts have no minus sign of their own.
    const text = zoneTagText(z).replace(/−/g, '-');
    const anchor = zoneTagAnchor(z, project.room);
    const [ax, ay] = P(anchor.at);
    // At an edge: just outside it.
    const x = ax + (anchor.out?.x ?? 0) * 3;
    const y = ay + (anchor.out?.y ?? 0) * 3;
    font(doc, 6.5, 'normal', INK);
    const w = doc.getTextWidth(text) + 3.6;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...(z.walkway ? WALKWAY : MUTED));
    doc.setLineWidth(0.15);
    doc.roundedRect(x - w / 2, y - 1.9, w, 3.8, 1.9, 1.9, 'FD');
    doc.text(text, x, y, { align: 'center', baseline: 'middle' });
  }
}

function badge(doc: JsPdf, x: number, y: number, label: string) {
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.25);
  doc.circle(x, y, 2.4, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(...INK);
  doc.text(label, x, y, { align: 'center', baseline: 'middle' });
}

/** Walls as solid bands, interrupted by their openings. */
function drawWalls(doc: JsPdf, room: RoomPolygon, P: (p: Point) => readonly [number, number]) {
  const half = room.wallThickness / 2;
  for (let i = 0; i < room.corners.length; i++) {
    const w = wallFrame(room, i);
    if (!w) continue;
    const holes = room.openings
      // (A niche is a recess in the offset wall in front: the wall itself is whole behind it.)
      .filter((o) => o.wallStartCornerId === room.corners[i]!.id && o.kind !== 'niche')
      .map((o) => openingSpan(room, o))
      .filter((s): s is NonNullable<typeof s> => !!s)
      .sort((a, b) => a.offset - b.offset);
    const clear = !!wallStyle(room, i).transparent;
    const arc = wallArc(room, i);
    if (arc) {
      // A curved wall: a band along its arc (it has no openings), its ends running on half a thickness like a straight wall's.
      const side = -w.uy * w.nx + w.ux * w.ny >= 0 ? 1 : -1;
      const steps = 32;
      const at = (k: number, to: number) => {
        const t = Math.max(0, Math.min(1, k / steps));
        const q = arcAt(arc, t);
        const over = k < 0 ? -half : k > steps ? half : 0;
        return pt(q.point.x + q.ux * over + -q.uy * side * half * to, q.point.y + q.uy * over + q.ux * side * half * to);
      };
      const ks = Array.from({ length: steps + 3 }, (_, k) => k - 1);
      const outer = ks.map((k) => at(k, -1));
      const inner = ks.map((k) => at(k, 1));
      if (!clear) {
        polygon(doc, [...outer, ...inner.reverse()].map(P), WALL, null);
      } else {
        doc.setDrawColor(...WALL);
        doc.setLineWidth(0.2);
        doc.setLineDashPattern([1.2, 0.8], 0);
        for (const line of [outer, inner]) {
          const pts = line.map(P);
          doc.lines(pts.slice(1).map(([x, y], k) => [x - pts[k]![0], y - pts[k]![1]]), pts[0]![0], pts[0]![1], [1, 1], 'S', false);
        }
        doc.setLineDashPattern([], 0);
      }
      continue;
    }
    const piece = (from: number, to: number) => {
      if (to - from < 1) return;
      const at = (d: number, side: number) =>
        pt(w.a.x + w.ux * d + w.nx * half * side, w.a.y + w.uy * d + w.ny * half * side);
      if (!clear) {
        polygon(doc, [at(from, -1), at(to, -1), at(to, 1), at(from, 1)].map(P), WALL, null);
        return;
      }
      // See-through wall: outline only, dashed.
      doc.setDrawColor(...WALL);
      doc.setLineWidth(0.2);
      doc.setLineDashPattern([1.2, 0.8], 0);
      doc.line(...P(at(from, -1)), ...P(at(to, -1)));
      doc.line(...P(at(from, 1)), ...P(at(to, 1)));
      doc.setLineDashPattern([], 0);
    };
    let cursor = -half;
    for (const s of holes) {
      piece(cursor, s.offset - s.width / 2);
      cursor = Math.max(cursor, s.offset + s.width / 2);
    }
    piece(cursor, w.length + half);
  }
}

function drawOpenings(doc: JsPdf, room: RoomPolygon, P: (p: Point) => readonly [number, number], scale: number) {
  const half = room.wallThickness / 2;
  doc.setDrawColor(...INK);
  for (const o of room.openings) {
    const s = openingSpan(room, o);
    if (!s) continue;
    const at = (p: Point, d: number) => pt(p.x + s.nx * d, p.y + s.ny * d);
    if (o.kind === 'niche') {
      // A niche shows in the offset wall's outline; one that starts above the floor is dashed in over it.
      const face = half + wallLining(room, s.index);
      if (face <= half) continue;
      if (o.sillHeight > 0) {
        doc.setLineWidth(0.15);
        doc.setLineDashPattern([1.2, 0.8], 0);
        const box = [at(s.p1, half), at(s.p1, face), at(s.p2, face), at(s.p2, half)].map(P);
        doc.lines(box.slice(1).map(([x, y], k) => [x - box[k]![0], y - box[k]![1]]), box[0]![0], box[0]![1], [1, 1], 'S', true);
        doc.setLineDashPattern([], 0);
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6);
      doc.setTextColor(...MUTED);
      // Its width, outside the wall: what stands in the niche would hide it anywhere inside.
      doc.text(`Niche ${num(s.width)}`, ...P(at(s.center, -(half + 2.6 * scale))), { align: 'center', baseline: 'middle' });
      continue;
    }
    doc.setLineWidth(0.3);
    doc.setLineDashPattern([], 0);
    for (const p of [s.p1, s.p2]) doc.line(...P(at(p, -half)), ...P(at(p, half)));

    const side = o.swing === 'in' ? 1 : -1;
    const leaf = (hinge: Point, free: Point, len: number) => {
      const tip = at(hinge, side * len);
      doc.setLineWidth(0.35);
      doc.line(...P(hinge), ...P(tip));
      // Quarter arc from the open leaf tip back to the closed position.
      const a0 = Math.atan2(tip.y - hinge.y, tip.x - hinge.x);
      let a1 = Math.atan2(free.y - hinge.y, free.x - hinge.x);
      if (a1 - a0 > Math.PI) a1 -= 2 * Math.PI;
      if (a0 - a1 > Math.PI) a1 += 2 * Math.PI;
      const steps = 16;
      const arc = Array.from({ length: steps + 1 }, (_, k) => {
        const a = a0 + ((a1 - a0) * k) / steps;
        return P(pt(hinge.x + Math.cos(a) * len, hinge.y + Math.sin(a) * len));
      });
      doc.setLineWidth(0.15);
      doc.setLineDashPattern([0.8, 0.6], 0);
      doc.lines(arc.slice(1).map(([x, y], k) => [x - arc[k]![0], y - arc[k]![1]]), arc[0]![0], arc[0]![1]);
      doc.setLineDashPattern([], 0);
    };
    if (o.kind === 'door') {
      if (o.hinge === 'start') leaf(s.p1, s.p2, s.width);
      else leaf(s.p2, s.p1, s.width);
    } else if (o.kind === 'double-door') {
      leaf(s.p1, s.center, s.width / 2);
      leaf(s.p2, s.center, s.width / 2);
    } else if (o.kind === 'opening') {
      doc.setLineWidth(0.15);
      doc.setLineDashPattern([1.5, 1], 0);
      doc.line(...P(s.p1), ...P(s.p2));
      doc.setLineDashPattern([], 0);
    } else {
      doc.setLineWidth(0.15);
      for (const k of [-0.5, 0, 0.5]) doc.line(...P(at(s.p1, half * k)), ...P(at(s.p2, half * k)));
    }
    // Opening width, inside the room
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.setTextColor(...MUTED);
    const label = at(s.center, half + 4 * scale);
    doc.text(num(s.width), ...P(label), { align: 'center', baseline: 'middle' });
  }
}

/** Each wall's length on a dimension line just outside the room. */
function drawWallDimensions(doc: JsPdf, room: RoomPolygon, P: (p: Point) => readonly [number, number], scale: number) {
  const lengths = wallLengths(room.corners, room.closed);
  const offset = room.wallThickness / 2 + 6 * scale;
  doc.setDrawColor(...MUTED);
  doc.setTextColor(...INK);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  lengths.forEach((len, i) => {
    const w = wallFrame(room, i);
    if (!w || len < 1) return;
    // A wall that bows out of the room: its measure stands clear of the bow.
    const bow = wallCurve(room, i);
    const clearOf = offset + Math.max(0, bow);
    const out = (p: Point, d: number) => pt(p.x - w.nx * d, p.y - w.ny * d);
    const a = P(out(w.a, clearOf));
    const b = P(out(w.b, clearOf));
    doc.setLineWidth(0.15);
    doc.line(...a, ...b);
    for (const p of [w.a, w.b]) doc.line(...P(out(p, clearOf - 2 * scale)), ...P(out(p, clearOf + 2 * scale)));
    // Readable from the bottom or the right: angle in (−90°, 90°].
    let angle = (-Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle <= -90) angle += 180;
    // Sit the text 1 mm off the line on the side its "up" points to.
    const rad = (angle * Math.PI) / 180;
    const upX = -Math.sin(rad);
    const upY = -Math.cos(rad);
    const tx = (a[0] + b[0]) / 2 + upX * 1;
    const ty = (a[1] + b[1]) / 2 + upY * 1;
    // A curved wall: between its corners, and along the wall itself.
    doc.text(
      bow ? `${num(len)} straight · ${num(wallRun(room, i))} along the curve · R ${num(wallArc(room, i)?.radius ?? 0)}` : num(len),
      tx,
      ty,
      { align: 'center', angle },
    );
  });
}

/** Dimension lines kept with the measuring tape. */
function drawKeptDimensions(doc: JsPdf, project: Project, P: (p: Point) => readonly [number, number], scale: number) {
  const list = project.dimensions ?? [];
  if (!list.length) return;
  doc.setDrawColor(...INK);
  doc.setTextColor(...INK);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  for (const d of list) {
    const len = Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y);
    if (len < 1) continue;
    const a = P(d.a);
    const b = P(d.b);
    const ux = (d.b.x - d.a.x) / len;
    const uy = (d.b.y - d.a.y) / len;
    doc.setLineWidth(0.18);
    doc.line(...a, ...b);
    // End ticks across the line, 1.5 mm long on paper.
    for (const p of [d.a, d.b]) {
      const t = 0.75 * scale;
      doc.line(...P(pt(p.x - uy * t, p.y + ux * t)), ...P(pt(p.x + uy * t, p.y - ux * t)));
    }
    let angle = (-Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle <= -90) angle += 180;
    const rad = (angle * Math.PI) / 180;
    doc.text(num(len), (a[0] + b[0]) / 2 - Math.sin(rad), (a[1] + b[1]) / 2 - Math.cos(rad), { align: 'center', angle });
  }
}

/** The room's wall height, or the range when walls differ. */
/** What the shop is finished in, where it was chosen: the floor, and the walls' colour. */
function finishFacts(room: RoomPolygon | null): [string, string][] {
  if (!room?.closed) return [];
  const out: [string, string][] = [];
  if (room.finish?.floor) out.push(['Floor', roomFloor(room).label]);
  const own = room.corners.filter((_, i) => !wallStyle(room, i).transparent && isColor(wallStyle(room, i).color)).length;
  if (room.finish?.wall || own) {
    out.push(['Walls', `${wallColorName(roomWallColor(room))}${own ? ` · ${own} in ${own === 1 ? 'its' : 'their'} own colour` : ''}`]);
  }
  return out;
}

function wallHeightLabel(room: RoomPolygon): string {
  const hs = room.corners.map((_, i) => wallHeightOf(room, i));
  const lo = Math.min(...hs);
  const hi = Math.max(...hs);
  return lo === hi ? `${num(lo)} mm` : `${num(lo)}–${num(hi)} mm`;
}

/** "Wall n" just inside each wall, matching the elevation pages. */
function drawWallNumbers(doc: JsPdf, room: RoomPolygon, P: (p: Point) => readonly [number, number]) {
  room.corners.forEach((_, i) => {
    const w = wallFrame(room, i);
    if (!w || w.length < 1000) return;
    const a = P(w.a);
    const b = P(w.b);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) return;
    // Paper-space inward normal from the paper-space wall direction.
    const n = P(pt(w.a.x + w.nx * 1000, w.a.y + w.ny * 1000));
    const nl = Math.hypot(n[0] - a[0], n[1] - a[1]);
    const nx = (n[0] - a[0]) / nl;
    const ny = (n[1] - a[1]) / nl;
    const t = (room.wallThickness / 2) * (nl / 1000) + 3.2;
    font(doc, 6.5, 'bold', SAGE);
    // At the wall's middle: of its curve, for a curved wall.
    const m = P(wallMiddle(room, i) ?? pt((w.a.x + w.b.x) / 2, (w.a.y + w.b.y) / 2));
    doc.text(`W${i + 1}`, m[0] + nx * t, m[1] + ny * t, { align: 'center', baseline: 'middle' });
  });
}

function drawScaleBar(doc: JsPdf, scale: number, x: number, y: number) {
  // Longest round length that stays under ~70 mm of paper.
  const candidates = [500, 1000, 2000, 5000, 10000, 20000, 50000];
  const len = [...candidates].reverse().find((l) => l / scale <= 70) ?? candidates[0]!;
  const paper = len / scale;
  const segments = 5;
  doc.setLineWidth(0.2);
  doc.setDrawColor(...INK);
  for (let i = 0; i < segments; i++) {
    doc.setFillColor(...(i % 2 === 0 ? INK : ([255, 255, 255] as [number, number, number])));
    doc.rect(x + (paper / segments) * i, y - 1.5, paper / segments, 1.5, 'FD');
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...INK);
  doc.text('0', x, y - 2.5, { align: 'center' });
  doc.text(`${num(len / 1000, 1)} m`, x + paper, y - 2.5, { align: 'center' });
  doc.text(`Scale 1:${scale} on A3`, x + paper + 6, y);
}

interface LegendRow {
  badge: string;
  title: string;
  sub: string;
}

/** Wall racks (R1…) then fixtures by parts-list row. */
function fixtureLegend(project: Project, parts: PartsList): LegendRow[] {
  return [
    ...project.inventory
      .filter((it) => it.modules?.length)
      .map((it, k) => ({ badge: `R${k + 1}`, title: it.name, sub: rackContents(it.modules!) })),
    ...parts.rows.map((r, i) => ({
      badge: String(i + 1),
      title: `${r.quantity}× ${r.name}`,
      sub: r.catalog ? r.itemNumber || 'no item number' : 'not in catalog',
    })),
  ];
}

/** A numbered legend (fixtures, or electrical points) and the title block. */
function drawColumn(
  doc: JsPdf,
  project: Project,
  parts: PartsList,
  scale: number | null,
  legend: { heading: string; rows: LegendRow[]; empty: string; more: string } = {
    heading: 'FIXTURES',
    rows: fixtureLegend(project, parts),
    empty: 'No fixtures placed.',
    more: 'see the parts list',
  },
  /** The plan is the approved one: the title block says so, with the stamp. */
  approved: Approved | null = null,
) {
  const x = PAGE_W - MARGIN - COLUMN;
  let y = MARGIN + HEADER;
  doc.setDrawColor(...MUTED);
  doc.setLineWidth(0.2);
  doc.line(x - GUTTER / 2, MARGIN, x - GUTTER / 2, PAGE_H - MARGIN);

  font(doc, 9, 'bold');
  doc.text(legend.heading, x, y);
  y += 6;

  // The title block grows upwards by a row for each finish chosen, and for the stamp of an approved plan.
  const finishes = finishFacts(project.room);
  const STAMP_H = 30;
  const titleTop = PAGE_H - MARGIN - 62 - 6 * finishes.length - (approved ? 6 + STAMP_H : 0);
  const rowH = 6.2;
  const entries = legend.rows;
  const fits = Math.max(0, Math.floor((titleTop - y - 8) / rowH));
  const shown = entries.length > fits ? fits - 1 : entries.length;
  entries.slice(0, Math.max(0, shown)).forEach((r) => {
    badge(doc, x + 2.4, y - 1, r.badge);
    font(doc, 8);
    doc.text(fit(doc, r.title, COLUMN - 8), x + 7, y - 1.6);
    font(doc, 6, 'normal', MUTED);
    doc.text(fit(doc, r.sub, COLUMN - 8), x + 7, y + 1.2);
    y += rowH;
  });
  if (entries.length === 0) {
    font(doc, 8, 'normal', MUTED);
    doc.text(legend.empty, x, y);
  } else if (shown < entries.length) {
    font(doc, 7, 'normal', MUTED);
    doc.text(`+ ${entries.length - shown} more — ${legend.more}`, x, y);
  }

  // Title block
  const room = project.room;
  const areaM2 = room ? roomArea(room) / 1e6 : 0;
  const walls = room ? wallRuns(room).reduce((a, b) => a + b, 0) : 0;
  const rows: [string, string][] = [
    ['Project', project.name || 'Untitled plan'],
    ...(activeVariantName(project) ? ([['Layout', activeVariantName(project)!]] as [string, string][]) : []),
    ['Date', new Date().toLocaleDateString('da-DK')],
    ['Scale', scale ? `1:${scale} (A3)` : '—'],
    ['Floor area', room?.closed ? `${num(areaM2, 2, true)} m²` : '—'],
    ['Wall length', room ? `${num(walls / 1000, 2, true)} m` : '—'],
    ['Wall height', room ? wallHeightLabel(room) : '—'],
    ...finishes,
    ...(approved ? ([['Approved', `${approved.by} · ${approved.at}`]] as [string, string][]) : []),
    ['Fixtures', `${parts.totalUnits} units · ${num(parts.totalWeightKg, 1)} kg`],
    ['Hanger capacity', parts.totalHangers ? num(parts.totalHangers) : '—'],
    ['Shelf metres', parts.totalShelfMeters ? `${num(parts.totalShelfMeters, 2, true)} m` : '—'],
  ];
  let ty = titleTop;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.3);
  doc.rect(x, ty - 5, COLUMN, PAGE_H - MARGIN - ty + 5);
  for (const [k, v] of rows) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text(k.toUpperCase(), x + 3, ty);
    doc.setFontSize(8);
    doc.setTextColor(...INK);
    doc.text(fit(doc, v, COLUMN - 36), x + 33, ty);
    ty += 6;
  }
  if (approved) drawApprovedStamp(doc, x + COLUMN / 2, PAGE_H - MARGIN - 8 - STAMP_H / 2, approved, 0.95);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('Selected Frame · Shop Planner', x + 3, PAGE_H - MARGIN - 2.5);
}

// ---------------------------------------------------------------------------
// Page 2+: parts list, layout check, notes
// ---------------------------------------------------------------------------

function drawListPages(doc: JsPdf, info: DocInfo, project: Project, parts: PartsList, prices = false) {
  const TOP = MARGIN + 24;
  const BOTTOM = PAGE_H - MARGIN - 10;
  const page = () => {
    doc.addPage('a3', 'landscape');
    pageFrame(doc, info, 'Parts list & checks');
  };
  page();
  let y = TOP;
  const newPageIfNeeded = (need: number) => {
    if (y + need > BOTTOM) {
      page();
      y = TOP;
    }
  };
  const heading = (text: string) => {
    newPageIfNeeded(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...INK);
    doc.text(text, MARGIN, y);
    y += 8;
  };

  heading('Parts list');
  // With prices, Name, Material and HS codes give up room for two price columns.
  const p = prices ? 1 : 0;
  const cols = [
    { title: 'No.', w: 12, align: 'left' as const },
    { title: 'Item number', w: 34, align: 'left' as const },
    { title: 'Name', w: 92 - 30 * p, align: 'left' as const },
    { title: 'Category', w: 34, align: 'left' as const },
    { title: 'Qty', w: 14, align: 'right' as const },
    { title: 'W × D × H (mm)', w: 50, align: 'left' as const },
    { title: 'Material', w: 50 - 10 * p, align: 'left' as const },
    { title: 'Unit kg', w: 22, align: 'right' as const },
    { title: 'Total kg', w: 24, align: 'right' as const },
    { title: 'Hangers', w: 20, align: 'right' as const },
    { title: 'HS codes', w: 44 - 10 * p, align: 'left' as const },
    ...(prices
      ? [
          { title: 'Unit €', w: 22, align: 'right' as const },
          { title: 'Total €', w: 28, align: 'right' as const },
        ]
      : []),
  ];
  const money = (n: number | undefined) => (n === undefined ? '' : num(n, 2, true));
  const row = (cells: string[], bold = false) => {
    newPageIfNeeded(7);
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...INK);
    let x = MARGIN;
    cells.forEach((c, i) => {
      const col = cols[i]!;
      const text = fit(doc, c, col.w - 2);
      if (col.align === 'right') doc.text(text, x + col.w - 2, y, { align: 'right' });
      else doc.text(text, x, y);
      x += col.w;
    });
    doc.setDrawColor(220, 218, 210);
    doc.setLineWidth(0.15);
    doc.line(MARGIN, y + 2, x, y + 2);
    y += 6;
  };
  row(cols.map((c) => c.title), true);
  parts.rows.forEach((r, i) =>
    row([
      String(i + 1),
      r.itemNumber,
      r.name,
      r.category,
      String(r.quantity),
      r.round ? `Ø ${num(r.width)} × ${num(r.height)}` : `${num(r.width)} × ${num(r.depth)} × ${num(r.height)}`,
      r.material,
      r.unitWeightKg !== undefined ? num(r.unitWeightKg, 1) : '',
      r.totalWeightKg !== undefined ? num(r.totalWeightKg, 1) : '',
      r.totalHangers !== undefined ? num(r.totalHangers) : '',
      r.hsCodes.join(' / '),
      ...(prices ? [money(r.unitPriceEur) + (r.priceSource === 'system' ? '†' : ''), money(r.totalPriceEur)] : []),
    ]),
  );
  row(
    ['', '', 'Total', '', String(parts.totalUnits), '', '', '', num(parts.totalWeightKg, 1),
      parts.totalHangers ? num(parts.totalHangers) : '', '', ...(prices ? ['', money(parts.totalPriceEur)] : [])],
    true,
  );
  if (prices) {
    font(doc, 7, 'normal', MUTED);
    doc.text(
      `Prices in ${activePriceList().currency} from the ${activePriceList().name} (${activePriceList().date}); † from the system price list.` +
        (parts.unitsWithoutPrice ? ` ${parts.unitsWithoutPrice} unit(s) have no price and are not in the total.` : ''),
      MARGIN,
      y,
    );
    y += 5;
  }
  if (parts.unitsWithoutWeight) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text(`${parts.unitsWithoutWeight} unit(s) have no weight in the catalog and are not included in the total.`, MARGIN, y);
    y += 6;
  }

  y += 6;
  const minAisle = project.minAisle ?? DEFAULT_MIN_AISLE;
  heading('Layout check');
  const issues = layoutIssues(project, minAisle);
  const line = (text: string, color: [number, number, number] = INK) => {
    newPageIfNeeded(6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...color);
    doc.text(text, MARGIN, y);
    y += 5.5;
  };
  line(`Minimum aisle width: ${num(minAisle)} mm.`, MUTED);
  if (issues.length === 0) line('No overlaps, blocked doors or narrow aisles.');
  for (const i of issues) line(`• ${i.message}`, i.kind === 'aisle' ? [180, 83, 9] : [185, 28, 28]);

  const notes: string[] = [];
  const minWall = Math.max(
    0,
    ...project.inventory.map((it) => findAsset(it.assetRef)?.minWallHeight ?? 0),
  );
  if (minWall > 0) {
    notes.push(`Wall-hung logos hang with their bottom edge at 2.4 m: walls must be at least ${num(minWall / 1000, 1)} m high.`);
  }
  if (project.underlay && !project.underlay.calibrated) {
    notes.push(`The imported plan (${project.underlay.fileName}) was not scaled from a known distance.`);
  }
  if (notes.length) {
    y += 6;
    heading('Notes');
    for (const n of notes) line(`• ${n}`);
  }
}
