'use client';

import { useShallow } from 'zustand/react/shallow';
import { selectedMembers, usePlannerStore } from '@/store/plannerStore';
import { groupOf, unitsOf, wholeGroup, type AlignMode } from '@/lib/group';
import type { Selection } from '@/model/objects';
import type { Project } from '@/model/project';
import { Section } from '../ui/Section';
import { Button } from '../ui/Button';
import { LockIcon } from '../ui/LockIcon';

const ALIGN: { mode: AlignMode; label: string; name: string }[] = [
  { mode: 'left', label: 'Left', name: 'Align left edges' },
  { mode: 'center-x', label: 'Centre', name: 'Align centres across' },
  { mode: 'right', label: 'Right', name: 'Align right edges' },
  { mode: 'top', label: 'Top', name: 'Align top edges' },
  { mode: 'center-y', label: 'Middle', name: 'Align middles down' },
  { mode: 'bottom', label: 'Bottom', name: 'Align bottom edges' },
];

/** What a member is called in the list of its group. */
function nameOf(project: Project, m: Selection): string {
  if (m.kind === 'inventory') return project.inventory.find((x) => x.id === m.id)?.name ?? 'Fixture';
  if (m.kind === 'pillar') return project.pillars.find((x) => x.id === m.id)?.kind === 'wall' ? 'Interior wall' : 'Pillar';
  return 'Note';
}

/**
 * One of a group, opened on its own: says so, and leads back to the group.
 * Shown above the object's own panel.
 */
export function GroupNote({ sel }: { sel: Selection }) {
  const size = usePlannerStore((s) => groupOf(s.project, sel).length);
  const setSelection = usePlannerStore((s) => s.setSelection);
  if (size < 2) return null;
  return (
    <div
      className="mx-5 mt-4 flex items-start gap-2 rounded-[2px] border border-wall-200 bg-wall-100 px-3 py-2 text-[11px] leading-snug text-ink-700"
      data-testid="group-note"
    >
      <span className="flex-1">One of a group of {size}. Dragging or turning it takes the whole group along.</span>
      <button className="shrink-0 font-medium text-ink-900 underline" onClick={() => setSelection(sel)}>
        Select group
      </button>
    </div>
  );
}

