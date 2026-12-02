'use client';

import type { FloorZone, RoomPolygon } from '@/model/objects';
import type { ViewState } from '@/model/project';
import type { Point } from '@/model/geometry';
import {
  ZONE_HANDLES,
  floorOf,
  handleAt,
  zoneFloor,
  zoneOutline,
  zoneStepLines,
  zoneSteps,
  zoneTagAnchor,
  zoneTagText,
  type ZoneHandle,
} from '@/lib/zones';
import { pxStroke } from './viewport';
import { RotateHandle } from './Handles';

/** What a walkway is marked in. */
export const WALKWAY_COLOR = '#9A7B3F';

const CLIP = 'sf-floor-clip';
const HATCH = 'sf-walkway-hatch';

const points = (pts: Point[]) => pts.map((p) => `${p.x},${p.y}`).join(' ');

/** The cursor for dragging a handle: across the side it moves, as the zone is turned. */
function handleCursor(handle: ZoneHandle, rotation: number): string {
  const base = handle === 'top' || handle === 'bottom' ? 90 : handle === 'left' || handle === 'right' ? 0 : handle === 'top-left' || handle === 'bottom-right' ? 45 : 135;
  const a = (((base + (rotation * 180) / Math.PI) % 180) + 180) % 180;
  if (a < 22.5 || a >= 157.5) return 'ew-resize';
  if (a < 67.5) return 'nwse-resize';
  if (a < 112.5) return 'ns-resize';
  return 'nesw-resize';
}

interface Props {
  zones: FloorZone[];
  room: RoomPolygon | null;
  view: ViewState;
  /** Held by the floor-plan lock: no move cursor. */
  locked?: boolean;
  onPointerDown: (id: string, e: React.PointerEvent<SVGElement>) => void;
}

/**
 * The floor zones on the plan, under everything that stands on the floor:
 * each in what sets it apart — a tint of its own floor, the lines of its
 * steps, the hatching of a walkway. Only the part that is in the shop is
 * drawn (the selected one shows all of its rectangle: see ZoneFrame).
 */
export function Zones({ zones, room, view, locked, onPointerDown }: Props) {
  const floor = floorOf(room);
  const hatch = pxStroke(view, 9);
  return (
    <g data-layer="zones">
      <defs>
        {floor && (
          <clipPath id={CLIP}>
            <polygon points={points(floor)} />
          </clipPath>
        )}
        <pattern id={HATCH} patternUnits="userSpaceOnUse" width={hatch} height={hatch} patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={hatch} stroke={WALKWAY_COLOR} strokeWidth={pxStroke(view, 1.6)} strokeOpacity={0.55} />
        </pattern>
      </defs>

      {zones.map((z) => {
        const steps = zoneSteps(z);
        const own = zoneFloor(z, room);
        const outline = zoneOutline(z);
        // A tint of its own floor; otherwise lighter where it is higher, darker where it is lower.
        const fill = own.own ? own.color : steps > 0 ? '#FFFFFF' : steps < 0 ? '#16181A' : z.walkway ? WALKWAY_COLOR : '#FFFFFF';
        const fillOpacity = own.own ? 0.4 : steps > 0 ? 0.55 : steps < 0 ? 0.09 : z.walkway ? 0.1 : 0.3;
        return (
          <g key={z.id} data-zone={z.id} data-walkway={z.walkway ? '' : undefined} data-zone-steps={steps || undefined}>
            <g clipPath={floor ? `url(#${CLIP})` : undefined}>
              <polygon
                points={points(outline)}
                fill={fill}
                fillOpacity={fillOpacity}
                stroke="none"
                onPointerDown={(e) => onPointerDown(z.id, e)}
                style={{ cursor: locked ? 'default' : 'move' }}
              />
              {z.walkway && <polygon points={points(outline)} fill={`url(#${HATCH})`} stroke="none" pointerEvents="none" />}
              {zoneStepLines(z, room).map(([a, b], i) => (
                <line
                  key={i}
                  data-zone-step
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke="var(--wall-stroke)"
                  strokeOpacity={0.55}
                  strokeWidth={pxStroke(view, 1)}
                  pointerEvents="none"
                />
              ))}
              <polygon
                points={points(outline)}
                fill="none"
                stroke={z.walkway && !steps ? WALKWAY_COLOR : 'var(--wall-stroke)'}
                strokeOpacity={steps ? 0.75 : 0.6}
                strokeWidth={pxStroke(view, steps ? 1.6 : 1.2)}
                strokeDasharray={steps ? undefined : `${pxStroke(view, 6)} ${pxStroke(view, 4)}`}
                pointerEvents="none"
              />
            </g>
          </g>
        );
      })}
    </g>
  );
}

