'use client';

import { useState } from 'react';
import { usePlannerStore } from '@/store/plannerStore';
import { findAsset } from '@/lib/assetCatalog';
import { RACK_MODULES, SIDED, partSide, rackSummary } from '@/lib/racks';
import { FRONT_HANG, FRONT_HANG_HOLE, accessoryFits, hangBars } from '@/lib/accessories';
import { newId } from '@/lib/id';
import type { Accessory } from '@/model/objects';
import { Dialog, FieldLabel, inputClass } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { RackPreview } from './RackPreview';

const m = (v: number) => (v / 1000).toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const short = (name: string | undefined) => name?.replace(/^Wall Unit\s*-?\s*/, '') ?? '';

/** One unit of the rack being built: what it is, which way round, and what hangs on it. */
interface Unit {
  /** Its own for as long as the builder is open, wherever it is moved. */
  key: string;
  id: string;
  mirrored: boolean;
  /** Its accessories, without the unit's index: that is its place in the run when the rack is saved. */
  accessories: Accessory[];
}

let seq = 0;
const unit = (id: string, mirrored = false, accessories: Accessory[] = []): Unit => ({ key: `u${++seq}`, id, mirrored, accessories });

const chip = 'rounded-[2px] border px-2 py-1 text-[11px] leading-none disabled:cursor-not-allowed disabled:opacity-30';
const off = `${chip} border-wall-200 bg-wall-100 text-ink-900 hover:bg-wall-200`;
const on = `${chip} border-ink-900 bg-ink-900 text-wall-50`;

/**
 * Put wall units together side by side, see them in 3D, then place the
 * rack on the plan as one fixture (or update a placed one). The drawing is
 * the editor: click a unit in it to move it, change it for another, turn a
 * mirror or a library section to the other side, hang a front hang on its
 * bar, or take it out.
 */
