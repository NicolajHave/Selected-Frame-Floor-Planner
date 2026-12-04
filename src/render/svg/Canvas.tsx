'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { selectedMembers, usePlannerStore } from '@/store/plannerStore';
import { boxOf, groupOf, membersInBox, placed, wholeGroup } from '@/lib/group';
import { useDerivedMetrics, useLayoutIssues } from '@/store/selectors';
import { eventToWorld, fitToBounds, pxStroke, screenToWorld } from './viewport';
import { Grid } from './Grid';
import { Room } from './Room';
import { Pillar } from './Pillar';
import { Inventory } from './Inventory';
import { Measurements } from './Measurements';
import { CalibrationMarks, Underlay } from './Underlay';
import { OpeningPreview, Openings } from './Openings';
import { ElectricalMarks, PlanNotes } from './Electrical';
import { GuideField, GuideMarks, IssueMarks } from './LayoutMarks';
import { ZoneFrame, ZoneTags, Zones } from './Zones';
import { zonesOf, type ZoneHandle } from '@/lib/zones';
import { SnapMarks } from './SnapMarks';
import { planPointer } from './pointer';
import { planHit } from '@/lib/planHit';
import type { RoomPolygon } from '@/model/objects';
import { useContextMenu } from '@/components/editor/PlanContextMenu';
import { MeasureMarks } from './MeasureMarks';
import { measurePoint, measureTargets } from '@/geometry/measureSnap';
import { clearanceGuides, moveForDistance, type GuideSide } from '@/lib/layout';
import { footprint, rectCorners } from '@/geometry/transform';
import { closestPointOnPolygon } from '@/geometry/insert';
import { MAX_LINING, curveFor, isCurved, roomOutline, wallCurve, wallLining } from '@/geometry/curve';
import { boundingBox } from '@/geometry/polygon';
import { pointAtDistance, snapPoint } from '@/geometry/snap';
import { RectDraft } from './RectDraft';
import { nearestWall, openingSpan, placeOpening, projectOnWall, wallFrame } from '@/geometry/openings';
import { openingType } from '@/lib/openingTypes';
import type { Point } from '@/model/geometry';
import type { ViewState } from '@/model/project';
import { MIN_PARTITION, PARTITION_THICKNESS } from '@/lib/partition';
import type { Mm, Radians } from '@/model/units';
import { mm } from '@/model/units';
import { DEFAULT_GAP_MM, runWallTrace } from '@/lib/traceUnderlay';
import { WallDraftShape } from './WallDraft';
import type { Selection } from '@/model/objects';
import { isLocked } from '@/lib/locks';

const ROTATE_STEP = Math.PI / 12; // 15°

