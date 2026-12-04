'use client';

import type { RoomPolygon } from '@/model/objects';
import type { ViewState } from '@/model/project';
import { pxStroke } from './viewport';
import { signedArea } from '@/geometry/polygon';
import { cornerArc, type Turn } from '@/geometry/corners';
import type { Corner } from '@/model/geometry';
import { liningEnds, roomOutline, wallCurve, wallLining, wallMiddle, wallPath } from '@/geometry/curve';
import { openingSpan } from '@/geometry/openings';

/** What an offset wall is filled with on the plan: built, but not the shop's own wall. */
export const LINING_FILL = '#CFCFCB';

/** The colour of a wall that is pointed out on the plan. */
const MARK = '#B45309';

/** The arrows for sliding a wall that runs along (dx, dy): they point across it. */
function slideCursor(dx: number, dy: number): string {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax > 2 * ay) return 'ns-resize';
  if (ay > 2 * ax) return 'ew-resize';
  // The plan's y runs down the screen: a wall going down to the right is crossed from top right to bottom left.
  return dx * dy > 0 ? 'nesw-resize' : 'nwse-resize';
}

interface Props {
  room: RoomPolygon;
  view: ViewState;
  selectedKind?: 'corner' | 'room' | 'wall' | null;
  selectedId?: string | null;
  /** Number each wall (matches the wall list in the room panel). */
  showWallNumbers?: boolean;
  highlightedWall?: number | null;
  /** With a corner selected: which of its two walls turns when its angle is typed. */
  turn?: Turn | null;
  /** Walls can be dragged in or out: say so, and show which way. */
  slidable?: boolean;
  onPointerDownEdge: (afterCornerId: string, e: React.PointerEvent<SVGElement>) => void;
  onDoubleClickEdge?: (afterCornerId: string, e: React.MouseEvent<SVGElement>) => void;
  onPointerDownCorner: (cornerId: string, e: React.PointerEvent<SVGElement>) => void;
  onPointerDownRoom: (e: React.PointerEvent<SVGElement>) => void;
  /** The handle in the middle of the selected wall, to drag it into a curve; left out when the wall can't be changed. */
  onPointerDownCurve?: (afterCornerId: string, e: React.PointerEvent<SVGElement>) => void;
  /** A double-click on that handle: straight again. */
  onStraighten?: (afterCornerId: string) => void;
  /** What lies on the floor under the walls (the floor zones): drawn over the room's fill, under its walls and corners. */
  children?: React.ReactNode;
}