/** Several objects selected: move, line up, space out, turn, copy or remove them together — or make them a group. */
export function GroupProperties() {
  const members = usePlannerStore(useShallow((s) => selectedMembers(s)));
  const group = usePlannerStore((s) => s.groupSelected);
  const ungroup = usePlannerStore((s) => s.ungroupSelected);
  const setSelection = usePlannerStore((s) => s.setSelection);
  const readOnly = usePlannerStore((s) => s.readOnly);
  // Exactly one group and nothing else, or a looser selection with groups in it.
  const isGroup = usePlannerStore((s) => !!wholeGroup(s.project, selectedMembers(s)));
  const hasGroup = usePlannerStore((s) => selectedMembers(s).some((m) => groupOf(s.project, m).length > 1));
  const pieces = usePlannerStore((s) => unitsOf(s.project, selectedMembers(s)).length);
  const names = usePlannerStore(useShallow((s) => selectedMembers(s).map((m) => nameOf(s.project, m))));
  const align = usePlannerStore((s) => s.alignSelected);
  const distribute = usePlannerStore((s) => s.distributeSelected);
  const rotate = usePlannerStore((s) => s.rotateSelected);
  const duplicate = usePlannerStore((s) => s.duplicateSelected);
  const remove = usePlannerStore((s) => s.deleteSelected);
  const setItemsLocked = usePlannerStore((s) => s.setItemsLocked);
  const itemIds = members.filter((m) => m.kind === 'inventory').map((m) => m.id);
  const lockedCount = usePlannerStore(
    (s) => s.project.inventory.filter((x) => x.locked && itemIds.includes(x.id)).length,
  );
  const layoutLocked = usePlannerStore((s) => !!s.project.layoutLocked);
  const heldCount = lockedCount + (layoutLocked ? members.filter((m) => m.kind === 'pillar').length : 0);
  const count = (kind: string) => members.filter((m) => m.kind === kind).length;
  const parts = [
    [count('inventory'), 'fixture'],
    [count('pillar'), 'pillar'],
    [count('note'), 'note'],
  ]
    .filter(([n]) => (n as number) > 0)
    .map(([n, w]) => `${n} ${w}${n === 1 ? '' : 's'}`);

  return (
    <div className="flex h-full flex-col">
      <Section title={isGroup ? 'Group' : 'Selection'} tour="group">
        <p className="font-display text-[18px] italic leading-tight text-ink-900" data-testid="group-count">
          {members.length} selected
        </p>
        <p className="text-[11px] text-ink-500">{parts.join(' · ')}</p>
        {isGroup ? (
          <p className="text-[11px] leading-relaxed text-ink-700" data-testid="group-state">
            Grouped: a click on one selects them all, and they move, turn and copy as one — in the plan and in 3D.
          </p>
        ) : (
          <p className="text-[11px] leading-relaxed text-ink-500">
            Drag any of them to move them all. Shift-click adds or removes one; shift-drag on empty floor
            selects everything in a box. Group them to keep them together.
          </p>
        )}
        {!readOnly && (
          <div className="flex gap-2">
            {!isGroup && (
              <Button variant="subtle" className="flex-1 justify-center" onClick={group} title="Ctrl+G">
                Group
              </Button>
            )}
            {hasGroup && (
              <Button variant="subtle" className="flex-1 justify-center" onClick={ungroup} title="Ctrl+Shift+G">
                Ungroup
              </Button>
            )}
          </div>
        )}
        {isGroup && (
          <ul className="flex flex-col" data-testid="group-members">
            {members.map((m, i) => (
              <li key={`${m.kind}:${m.id}`}>
                <button
                  className="w-full truncate py-0.5 text-left text-[12px] text-ink-900 underline decoration-wall-300 underline-offset-2 hover:decoration-ink-900"
                  title="Open this one on its own"
                  onClick={() => setSelection(m, { alone: true })}
                >
                  {names[i]}
                </button>
              </li>
            ))}
          </ul>
        )}
        {heldCount > 0 && (
          <p className="text-[11px] leading-relaxed text-ink-700" data-testid="group-locked">
            {heldCount} of them {heldCount === 1 ? 'is' : 'are'} locked and {heldCount === 1 ? 'stays' : 'stay'} in place.
          </p>
        )}
        {itemIds.length > 0 && (
          <div className="flex gap-2">
            <Button
              variant="subtle"
              className="flex-1 justify-center"
              disabled={lockedCount === itemIds.length}
              onClick={() => setItemsLocked(itemIds, true)}
            >
              <LockIcon locked />
              Lock all
            </Button>
            <Button
              variant="subtle"
              className="flex-1 justify-center"
              disabled={lockedCount === 0}
              onClick={() => setItemsLocked(itemIds, false)}
            >
              <LockIcon locked={false} />
              Unlock all
            </Button>
          </div>
        )}
      </Section>

      <div className="h-px bg-wall-200" />

      <Section title="Align">
        <div className="grid grid-cols-3 gap-1">
          {ALIGN.map((a) => (
            <Button
              key={a.mode}
              variant="subtle"
              className="justify-center"
              aria-label={a.name}
              title={a.name}
              onClick={() => align(a.mode)}
            >
              {a.label}
            </Button>
          ))}
        </div>
      </Section>

      <div className="h-px bg-wall-200" />

      <Section title="Space evenly">
        <div className="grid grid-cols-2 gap-1">
          <Button
            variant="subtle"
            className="justify-center"
            aria-label="Equal gaps across"
            title="Equal gaps from left to right on the plan"
            disabled={pieces < 3}
            onClick={() => distribute('x')}
          >
            Left to right
          </Button>
          <Button
            variant="subtle"
            className="justify-center"
            aria-label="Equal gaps down"
            title="Equal gaps from top to bottom on the plan"
            disabled={pieces < 3}
            onClick={() => distribute('y')}
          >
            Top to bottom
          </Button>
        </div>
        <p className="text-[11px] leading-relaxed text-ink-500" data-testid="distribute-help">
          {pieces < 3
            ? 'Select three or more to space them out.'
            : 'The two outermost stay where they are; the others are moved so that the gaps between them are equal.'}
        </p>
      </Section>

      <div className="h-px bg-wall-200" />

      <Section title="Actions">
        <div className="grid grid-cols-2 gap-2">
          <Button variant="subtle" className="justify-center" onClick={() => rotate(Math.PI / 2)}>
            Rotate 90°
          </Button>
          <Button variant="subtle" className="justify-center" onClick={duplicate}>
            Duplicate
          </Button>
        </div>
        <Button variant="subtle" className="justify-center" onClick={remove}>
          Delete {members.length}
        </Button>
      </Section>
    </div>
  );
}
