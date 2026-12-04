'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { ASSET_CATALOG, ASSET_CATEGORIES, type AssetEntry } from '@/lib/assetCatalog';
import { isAccessory } from '@/lib/accessories';
import { usePlannerStore } from '@/store/plannerStore';
import { formatLength } from '@/model/units';
import { OPENING_TYPES, type OpeningType } from '@/lib/openingTypes';
import { ELECTRICAL_TYPES } from '@/lib/electricalTypes';
import type { OpeningKind } from '@/model/objects';

export function AssetLibrary() {
  const pendingAssetRef = usePlannerStore((s) => s.pendingAssetRef);
  const tool = usePlannerStore((s) => s.tool);
  const pickAsset = usePlannerStore((s) => s.pickAsset);
  const setTool = usePlannerStore((s) => s.setTool);
  const pendingOpening = usePlannerStore((s) => s.pendingOpening);
  const pickOpening = usePlannerStore((s) => s.pickOpening);
  const openRackBuilder = usePlannerStore((s) => s.openRackBuilder);
  const layoutLocked = usePlannerStore((s) => !!s.project.layoutLocked);
  const pendingRack = usePlannerStore((s) => s.pendingRack);
  const pendingElectrical = usePlannerStore((s) => s.pendingElectrical);
  const pickElectrical = usePlannerStore((s) => s.pickElectrical);

  const { open, toggle } = useOpenGroups();

  const armed =
    (tool === 'add-inventory' && (pendingAssetRef !== null || pendingRack !== null)) ||
    (tool === 'add-opening' && pendingOpening !== null) ||
    tool === 'add-electrical' ||
    tool === 'add-note';

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-wall-200 px-5 py-4">
        <h3 className="text-[10px] font-medium uppercase tracking-widest2 text-ink-500">
          Library
        </h3>
        <p className="mt-1 text-[11px] leading-snug text-ink-500">
          Click an item, then click the floor to place it. Wall units and logos snap to the
          nearest wall — hold Alt to place freely.
        </p>
        {armed && (
          <button
            onClick={() => setTool('select')}
            className="mt-2 text-[11px] text-ink-700 underline-offset-2 hover:underline"
          >
            Cancel placement
          </button>
        )}
      </div>

      <div className="flex flex-col gap-1 overflow-y-auto p-3 pb-6">
        <Group id="wall-racks" title="Wall racks" open={open} toggle={toggle}>
          <button
            onClick={() => openRackBuilder()}
            data-tour="rack-builder"
            className="flex w-full flex-col gap-0.5 rounded-[2px] border border-wall-200 bg-wall-50 p-2 text-left hover:border-ink-500 hover:bg-wall-100"
          >
            <span className="text-[12px] font-medium text-ink-900">Build a wall rack…</span>
            <span className="text-[11px] leading-snug text-ink-500">
              Put wall units together side by side, then place them on the plan as one piece.
            </span>
          </button>
        </Group>

        <Group id="openings" title="Doors & windows" count={OPENING_TYPES.length} open={open} toggle={toggle}>
          {layoutLocked && (
            <p className="px-1 pb-2 text-[11px] leading-snug text-ink-500">
              The floor plan is locked. Unlock it in the top bar to add or move doors and windows.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            {OPENING_TYPES.map((t) => (
              <OpeningCard
                key={t.kind}
                type={t}
                active={tool === 'add-opening' && pendingOpening === t.kind}
                disabled={layoutLocked}
                onPick={() => pickOpening(t.kind)}
              />
            ))}
          </div>
        </Group>

        <Group id="electrical" title="Electrical" count={ELECTRICAL_TYPES.length} open={open} toggle={toggle}>
          <div className="grid grid-cols-2 gap-2">
            {ELECTRICAL_TYPES.map((t) => (
              <button
                key={t.kind}
                onClick={() => pickElectrical(t.kind)}
                title={`Place ${t.name}`}
                className={clsx(
                  'flex items-center gap-2 rounded-[2px] border bg-wall-50 px-2 py-1.5 text-left transition-colors',
                  tool === 'add-electrical' && pendingElectrical === t.kind
                    ? 'border-ink-900 bg-wall-100'
                    : 'border-wall-200 hover:border-ink-500 hover:bg-wall-100',
                )}
              >
                <span
                  className={clsx(
                    'flex h-6 w-6 shrink-0 items-center justify-center border border-amber-700 bg-amber-50 text-[8px] font-semibold text-amber-800',
                    t.mount === 'floor' ? 'rounded-[1px]' : 'rounded-full',
                  )}
                >
                  {t.code}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-[11px] font-medium text-ink-900">{t.name}</span>
                  <span className="font-mono text-[9px] text-ink-500">
                    {t.mount === 'floor' ? 'floor' : `${t.height} mm`}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Group>

        {ASSET_CATEGORIES.map((category) => {
          // Accessories are added from the fixture they belong to, not placed alone.
          const entries = ASSET_CATALOG.filter((a) => a.category === category && !isAccessory(a.id));
          if (entries.length === 0) return null;
          return (
            <Group key={category} id={`cat:${category}`} title={category} count={entries.length} open={open} toggle={toggle}>
              <div className="flex flex-col gap-2">
                {entries.map((asset) => (
                  <AssetCard
                    key={asset.id}
                    asset={asset}
                    active={pendingAssetRef === asset.id}
                    onPick={() => pickAsset(asset.id)}
                  />
                ))}
              </div>
            </Group>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Which library groups are unfolded: none at first, then remembered in this
 * browser. `all` flips the meaning of `ids` (all open except those).
 */
const OPEN_KEY = 'sf-planner:library-open';

interface OpenGroups {
  all: boolean;
  ids: Set<string>;
}

/** In the guided tour's demo the catalogue is open where its pictures are; what is folded there is not remembered. */
const DEMO_OPEN = ['wall-racks', 'cat:Wall Units', 'cat:Racks', 'cat:Tables'];

function useOpenGroups() {
  const demo = usePlannerStore((s) => s.demo);
  const [state, setState] = useState<OpenGroups>({ all: false, ids: new Set() });
  useEffect(() => {
    if (demo) {
      setState({ all: false, ids: new Set(DEMO_OPEN) });
      return;
    }
    try {
      const raw = localStorage.getItem(OPEN_KEY);
      if (raw) {
        const v = JSON.parse(raw) as { all?: boolean; ids?: string[] };
        setState({ all: !!v.all, ids: new Set(v.ids ?? []) });
      }
    } catch {
      /* nothing remembered */
    }
  }, [demo]);
  const isOpen = (id: string) => (state.all ? !state.ids.has(id) : state.ids.has(id));
  const toggle = (id: string) =>
    setState((prev) => {
      const ids = new Set(prev.ids);
      if (ids.has(id)) ids.delete(id);
      else ids.add(id);
      try {
        if (!demo) localStorage.setItem(OPEN_KEY, JSON.stringify({ all: prev.all, ids: [...ids] }));
      } catch {
        /* private mode: just not remembered */
      }
      return { all: prev.all, ids };
    });
  return { open: isOpen, toggle };
}

/** A library group: its heading folds it open and shut. */
function Group({
  id,
  title,
  count,
  open,
  toggle,
  children,
}: {
  id: string;
  title: string;
  count?: number;
  open: (id: string) => boolean;
  toggle: (id: string) => void;
  children: ReactNode;
}) {
  const isOpen = open(id);
  return (
    <section>
      <button
        onClick={() => toggle(id)}
        aria-expanded={isOpen}
        className="flex w-full items-center gap-2 rounded-[2px] px-1 py-2 text-left hover:bg-wall-100"
      >
        <span aria-hidden className={clsx('inline-block w-2 text-[9px] text-ink-500 transition-transform', isOpen && 'rotate-90')}>▶</span>
        <span className="flex-1 text-[10px] font-medium uppercase tracking-widest2 text-ink-700">{title}</span>
        {count !== undefined && <span className="font-mono text-[10px] text-ink-500">{count}</span>}
      </button>
      {isOpen && <div className="pb-3 pt-1">{children}</div>}
    </section>
  );
}

interface CardProps {
  asset: AssetEntry;
  active: boolean;
  onPick: () => void;
}

function AssetCard({ asset, active, onPick }: CardProps) {
  return (
    <button
      onClick={onPick}
      title={`Place ${asset.name}`}
      className={clsx(
        'group flex flex-col gap-2 rounded-[2px] border bg-wall-50 p-2 text-left transition-colors',
        active
          ? 'border-ink-900 bg-wall-100'
          : 'border-wall-200 hover:border-ink-500 hover:bg-wall-100',
      )}
    >
      <AssetThumbnail asset={asset} active={active} />
      <div className="flex flex-col">
        <span className="truncate text-[12px] font-medium text-ink-900">{asset.name}</span>
        {/* What has no item number yet says so, rather than show the planner's own name for it. */}
        <span className="text-[10px] uppercase tracking-widest2 text-ink-500">{asset.itemNumber ? asset.id : 'No item number yet'}</span>
        <span className="mt-1 font-mono text-[10px] text-ink-500">
          {formatLength(asset.size.width)} × {formatLength(asset.size.depth)} ×{' '}
          {formatLength(asset.size.height)}
        </span>
      </div>
    </button>
  );
}

/** The model as rendered in Blender; the schematic footprint if the picture is missing. */
function AssetThumbnail({ asset, active }: { asset: AssetEntry; active: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <FootprintThumbnail asset={asset} active={active} />;
  return (
    <div className="flex h-24 w-full items-center justify-center rounded-[2px] bg-wall-100">
      <img
        src={asset.thumbUrl}
        alt=""
        width={180}
        height={96}
        loading="lazy"
        draggable={false}
        onError={() => setFailed(true)}
        className="h-full w-full object-contain"
      />
    </div>
  );
}

/** Top-down footprint preview. Width × depth, scaled to fit the card. */
function FootprintThumbnail({ asset, active }: { asset: AssetEntry; active: boolean }) {
  const PAD = 8;
  const BOX = 96;
  const w = asset.size.width as number;
  const d = asset.size.depth as number;
  const scale = (BOX - PAD * 2) / Math.max(w, d);
  const rectW = w * scale;
  const rectD = d * scale;
  const cx = BOX / 2;
  const cy = BOX / 2;

  return (
    <div className="relative flex h-24 w-full items-center justify-center rounded-[2px] bg-wall-100">
      <svg width={BOX} height={BOX} viewBox={`0 0 ${BOX} ${BOX}`} className="block">
        <rect
          x={cx - rectW / 2}
          y={cy - rectD / 2}
          width={rectW}
          height={rectD}
          fill="var(--inv-fill, #E8E5DE)"
          stroke={active ? 'var(--selection, #16181A)' : 'var(--inv-stroke, #737E62)'}
          strokeWidth={1}
        />
        <line
          x1={cx - rectW / 2}
          y1={cy - rectD / 2}
          x2={cx + rectW / 2}
          y2={cy + rectD / 2}
          stroke="var(--inv-stroke, #737E62)"
          strokeWidth={0.5}
          strokeDasharray="2 2"
          opacity={0.5}
        />
      </svg>
      <span className="absolute bottom-1 right-1 rounded-[2px] bg-wall-50 px-1 font-mono text-[9px] text-ink-500">
        3D
      </span>
    </div>
  );
}

function OpeningCard({
  type,
  active,
  disabled,
  onPick,
}: {
  type: OpeningType;
  active: boolean;
  disabled?: boolean;
  onPick: () => void;
}) {
  return (
    <button
      onClick={onPick}
      disabled={disabled}
      title={`Place ${type.name}`}
      className={clsx(
        'flex flex-col items-center gap-1 rounded-[2px] border bg-wall-50 px-2 py-2 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-40',
        active ? 'border-ink-900 bg-wall-100' : 'border-wall-200 hover:border-ink-500 hover:bg-wall-100',
      )}
    >
      <OpeningIcon kind={type.kind} />
      <span className="text-[11px] font-medium text-ink-900">{type.name}</span>
      <span className="font-mono text-[9px] text-ink-500">{formatLength(type.width)}</span>
    </button>
  );
}

/** Plan symbol for each opening kind, on a 48 × 28 box with the wall along the bottom. */
function OpeningIcon({ kind }: { kind: OpeningKind }) {
  const wall = 'var(--wall-stroke, #16181A)';
  return (
    <svg width={48} height={28} viewBox="0 0 48 28" aria-hidden>
      {kind === 'niche' ? (
        <>
          {/* The real wall, whole; the offset wall in front of it, cut back where the niche is. */}
          <line x1={0} y1={26} x2={48} y2={26} stroke={wall} strokeWidth={2} />
          <path d="M 0 17 H 12 V 25 M 36 25 V 17 H 48" fill="none" stroke={wall} strokeWidth={1} />
          <rect x={0} y={17} width={12} height={8} fill={wall} fillOpacity={0.22} />
          <rect x={36} y={17} width={12} height={8} fill={wall} fillOpacity={0.22} />
        </>
      ) : (
        <>
          <line x1={0} y1={26} x2={10} y2={26} stroke={wall} strokeWidth={2} />
          <line x1={38} y1={26} x2={48} y2={26} stroke={wall} strokeWidth={2} />
        </>
      )}
      {kind === 'door' && (
        <>
          <line x1={10} y1={26} x2={10} y2={2} stroke={wall} strokeWidth={1.5} />
          <path d="M 10 2 A 24 24 0 0 1 34 26" fill="none" stroke={wall} strokeWidth={1} strokeDasharray="2 1.5" />
        </>
      )}
      {kind === 'double-door' && (
        <>
          <line x1={10} y1={26} x2={10} y2={12} stroke={wall} strokeWidth={1.5} />
          <line x1={38} y1={26} x2={38} y2={12} stroke={wall} strokeWidth={1.5} />
          <path d="M 10 12 A 14 14 0 0 1 24 26 A 14 14 0 0 1 38 12" fill="none" stroke={wall} strokeWidth={1} strokeDasharray="2 1.5" />
        </>
      )}
      {kind === 'opening' && (
        <line x1={10} y1={26} x2={38} y2={26} stroke={wall} strokeWidth={1} strokeDasharray="3 2" />
      )}
      {kind === 'window' && (
        <>
          <line x1={10} y1={23.5} x2={38} y2={23.5} stroke={wall} strokeWidth={1} />
          <line x1={10} y1={26} x2={38} y2={26} stroke={wall} strokeWidth={1} />
        </>
      )}
    </svg>
  );
}