export function Room({
  room,
  view,
  selectedKind,
  selectedId,
  showWallNumbers,
  highlightedWall,
  turn,
  slidable,
  onPointerDownEdge,
  onDoubleClickEdge,
  onPointerDownCorner,
  onPointerDownRoom,
  onPointerDownCurve,
  onStraighten,
  children,
}: Props) {
  const { corners, closed } = room;
  if (corners.length === 0) return null;

  const stroke = pxStroke(view, 2);
  const handleStroke = pxStroke(view, 1.5);
  const cornerR = pxStroke(view, 5);
  const edgeHit = pxStroke(view, 14);

  const badgeR = pxStroke(view, 8);
  const badgeFont = pxStroke(view, 9);
  const badgeInset = pxStroke(view, 18);
  // Beside the wall-length label (drawn at the midpoint), not on top of it.
  const badgeShift = pxStroke(view, 44);
  const inward = signedArea(corners.map((c) => c.point)) >= 0 ? 1 : -1;

  // The floor one can stand on: with the curves of its walls, and inside their offset walls.
  const polyPoints = (closed ? roomOutline(room) : corners.map((c) => c.point)).map((p) => `${p.x},${p.y}`).join(' ');

  // Offset walls: a band in front of each wall that has one, as deep as it stands out, open where a niche,
  // a door or a window is. Two meet in a mitre; against a wall it runs up to that wall's line.
  const linings: { key: string; wall: string; fill: string; edge: string }[] = [];
  if (closed) {
    corners.forEach((c, i) => {
      const depth = wallLining(room, i);
      const ends = depth ? liningEnds(room, i, true) : null;
      if (!ends) return;
      const a = c.point;
      const b = corners[(i + 1) % corners.length]!.point;
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const ux = (b.x - a.x) / len;
      const uy = (b.y - a.y) / len;
      const nx = inward * -uy;
      const ny = inward * ux;
      const cuts = room.openings
        // (A niche that starts above the floor is not cut out of the plan: the offset wall runs on under it.)
        .filter((o) => o.wallStartCornerId === c.id && !(o.kind === 'niche' && o.sillHeight > 0))
        .map((o) => openingSpan(room, o))
        .filter((s): s is NonNullable<typeof s> => !!s)
        .map((s) => [s.offset - s.width / 2, s.offset + s.width / 2] as const)
        .sort((p, q) => p[0] - q[0]);
      const at = (along: number, into: number) => `${a.x + ux * along + nx * into},${a.y + uy * along + ny * into}`;
      // Its face: as far in front of the wall's own face (half a wall's thickness from the line it is drawn on) as it stands out.
      const face = depth + room.wallThickness / 2;
      const lo = Math.min(ends.back[0], ends.front[0]);
      const hi = Math.max(ends.back[1], ends.front[1]);
      let from = lo;
      const piece = (to: number) => {
        if (to - from <= 1) return;
        const b0 = Math.max(from, ends.back[0]);
        const b1 = Math.max(b0, Math.min(to, ends.back[1]));
        const f0 = Math.max(from, ends.front[0]);
        const f1 = Math.max(f0, Math.min(to, ends.front[1]));
        // Its outline: the face, and an end where it is cut — at a niche or a door, or square at the end of its wall.
        const edge = [`M${at(f0, face)} L${at(f1, face)}`];
        if (from > lo || ends.square[0]) edge.push(`M${at(b0, 0)} L${at(f0, face)}`);
        if (to < hi || ends.square[1]) edge.push(`M${at(b1, 0)} L${at(f1, face)}`);
        linings.push({ key: `${c.id}-${Math.round(from)}`, wall: c.id, fill: `M${at(b0, 0)} L${at(f0, face)} L${at(f1, face)} L${at(b1, 0)} Z`, edge: edge.join(' ') });
      };
      for (const [s0, s1] of cuts) {
        piece(Math.max(from, Math.min(hi, s0)));
        from = Math.max(from, Math.min(hi, s1));
      }
      piece(hi);
    });
  }

  // A selected corner with an angle: the wall that turns when the angle is typed.
  const n = corners.length;
  const cornerIndex = selectedKind === 'corner' && turn ? corners.findIndex((c) => c.id === selectedId) : -1;
  const turning =
    cornerIndex >= 0 && n >= 3 && (closed || (cornerIndex > 0 && cornerIndex < n - 1))
      ? { corner: cornerIndex, wall: turn === 'next' ? cornerIndex : (cornerIndex - 1 + n) % n, turn: turn! }
      : null;

  // Edges to render: closed → all, open → between consecutive corners only.
  const edges: {
    fromId: string;
    toId: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    transparent: boolean;
    /** The wall as a path: an arc for a curved wall. */
    d: string;
    /** Its middle: of the arc for a curved wall. */
    mx: number;
    my: number;
    curve: number;
  }[] = [];
  const last = closed ? corners.length : corners.length - 1;
  for (let i = 0; i < last; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % corners.length]!;
    edges.push({
      fromId: a.id,
      toId: b.id,
      x1: a.point.x,
      y1: a.point.y,
      x2: b.point.x,
      y2: b.point.y,
      transparent: !!room.walls?.[a.id]?.transparent,
      d: wallPath(room, i),
      mx: wallMiddle(room, i)?.x ?? (a.point.x + b.point.x) / 2,
      my: wallMiddle(room, i)?.y ?? (a.point.y + b.point.y) / 2,
      curve: wallCurve(room, i),
    });
  }

  return (
    <g>
      {/* Filled room body — only after closing. Catches clicks for selecting the room. */}
      {closed && (
        <polygon
          points={polyPoints}
          fill="var(--wall-fill)"
          stroke="none"
          onPointerDown={onPointerDownRoom}
          style={{ cursor: 'default' }}
        />
      )}

      {children}

      {/* Offset walls, over what lies on the floor and under the walls themselves */}
      {linings.length > 0 && (
        <g data-layer="linings" data-tour="lining" pointerEvents="none">
          {linings.map((l) => (
            <g key={l.key} data-lining={l.wall}>
              <path d={l.fill} fill={LINING_FILL} stroke="none" />
              <path d={l.edge} fill="none" stroke="var(--wall-stroke)" strokeWidth={pxStroke(view, 1.2)} strokeLinecap="square" />
            </g>
          ))}
        </g>
      )}

      {/* Walls */}
      {edges.map((e) => (
        <g key={`${e.fromId}-${e.toId}`}>
          {/* Wide invisible hit target for inserting points on edge */}
          <path
            d={e.d}
            fill="none"
            stroke="transparent"
            strokeWidth={edgeHit}
            style={{ cursor: slidable ? slideCursor(e.x2 - e.x1, e.y2 - e.y1) : 'pointer' }}
            data-wall={e.fromId}
            data-curved={e.curve ? '' : undefined}
            onPointerDown={(ev) => onPointerDownEdge(e.fromId, ev)}
            onDoubleClick={(ev) => onDoubleClickEdge?.(e.fromId, ev)}
          >
            <title>
              {slidable
                ? 'Click to select the wall · drag to move it in or out · double-click to add a corner'
                : 'Click to select the wall · double-click to add a corner'}
            </title>
          </path>
          {selectedKind === 'wall' && selectedId === e.fromId && (
            <path
              d={e.d}
              fill="none"
              stroke="var(--selection)"
              strokeOpacity={0.35}
              strokeWidth={pxStroke(view, 8)}
              strokeLinecap="round"
              pointerEvents="none"
            />
          )}
          <path
            d={e.d}
            fill="none"
            stroke={selectedKind === 'wall' && selectedId === e.fromId ? 'var(--selection)' : 'var(--wall-stroke)'}
            strokeWidth={stroke}
            strokeLinecap="square"
            // Open sides (no wall there) are dashed.
            strokeDasharray={e.transparent ? `${pxStroke(view, 7)} ${pxStroke(view, 5)}` : undefined}
            strokeOpacity={e.transparent ? 0.6 : 1}
            pointerEvents="none"
          />
        </g>
      ))}

      {turning && <TurnMarks corners={corners} closed={closed} index={turning.corner} turn={turning.turn} view={view} />}

      {highlightedWall != null && edges[highlightedWall] && (
        <path
          d={edges[highlightedWall].d}
          fill="none"
          stroke={MARK}
          strokeWidth={pxStroke(view, 5)}
          strokeLinecap="round"
          strokeOpacity={0.8}
          pointerEvents="none"
        />
      )}

      {showWallNumbers &&
        edges.map((e, i) => {
          const len = Math.hypot(e.x2 - e.x1, e.y2 - e.y1) || 1;
          const nx = (inward * -(e.y2 - e.y1)) / len;
          const ny = (inward * (e.x2 - e.x1)) / len;
          const shift = Math.min(badgeShift, len / 4);
          const cx = e.mx + nx * badgeInset + ((e.x2 - e.x1) / len) * shift;
          const cy = e.my + ny * badgeInset + ((e.y2 - e.y1) / len) * shift;
          const hot = i === highlightedWall || i === turning?.wall;
          return (
            <g key={`n-${e.fromId}`} pointerEvents="none" data-wall-number={i + 1}>
              <circle
                cx={cx}
                cy={cy}
                r={badgeR}
                fill={hot ? MARK : 'var(--wall-stroke)'}
              />
              <text
                x={cx}
                y={cy}
                dy="0.35em"
                textAnchor="middle"
                fontSize={badgeFont}
                fontFamily="var(--font-sans)"
                fill="#ffffff"
              >
                {i + 1}
              </text>
            </g>
          );
        })}

      {/*
        The selected wall's curve: a knob just inside the room from the wall's middle, on a short stem.
        Off the wall itself, so that a press on the wall still moves the wall.
      */}
      {onPointerDownCurve &&
        selectedKind === 'wall' &&
        edges
          .filter((e) => e.fromId === selectedId)
          .map((e) => {
            const len = Math.hypot(e.x2 - e.x1, e.y2 - e.y1) || 1;
            const off = pxStroke(view, 22);
            const kx = e.mx + ((inward * -(e.y2 - e.y1)) / len) * off;
            const ky = e.my + ((inward * (e.x2 - e.x1)) / len) * off;
            return (
              <g key={`curve-${e.fromId}`} data-curve-handle={e.fromId}>
                <line x1={e.mx} y1={e.my} x2={kx} y2={ky} stroke="var(--selection)" strokeWidth={pxStroke(view, 1)} pointerEvents="none" />
                <circle
                  cx={kx}
                  cy={ky}
                  r={pxStroke(view, 6)}
                  fill={e.curve ? 'var(--selection)' : '#ffffff'}
                  stroke="var(--selection)"
                  strokeWidth={handleStroke}
                  style={{ cursor: 'grab' }}
                  onPointerDown={(ev) => onPointerDownCurve(e.fromId, ev)}
                  onDoubleClick={(ev) => {
                    ev.stopPropagation();
                    onStraighten?.(e.fromId);
                  }}
                >
                  <title>
                    {e.curve
                      ? 'Drag to change the curve · double-click to make the wall straight again'
                      : 'Drag across the wall to bow it into a curve'}
                  </title>
                </circle>
              </g>
            );
          })}

      {/* Corner handles */}
      {corners.map((c) => {
        const isSel = selectedKind === 'corner' && selectedId === c.id;
        return (
          <g
            key={c.id}
            onPointerDown={(ev) => onPointerDownCorner(c.id, ev)}
            style={{ cursor: 'grab' }}
          >
            {/* Larger transparent hit target */}
            <circle cx={c.point.x} cy={c.point.y} r={cornerR * 2.5} fill="transparent" />
            <circle
              cx={c.point.x}
              cy={c.point.y}
              r={cornerR}
              fill={isSel ? 'var(--selection)' : '#ffffff'}
              stroke="var(--wall-stroke)"
              strokeWidth={handleStroke}
            />
          </g>
        );
      })}
    </g>
  );
}