export function RackBuilder() {
  const editId = usePlannerStore((s) => s.rackBuilder?.editId ?? null);
  const editing = usePlannerStore((s) => (editId ? s.project.inventory.find((i) => i.id === editId) : undefined));
  const close = usePlannerStore((s) => s.closeRackBuilder);
  const pickRack = usePlannerStore((s) => s.pickRack);
  const updateRack = usePlannerStore((s) => s.updateRack);
  const rackCount = usePlannerStore((s) => s.project.inventory.filter((i) => i.modules?.length).length);

  const [name, setName] = useState(editing?.name ?? `Wall rack ${rackCount + 1}`);
  const [units, setUnits] = useState<Unit[]>(() =>
    (editing?.modules ?? []).map((id, i) =>
      unit(
        id,
        !!editing?.mirrored?.[i],
        (editing?.accessories ?? []).filter((a) => a.module === i).map(({ module: _, ...rest }) => rest),
      ),
    ),
  );
  const [selected, setSelected] = useState<number | null>(null);
  const modules = units.map((u) => u.id);
  const mirrored = units.map((u) => u.mirrored);
  const accessories = units.flatMap((u, i) => u.accessories.map((a) => ({ ...a, module: i })));
  const summary = rackSummary(modules);
  const at = selected !== null && selected < units.length ? selected : null;
  const picked = at !== null ? units[at]! : null;
  const pickedAsset = picked ? findAsset(picked.id) : undefined;

  /** A new unit goes after the one picked in the drawing, else at the end; then it is the one picked. */
  const add = (id: string) => {
    const where = at !== null ? at + 1 : units.length;
    setUnits((us) => [...us.slice(0, where), unit(id), ...us.slice(where)]);
    setSelected(where);
  };
  const removeAt = (i: number) => {
    setUnits((us) => us.filter((_, k) => k !== i));
    setSelected((s) => (s === null || s === i ? null : s > i ? s - 1 : s));
  };
  const swap = (i: number, j: number) => {
    if (j < 0 || j >= units.length) return;
    setUnits((us) => {
      const next = [...us];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
    // The pick follows the unit that was moved.
    setSelected((s) => (s === i ? j : s === j ? i : s));
  };
  const change = (i: number, patch: (u: Unit) => Unit) => setUnits((us) => us.map((u, k) => (k === i ? patch(u) : u)));
  /** Another unit in the same place: it keeps what still fits it (a front hang on a bar it also has). */
  const replace = (i: number, id: string) =>
    change(i, (u) => ({ ...u, id, mirrored: u.mirrored && !!SIDED[id], accessories: u.accessories.filter((a) => accessoryFits(a, id)) }));
  const toggleHang = (i: number, side: 'left' | 'right', level: number) =>
    change(i, (u) => {
      const there = u.accessories.find((a) => a.assetRef === FRONT_HANG && a.side === side && (a.level ?? 0) === level);
      return {
        ...u,
        accessories: there
          ? u.accessories.filter((a) => a !== there)
          : [...u.accessories, { id: newId('acc'), assetRef: FRONT_HANG, side, ...(level ? { level } : {}) }],
      };
    });

  const done = () => {
    const rack = { name: name.trim() || 'Wall rack', modules, mirrored, accessories };
    if (editing) updateRack(editing.id, rack);
    else pickRack(rack);
  };

  const side = picked ? partSide(picked.id, picked.mirrored) : null;
  const bars = picked ? hangBars(picked.id) : [];

  return (
    <Dialog title={editing ? 'Edit wall rack' : 'Wall rack builder'} onClose={close} width={1060}>
      <div className="grid gap-5 md:grid-cols-[260px_1fr]">
        {/* Units to add */}
        <div className="flex flex-col gap-2">
          <FieldLabel>Wall units</FieldLabel>
          <p className="text-[11px] leading-snug text-ink-500" data-testid="rack-add-hint">
            {picked ? `A unit you click here goes in after unit ${at! + 1}.` : 'A unit you click here goes in at the right-hand end.'}
          </p>
          <ul className="flex flex-col gap-1" data-testid="rack-modules">
            {RACK_MODULES.map((a) => (
              <li key={a.id}>
                <button
                  onClick={() => add(a.id)}
                  title={`Add ${a.name}`}
                  className="flex w-full flex-col rounded-[2px] border border-wall-200 bg-wall-50 px-2 py-1.5 text-left hover:border-ink-900"
                >
                  <span className="text-[12px] text-ink-900">+ {a.name}</span>
                  <span className="font-mono text-[10px] text-ink-500">
                    {a.itemNumber} · {m(a.size.width)} m{a.hangerCount ? ` · ${a.hangerCount} hangers` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <label className="flex flex-col gap-1">
            <FieldLabel>Name</FieldLabel>
            <input aria-label="Rack name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
          </label>

          <div className="relative h-[300px] overflow-hidden rounded-[2px] border border-wall-200" data-testid="rack-preview">
            {units.length > 0 ? (
              <RackPreview modules={modules} mirrored={mirrored} accessories={accessories} selected={at} onSelect={setSelected} />
            ) : (
              <div className="flex h-full items-center justify-center bg-wall-100 text-[12px] text-ink-500">
                Add wall units from the list — they line up left to right, as seen from the front.
              </div>
            )}

          </div>

          {/* What can be done to the unit picked in the drawing: under it, so it hides none of it. */}
          <div className="-mt-2 flex min-h-[66px] items-start rounded-[2px] border border-wall-200 bg-wall-50 px-2.5 py-2 text-[11px] text-ink-900">
            {picked && at !== null ? (
              <div
                className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5"
                role="toolbar"
                aria-label={`Unit ${at + 1}`}
                data-testid="rack-unit-tools"
              >
                <b className="font-medium">
                  Unit {at + 1} · {short(pickedAsset?.name) || picked.id}
                </b>
                <span className="flex items-center gap-1">
                  <button className={off} aria-label="Move the picked unit left" title="Move it one place to the left" disabled={at === 0} onClick={() => swap(at, at - 1)}>
                    ‹ Left
                  </button>
                  <button className={off} aria-label="Move the picked unit right" title="Move it one place to the right" disabled={at === units.length - 1} onClick={() => swap(at, at + 1)}>
                    Right ›
                  </button>
                </span>
                <label className="flex items-center gap-1.5">
                  <span className="text-ink-500">Change to</span>
                  <select
                    aria-label={`Change unit ${at + 1} to`}
                    value={picked.id}
                    onChange={(e) => replace(at, e.target.value)}
                    className="max-w-[190px] border border-wall-200 bg-white/70 px-1 py-[3px] text-[11px] text-ink-900"
                  >
                    {RACK_MODULES.map((a) => (
                      <option key={a.id} value={a.id}>
                        {short(a.name)}
                      </option>
                    ))}
                  </select>
                </label>
                {side && (
                  <span className="flex items-center gap-1" data-testid="rack-unit-side">
                    <span className="text-ink-500">{SIDED[picked.id]!.part} on the</span>
                    {(['left', 'right'] as const).map((s) => (
                      <button
                        key={s}
                        className={side === s ? on : off}
                        aria-pressed={side === s}
                        aria-label={`${SIDED[picked.id]!.part} on the ${s}`}
                        onClick={() => change(at, (u) => ({ ...u, mirrored: s !== SIDED[u.id]!.side }))}
                      >
                        {s === 'left' ? 'Left' : 'Right'}
                      </button>
                    ))}
                  </span>
                )}
                {bars.map((bar, level) => (
                  <span key={level} className="flex items-center gap-1" data-testid="rack-unit-hangs">
                    <span className="text-ink-500" title={`In hole ${FRONT_HANG_HOLE} of the bar, counted from that end`}>
                      Front hang{bars.length > 1 ? `, ${bar.name.toLowerCase()}` : ''}
                    </span>
                    {(['left', 'right'] as const).map((s) => {
                      const there = picked.accessories.some((a) => a.assetRef === FRONT_HANG && a.side === s && (a.level ?? 0) === level);
                      return (
                        <button
                          key={s}
                          className={there ? on : off}
                          aria-pressed={there}
                          aria-label={`Front hang ${bars.length > 1 ? `${bar.name.toLowerCase()}, ` : ''}${s}`}
                          onClick={() => toggleHang(at, s, level)}
                        >
                          {s === 'left' ? 'Left' : 'Right'}
                        </button>
                      );
                    })}
                  </span>
                ))}
                <button className={`${off} ml-auto hover:text-red-700`} aria-label="Remove the picked unit" onClick={() => removeAt(at)}>
                  Remove
                </button>
              </div>
            ) : (
              <p className="self-center text-ink-500" data-testid="rack-pick-hint">
                {units.length > 0
                  ? 'Click a unit in the drawing to move it, change it for another, turn it or take it out.'
                  : 'The units you add stand here, as seen from the front.'}
              </p>
            )}
          </div>

          {/* The run, left to right */}
          <div className="flex flex-col gap-2">
            <FieldLabel>Left to right</FieldLabel>
            {units.length === 0 ? (
              <p className="text-[12px] text-ink-500">No units yet.</p>
            ) : (
              <ol className="flex flex-wrap gap-1.5" data-testid="rack-run">
                {units.map((u, i) => {
                  const a = findAsset(u.id);
                  const where = partSide(u.id, u.mirrored);
                  const hangs = u.accessories.filter((x) => x.assetRef === FRONT_HANG).length;
                  return (
                    <li
                      key={u.key}
                      aria-current={at === i ? 'true' : undefined}
                      className={`flex items-center gap-1 rounded-[2px] border px-2 py-1 text-[11px] text-ink-900 ${at === i ? 'border-ink-900 bg-wall-100' : 'border-wall-300 bg-white/60'}`}
                    >
                      <button className="flex items-center gap-1 text-left" aria-label={`Pick unit ${i + 1}`} onClick={() => setSelected(at === i ? null : i)}>
                        <span className="font-mono text-ink-500">{i + 1}</span>
                        <span className="max-w-[180px] truncate" title={a?.name}>
                          {short(a?.name) || u.id}
                        </span>
                        <span className="font-mono text-ink-500">{a ? m(a.size.width) : ''}</span>
                        {where && <span className="text-ink-500">· {SIDED[u.id]!.part.toLowerCase()} {where}</span>}
                        {hangs > 0 && <span className="text-ink-500">· {hangs} front hang{hangs === 1 ? '' : 's'}</span>}
                      </button>
                      <button aria-label={`Move unit ${i + 1} left`} className="px-1 text-ink-500 hover:text-ink-900 disabled:opacity-30" disabled={i === 0} onClick={() => swap(i, i - 1)}>
                        ‹
                      </button>
                      <button aria-label={`Move unit ${i + 1} right`} className="px-1 text-ink-500 hover:text-ink-900 disabled:opacity-30" disabled={i === units.length - 1} onClick={() => swap(i, i + 1)}>
                        ›
                      </button>
                      <button aria-label={`Remove unit ${i + 1}`} className="px-1 text-ink-500 hover:text-red-700" onClick={() => removeAt(i)}>
                        ×
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>

          <dl className="grid grid-cols-4 gap-3 border-t border-wall-200 pt-3 text-[12px]" data-testid="rack-summary">
            <Stat label="Width" value={`${m(summary.size.width)} m`} />
            <Stat label="Depth × height" value={`${Math.round(summary.size.depth)} × ${Math.round(summary.size.height)} mm`} />
            <Stat label="Hangers" value={String(summary.hangers)} />
            <Stat label="Weight" value={`${summary.weightKg.toLocaleString('da-DK', { maximumFractionDigits: 1 })} kg`} />
          </dl>

          <div className="flex items-center justify-end gap-2">
            <span className="mr-auto text-[11px] text-ink-500">
              {editing
                ? 'The rack keeps its place on the wall.'
                : 'Then click next to a wall on the plan: the rack snaps to it as one piece.'}
            </span>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button variant="primary" onClick={done} disabled={units.length === 0}>
              {editing ? 'Save rack' : 'Place on plan'}
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[10px] uppercase tracking-widest2 text-ink-500">{label}</dt>
      <dd className="font-mono text-ink-900">{value}</dd>
    </div>
  );
}
