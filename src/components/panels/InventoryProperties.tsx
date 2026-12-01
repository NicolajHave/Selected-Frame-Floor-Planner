'use client';

import { usePlannerStore } from '@/store/plannerStore';
import { degToRad, mm, radToDeg } from '@/model/units';
import { Section } from '../ui/Section';
import { NumberField } from '../ui/NumberField';
import { TextField } from '../ui/TextField';
import { Segmented } from '../ui/Segmented';
import { Button } from '../ui/Button';
import { LockIcon } from '../ui/LockIcon';
import { findAsset } from '@/lib/assetCatalog';
import { usePrefs } from '@/lib/prefs';
import { wallHeightNear } from '@/geometry/wallStyle';
import { SIDED, partSide, rackAssets, rackSummary } from '@/lib/racks';
import { ObjectIssues } from './LayoutCheckSection';
import { AccessoriesSection } from './AccessoriesSection';

export function InventoryProperties({ id }: { id: string }) {
  const item = usePlannerStore((s) => s.project.inventory.find((i) => i.id === id));
  const updateInventory = usePlannerStore((s) => s.updateInventory);
  const duplicate = usePlannerStore((s) => s.duplicateSelected);
  const beginGesture = usePlannerStore((s) => s.beginGesture);
  const endGesture = usePlannerStore((s) => s.endGesture);
  const remove = usePlannerStore((s) => s.deleteSelected);
  const room = usePlannerStore((s) => s.project.room);

  const openRackBuilder = usePlannerStore((s) => s.openRackBuilder);
  const setItemsLocked = usePlannerStore((s) => s.setItemsLocked);
  const setUnitMirrored = usePlannerStore((s) => s.setUnitMirrored);
  const turnToWall = usePrefs((s) => s.turnToWall);
  const setTurnToWall = usePrefs((s) => s.setTurnToWall);
  if (!item) return null;
  const locked = !!item.locked;
  const asset = findAsset(item.assetRef);
  const rack = item.modules?.length ? item.modules : null;
  const side = partSide(item.assetRef, !!item.mirrored?.[0]);
  const round = item.shape === 'round' && !asset && !rack;
  const resized =
    !!asset && (item.size.width !== asset.size.width || item.size.depth !== asset.size.depth || item.size.height !== asset.size.height);
  // Floor racks turn to lie along a wall they are moved against, unless that is switched off.
  const turns = !rack && asset?.category === 'Racks';

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-4">
        <Button
          variant="subtle"
          active={locked}
          aria-pressed={locked}
          className="w-full justify-center"
          onClick={() => setItemsLocked([id], !locked)}
          title="L"
        >
          <LockIcon locked={locked} />
          {locked ? 'Fixture locked — unlock' : 'Lock fixture'}
        </Button>
        {locked && (
          <p className="mt-2 text-[11px] leading-snug text-ink-500">
            It can't be moved, turned, resized or deleted until it is unlocked.
          </p>
        )}
      </div>
      <Section title="Inventory">
        <TextField
          label="Name"
          value={item.name}
          onCommit={(v) => updateInventory(id, { name: v })}
        />
        <TextField
          label="Category"
          value={item.category ?? ''}
          onCommit={(v) => updateInventory(id, { category: v || undefined })}
        />
        {item.assetRef && (
          <p className="font-mono text-[10px] uppercase tracking-widest2 text-ink-500">
            3D · {item.assetRef}
          </p>
        )}
        <p className="text-[11px] text-ink-500 font-mono">{item.id}</p>
        <ObjectIssues id={id} />
        {asset?.minWallHeight !== undefined && (
          <MountingNote
            mountHeight={asset.mountHeight}
            minWallHeight={asset.minWallHeight}
            wallHeight={room ? wallHeightNear(room, item.position) : undefined}
          />
        )}
      </Section>

      <div className="h-px bg-wall-200" />

      <fieldset disabled={locked} className={locked ? 'min-w-0 opacity-60' : 'min-w-0'}>
      <AccessoriesSection item={item} />
      {rack && (
        <>
          <Section title="Wall rack">
            <ol className="flex flex-col gap-0.5 text-[12px] text-ink-900" data-testid="rack-units">
              {rackAssets(rack).map((a, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span className="truncate">
                    <span className="mr-1 font-mono text-ink-500">{i + 1}</span>
                    {a.name}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-ink-500">{a.itemNumber}</span>
                </li>
              ))}
            </ol>
            <p className="text-[11px] text-ink-500">
              {rackSummary(rack).hangers} hangers · {rackSummary(rack).weightKg.toLocaleString('da-DK', { maximumFractionDigits: 1 })} kg
            </p>
            <Button variant="subtle" className="justify-center" onClick={() => openRackBuilder(item.id)}>
              Edit rack…
            </Button>
          </Section>
          <div className="h-px bg-wall-200" />
        </>
      )}

      {/* A unit on its own that is not the same from both sides: which way round it is built. */}
      {!rack && side && asset && (
        <>
          <Section title="Which way round">
            <div className="flex items-center gap-2" data-testid="unit-side">
              <span className="flex-1 text-[12px] text-ink-700">{SIDED[asset.id]!.part} on the</span>
              {(['left', 'right'] as const).map((s) => (
                <Button
                  key={s}
                  variant="subtle"
                  active={side === s}
                  aria-pressed={side === s}
                  aria-label={`${SIDED[asset.id]!.part} on the ${s}`}
                  disabled={locked}
                  onClick={() => setUnitMirrored(id, 0, s !== SIDED[asset.id]!.side)}
                >
                  {s === 'left' ? 'Left' : 'Right'}
                </Button>
              ))}
            </div>
            <p className="text-[11px] text-ink-500">Seen from the front. In a wall rack, pick the unit in the rack&rsquo;s drawing to turn it.</p>
          </Section>
          <div className="h-px bg-wall-200" />
        </>
      )}

      {/* A library fixture has the size it is made in: shown, not changed. */}
      {!rack && asset && (
        <Section title="Dimensions">
          <dl className="grid grid-cols-3 gap-3 text-[12px]" data-testid="fixed-size">
            {(
              [
                ['Width', item.size.width],
                ['Depth', item.size.depth],
                ['Height', item.size.height],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5">
                <dt className="text-[10px] uppercase tracking-widest2 text-ink-500">{label}</dt>
                <dd className="font-mono text-ink-900">{Math.round(value).toLocaleString('da-DK')} mm</dd>
              </div>
            ))}
          </dl>
          {resized ? (
            <div className="flex items-start gap-2 text-[11px] leading-snug text-ink-700" data-testid="resized-note">
              <span className="flex-1">
                This one was given another size earlier. It is made {Math.round(asset.size.width).toLocaleString('da-DK')} ×{' '}
                {Math.round(asset.size.depth).toLocaleString('da-DK')} × {Math.round(asset.size.height).toLocaleString('da-DK')} mm.
              </span>
              <button className="shrink-0 font-medium text-ink-900 underline" onClick={() => updateInventory(id, { size: { ...asset.size } })}>
                Back to that
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-ink-500">The size it is made in. Only a box can be resized.</p>
          )}
        </Section>
      )}

      {!rack && !asset && (
        <Section title="Dimensions">
          {/* A box that is not from the catalog can be round; a catalog fixture has its own shape. */}
          {!asset && (
            <Segmented
              label="Shape"
              value={round ? 'round' : 'rect'}
              options={[
                { value: 'rect', label: 'Rectangular' },
                { value: 'round', label: 'Round' },
              ]}
              onChange={(shape) =>
                updateInventory(id, {
                  shape: shape === 'round' ? 'round' : undefined,
                  // Round: its width is its diameter.
                  ...(shape === 'round' ? { size: { ...item.size, depth: item.size.width } } : {}),
                })
              }
            />
          )}
          {round ? (
            <NumberField
              label="Diameter"
              unit="mm"
              value={item.size.width}
              step={10}
              min={20}
              onCommit={(v) => updateInventory(id, { size: { ...item.size, width: mm(v), depth: mm(v) } })}
            />
          ) : (
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label="Width"
              unit="mm"
              value={item.size.width}
              step={10}
              min={20}
              onCommit={(v) => updateInventory(id, { size: { ...item.size, width: mm(v) } })}
            />
            <NumberField
              label="Depth"
              unit="mm"
              value={item.size.depth}
              step={10}
              min={20}
              onCommit={(v) => updateInventory(id, { size: { ...item.size, depth: mm(v) } })}
            />
          </div>
          )}
          <NumberField
            label="Height"
            unit="mm"
            value={item.size.height}
            step={10}
            min={20}
            onCommit={(v) => updateInventory(id, { size: { ...item.size, height: mm(v) } })}
          />
        </Section>
      )}

      <div className="h-px bg-wall-200" />

      <Section title="Position & rotation">
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            label="X"
            unit="mm"
            value={item.position.x}
            step={10}
            onCommit={(v) => updateInventory(id, { position: { ...item.position, x: mm(v) } })}
          />
          <NumberField
            label="Y"
            unit="mm"
            value={item.position.y}
            step={10}
            onCommit={(v) => updateInventory(id, { position: { ...item.position, y: mm(v) } })}
          />
        </div>
        <NumberField
          label="Rotation"
          unit="°"
          value={radToDeg(item.rotation)}
          step={5}
          onCommit={(v) => updateInventory(id, { rotation: degToRad(v) })}
          // One degree a step; a whole hold is one undo step.
          stepper={{ by: 1, onStart: beginGesture, onEnd: endGesture }}
        />
        {turns && (
          <label className="flex items-start gap-2 text-[12px] text-ink-900" data-testid="turn-to-wall">
            <input type="checkbox" className="mt-[3px]" checked={turnToWall} onChange={(e) => setTurnToWall(e.target.checked)} />
            <span>
              Turn along a wall it is moved against
              <span className="block text-[11px] leading-snug text-ink-500">
                0° along a wall across the plan, 90° along one down it. For every floor rack, in this browser. Hold Alt to
                move one freely.
              </span>
            </span>
          </label>
        )}
      </Section>

      <div className="h-px bg-wall-200" />

      </fieldset>

      <Section title="Actions">
        <div className="flex gap-2">
          <Button variant="subtle" onClick={duplicate} className="flex-1 justify-center">
            Duplicate
          </Button>
          <Button variant="subtle" onClick={remove} disabled={locked} className="flex-1 justify-center">
            Delete
          </Button>
        </div>
      </Section>
    </div>
  );
}

function MountingNote({
  mountHeight,
  minWallHeight,
  wallHeight,
}: {
  mountHeight?: number;
  minWallHeight: number;
  wallHeight?: number;
}) {
  const tooLow = wallHeight !== undefined && wallHeight < minWallHeight;
  const m = (n: number) => `${(n / 1000).toFixed(1)} m`;
  return (
    <p
      className={
        tooLow
          ? 'rounded-[2px] border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-950'
          : 'rounded-[2px] border border-wall-200 bg-wall-100 px-3 py-2 text-[11px] leading-relaxed text-ink-700'
      }
    >
      {mountHeight !== undefined && <>Hangs with its bottom edge at {m(mountHeight)}. </>}
      Walls must be at least {m(minWallHeight)} high.
      {tooLow && <> This wall is only {m(wallHeight)}.</>}
    </p>
  );
}