/**
 * At a selected corner: its angle as a wedge inside the room, the wall that
 * turns when the angle is typed picked out, and at that wall's far end the
 * arc it swings along.
 */
function TurnMarks({ corners, closed, index, turn, view }: { corners: Corner[]; closed: boolean; index: number; turn: Turn; view: ViewState }) {
  const n = corners.length;
  const c = corners[index]!.point;
  const prev = corners[(index - 1 + n) % n]!.point;
  const next = corners[(index + 1) % n]!.point;
  const far = turn === 'next' ? next : prev;
  const arc = cornerArc(corners, closed, index);
  const length = Math.hypot(far.x - c.x, far.y - c.y);
  if (!arc || length < 1) return null;

  const on = (a: number, r: number) => `${c.x + Math.cos(a) * r},${c.y + Math.sin(a) * r}`;
  const shortest = Math.min(Math.hypot(prev.x - c.x, prev.y - c.y), Math.hypot(next.x - c.x, next.y - c.y));
  const r = Math.min(pxStroke(view, 30), shortest * 0.4);
  const wedge = `M${c.x},${c.y} L${on(arc.from, r)} A${r},${r} 0 ${Math.abs(arc.by) > Math.PI ? 1 : 0} ${arc.by > 0 ? 1 : 0} ${on(arc.from + arc.by, r)} Z`;

  // The swing: a short arc through the far end, an arrowhead each way.
  const at = Math.atan2(far.y - c.y, far.x - c.x);
  const reach = Math.min(0.16, pxStroke(view, 34) / length);
  const head = pxStroke(view, 7);
  const arrow = (a: number, dir: 1 | -1) => {
    const tip = { x: c.x + Math.cos(a) * length, y: c.y + Math.sin(a) * length };
    // Back along the arc from the tip, and out to either side of it.
    const bx = tip.x + Math.sin(a) * head * dir;
    const by = tip.y - Math.cos(a) * head * dir;
    const wx = Math.cos(a) * head * 0.5;
    const wy = Math.sin(a) * head * 0.5;
    return `${tip.x},${tip.y} ${bx + wx},${by + wy} ${bx - wx},${by - wy}`;
  };

  return (
    <g pointerEvents="none" data-turning-wall={(turn === 'next' ? index : (index - 1 + n) % n) + 1}>
      <path d={wedge} fill={MARK} fillOpacity={0.14} stroke={MARK} strokeWidth={pxStroke(view, 1.2)} strokeLinejoin="round" />
      <line x1={c.x} y1={c.y} x2={far.x} y2={far.y} stroke={MARK} strokeWidth={pxStroke(view, 4)} strokeLinecap="round" strokeOpacity={0.85} />
      <path
        d={`M${on(at - reach, length)} A${length},${length} 0 0 1 ${on(at + reach, length)}`}
        fill="none"
        stroke={MARK}
        strokeWidth={pxStroke(view, 1.5)}
      />
      <polygon points={arrow(at + reach, 1)} fill={MARK} />
      <polygon points={arrow(at - reach, -1)} fill={MARK} />
    </g>
  );
}
