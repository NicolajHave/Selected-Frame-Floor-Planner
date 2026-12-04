'use client';

import { useState } from 'react';
import { usePlannerStore } from '@/store/plannerStore';
import type { Mm } from '@/model/units';
import { openingSpan, wallFrame } from '@/geometry/openings';
import { wallHeightOf, wallStyle } from '@/geometry/wallStyle';
import { MAX_LINING, bowForRadius, liningFace, wallArc, wallCurve, wallLining, wallMiddle, wallRun } from '@/geometry/curve';
import { OPENING_TYPES, openingType } from '@/lib/openingTypes';
import { Section } from '../ui/Section';
import { NumberField } from '../ui/NumberField';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { Swatches } from '../ui/Swatches';
import { WALL_COLORS, isColor, roomWallColor, wallColorName, wallColorOf } from '@/lib/finishes';

const m = (v: number) => (v / 1000).toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** One wall: its length, height, whether it is see-through, and its doors and windows. */
export function WallProperties({ cornerId }: { cornerId: string }) {
  const room = usePlannerStore((s) => s.project.room);
  const setWallLength = usePlannerStore((s) => s.setWallLength);
  const updateWall = usePlannerStore((s) => s.updateWall);
  const addOpeningOnWall = usePlannerStore((s) => s.addOpeningOnWall);
  const insertCorner = usePlannerStore((s) => s.insertCorner);
  const setSelection = usePlannerStore((s) => s.setSelection);
  const beginGesture = usePlannerStore((s) => s.beginGesture);
  const endGesture = usePlannerStore((s) => s.endGesture);
  const slideWall = usePlannerStore((s) => s.slideWall);
  const [by, setBy] = useState(100);
  const index = room?.corners.findIndex((c) => c.id === cornerId) ?? -1;
  const w = room ? wallFrame(room, index) : null;
  if (!room || !w) return null;

  const style = wallStyle(room, index);
  const height = wallHeightOf(room, index);
  // A curved wall: how far it bows, and its length along the curve.
  const curve = wallCurve(room, index);
  const arc = wallArc(room, index);
  const run = wallRun(room, index);
  const onWall = room.openings
    .filter((o) => o.wallStartCornerId === cornerId)
    .map((o) => ({ o, span: openingSpan(room, o) }))
    .sort((a, b) => (a.span?.offset ?? 0) - (b.span?.offset ?? 0));
  const openings = onWall.filter(({ o }) => o.kind !== 'niche');
  // Its offset wall: a second wall in front of it, with the niches cut into that.
  const niches = onWall.filter(({ o }) => o.kind === 'niche');
  const lining = wallLining(room, index);
  const face = liningFace(room, index, height);
  const others = room.corners.filter((c, i) => i !== index && !wallCurve(room, i) && !room.walls?.[c.id]?.transparent && wallLining(room, i) !== lining).length;

  return (
    <div className="flex h-full flex-col">
      <Section title="Wall">
        <div className="flex flex-col gap-1">
          <p className="font-display text-[18px] italic leading-tight text-ink-900">Wall {index + 1}</p>
          <p className="text-[11px] text-ink-500">
            {style.transparent ? `Open side · ${m(run)} m` : `Solid · ${m(run)} × ${m(height)} m`}
            {curve !== 0 && ' · curved'}
          </p>
        </div>
      </Section>

      <div className="h-px bg-wall-200" />

      <Section title="Size">
        <NumberField
          label={curve ? 'Length, straight between its corners' : 'Length'}
          unit="mm"
          value={Math.round(w.length)}
          step={10}
          min={100}
          onCommit={(v) => setWallLength(index, v)}
        />
        <NumberField
          label="Height"
          unit="mm"
          value={height}
          step={50}
          min={300}
          onCommit={(v) => updateWall(index, { height: v })}
        />
        <p className="text-[11px] leading-relaxed text-ink-500">
          {style.height !== undefined ? (
            <>
              This wall has its own height.{' '}
              <button className="underline underline-offset-2 hover:text-ink-900" onClick={() => updateWall(index, { height: null })}>
                Use the room&apos;s {room.wallHeight.toLocaleString('da-DK')} mm
              </button>
            </>
          ) : (
            'Same as the room’s walls until you change it here.'
          )}
        </p>
      </Section>

      <div className="h-px bg-wall-200" />

      <Section title="Curve">
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            label="Bow"
            unit="mm"
            value={curve}
            step={50}
            min={-Math.floor(w.length / 2)}
            max={Math.floor(w.length / 2)}
            onCommit={(v) => updateWall(index, { curve: v })}
          />
          {arc && (
            <NumberField
              label="Radius"
              unit="mm"
              value={Math.round(arc.radius)}
              step={50}
              min={Math.ceil(w.length / 2)}
              // The same curve by its radius: the smaller, the more it bows (half the wall's length is a half circle).
              onCommit={(v) => updateWall(index, { curve: (curve < 0 ? -1 : 1) * bowForRadius(w.length, v) })}
            />
          )}
        </div>
        {arc && (
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]" data-testid="wall-arc">
            <dt className="text-ink-500">Along the curve</dt>
            <dd className="text-right font-mono text-ink-900">{Math.round(run).toLocaleString('da-DK')} mm</dd>
            <dt className="text-ink-500">Straight, corner to corner</dt>
            <dd className="text-right font-mono text-ink-900">{Math.round(w.length).toLocaleString('da-DK')} mm</dd>
            <dt className="text-ink-500">Turns through</dt>
            <dd className="text-right font-mono text-ink-900">{((Math.abs(arc.sweep) * 180) / Math.PI).toLocaleString('da-DK', { maximumFractionDigits: 1 })}°</dd>
          </dl>
        )}
        <p className="text-[11px] leading-relaxed text-ink-500" data-testid="wall-curve">
          {arc ? (
            <>
              Its middle bows {Math.round(Math.abs(curve)).toLocaleString('da-DK')} mm {curve > 0 ? 'out of' : 'into'} the room: {m(run)} m along the wall, a
              circle of {m(arc.radius)} m radius.{' '}
              <button className="underline underline-offset-2 hover:text-ink-900" onClick={() => updateWall(index, { curve: null })}>
                Make it straight
              </button>
            </>
          ) : (
            'How far the wall’s middle bows from the straight line between its corners: out of the room, or into it with a minus. Or drag the round knob at the middle of the wall on the plan. To round a corner with a given radius, click the corner.'
          )}
        </p>
      </Section>

      <div className="h-px bg-wall-200" />

      <Section title="Offset wall">
        {curve || style.transparent ? (
          <p className="text-[11px] leading-relaxed text-ink-500" data-testid="wall-lining">
            {curve ? 'A curved wall takes no offset wall: straighten it first.' : 'An open side has no wall to build one in front of.'}
          </p>
        ) : (
          <>
            <NumberField
              label="Stands out from the wall"
              unit="mm"
              value={lining}
              step={10}
              min={0}
              max={MAX_LINING}
              onCommit={(v) => updateWall(index, { lining: v })}
            />
            <div className="flex items-center gap-1" role="group" aria-label="Usual depths">
              {[100, 200, 300].map((d) => (
                <Button
                  key={d}
                  variant="subtle"
                  className="flex-1 justify-center"
                  aria-pressed={lining === d}
                  onClick={() => updateWall(index, { lining: d })}
                >
                  {d} mm
                </Button>
              ))}
            </div>
            {face ? (
              <>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]" data-testid="lining-face">
                  <dt className="text-ink-500">Its face</dt>
                  <dd className="text-right font-mono text-ink-900">
                    {Math.round(face.length).toLocaleString('da-DK')} × {height.toLocaleString('da-DK')} mm
                  </dd>
                  <dt className="text-ink-500">Panel to clad it</dt>
                  <dd className="text-right font-mono text-ink-900">{face.panel.toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²</dd>
                  <dt className="text-ink-500">Floor it takes</dt>
                  <dd className="text-right font-mono text-ink-900">{face.floor.toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²</dd>
                </dl>
                {niches.length > 0 && (
                  <ul className="flex flex-col gap-1" data-testid="wall-niches">
                    {niches.map(({ o, span }) => (
                      <li key={o.id}>
                        <button
                          className="flex w-full items-baseline justify-between rounded-[2px] px-1 py-0.5 text-left text-[12px] text-ink-900 hover:bg-wall-100"
                          onClick={() => setSelection({ kind: 'opening', id: o.id })}
                        >
                          <span>Niche</span>
                          <span className="font-mono text-[11px] text-ink-500">
                            {o.width.toLocaleString('da-DK')} mm
                            {span && ` · ${Math.round(span.offset - span.width / 2).toLocaleString('da-DK')} from start`}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <Button variant="subtle" className="justify-center" onClick={() => addOpeningOnWall(index, 'niche')}>
                  + Niche
                </Button>
                <p className="text-[11px] leading-relaxed text-ink-500" data-testid="wall-lining">
                  A second wall {lining.toLocaleString('da-DK')} mm in front of this one, cut square where the wall ends (at a square corner it meets the
                  wall beside it). A niche cuts it back to the real wall; fixtures then stand against its face, or in the niche. The panel is the face less
                  its niches, doors and windows.{' '}
                  <button className="underline underline-offset-2 hover:text-ink-900" onClick={() => updateWall(index, { lining: null })}>
                    Take it off
                  </button>
                </p>
              </>
            ) : (
              <p className="text-[11px] leading-relaxed text-ink-500" data-testid="wall-lining">
                Cladding or a false wall built in front of this one, usually 100–300 mm out — to set niches into, so fixtures look built into the wall. The
                real wall stays as it is drawn.
              </p>
            )}
            {lining > 0 && others > 0 && (
              <Button
                variant="subtle"
                className="justify-center"
                data-testid="lining-all"
                onClick={() => {
                  // One step to undo, however many walls it is.
                  beginGesture();
                  room.corners.forEach((c, i) => {
                    if (i !== index && !wallCurve(room, i) && !room.walls?.[c.id]?.transparent) updateWall(i, { lining });
                  });
                  endGesture();
                }}
              >
                The same on every solid wall
              </Button>
            )}
          </>
        )}
      </Section>

      <div className="h-px bg-wall-200" />

      <Section title="Move">
        <div className="flex items-end gap-1" data-testid="wall-move">
          <NumberField label="Distance" unit="mm" value={by} step={50} min={1} onCommit={setBy} className="min-w-0 flex-1" />
          <Button variant="subtle" className="justify-center" onClick={() => slideWall(cornerId, -by, { snap: false })}>
            In
          </Button>
          <Button variant="subtle" className="justify-center" onClick={() => slideWall(cornerId, by, { snap: false })}>
            Out
          </Button>
        </div>
        <p className="text-[11px] leading-relaxed text-ink-500">
          Or drag the wall on the plan. It moves sideways and stays parallel; the walls beside it grow or shrink
          to meet it, so every corner keeps its angle. Doors, windows and wall points stay where they are, and
          fixtures standing against the wall go with it.
        </p>
      </Section>

      <div className="h-px bg-wall-200" />

      <Section title="Look">
        <Segmented
          label="Wall"
          value={style.transparent ? 'transparent' : 'solid'}
          options={[
            { value: 'solid', label: 'Solid' },
            { value: 'transparent', label: 'Open' },
          ]}
          onChange={(v) => updateWall(index, { transparent: v === 'transparent' })}
        />
        <p className="text-[11px] leading-relaxed text-ink-500">
          Open: there is no wall here — an open side of the shop, where customers walk in. It is dashed
          on the plan and left out in 3D; nothing is placed against it.
        </p>
        {!style.transparent && (
          <div className="flex flex-col gap-2" data-testid="wall-colour">
            <span className="text-[10px] uppercase tracking-widest2 text-ink-500">Colour</span>
            <Swatches
              label="This wall's colour"
              swatches={WALL_COLORS.map((c) => ({ id: c.color, name: c.name, color: c.color }))}
              value={WALL_COLORS.find((c) => c.color.toLowerCase() === wallColorOf(room, index).toLowerCase())?.color ?? null}
              onPick={(color) => updateWall(index, { color })}
              own={{
                color: wallColorOf(room, index).toLowerCase(),
                active: !WALL_COLORS.some((c) => c.color.toLowerCase() === wallColorOf(room, index).toLowerCase()),
                onPick: (color) => updateWall(index, { color }),
                onStart: beginGesture,
                onEnd: endGesture,
              }}
            />
            <p className="text-[11px] leading-relaxed text-ink-500">
              {isColor(style.color) ? (
                <>
                  {wallColorName(style.color)}: this wall has its own colour.{' '}
                  <button className="underline underline-offset-2 hover:text-ink-900" onClick={() => updateWall(index, { color: null })}>
                    Use the room&apos;s ({wallColorName(roomWallColor(room))})
                  </button>
                </>
              ) : (
                `${wallColorName(roomWallColor(room))}, as the room's walls, until you pick one here.`
              )}
            </p>
          </div>
        )}
      </Section>

      <div className="h-px bg-wall-200" />

      <Section title="Doors & windows">
        {openings.length === 0 ? (
          <p className="text-[11px] text-ink-500">None on this wall.</p>
        ) : (
          <ul className="flex flex-col gap-1" data-testid="wall-openings">
            {openings.map(({ o, span }) => (
              <li key={o.id}>
                <button
                  className="flex w-full items-baseline justify-between rounded-[2px] px-1 py-0.5 text-left text-[12px] text-ink-900 hover:bg-wall-100"
                  onClick={() => setSelection({ kind: 'opening', id: o.id })}
                >
                  <span>{openingType(o.kind).name}</span>
                  <span className="font-mono text-[11px] text-ink-500">
                    {o.width.toLocaleString('da-DK')} mm
                    {span && ` · ${Math.round(span.offset - span.width / 2).toLocaleString('da-DK')} from start`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {curve ? (
          <p className="text-[11px] leading-relaxed text-ink-500">
            A curved wall takes no doors, windows or wall points yet. Add a corner either side of where one goes and straighten the stretch between them.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-1">
              {OPENING_TYPES.filter((t) => t.kind !== 'niche').map((t) => (
                <Button key={t.kind} variant="subtle" className="justify-center" onClick={() => addOpeningOnWall(index, t.kind)}>
                  + {t.name}
                </Button>
              ))}
            </div>
            <p className="text-[11px] text-ink-500">Added in the middle of the wall, or the nearest free spot.</p>
          </>
        )}
      </Section>

      <div className="h-px bg-wall-200" />

      <Section title="Corners">
        <Button
          variant="subtle"
          className="justify-center"
          onClick={() => insertCorner(cornerId, wallMiddle(room, index) ?? { x: ((w.a.x + w.b.x) / 2) as Mm, y: ((w.a.y + w.b.y) / 2) as Mm })}
        >
          Add a corner in the middle
        </Button>
        <p className="text-[11px] text-ink-500">Or double-click the wall where the corner should go.</p>
      </Section>
    </div>
  );
}