/**
 * A small tag per zone saying what it is, over the fixtures (a zone's floor
 * is mostly covered by what stands on it). Clicking it selects the zone.
 */
export function ZoneTags({
  zones,
  room,
  view,
  selectedId,
  onPointerDown,
}: {
  zones: FloorZone[];
  room: RoomPolygon | null;
  view: ViewState;
  selectedId: string | null;
  onPointerDown: (id: string, e: React.PointerEvent<SVGElement>) => void;
}) {
  const font = pxStroke(view, 10.5);
  const padX = pxStroke(view, 7);
  const h = pxStroke(view, 18);
  return (
    <g data-layer="zone-tags">
      {zones.map((z) => {
        const text = zoneTagText(z);
        // At an edge: just outside it, clear of the handle that sits on the edge.
        const anchor = zoneTagAnchor(z, room);
        const off = anchor.out ? h / 2 + pxStroke(view, 7) : 0;
        const at = { x: anchor.at.x + (anchor.out?.x ?? 0) * off, y: anchor.at.y + (anchor.out?.y ?? 0) * off };
        // No text is measured here: a width that is near enough for a tag.
        const w = text.length * font * 0.56 + padX * 2;
        const selected = z.id === selectedId;
        return (
          <g key={z.id} data-zone-tag={z.id} onPointerDown={(e) => onPointerDown(z.id, e)} style={{ cursor: 'pointer' }}>
            <rect
              x={at.x - w / 2}
              y={at.y - h / 2}
              width={w}
              height={h}
              rx={h / 2}
              fill="#ffffff"
              fillOpacity={0.92}
              stroke={selected ? 'var(--selection)' : z.walkway ? WALKWAY_COLOR : 'var(--wall-stroke)'}
              strokeOpacity={selected ? 1 : 0.45}
              strokeWidth={pxStroke(view, selected ? 1.5 : 1)}
            />
            <text
              x={at.x}
              y={at.y}
              dy="0.35em"
              textAnchor="middle"
              fontSize={font}
              fontFamily="var(--font-sans)"
              fill="var(--ink-900, #16181A)"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {text}
            </text>
            <title>{text} — click to select the zone</title>
          </g>
        );
      })}
    </g>
  );
}

/**
 * The selected zone's whole rectangle, with the handles to resize and turn
 * it by — over everything else on the plan, so a handle at a corner of the
 * room can be got at.
 */
export function ZoneFrame({
  zone: z,
  view,
  locked,
  onHandleDown,
  onRotateHandleDown,
}: {
  zone: FloorZone;
  view: ViewState;
  /** Held by the floor-plan lock: the frame only, no handles. */
  locked?: boolean;
  onHandleDown: (id: string, handle: ZoneHandle, e: React.PointerEvent<SVGElement>) => void;
  onRotateHandleDown: (id: string, e: React.PointerEvent<SVGElement>) => void;
}) {
  const r = pxStroke(view, 4.5);
  return (
    <g data-zone-frame={z.id} transform={`rotate(${(z.rotation * 180) / Math.PI} ${z.position.x} ${z.position.y})`}>
      <rect
        x={z.position.x - z.size.width / 2}
        y={z.position.y - z.size.depth / 2}
        width={z.size.width}
        height={z.size.depth}
        fill="none"
        stroke="var(--selection)"
        strokeWidth={pxStroke(view, 1.5)}
        strokeDasharray={`${pxStroke(view, 5)} ${pxStroke(view, 3)}`}
        pointerEvents="none"
      />
      {!locked &&
        ZONE_HANDLES.map((h) => {
          const at = handleAt(z, h);
          return (
            <rect
              key={h}
              data-zone-handle={h}
              x={z.position.x + at.x - r}
              y={z.position.y + at.y - r}
              width={r * 2}
              height={r * 2}
              fill="#ffffff"
              stroke="var(--selection)"
              strokeWidth={pxStroke(view, 1.5)}
              style={{ cursor: handleCursor(h, z.rotation) }}
              onPointerDown={(e) => onHandleDown(z.id, h, e)}
            >
              <title>Drag to resize</title>
            </rect>
          );
        })}
      {!locked && <RotateHandle cx={z.position.x} cy={z.position.y} depth={z.size.depth} view={view} onPointerDown={(e) => onRotateHandleDown(z.id, e)} />}
    </g>
  );
}
