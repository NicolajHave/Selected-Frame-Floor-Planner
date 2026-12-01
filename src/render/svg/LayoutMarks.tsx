'use client';

import { useMemo, useRef, useState } from 'react';
import type { Project, ViewState } from '@/model/project';
import type { Point } from '@/model/geometry';
import { doorZones, floorObstacles, type Guide, type GuideSide, type LayoutIssue } from '@/lib/layout';
import { pxStroke } from './viewport';

export const ERROR_COLOR = '#B91C1C';
export const WARNING_COLOR = '#B45309';

const toPoints = (poly: Point[]) => poly.map((p) => `${p.x},${p.y}`).join(' ');

interface IssueProps {
  project: Project;
  issues: LayoutIssue[];
  view: ViewState;
}

/** Red outlines on colliding objects, red door zones, amber marks on narrow aisles. */
export function IssueMarks({ project, issues, view }: IssueProps) {
  const outlines = useMemo(
    () => new Map(floorObstacles(project).map((o) => [o.id, o.outline])),
    [project],
  );
  const zones = useMemo(
    () => new Map((project.room ? doorZones(project.room) : []).map((z) => [z.id, z.zone])),
    [project.room],
  );
  if (issues.length === 0) return null;

  const errorIds = new Set(issues.filter((i) => i.kind !== 'aisle').flatMap((i) => i.objectIds));
  const blockedDoors = new Set(issues.filter((i) => i.kind === 'door').map((i) => i.objectIds[1]!));

  return (
    <g data-layer="issues" pointerEvents="none">
      {[...blockedDoors].map((id) => {
        const zone = zones.get(id);
        return zone ? (
          <polygon
            key={`zone-${id}`}
            points={toPoints(zone)}
            fill={ERROR_COLOR}
            fillOpacity={0.08}
            stroke={ERROR_COLOR}
            strokeWidth={pxStroke(view, 1)}
            strokeDasharray={`${pxStroke(view, 4)} ${pxStroke(view, 3)}`}
          />
        ) : null;
      })}

      {[...errorIds].map((id) => {
        const outline = outlines.get(id);
        return outline ? (
          <polygon
            key={`err-${id}`}
            data-issue-object={id}
            points={toPoints(outline)}
            fill={ERROR_COLOR}
            fillOpacity={0.12}
            stroke={ERROR_COLOR}
            strokeWidth={pxStroke(view, 2)}
          />
        ) : null;
      })}

      {issues
        .filter((i) => i.kind === 'aisle' && i.gap)
        .map((i) => (
          <Dimension
            key={i.key}
            from={i.gap!.from}
            to={i.gap!.to}
            label={`${Math.round(i.gap!.distance)}`}
            color={WARNING_COLOR}
            view={view}
            dashed
          />
        ))}
    </g>
  );
}

/**
 * Distances from the selected object to its surroundings. With `onEdit`, a
 * number can be clicked to type the distance wanted; the one being typed
 * (`editing`) leaves its place to the field.
 */
export function GuideMarks({
  guides,
  view,
  onEdit,
  editing,
}: {
  guides: Guide[];
  view: ViewState;
  onEdit?: (side: GuideSide) => void;
  editing?: GuideSide | null;
}) {
  return (
    <g data-layer="guides" pointerEvents="none">
      {guides.map((g) => (
        <g key={g.side} data-guide={g.side}>
          <Dimension
            from={g.from}
            to={g.to}
            label={editing === g.side ? '' : `${Math.round(g.distance)}`}
            color="#2563EB"
            view={view}
            onLabelClick={onEdit ? () => onEdit(g.side) : undefined}
            labelTitle="Click to type this distance"
          />
        </g>
      ))}
    </g>
  );
}

/** Where a dimension's number is written: beside the middle of its line, never on it (plan mm). */
export function dimensionLabelAt(from: Point, to: Point, view: ViewState): { x: number; y: number } {
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const ux = (to.x - from.x) / len;
  const uy = (to.y - from.y) / len;
  const font = pxStroke(view, 10);
  return { x: (from.x + to.x) / 2 - uy * font * 0.9, y: (from.y + to.y) / 2 + ux * font * 0.9 };
}

