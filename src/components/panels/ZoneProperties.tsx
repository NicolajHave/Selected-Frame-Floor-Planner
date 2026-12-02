'use client';

import { clsx } from 'clsx';
import { usePlannerStore } from '@/store/plannerStore';
import type { ZoneSide } from '@/model/objects';
import { degToRad, formatArea, mm, radToDeg } from '@/model/units';
import {
  MAX_STEPS,
  MIN_ZONE,
  STEP_RISE,
  ZONE_SIDES,
  levelInWords,
  zoneArea,
  zoneKind,
  zoneLevel,
  zoneName,
  zoneRise,
  zoneStairs,
  zoneSteps,
} from '@/lib/zones';
import { Section } from '../ui/Section';
import { NumberField } from '../ui/NumberField';
import { TextField } from '../ui/TextField';
import { Segmented } from '../ui/Segmented';
import { Button } from '../ui/Button';
import { FloorPicker } from './FinishPickers';

const SIDE_NAME: Record<ZoneSide, string> = { top: 'top', right: 'right', bottom: 'bottom', left: 'left' };

/**
 * A floor zone: how many steps up or down it lies (and which of its sides
 * the steps are on), the floor it is laid in, and whether it is a walkway.
 */
export function ZoneProperties({ id }: { id: string }) {
  const zone = usePlannerStore((s) => s.project.zones?.find((z) => z.id === id));
  const room = usePlannerStore((s) => s.project.room);
  const updateZone = usePlannerStore((s) => s.updateZone);
  const duplicate = usePlannerStore((s) => s.duplicateSelected);
  const remove = usePlannerStore((s) => s.deleteSelected);
  const beginGesture = usePlannerStore((s) => s.beginGesture);
  const endGesture = usePlannerStore((s) => s.endGesture);
  if (!zone) return null;

  const steps = zoneSteps(zone);
  const count = Math.abs(steps);
  const dir = steps > 0 ? 'up' : steps < 0 ? 'down' : 'level';
  const stairs = zoneStairs(zone, room);
  const level = zoneLevel(zone);
  const toggleSide = (side: ZoneSide) => {
    const next = stairs.includes(side) ? stairs.filter((s) => s !== side) : [...stairs, side];
    updateZone(id, { stairs: ZONE_SIDES.filter((s) => next.includes(s)) });
  };

  return (
    <div className="flex h-full flex-col" data-testid="zone-properties">
      <Section title="Floor zone">
        <div className="flex flex-col gap-1">
          <p className="font-display text-[18px] italic leading-tight text-ink-900" data-testid="zone-title">
            {zoneName(zone)}
          </p>
          <p className="text-[11px] text-ink-500" data-testid="zone-area">
            {formatArea(zoneArea(zone, room))} of the shop&apos;s floor
          </p>
        </div>
        <TextField label="Name" value={zone.name ?? ''} onCommit={(name) => updateZone(id, { name: name.trim() || undefined })} />
        {!zone.name && <p className="-mt-2 text-[11px] text-ink-500">Without a name of its own it is called “{zoneKind(zone)}”.</p>}
      </Section>
      <div className="h-px bg-wall-200" />

      <Section title="Level">
        <Segmented
          label="It lies"
          value={dir}
          options={[
            { value: 'level', label: 'With the floor' },
            { value: 'up', label: 'Raised' },
            { value: 'down', label: 'Lowered' },
          ]}
          onChange={(d) => updateZone(id, { steps: d === 'level' ? undefined : (count || 2) * (d === 'up' ? 1 : -1) })}
        />
        {steps !== 0 && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <NumberField
                label="Steps"
                value={count}
                min={1}
                max={MAX_STEPS}
                step={1}
                stepper={{ by: 1, onStart: beginGesture, onEnd: endGesture }}
                onCommit={(v) => updateZone(id, { steps: Math.max(1, Math.min(MAX_STEPS, Math.round(v))) * (steps > 0 ? 1 : -1) })}
              />
              <NumberField
                label="Step height"
                unit="mm"
                value={zoneRise(zone)}
                min={50}
                max={400}
                step={5}
                onCommit={(v) => updateZone(id, { rise: v === STEP_RISE ? undefined : mm(v) })}
              />
            </div>
            <p className="text-[11px] leading-relaxed text-ink-500" data-testid="zone-level">
              {levelInWords(zone)}: {Math.abs(level)} mm {level > 0 ? 'above' : 'below'} the shop&apos;s floor. Fixtures on it stand at that level in the 3D
              view.
            </p>
            {count > 1 && (
              <div className="flex flex-col gap-2">
                <span className="text-[10px] uppercase tracking-widest2 text-ink-500">Steps on</span>
                <div className="grid w-[132px] grid-cols-3 grid-rows-3 gap-1" role="group" aria-label="Steps on" data-testid="zone-stairs">
                  {ZONE_SIDES.map((side) => (
                    <button
                      key={side}
                      aria-pressed={stairs.includes(side)}
                      aria-label={`Steps on the ${SIDE_NAME[side]} side`}
                      title={`Steps on the ${SIDE_NAME[side]} side`}
                      onClick={() => toggleSide(side)}
                      className={clsx(
                        'rounded-[2px] border text-[10px]',
                        side === 'top' && 'col-start-2 row-start-1 h-6',
                        side === 'bottom' && 'col-start-2 row-start-3 h-6',
                        side === 'left' && 'col-start-1 row-start-2 h-10',
                        side === 'right' && 'col-start-3 row-start-2 h-10',
                        stairs.includes(side) ? 'border-ink-900 bg-ink-900 text-wall-50' : 'border-wall-200 bg-wall-50 text-ink-500 hover:bg-wall-100',
                      )}
                    >
                      {stairs.includes(side) ? 'Steps' : '—'}
                    </button>
                  ))}
                  <div className="col-start-2 row-start-2 flex h-10 items-center justify-center rounded-[2px] border border-wall-300 bg-wall-100 text-[9px] uppercase tracking-widest2 text-ink-500">
                    Zone
                  </div>
                </div>
                <p className="text-[11px] leading-relaxed text-ink-500">
                  The steps are inside the zone, along the sides they are on; the other sides are a straight edge.
                  {zone.stairs ? (
                    <>
                      {' '}
                      <button className="underline" onClick={() => updateZone(id, { stairs: undefined })}>
                        Put them where there is no wall
                      </button>
                    </>
                  ) : (
                    ' Now: every side that is not at a wall.'
                  )}
                  {Math.abs(Math.sin(zone.rotation)) > 1e-3 && ' The sides are as the zone lies before it is turned.'}
                </p>
              </div>
            )}
          </>
        )}
      </Section>
      <div className="h-px bg-wall-200" />

      <Section title="Floor">
        <Segmented
          label="Laid in"
          value={zone.floor ? 'own' : 'shop'}
          options={[
            { value: 'shop', label: 'The shop’s floor' },
            { value: 'own', label: 'A floor of its own' },
          ]}
          onChange={(v) => updateZone(id, { floor: v === 'own' ? { ...(room?.finish?.floor ?? { kind: 'wood' }) } : undefined })}
        />
        {zone.floor && (
          <FloorPicker floor={zone.floor} onFloor={(floor) => updateZone(id, { floor: floor ?? { kind: 'plain' } })} onStart={beginGesture} onEnd={endGesture} />
        )}
      </Section>
      <div className="h-px bg-wall-200" />

      <Section title="Walkway">
        <label className="flex items-start gap-2 text-[12px] text-ink-900">
          <input type="checkbox" className="mt-[3px]" checked={!!zone.walkway} onChange={(e) => updateZone(id, { walkway: e.target.checked || undefined })} />
          <span>
            This is a walkway
            <span className="block text-[11px] leading-relaxed text-ink-500">
              Marked on the plan and in the PDF. The layout check says when a fixture stands in it.
            </span>
          </span>
        </label>
      </Section>
      <div className="h-px bg-wall-200" />

      <Section title="Size & position">
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Width" unit="mm" value={zone.size.width} step={10} min={MIN_ZONE} onCommit={(v) => updateZone(id, { size: { ...zone.size, width: mm(v) } })} />
          <NumberField label="Depth" unit="mm" value={zone.size.depth} step={10} min={MIN_ZONE} onCommit={(v) => updateZone(id, { size: { ...zone.size, depth: mm(v) } })} />
          <NumberField label="X" unit="mm" value={zone.position.x} step={10} onCommit={(v) => updateZone(id, { position: { ...zone.position, x: mm(v) } })} />
          <NumberField label="Y" unit="mm" value={zone.position.y} step={10} onCommit={(v) => updateZone(id, { position: { ...zone.position, y: mm(v) } })} />
        </div>
        <NumberField
          label="Rotation"
          unit="°"
          value={radToDeg(zone.rotation)}
          step={5}
          onCommit={(v) => updateZone(id, { rotation: degToRad(v) })}
          stepper={{ by: 1, onStart: beginGesture, onEnd: endGesture }}
        />
        <p className="text-[11px] leading-relaxed text-ink-500">
          On the plan: drag the zone to move it, its handles to resize it. Its corners land on the room&apos;s; where it reaches past a wall, only what is
          in the shop counts.
        </p>
      </Section>
      <div className="h-px bg-wall-200" />

      <Section title="Actions">
        <div className="flex gap-2">
          <Button variant="subtle" onClick={duplicate} className="flex-1 justify-center">
            Duplicate
          </Button>
          <Button variant="subtle" onClick={remove} className="flex-1 justify-center">
            Delete
          </Button>
        </div>
      </Section>
    </div>
  );
}