export function Canvas() {
  const project = usePlannerStore((s) => s.project);
  const view = usePlannerStore((s) => s.view);
  const tool = usePlannerStore((s) => s.tool);
  const selection = usePlannerStore((s) => s.selection);
  const members = usePlannerStore(useShallow((s) => selectedMembers(s)));
  const grouped = members.length > 1;
  const isSelected = (kind: string, id: string) => members.some((m) => m.kind === kind && m.id === id);
  const toggleSelected = usePlannerStore((s) => s.toggleSelected);
  const selectMany = usePlannerStore((s) => s.selectMany);
  const translateSelected = usePlannerStore((s) => s.translateSelected);
  const [marquee, setMarquee] = useState<{ a: Point; b: Point } | null>(null);
  const [rectDraft, setRectDraft] = useState<{ a: Point; b: Point } | null>(null);
  const calibration = usePlannerStore((s) => s.calibration);
  const wallDraft = usePlannerStore((s) => s.wallDraft);
  const highlightedWall = usePlannerStore((s) => s.highlightedWall);
  const cornerTurn = usePlannerStore((s) => s.cornerTurn);
  const drawLength = usePlannerStore((s) => s.drawLength);

  const setSelection = usePlannerStore((s) => s.setSelection);
  const addCorner = usePlannerStore((s) => s.addCorner);
  const closeRoom = usePlannerStore((s) => s.closeRoom);
  const moveCorner = usePlannerStore((s) => s.moveCorner);
  const insertCorner = usePlannerStore((s) => s.insertCorner);
  const addPillarAt = usePlannerStore((s) => s.addPillarAt);
  const addInventoryAt = usePlannerStore((s) => s.addInventoryAt);
  const updatePillar = usePlannerStore((s) => s.updatePillar);
  const updateInventory = usePlannerStore((s) => s.updateInventory);
  const moveInventory = usePlannerStore((s) => s.moveInventory);
  const beginGesture = usePlannerStore((s) => s.beginGesture);
  const endGesture = usePlannerStore((s) => s.endGesture);
  const setZoom = usePlannerStore((s) => s.setZoom);
  const setPan = usePlannerStore((s) => s.setPan);
  const addCalibrationPoint = usePlannerStore((s) => s.addCalibrationPoint);
  const updateUnderlay = usePlannerStore((s) => s.updateUnderlay);
  const addOpeningAt = usePlannerStore((s) => s.addOpeningAt);
  const moveOpening = usePlannerStore((s) => s.moveOpening);
  const resizeOpening = usePlannerStore((s) => s.resizeOpening);
  const addElectricalAt = usePlannerStore((s) => s.addElectricalAt);
  const moveElectrical = usePlannerStore((s) => s.moveElectrical);
  const addNoteAt = usePlannerStore((s) => s.addNoteAt);
  const updateNote = usePlannerStore((s) => s.updateNote);
  const pendingOpening = usePlannerStore((s) => s.pendingOpening);

  const metrics = useDerivedMetrics();
  const snapGuides = usePlannerStore((s) => s.snapGuides);
  const measure = usePlannerStore((s) => s.measure);
  const readOnlyPlan = usePlannerStore((s) => s.readOnly);
  const partitionStart = usePlannerStore((s) => s.partitionStart);
  // The measuring tape and the interior-wall tool both land on corners.
  const measureTargetsList = useMemo(
    () => (tool === 'measure' || tool === 'add-partition' ? measureTargets(project) : []),
    [tool, project],
  );
  const [measureStraight, setMeasureStraight] = useState(false);
  const issues = useLayoutIssues();

  // A floor zone's corners land on the room's corners, as the room is drawn: that is where its floor ends.
  const zones = zonesOf(project);
  const zoneTargets = useMemo(() => project.room?.corners.map((c) => c.point) ?? [], [project.room]);
  /** Where a zone's corner or side goes for a pointer at `world`: onto a corner of the room that is near, else onto the grid (Alt: neither). */
  const zonePoint = useCallback(
    (world: Point, free: boolean): Point => {
      if (free) return world;
      const corner = measurePoint(world, zoneTargets, 10 / view.zoom, null, false);
      if (corner !== world) return corner;
      return view.snapToGrid ? snapPoint(world, view.gridSize) : world;
    },
    [zoneTargets, view.zoom, view.snapToGrid, view.gridSize],
  );

  // Distances around the selected object (live while it is dragged).
  const guides = useMemo(() => {
    if (tool !== 'select' || !selection || grouped) return [];
    const obj =
      selection.kind === 'pillar'
        ? project.pillars.find((p) => p.id === selection.id)
        : selection.kind === 'inventory'
          ? project.inventory.find((i) => i.id === selection.id)
          : undefined;
    if (!obj) return [];
    return clearanceGuides(project, footprint(obj), obj.id);
  }, [project, selection, tool, grouped]);
  // One of those distances being typed instead of dragged; let go of with whatever was selected.
  const [guideEdit, setGuideEdit] = useState<GuideSide | null>(null);
  const editGuide = guideEdit ? (guides.find((g) => g.side === guideEdit) ?? null) : null;
  const selectedId = selection?.id ?? null;
  useEffect(() => setGuideEdit(null), [selectedId, tool]);

  // A group that is selected shows as one: a frame round all of it.
  const groupBox = useMemo(() => {
    if (!wholeGroup(project, members)) return null;
    const outline = members.flatMap((m) => placed(project, m)?.outline ?? []);
    return outline.length ? boxOf(outline) : null;
  }, [project, members]);
  // One of a group has no turning handle of its own: the group turns as one.
  const inGroup = useMemo(() => {
    const count = new Map<string, number>();
    for (const o of [...project.inventory, ...project.pillars, ...(project.annotations ?? [])]) {
      if (o.groupId) count.set(o.groupId, (count.get(o.groupId) ?? 0) + 1);
    }
    return (o: { groupId?: string }) => !!o.groupId && (count.get(o.groupId) ?? 0) > 1;
  }, [project.inventory, project.pillars, project.annotations]);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [hoverWorld, setHoverWorld] = useState<Point | null>(null);
  const hoverRef = useRef<Point | null>(null);
  hoverRef.current = hoverWorld;

  // Track container size for the grid pattern.
  useLayoutEffect(() => {
    const el = svgRef.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        setSize({ w: e.contentRect.width, h: e.contentRect.height });
      }
    });
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Auto-fit when a room exists and the user hasn't panned yet (initial view).
  // Triggered only once on first room close.
  const fitOnce = useRef(false);
  useEffect(() => {
    if (fitOnce.current) return;
    if (!project.room?.closed) return;
    const bb = boundingBox(roomOutline(project.room));
    if (!bb || size.w === 0) return;
    const next = fitToBounds(bb, { width: size.w, height: size.h });
    setZoom(next.zoom);
    setPan(next.pan.x, next.pan.y);
    fitOnce.current = true;
  }, [project.room?.closed, project.room?.corners, size, setZoom, setPan]);

  // ---- pointer logic ----
  type DragKind =
    | { type: 'pan'; startX: number; startY: number; startPanX: number; startPanY: number; right?: boolean }
    | { type: 'corner'; cornerId: string; base: RoomPolygon | null }
    /**
     * A wall pressed, and slid sideways once the pointer has moved: `grab` is where it was
     * pressed, (nx, ny) the way into the room from the wall as it stood then.
     */
    | { type: 'wall'; cornerId: string; grab: Point; nx: number; ny: number; startX: number; startY: number; started: boolean }
    | { type: 'pillar'; id: string; offset: Point }
    | { type: 'inventory'; id: string; offset: Point }
    | { type: 'rotate'; kind: 'pillar' | 'inventory' | 'zone'; id: string; cx: number; cy: number }
    /** A floor zone pressed, and moved once the pointer has: a click only selects it. */
    | { type: 'zone'; id: string; offset: Point; startX: number; startY: number; started: boolean }
    | { type: 'zone-handle'; id: string; handle: ZoneHandle }
    /** The middle of a wall dragged across it: the wall bows into a curve. */
    | { type: 'curve'; cornerId: string; /** How far the knob was pressed from where the wall's middle is, across the wall. */ grab: number; startX: number; startY: number; started: boolean }
    | { type: 'underlay'; offset: Point }
    | { type: 'opening'; id: string; grab: number }
    | { type: 'opening-end'; id: string; end: 'start' | 'end' }
    | { type: 'electrical'; id: string }
    | { type: 'note'; id: string; offset: Point }
    | { type: 'note-target'; id: string }
    /** Several selected objects dragged together; `last` is the previous pointer position. */
    | { type: 'group'; last: Point }
    | { type: 'marquee'; start: Point }
    /** Dragging out a rectangular room from `start` — or, with `zone`, a floor zone. */
    | { type: 'rect'; start: Point; zone?: boolean }
    /** Pressed on something locked: a drag only explains why it doesn't move. */
    | { type: 'locked'; sel: Selection; startX: number; startY: number };
  const drag = useRef<DragKind | null>(null);

  const getRect = useCallback(() => svgRef.current?.getBoundingClientRect() ?? null, []);

  const onCanvasPointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const rect = getRect();
      if (!rect) return;
      const world = eventToWorld(view, rect, e.clientX, e.clientY);

      // Placement tools act on any click that reaches the canvas — also
      // clicks bubbled through the room fill. Shapes that must intercept
      // (corners, objects in select mode) call stopPropagation themselves.
      if (tool === 'measure') {
        const m = usePlannerStore.getState().measure;
        const from = m && !m.b ? m.a : null;
        usePlannerStore.getState().measureClick(measurePoint(world, measureTargetsList, 10 / view.zoom, from, e.shiftKey));
        return;
      }
      if (tool === 'add-partition') {
        const from = usePlannerStore.getState().partitionStart;
        usePlannerStore.getState().partitionClick(measurePoint(world, measureTargetsList, 10 / view.zoom, from, e.shiftKey));
        return;
      }
      if (tool === 'calibrate') {
        // Raw point: grid snapping would defeat the purpose.
        addCalibrationPoint(world);
        return;
      }
      if (tool === 'trace-room') {
        // Shift-click adds another part of the same room.
        const draft = usePlannerStore.getState().wallDraft;
        const p = { x: world.x, y: world.y };
        void runWallTrace(e.shiftKey && draft ? [...draft.seeds, p] : [p], draft?.gapMm ?? DEFAULT_GAP_MM);
        return;
      }
      if (tool === 'draw-rect') {
        const start = view.snapToGrid ? snapPoint(world, view.gridSize) : world;
        drag.current = { type: 'rect', start };
        setRectDraft({ a: start, b: start });
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        return;
      }
      if (tool === 'add-zone') {
        const start = zonePoint(world, e.altKey);
        drag.current = { type: 'rect', start, zone: true };
        setRectDraft({ a: start, b: start });
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        return;
      }
      if (tool === 'draw-room') {
        // Closing: click the first corner. The first-corner shape itself handles that.
        addCorner(world);
        return;
      }
      if (tool === 'add-corner') {
        usePlannerStore.getState().addCornerAt(world);
        return;
      }
      if (tool === 'add-pillar') {
        addPillarAt(world);
        return;
      }
      if (tool === 'add-opening') {
        addOpeningAt(world);
        return;
      }
      if (tool === 'add-electrical') {
        addElectricalAt(world);
        return;
      }
      if (tool === 'add-note') {
        addNoteAt(world);
        return;
      }
      if (tool === 'add-inventory') {
        addInventoryAt(world, { wallSnap: !e.altKey });
        return;
      }

      // Ignore select-mode clicks that bubbled from a child shape (those
      // have their own handlers).
      if (e.target !== e.currentTarget) return;

      // Shift-drag on empty space: select everything in a box.
      if (e.button === 0 && e.shiftKey) {
        startMarquee(world, e.pointerId);
        return;
      }

      // Default: pan drag or clear selection
      if (e.button === 0) {
        setSelection(null);
        drag.current = {
          type: 'pan',
          startX: e.clientX,
          startY: e.clientY,
          startPanX: view.pan.x,
          startPanY: view.pan.y,
        };
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
      }
    },
    [tool, view, measureTargetsList, zonePoint, addCorner, addPillarAt, addInventoryAt, addOpeningAt, addElectricalAt, addNoteAt, addCalibrationPoint, setSelection, getRect],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const rect = getRect();
      if (!rect) return;
      const world = eventToWorld(view, rect, e.clientX, e.clientY);
      setHoverWorld(world);
      planPointer.world = world;
      if ((tool === 'measure' || tool === 'add-partition') && e.shiftKey !== measureStraight) setMeasureStraight(e.shiftKey);

      const d = drag.current;
      if (!d) return;
      if (d.type === 'locked') {
        if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 4) {
          usePlannerStore.getState().explainLock(d.sel);
          drag.current = null;
        }
        return;
      }
      if (d.type === 'rect') {
        setRectDraft({ a: d.start, b: d.zone ? zonePoint(world, e.altKey) : view.snapToGrid ? snapPoint(world, view.gridSize) : world });
        return;
      }
      if (d.type === 'zone') {
        // The button was let go somewhere the plan did not see: nothing is being dragged.
        if (e.buttons === 0) {
          drag.current = null;
          return;
        }
        if (!d.started) {
          // A click selects the zone; only a real drag moves it.
          if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 4) return;
          d.started = true;
          beginGesture();
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
        }
        const z = usePlannerStore.getState().project.zones?.find((x) => x.id === d.id);
        if (!z) return;
        let x = world.x - d.offset.x;
        let y = world.y - d.offset.y;
        // A zone that lies square on the plan keeps its corner on the grid.
        if (view.snapToGrid && !e.altKey && Math.abs(Math.sin(z.rotation * 2)) < 1e-6) {
          const quarter = Math.abs(Math.sin(z.rotation)) > 0.5;
          const hw = (quarter ? z.size.depth : z.size.width) / 2;
          const hd = (quarter ? z.size.width : z.size.depth) / 2;
          const corner = snapPoint({ x: (x - hw) as Mm, y: (y - hd) as Mm }, view.gridSize);
          x = corner.x + hw;
          y = corner.y + hd;
        }
        usePlannerStore.getState().updateZone(d.id, { position: { x: x as Mm, y: y as Mm } });
        return;
      }
      if (d.type === 'curve') {
        // The button was let go somewhere the plan did not see: nothing is being dragged.
        if (e.buttons === 0) {
          drag.current = null;
          return;
        }
        if (!d.started) {
          // A click (or a double-click, which straightens the wall) is not a drag.
          if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 4) return;
          d.started = true;
          beginGesture();
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
        }
        const now = usePlannerStore.getState();
        const r = now.project.room;
        const i = r ? r.corners.findIndex((c) => c.id === d.cornerId) : -1;
        if (!r || i < 0) return;
        let bow = curveFor(r, i, world) - d.grab;
        // In steps of 50 mm, and straight when it is all but straight (Alt: as the pointer has it).
        if (!e.altKey) bow = Math.abs(bow) < 12 / view.zoom ? 0 : Math.round(bow / 50) * 50;
        now.updateWall(i, { curve: bow });
        return;
      }
      if (d.type === 'zone-handle') {
        usePlannerStore.getState().resizeZone(d.id, d.handle, zonePoint(world, e.altKey));
        return;
      }
      if (d.type === 'pan') {
        setPan(d.startPanX + (e.clientX - d.startX), d.startPanY + (e.clientY - d.startY));
      } else if (d.type === 'corner') {
        // Shift: the whole room scales with the corner, in proportion.
        if (e.shiftKey && d.base?.closed) usePlannerStore.getState().scaleRoomByCorner(d.base, d.cornerId, world);
        else moveCorner(d.cornerId, world);
      } else if (d.type === 'wall') {
        // The button was let go somewhere the plan did not see: nothing is being dragged.
        if (e.buttons === 0) {
          drag.current = null;
          return;
        }
        if (!d.started) {
          // A click selects the wall; only a real drag moves it.
          if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 4) return;
          d.started = true;
          beginGesture();
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
        }
        const out = -((world.x - d.grab.x) * d.nx + (world.y - d.grab.y) * d.ny);
        usePlannerStore.getState().slideWall(d.cornerId, out, { snap: !e.altKey });
      } else if (d.type === 'pillar') {
        updatePillar(d.id, {
          position: { x: (world.x - d.offset.x) as Mm, y: (world.y - d.offset.y) as Mm },
        });
      } else if (d.type === 'inventory') {
        moveInventory(
          d.id,
          { x: (world.x - d.offset.x) as Mm, y: (world.y - d.offset.y) as Mm },
          { wallSnap: !e.altKey, objectSnap: !e.altKey },
        );
      } else if (d.type === 'opening') {
        moveOpening(d.id, world, d.grab);
      } else if (d.type === 'opening-end') {
        resizeOpening(d.id, d.end, world);
      } else if (d.type === 'group') {
        translateSelected(world.x - d.last.x, world.y - d.last.y);
        d.last = world;
      } else if (d.type === 'marquee') {
        setMarquee({ a: d.start, b: world });
      } else if (d.type === 'electrical') {
        moveElectrical(d.id, world);
      } else if (d.type === 'note') {
        updateNote(d.id, { position: { x: (world.x - d.offset.x) as Mm, y: (world.y - d.offset.y) as Mm } });
      } else if (d.type === 'note-target') {
        updateNote(d.id, { target: { x: world.x, y: world.y } });
      } else if (d.type === 'underlay') {
        updateUnderlay({
          position: { x: (world.x - d.offset.x) as Mm, y: (world.y - d.offset.y) as Mm },
        });
      } else if (d.type === 'rotate') {
        // The handle sits on the local +y side, i.e. at angle θ + 90°.
        let angle = Math.atan2(world.y - d.cy, world.x - d.cx) - Math.PI / 2;
        if (!e.altKey) angle = Math.round(angle / ROTATE_STEP) * ROTATE_STEP;
        const rotation = angle as Radians;
        if (d.kind === 'pillar') updatePillar(d.id, { rotation });
        else if (d.kind === 'zone') usePlannerStore.getState().updateZone(d.id, { rotation });
        else updateInventory(d.id, { rotation });
      }
    },
    [view, tool, measureStraight, zonePoint, beginGesture, setPan, moveCorner, updatePillar, updateInventory, moveInventory, moveOpening, resizeOpening, moveElectrical, updateNote, updateUnderlay, translateSelected, getRect],
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const d = drag.current;
      const wasEditing = d && d.type !== 'pan' && d.type !== 'marquee' && d.type !== 'locked' && d.type !== 'rect';
      drag.current = null;
      usePlannerStore.getState().clearSnapGuides();
      if (d?.type === 'pan' && d.right && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 4) openContextMenu(e);
      if (d?.type === 'rect') {
        const rect = getRect();
        const end = rect ? eventToWorld(view, rect, e.clientX, e.clientY) : null;
        if (end && d.zone) usePlannerStore.getState().addZone(d.start, zonePoint(end, e.altKey));
        else if (end) usePlannerStore.getState().addRectRoom(d.start, end);
        setRectDraft(null);
      }
      if (wasEditing) endGesture();
      if (d?.type === 'marquee') {
        setMarquee(null);
        const rect = getRect();
        if (rect) {
          const end = eventToWorld(view, rect, e.clientX, e.clientY);
          const box = {
            minX: Math.min(d.start.x, end.x),
            minY: Math.min(d.start.y, end.y),
            maxX: Math.max(d.start.x, end.x),
            maxY: Math.max(d.start.y, end.y),
          };
          selectMany(membersInBox(usePlannerStore.getState().project, box), true);
        }
      }
      if ((e.currentTarget as Element).hasPointerCapture(e.pointerId)) {
        (e.currentTarget as Element).releasePointerCapture(e.pointerId);
      }
    },
    [endGesture, getRect, view, selectMany, zonePoint],
  );

  // Wheel zoom anchored at the cursor
  const onWheel = useCallback(
    (e: React.WheelEvent<SVGSVGElement>) => {
      const rect = getRect();
      if (!rect) return;
      e.preventDefault();
      const delta = -e.deltaY;
      const factor = Math.exp(delta * 0.0015);
      const newZoom = Math.max(0.005, Math.min(2, view.zoom * factor));
      // Keep the world point under the cursor stationary
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const worldBefore = screenToWorld(view, { x: sx, y: sy });
      const newPanX = sx - worldBefore.x * newZoom;
      const newPanY = sy - worldBefore.y * newZoom;
      setZoom(newZoom);
      setPan(newPanX, newPanY);
    },
    [view, setZoom, setPan, getRect],
  );

  // Wheel handler must be non-passive to call preventDefault
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      // React's onWheel is passive in some envs; intercept here.
      if (e.cancelable) e.preventDefault();
    };
    el.addEventListener('wheel', handler, { passive: false });
    return () => el.removeEventListener('wheel', handler);
  }, []);

  // ---- typed wall lengths while drawing ----
  useEffect(() => {
    if (tool !== 'draw-room') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.matches('input, textarea, [contenteditable="true"]')) return;
      const s = usePlannerStore.getState();
      const r = s.project.room;
      if (!r || r.closed || r.corners.length === 0) return;
      const buf = s.drawLength;
      if (/^[0-9]$/.test(e.key) || ((e.key === '.' || e.key === ',') && !buf.includes('.'))) {
        e.preventDefault();
        s.setDrawLength(buf + (e.key === ',' ? '.' : e.key));
      } else if (e.key === 'Backspace' && buf) {
        e.preventDefault();
        s.setDrawLength(buf.slice(0, -1));
      } else if (e.key === 'Enter' && Number(buf) > 0) {
        e.preventDefault();
        const last = r.corners[r.corners.length - 1]!.point;
        s.addCorner(pointAtDistance(last, hoverRef.current, Number(buf), !e.altKey), { snap: false });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tool]);

  // ---- preview line in draw-room mode ----
  const room = project.room;
  const previewLine = useMemo(() => {
    if (tool !== 'draw-room') return null;
    if (!room || room.closed) return null;
    if (room.corners.length === 0) return null;
    const last = room.corners[room.corners.length - 1]!.point;
    const typed = Number(drawLength);
    const end = typed > 0 ? pointAtDistance(last, hoverWorld, typed, true) : hoverWorld;
    if (!end) return null;
    return { x1: last.x, y1: last.y, x2: end.x, y2: end.y };
  }, [tool, room, hoverWorld, drawLength]);

  const cursorClass = useMemo(() => {
    switch (tool) {
      case 'draw-room':     return 'cursor-crosshair';
      case 'add-corner':    return 'cursor-copy';
      case 'draw-rect':     return 'cursor-crosshair';
      case 'add-zone':      return 'cursor-crosshair';
      case 'calibrate':     return 'cursor-crosshair';
      case 'add-pillar':    return 'cursor-copy';
      case 'add-inventory': return 'cursor-copy';
      case 'add-opening':   return 'cursor-copy';
      case 'add-electrical': return 'cursor-copy';
      case 'add-note':      return 'cursor-text';
      case 'measure':       return 'cursor-crosshair';
      case 'add-partition': return 'cursor-crosshair';
      default:              return 'cursor-grab active:cursor-grabbing';
    }
  }, [tool]);

  // ---- shape handlers ----
  const onPointerDownCorner = (cornerId: string, e: React.PointerEvent<SVGElement>) => {
    // With something to place armed, a click on a corner places it there
    // (the canvas handles it) rather than grabbing the corner.
    if (
      tool === 'add-opening' ||
      tool === 'add-inventory' ||
      tool === 'add-pillar' ||
      tool === 'add-zone' ||
      tool === 'add-corner' ||
      tool === 'add-electrical' ||
      tool === 'add-note'
    )
      return;
    e.stopPropagation();
    // Click first corner while drawing → close polygon.
    if (tool === 'draw-room' && room && !room.closed && room.corners[0]?.id === cornerId && room.corners.length >= 3) {
      closeRoom();
      return;
    }
    setSelection({ kind: 'corner', id: cornerId });
    if (pressLocked({ kind: 'corner', id: cornerId }, e)) return;
    beginGesture();
    drag.current = { type: 'corner', cornerId, base: room ? (JSON.parse(JSON.stringify(room)) as RoomPolygon) : null };
    (svgRef.current as Element).setPointerCapture(e.pointerId);
  };

  /** If `sel` is locked, start a press that only explains so; returns true when it was. */
  const pressLocked = (sel: Selection, e: React.PointerEvent<SVGElement>) => {
    if (!isLocked(project, sel)) return false;
    drag.current = { type: 'locked', sel, startX: e.clientX, startY: e.clientY };
    (svgRef.current as Element).setPointerCapture(e.pointerId);
    return true;
  };

  /** Space held down: a left drag pans, like the right or middle button. */
  const spaceHeld = useRef(false);
  useEffect(() => {
    const typing = (t: EventTarget | null) => (t as HTMLElement | null)?.matches?.('input, textarea, select, [contenteditable="true"]');
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !typing(e.target)) {
        spaceHeld.current = true;
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceHeld.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  /**
   * Right- or middle-button drag (or Space + drag) pans the plan from
   * anywhere: over the room, a wall or a fixture too, not only empty floor.
   * Runs before the shapes' own handlers and keeps them out of it.
   */
  const onPanPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const pan = e.button === 1 || e.button === 2 || (e.button === 0 && spaceHeld.current);
    // Measuring: every left click is a measuring point, whatever is under it
    // (corners and fixtures would otherwise grab it) — except a dimension's ×.
    if (!pan && tool === 'measure' && e.button === 0 && !(e.target as Element).closest?.('[data-remove-dimension]')) {
      e.stopPropagation();
      onCanvasPointerDown(e);
      return;
    }
    // Drawing an interior wall: likewise, every left click is one of its ends.
    if (!pan && tool === 'add-partition' && e.button === 0) {
      e.stopPropagation();
      onCanvasPointerDown(e);
      return;
    }
    if (!pan) return;
    e.preventDefault();
    e.stopPropagation();
    drag.current = { type: 'pan', startX: e.clientX, startY: e.clientY, startPanX: view.pan.x, startPanY: view.pan.y, right: e.button === 2 };
    (svgRef.current as Element).setPointerCapture(e.pointerId);
  };

  /** A right-click that didn't pan: cancel the tool in hand, or open the menu for what's under the pointer. */
  const openContextMenu = (e: React.PointerEvent<SVGSVGElement>) => {
    const s = usePlannerStore.getState();
    if (s.tool !== 'select') {
      s.setTool('select');
      return;
    }
    const rect = getRect();
    if (!rect) return;
    const world = eventToWorld(view, rect, e.clientX, e.clientY);
    const under = document.elementsFromPoint(e.clientX, e.clientY);
    const attr = (name: string) => under.map((el) => el.closest(`[${name}]`)?.getAttribute(name)).find(Boolean) ?? undefined;
    const hit = planHit(s.project, world, 8 / view.zoom, { note: attr('data-note'), opening: attr('data-opening') });
    if (hit.kind === 'inventory' || hit.kind === 'pillar' || hit.kind === 'note') {
      const inSelection = selectedMembers(s).some((m) => m.kind === hit.kind && m.id === hit.id);
      if (!inSelection) s.setSelection({ kind: hit.kind, id: hit.id });
    }
    useContextMenu.getState().show(e.clientX - rect.left, e.clientY - rect.top, world, hit);
  };

  const startMarquee = (world: Point, pointerId: number) => {
    drag.current = { type: 'marquee', start: world };
    setMarquee({ a: world, b: world });
    (svgRef.current as Element).setPointerCapture(pointerId);
  };

  // A click selects the wall, a drag slides it in or out, a double-click adds a corner on it.
  const onPointerDownEdge = (afterCornerId: string, e: React.PointerEvent<SVGElement>) => {
    if (tool !== 'select' || !room) return;
    e.stopPropagation();
    setSelection({ kind: 'wall', id: afterCornerId });
    const rect = getRect();
    const frame = wallFrame(room, room.corners.findIndex((c) => c.id === afterCornerId));
    if (e.button !== 0 || !rect || !frame) return;
    if (pressLocked({ kind: 'wall', id: afterCornerId }, e)) return;
    // No pointer capture yet: a press that turns out to be a (double) click must still reach the wall.
    drag.current = {
      type: 'wall',
      cornerId: afterCornerId,
      grab: eventToWorld(view, rect, e.clientX, e.clientY),
      nx: frame.nx,
      ny: frame.ny,
      startX: e.clientX,
      startY: e.clientY,
      started: false,
    };
  };

  /** The handle in the middle of the selected wall: dragged, it bows the wall. */
  const onPointerDownCurve = (afterCornerId: string, e: React.PointerEvent<SVGElement>) => {
    if (tool !== 'select' || !room) return;
    e.stopPropagation();
    if (e.button !== 0 || pressLocked({ kind: 'wall', id: afterCornerId }, e)) return;
    const rect = getRect();
    const index = room.corners.findIndex((c) => c.id === afterCornerId);
    if (!rect || index < 0) return;
    // The knob stands off the wall: the wall's middle follows the pointer from where the knob was pressed.
    const grab = curveFor(room, index, eventToWorld(view, rect, e.clientX, e.clientY)) - wallCurve(room, index);
    // No pointer capture yet: a double-click on the handle has to reach it.
    drag.current = { type: 'curve', cornerId: afterCornerId, grab, startX: e.clientX, startY: e.clientY, started: false };
  };

  const onDoubleClickEdge = (afterCornerId: string, e: React.MouseEvent<SVGElement>) => {
    if (tool !== 'select' || !room) return;
    e.stopPropagation();
    const rect = getRect();
    if (!rect) return;
    const world = eventToWorld(view, rect, e.clientX, e.clientY);
    // On a curved wall the click itself: the store puts the corner on the curve.
    if (isCurved(room, room.corners.findIndex((c) => c.id === afterCornerId))) {
      insertCorner(afterCornerId, world);
      return;
    }
    // Project click onto edge for clean placement
    const nearest = closestPointOnPolygon(room.corners.map((c) => c.point), world, room.closed);
    insertCorner(afterCornerId, nearest?.point ?? world);
  };

  const onPointerDownRoom = (e: React.PointerEvent<SVGElement>) => {
    if (tool !== 'select' || !room) return;
    e.stopPropagation();
    const rect = getRect();
    if (e.shiftKey && rect) {
      startMarquee(eventToWorld(view, rect, e.clientX, e.clientY), e.pointerId);
      return;
    }
    setSelection({ kind: 'room', id: room.id });
  };

  /**
   * Shift-click adds or removes an object; pressing on one that is part of
   * the selected group drags the whole group. Returns true when handled.
   */
  const groupPointerDown = (kind: 'pillar' | 'inventory' | 'note', id: string, e: React.PointerEvent<SVGElement>) => {
    if (e.shiftKey) {
      toggleSelected({ kind, id });
      return true;
    }
    if (!grouped || !isSelected(kind, id)) {
      // One of a group brings the group: it is dragged as one.
      if (groupOf(project, { kind, id }).length < 2) return false;
      setSelection({ kind, id });
    }
    const rect = getRect();
    if (!rect) return true;
    beginGesture();
    drag.current = { type: 'group', last: eventToWorld(view, rect, e.clientX, e.clientY) };
    (svgRef.current as Element).setPointerCapture(e.pointerId);
    return true;
  };

  const onPointerDownPillar = (id: string, e: React.PointerEvent<SVGElement>) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    if (groupPointerDown('pillar', id, e)) return;
    setSelection({ kind: 'pillar', id });
    if (pressLocked({ kind: 'pillar', id }, e)) return;
    const rect = getRect();
    if (!rect) return;
    const world = eventToWorld(view, rect, e.clientX, e.clientY);
    const p = project.pillars.find((x) => x.id === id);
    if (!p) return;
    beginGesture();
    drag.current = {
      type: 'pillar',
      id,
      offset: { x: (world.x - p.position.x) as Mm, y: (world.y - p.position.y) as Mm },
    };
    (svgRef.current as Element).setPointerCapture(e.pointerId);
  };

  const onPointerDownInventory = (id: string, e: React.PointerEvent<SVGElement>) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    if (groupPointerDown('inventory', id, e)) return;
    setSelection({ kind: 'inventory', id });
    if (pressLocked({ kind: 'inventory', id }, e)) return;
    const rect = getRect();
    if (!rect) return;
    const world = eventToWorld(view, rect, e.clientX, e.clientY);
    const it = project.inventory.find((x) => x.id === id);
    if (!it) return;
    beginGesture();
    drag.current = {
      type: 'inventory',
      id,
      offset: { x: (world.x - it.position.x) as Mm, y: (world.y - it.position.y) as Mm },
    };
    (svgRef.current as Element).setPointerCapture(e.pointerId);
  };

  /** A press on a floor zone (its floor or its tag): selects it; a drag from there moves it. */
  const onPointerDownZone = (id: string, e: React.PointerEvent<SVGElement>) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    const rect = getRect();
    const z = zones.find((x) => x.id === id);
    if (!rect || !z) return;
    const world = eventToWorld(view, rect, e.clientX, e.clientY);
    if (e.shiftKey) {
      startMarquee(world, e.pointerId);
      return;
    }
    setSelection({ kind: 'zone', id });
    if (e.button !== 0) return;
    if (pressLocked({ kind: 'zone', id }, e)) return;
    // No pointer capture yet: only a real drag moves the zone.
    drag.current = {
      type: 'zone',
      id,
      offset: { x: (world.x - z.position.x) as Mm, y: (world.y - z.position.y) as Mm },
      startX: e.clientX,
      startY: e.clientY,
      started: false,
    };
  };

  const onPointerDownZoneHandle = (id: string, handle: ZoneHandle, e: React.PointerEvent<SVGElement>) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    if (pressLocked({ kind: 'zone', id }, e)) return;
    beginGesture();
    drag.current = { type: 'zone-handle', id, handle };
    (svgRef.current as Element).setPointerCapture(e.pointerId);
  };

  const onRotateHandleDown = (
    kind: 'pillar' | 'inventory' | 'zone',
    id: string,
    e: React.PointerEvent<SVGElement>,
  ) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    const obj =
      kind === 'pillar'
        ? project.pillars.find((x) => x.id === id)
        : kind === 'zone'
          ? zones.find((x) => x.id === id)
          : project.inventory.find((x) => x.id === id);
    if (!obj) return;
    beginGesture();
    drag.current = { type: 'rotate', kind, id, cx: obj.position.x, cy: obj.position.y };
    (svgRef.current as Element).setPointerCapture(e.pointerId);
  };

  const onPointerDownOpening = (id: string, e: React.PointerEvent<SVGElement>) => {
    if (tool !== 'select' || !room) return; // let placement clicks through
    e.stopPropagation();
    setSelection({ kind: 'opening', id });
    if (pressLocked({ kind: 'opening', id }, e)) return;
    const rect = getRect();
    const o = room.openings.find((x) => x.id === id);
    const span = o ? openingSpan(room, o) : null;
    if (!rect || !span) return;
    // Keep the spot that was grabbed under the pointer.
    const hit = projectOnWall(room, span.index, eventToWorld(view, rect, e.clientX, e.clientY));
    beginGesture();
    drag.current = { type: 'opening', id, grab: hit ? span.offset - hit.along : 0 };
    (svgRef.current as Element).setPointerCapture(e.pointerId);
  };

  const onPointerDownOpeningEnd = (id: string, end: 'start' | 'end', e: React.PointerEvent<SVGElement>) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    if (pressLocked({ kind: 'opening', id }, e)) return;
    beginGesture();
    drag.current = { type: 'opening-end', id, end };
    (svgRef.current as Element).setPointerCapture(e.pointerId);
  };

  const onPointerDownElectrical = (id: string, e: React.PointerEvent<SVGElement>) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    setSelection({ kind: 'electrical', id });
    beginGesture();
    drag.current = { type: 'electrical', id };
    (svgRef.current as Element).setPointerCapture(e.pointerId);
  };

  const onPointerDownNote = (id: string, e: React.PointerEvent<SVGElement>) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    if (groupPointerDown('note', id, e)) return;
    setSelection({ kind: 'note', id });
    const rect = getRect();
    const n = project.annotations?.find((x) => x.id === id);
    if (!rect || !n) return;
    const world = eventToWorld(view, rect, e.clientX, e.clientY);
    beginGesture();
    drag.current = { type: 'note', id, offset: { x: (world.x - n.position.x) as Mm, y: (world.y - n.position.y) as Mm } };
    (svgRef.current as Element).setPointerCapture(e.pointerId);
  };

  const onPointerDownNoteTarget = (id: string, e: React.PointerEvent<SVGElement>) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    beginGesture();
    drag.current = { type: 'note-target', id };
    (svgRef.current as Element).setPointerCapture(e.pointerId);
  };

  // Where the opening being placed would go, shown under the pointer.
  const preview = useMemo(() => {
    if (tool !== 'add-opening' || !pendingOpening || !room?.closed || !hoverWorld) return null;
    const t = openingType(pendingOpening);
    // A niche is pointed at where it shows, at the face of the offset wall; and only a wall that has one takes it.
    const niche = pendingOpening === 'niche';
    const where = placeOpening(room, hoverWorld, t.width, Math.max(600, 25 / view.zoom) + (niche ? MAX_LINING : 0));
    if (where.ok && niche && !wallLining(room, where.index)) return null;
    return where.ok ? { kind: pendingOpening, width: t.width, cornerId: where.cornerId, offset: where.offset } : null;
  }, [tool, pendingOpening, room, hoverWorld, view.zoom]);

  const onPointerDownUnderlay = (e: React.PointerEvent<SVGElement>) => {
    const u = project.underlay;
    if (tool !== 'select' || !u || u.locked) return;
    e.stopPropagation();
    const rect = getRect();
    if (!rect) return;
    const world = eventToWorld(view, rect, e.clientX, e.clientY);
    setSelection(null);
    beginGesture();
    drag.current = {
      type: 'underlay',
      offset: { x: (world.x - u.position.x) as Mm, y: (world.y - u.position.y) as Mm },
    };
    (svgRef.current as Element).setPointerCapture(e.pointerId);
  };

  const previewStroke = pxStroke(view, 1.5);

  // Where the corner being added would go: on the wall nearest the pointer, when it is near one.
  const cornerPreview = useMemo(() => {
    if (tool !== 'add-corner' || !room || !hoverWorld) return null;
    const hit = nearestWall(room, hoverWorld);
    const w = hit ? wallFrame(room, hit.index) : null;
    if (!hit || !w || hit.distance > Math.max(600, 25 / view.zoom)) return null;
    if (isCurved(room, hit.index)) return hoverWorld;
    return { x: (w.a.x + w.ux * hit.along) as Mm, y: (w.a.y + w.uy * hit.along) as Mm };
  }, [tool, room, hoverWorld, view.zoom]);

  const zoneShapes = zones.length > 0 && (
    <Zones
      zones={zones}
      room={room}
      view={view}
      locked={!!project.layoutLocked || readOnlyPlan}
      onPointerDown={onPointerDownZone}
    />
  );
  const selectedZone = selection?.kind === 'zone' ? zones.find((z) => z.id === selection.id) : undefined;

  return (
    <svg
      ref={svgRef}
      className={`block h-full w-full select-none ${cursorClass}`}
      onPointerDownCapture={onPanPointerDown}
      onPointerDown={onCanvasPointerDown}
      onContextMenu={(e) => e.preventDefault()}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onWheel={onWheel}
    >
      <Grid view={view} width={size.w} height={size.h} />

      <g data-layer="world" transform={`translate(${view.pan.x} ${view.pan.y}) scale(${view.zoom})`}>
        {project.underlay && (
          <Underlay underlay={project.underlay} view={view} onPointerDown={onPointerDownUnderlay} />
        )}

        {room && (
          <Room
            room={room}
            view={view}
            selectedKind={
              selection?.kind === 'corner' || selection?.kind === 'room' || selection?.kind === 'wall'
                ? selection.kind
                : null
            }
            selectedId={selection?.id ?? null}
            showWallNumbers={
              selection?.kind === 'room' || selection?.kind === 'wall' || selection?.kind === 'corner' || highlightedWall !== null
            }
            highlightedWall={highlightedWall}
            turn={selection?.kind === 'corner' ? cornerTurn : null}
            slidable={tool === 'select' && !project.layoutLocked && !readOnlyPlan}
            onPointerDownCorner={onPointerDownCorner}
            onPointerDownEdge={onPointerDownEdge}
            onDoubleClickEdge={onDoubleClickEdge}
            onPointerDownRoom={onPointerDownRoom}
            onPointerDownCurve={tool === 'select' && !project.layoutLocked && !readOnlyPlan ? onPointerDownCurve : undefined}
            onStraighten={(id) => usePlannerStore.getState().updateWall(room.corners.findIndex((c) => c.id === id), { curve: null })}
          >
            {zoneShapes}
          </Room>
        )}
        {/* With no room to lie in yet, the zones are drawn all the same. */}
        {!room && zoneShapes}

        {room && room.openings.length > 0 && (
          <Openings
            room={room}
            view={view}
            selectedId={selection?.kind === 'opening' ? selection.id : null}
            onPointerDown={onPointerDownOpening}
            onPointerDownEnd={onPointerDownOpeningEnd}
          />
        )}

        {room && preview && <OpeningPreview room={room} view={view} {...preview} />}

        {tool === 'trace-room' && wallDraft && <WallDraftShape draft={wallDraft} view={view} />}

        {project.pillars.map((p) => (
          <Pillar
            key={p.id}
            pillar={p}
            view={view}
            selected={isSelected('pillar', p.id)}
            grouped={grouped || inGroup(p)}
            locked={!!project.layoutLocked}
            onPointerDown={(e) => onPointerDownPillar(p.id, e)}
            onRotateHandleDown={(e) => onRotateHandleDown('pillar', p.id, e)}
          />
        ))}

        {project.inventory.map((it) => (
          <Inventory
            key={it.id}
            item={it}
            view={view}
            selected={isSelected('inventory', it.id)}
            grouped={grouped || inGroup(it)}
            onPointerDown={(e) => onPointerDownInventory(it.id, e)}
            onRotateHandleDown={(e) => onRotateHandleDown('inventory', it.id, e)}
          />
        ))}

        {zones.length > 0 && (
          <ZoneTags
            zones={zones}
            room={room}
            view={view}
            selectedId={selection?.kind === 'zone' ? selection.id : null}
            onPointerDown={onPointerDownZone}
          />
        )}

        {rectDraft && <RectDraft a={rectDraft.a} b={rectDraft.b} view={view} />}

        {cornerPreview && (
          <circle
            data-corner-preview
            cx={cornerPreview.x}
            cy={cornerPreview.y}
            r={pxStroke(view, 5)}
            fill="#ffffff"
            stroke="var(--selection)"
            strokeWidth={pxStroke(view, 1.5)}
            pointerEvents="none"
          />
        )}

        {/* Preview line while drawing */}
        {previewLine && (
          <line
            x1={previewLine.x1}
            y1={previewLine.y1}
            x2={previewLine.x2}
            y2={previewLine.y2}
            stroke="var(--wall-stroke)"
            strokeOpacity={0.4}
            strokeWidth={previewStroke}
            strokeDasharray={`${pxStroke(view, 4)} ${pxStroke(view, 3)}`}
            pointerEvents="none"
          />
        )}

        {/* On top of fixtures: a socket behind a wall unit still shows. */}
        {project.electrical && project.electrical.length > 0 && (
          <ElectricalMarks
            room={room}
            points={project.electrical}
            view={view}
            selectedId={selection?.kind === 'electrical' ? selection.id : null}
            onPointerDown={onPointerDownElectrical}
          />
        )}

        {project.annotations && project.annotations.length > 0 && (
          <PlanNotes
            notes={project.annotations}
            view={view}
            selectedIds={members.filter((m) => m.kind === 'note').map((m) => m.id)}
            onPointerDown={onPointerDownNote}
            onPointerDownTarget={onPointerDownNoteTarget}
          />
        )}

        {room && metrics && <Measurements room={room} view={view} metrics={metrics} />}

        {view.showLayoutCheck && <IssueMarks project={project} issues={issues} view={view} />}
        <GuideMarks guides={guides} view={view} onEdit={readOnlyPlan ? undefined : setGuideEdit} editing={editGuide ? guideEdit : null} />
        <SnapMarks guides={snapGuides} view={view} />
        {tool === 'add-partition' && partitionStart && hoverWorld && (
          <PartitionDraft
            a={partitionStart}
            b={measurePoint(hoverWorld, measureTargetsList, 10 / view.zoom, partitionStart, measureStraight)}
            view={view}
          />
        )}
        <MeasureMarks
          dimensions={project.dimensions ?? []}
          live={
            measure
              ? {
                  a: measure.a,
                  b:
                    measure.b ??
                    (hoverWorld ? measurePoint(hoverWorld, measureTargetsList, 10 / view.zoom, measure.a, measureStraight) : measure.a),
                }
              : null
          }
          view={view}
          editable={tool === 'measure' && !readOnlyPlan}
          onRemove={(id) => usePlannerStore.getState().removeDimension(id)}
        />

        {groupBox && (
          <rect
            data-group-box
            x={groupBox.minX - pxStroke(view, 7)}
            y={groupBox.minY - pxStroke(view, 7)}
            width={groupBox.maxX - groupBox.minX + pxStroke(view, 14)}
            height={groupBox.maxY - groupBox.minY + pxStroke(view, 14)}
            fill="none"
            stroke="var(--selection)"
            strokeOpacity={0.7}
            strokeWidth={pxStroke(view, 1)}
            strokeDasharray={`${pxStroke(view, 6)} ${pxStroke(view, 4)}`}
            pointerEvents="none"
          />
        )}

        {marquee && (
          <rect
            data-marquee
            x={Math.min(marquee.a.x, marquee.b.x)}
            y={Math.min(marquee.a.y, marquee.b.y)}
            width={Math.abs(marquee.b.x - marquee.a.x)}
            height={Math.abs(marquee.b.y - marquee.a.y)}
            fill="var(--selection)"
            fillOpacity={0.06}
            stroke="var(--selection)"
            strokeWidth={pxStroke(view, 1)}
            strokeDasharray={`${pxStroke(view, 4)} ${pxStroke(view, 3)}`}
            pointerEvents="none"
          />
        )}

        {selectedZone && tool === 'select' && (
          <ZoneFrame
            zone={selectedZone}
            view={view}
            locked={!!project.layoutLocked || readOnlyPlan}
            onHandleDown={onPointerDownZoneHandle}
            onRotateHandleDown={(id, e) => onRotateHandleDown('zone', id, e)}
          />
        )}

        {calibration && <CalibrationMarks calibration={calibration} hover={hoverWorld} view={view} />}
      </g>

      {/* A distance being typed: the selected object moves so that it is exactly that. */}
      {editGuide && (
        <GuideField
          key={editGuide.side}
          guide={editGuide}
          view={view}
          onCancel={() => setGuideEdit(null)}
          onCommit={(wanted) => {
            const { dx, dy } = moveForDistance(editGuide, wanted);
            setGuideEdit(null);
            translateSelected(dx, dy);
          }}
        />
      )}

      {/* Cursor coords readout, in screen space */}
      {hoverWorld && (
        <g transform={`translate(${size.w - 12} ${size.h - 12})`} pointerEvents="none">
          <text
            textAnchor="end"
            fontSize={11}
            fontFamily="var(--font-mono, ui-monospace)"
            fill="var(--ink-500, #6B7077)"
            opacity={0.7}
          >
            {Math.round(hoverWorld.x)} mm, {Math.round(hoverWorld.y)} mm
          </text>
        </g>
      )}
    </svg>
  );
}

/** The interior wall being drawn: from its first click to the pointer, with its length. */
function PartitionDraft({ a, b, view }: { a: Point; b: Point; view: ViewState }) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const tooShort = length < MIN_PARTITION;
  const size = 12 / view.zoom;
  return (
    <g pointerEvents="none" data-testid="partition-draft">
      <line
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        stroke={tooShort ? '#B45309' : 'var(--wall-stroke)'}
        strokeOpacity={0.55}
        strokeWidth={PARTITION_THICKNESS}
      />
      <text
        x={(a.x + b.x) / 2}
        y={(a.y + b.y) / 2 - PARTITION_THICKNESS / 2 - size * 0.6}
        fontSize={size}
        textAnchor="middle"
        fill="var(--wall-stroke)"
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {(length / 1000).toFixed(2)} m
      </text>
    </g>
  );
}