interface DimensionProps {
  from: Point;
  to: Point;
  label: string;
  color: string;
  view: ViewState;
  dashed?: boolean;
  /** Makes the number something to click (the rest of the dimension stays out of the pointer's way). */
  onLabelClick?: () => void;
  labelTitle?: string;
}

/** A measured line with end ticks and its length in mm. */
export function Dimension({ from, to, label, color, view, dashed, onLabelClick, labelTitle }: DimensionProps) {
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const ux = (to.x - from.x) / len;
  const uy = (to.y - from.y) / len;
  const tick = pxStroke(view, 5);
  const font = pxStroke(view, 10);
  const stroke = pxStroke(view, 1);
  // Label beside the line, never on it.
  const { x: lx, y: ly } = dimensionLabelAt(from, to, view);
  return (
    <g data-dimension={label}>
      <line
        x1={from.x}
        y1={from.y}
        x2={to.x}
        y2={to.y}
        stroke={color}
        strokeWidth={stroke}
        strokeDasharray={dashed ? `${pxStroke(view, 4)} ${pxStroke(view, 2)}` : undefined}
      />
      {[from, to].map((p, i) => (
        <line
          key={i}
          x1={p.x - uy * tick}
          y1={p.y + ux * tick}
          x2={p.x + uy * tick}
          y2={p.y - ux * tick}
          stroke={color}
          strokeWidth={stroke}
        />
      ))}
      {onLabelClick && label && (
        // Something to hit that is bigger than the digits, and shows it can be typed in.
        <rect
          data-dimension-field
          x={lx - font * 2.1}
          y={ly - font * 0.85}
          width={font * 4.2}
          height={font * 1.7}
          rx={pxStroke(view, 2)}
          fill="#FFFFFF"
          fillOpacity={0.85}
          stroke={color}
          strokeOpacity={0.45}
          strokeWidth={pxStroke(view, 1)}
          pointerEvents="all"
          style={{ cursor: 'text' }}
          // Not a press on the plan: it must not start a pan or let go of the selection.
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onLabelClick();
          }}
        >
          {labelTitle && <title>{labelTitle}</title>}
        </rect>
      )}
      <text
        x={lx}
        y={ly}
        dy="0.35em"
        textAnchor="middle"
        fontSize={font}
        fontFamily="var(--font-sans)"
        fill={color}
        stroke="#F7F6F1"
        strokeWidth={pxStroke(view, 3)}
        paintOrder="stroke"
        pointerEvents="none"
      >
        {label}
      </text>
    </g>
  );
}

/**
 * The field a distance is typed into, where its number stood. It is drawn
 * over the plan at screen size (outside the plan's own scale), so it is as
 * easy to read zoomed out as zoomed in. Enter (or leaving it) sets the
 * distance, Esc leaves it as it was.
 */
export function GuideField({
  guide,
  view,
  onCommit,
  onCancel,
}: {
  guide: Guide;
  view: ViewState;
  onCommit: (wanted: number) => void;
  onCancel: () => void;
}) {
  const at = dimensionLabelAt(guide.from, guide.to, view);
  const x = view.pan.x + at.x * view.zoom;
  const y = view.pan.y + at.y * view.zoom;
  const [text, setText] = useState(String(Math.round(guide.distance)));
  const settled = useRef(false);
  const commit = () => {
    if (settled.current) return;
    settled.current = true;
    const wanted = Number(text.trim().replace(/\s/g, '').replace(',', '.'));
    // Nothing typed, nonsense, or the number that was there: nothing moves.
    if (!text.trim() || !Number.isFinite(wanted) || wanted < 0 || wanted === Math.round(guide.distance)) onCancel();
    else onCommit(wanted);
  };
  return (
    <foreignObject x={x - 42} y={y - 13} width={84} height={26} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <input
        autoFocus
        aria-label={`Distance ${guide.side} in mm`}
        data-testid="guide-field"
        inputMode="decimal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') commit();
          else if (e.key === 'Escape') {
            settled.current = true;
            onCancel();
          }
        }}
        style={{
          width: '100%',
          height: '100%',
          boxSizing: 'border-box',
          border: '1.5px solid #2563EB',
          borderRadius: 2,
          background: '#FFFFFF',
          color: '#16181A',
          font: '12px var(--font-sans, sans-serif)',
          textAlign: 'center',
          outline: 'none',
          padding: 0,
        }}
      />
    </foreignObject>
  );
}
