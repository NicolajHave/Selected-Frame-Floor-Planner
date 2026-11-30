'use client';

import { useEffect, useState } from 'react';
import { clsx } from 'clsx';
import { usePlannerStore } from '@/store/plannerStore';
import { STATUS_LABEL, approvalApi, approvalStatus, approvedWhen, mailInWords, useApproval, type Approval, type ApprovalStatus } from '@/lib/cloud/approval';
import { rememberedName, useComments } from '@/lib/cloud/comments';
import { useLinkFinish } from '@/lib/cloud/linkFinish';
import { Button } from '../ui/Button';

/** How often someone on the plan looks again for an approval, ms. */
const REFRESH_MS = 30_000;

/**
 * For people on a cloud plan: keeps where its approval stands in step with
 * the plan that is open. (A visitor's link brings it along when it opens.)
 */
export function useApprovalSync(projectId: string | null, enabled: boolean) {
  const setTarget = useApproval((s) => s.setTarget);
  useEffect(() => {
    if (!enabled) return;
    setTarget(projectId ? { kind: 'member', projectId } : null);
  }, [projectId, enabled, setTarget]);
  useEffect(() => {
    if (!enabled || !projectId) return;
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void useApproval.getState().refresh();
    }, REFRESH_MS);
    return () => window.clearInterval(t);
  }, [projectId, enabled]);
}

/** Where the open plan's approval stands, for whoever is looking: a visitor on a link or someone on the plan. */
export function useApprovalStatus(): { status: ApprovalStatus; approval: Approval | null } | null {
  const target = useApproval((s) => s.target);
  const approval = useApproval((s) => s.approval);
  const links = useApproval((s) => s.links);
  const available = useApproval((s) => s.available);
  const cloud = usePlannerStore((s) => s.cloud);
  if (!target || !available) return null;
  if (target.kind === 'link') return { status: approvalStatus(approval, target.version, 1), approval };
  if (!cloud || cloud.projectId !== target.projectId) return null;
  // Edits not saved yet are changes too.
  return { status: approvalStatus(approval, cloud.version, links, cloud.dirty), approval };
}

const TONE: Record<ApprovalStatus, string> = {
  draft: 'text-ink-500',
  awaiting: 'text-ink-500',
  approved: 'text-sage-500',
  changed: 'text-amber-700',
};

/** In the top bar, after the cloud status: where the plan's approval stands. Nothing for a plan nobody was asked about. */
export function ApprovalStatusText() {
  const s = useApprovalStatus();
  if (!s || s.status === 'draft') return null;
  const a = s.approval;
  return (
    <span
      data-testid="approval-status"
      className={TONE[s.status]}
      title={
        a
          ? `${s.status === 'approved' ? 'Approved' : 'Approved, before it was changed,'} by ${a.approved_by}, ${approvedWhen(a.approved_at)}. See Share.`
          : 'A view-only link to this plan is out, and nobody has approved it yet. See Share.'
      }
    >
      {' · '}
      {STATUS_LABEL[s.status]}
    </span>
  );
}

/** On a view-only link: the button to approve the plan, or the sign that it is. */
export function ApproveButton() {
  const onLink = useApproval((s) => s.target?.kind === 'link');
  const open = useApproval((s) => s.open);
  const s = useApprovalStatus();
  if (!onLink || !s) return null;
  const approved = s.status === 'approved';
  return (
    <button
      onClick={() => {
        if (!open) {
          useComments.getState().setOpen(false);
          useLinkFinish.getState().setOpen(false);
        }
        useApproval.getState().setOpen(!open);
      }}
      aria-pressed={open}
      data-testid="approve-button"
      title={approved ? 'This plan is approved' : 'Approve this plan as it is shown here'}
      className={clsx(
        'flex h-7 items-center gap-1.5 rounded-[2px] border px-2.5 text-[11px] font-medium shadow-panel',
        approved
          ? 'border-sage-500 bg-sage-100 text-ink-900 hover:border-ink-900'
          : 'border-ink-900 bg-ink-900 text-wall-50 hover:bg-ink-800',
      )}
    >
      {approved ? 'Approved ✓' : 'Approve'}
    </button>
  );
}

/** On a view-only link: approve the plan under your name, or see who did. */
export function ApprovePanel() {
  const target = useApproval((s) => s.target);
  const open = useApproval((s) => s.open);
  const commentsOpen = useComments((s) => s.open);
  const finishOpen = useLinkFinish((s) => s.open);
  const shared = usePlannerStore((s) => s.shared);
  const s = useApprovalStatus();
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; reload: boolean } | null>(null);
  const { setOpen, approve } = useApproval.getState();
  useEffect(() => {
    if (open) setName((n) => n || rememberedName());
  }, [open]);
  // One panel at a time beside the plan.
  useEffect(() => {
    if (commentsOpen || finishOpen) setOpen(false);
  }, [commentsOpen, finishOpen, setOpen]);
  if (target?.kind !== 'link' || !open || !shared || !s) return null;

  const a = s.approval;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setProblem({ text: 'Give your name, so it is clear who approved.', reload: false });
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await approve(name, note);
      setNote('');
    } catch (err) {
      const changed = (err as { code?: unknown } | null)?.code === 'P0003';
      setProblem({ text: err instanceof Error ? err.message : 'The approval was not saved.', reload: changed });
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside
      aria-label="Approval"
      // Above the banner that says whose plan this is (z-10): the panel is being used, the banner only tells.
      className="absolute right-3 top-12 z-20 flex max-h-[calc(100%-60px)] w-[300px] flex-col rounded-[2px] border border-wall-200 bg-wall-50 shadow-panel"
    >
      <header className="flex items-center justify-between border-b border-wall-200 px-3 py-2">
        <span className="text-[10px] font-medium uppercase tracking-widest2 text-ink-500">Approval</span>
        <button onClick={() => setOpen(false)} aria-label="Close approval" className="text-[14px] leading-none text-ink-500 hover:text-ink-900">
          ×
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        {s.status === 'approved' && a ? (
          <>
            <p className="rounded-[2px] border border-sage-500 bg-sage-100 px-3 py-2 text-[12px] leading-relaxed text-ink-900" data-testid="approved-note">
              Approved by <strong className="font-medium">{a.approved_by}</strong>, {approvedWhen(a.approved_at)}.
              {a.note && (
                <>
                  <br />“{a.note}”
                </>
              )}
            </p>
            <p className="text-[11px] leading-relaxed text-ink-500">
              The plan is kept as it was approved. If it is changed afterwards, this link says so, and the plan can be approved
              again.
            </p>
          </>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-3">
            {a ? (
              <p className="rounded-[2px] border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-950" data-testid="changed-note">
                This plan was changed after {a.approved_by} approved it, {approvedWhen(a.approved_at)}. Approving now approves it as it
                is shown here.
              </p>
            ) : (
              <p className="text-[11px] leading-relaxed text-ink-500">
                Approve the plan as it is shown here: the layout, the fixtures and the parts list. {shared.ownerEmail} is told.
                Anything to change? Write it under “Comments” instead.
              </p>
            )}
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-widest2 text-ink-500">Your name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                placeholder="Name, and your shop or company"
                className="border-b border-wall-300 bg-transparent py-1 text-[13px] text-ink-900 outline-none focus:border-ink-900"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-widest2 text-ink-500">Note (if you like)</span>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={1000}
                rows={3}
                className="resize-none rounded-[2px] border border-wall-300 bg-transparent p-2 text-[12px] text-ink-900 outline-none focus:border-ink-900"
              />
            </label>
            {problem && (
              <p role="alert" className="rounded-[2px] border border-red-200 bg-red-50 px-2 py-1.5 text-[11px] leading-relaxed text-red-800">
                {problem.text}{' '}
                {problem.reload && (
                  <button type="button" className="underline" onClick={() => window.location.reload()}>
                    Reload
                  </button>
                )}
              </p>
            )}
            <Button type="submit" variant="primary" className="justify-center" disabled={busy}>
              {busy ? 'Approving…' : 'Approve this plan'}
            </Button>
          </form>
        )}
      </div>
    </aside>
  );
}

/**
 * In the Share dialog: where the plan's approval stands, what was approved
 * before — each kept as it was, to open again — and whether a mail goes out.
 */
export function ApprovalSection({ canRestore }: { canRestore: boolean }) {
  const s = useApprovalStatus();
  const history = useApproval((x) => x.history);
  const mailReady = useApproval((x) => x.mailReady);
  const available = useApproval((x) => x.available);
  const error = useApproval((x) => x.error);
  const ownerEmail = usePlannerStore((x) => x.cloud?.ownerEmail);
  const [opened, setOpened] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (!available) return null;

  const openApproved = async (a: Approval) => {
    setProblem(null);
    if (!window.confirm(`Put the plan back as ${a.approved_by} approved it, ${approvedWhen(a.approved_at)}? What it is now can be brought back with Undo.`)) return;
    try {
      const full = await approvalApi.get(a.id);
      usePlannerStore.getState().restoreVersion(full.data, full.name);
      setOpened(a.id);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not open that version.');
    }
  };

  return (
    <section className="flex flex-col gap-3" data-testid="share-approval">
      <h3 className="text-[10px] font-medium uppercase tracking-widest2 text-ink-500">Approval</h3>
      <p className="text-[12px] leading-relaxed text-ink-900">
        {!s || s.status === 'draft'
          ? 'Nobody has been asked yet: create a view-only link and send it. Whoever opens it can approve the plan there, under their name.'
          : s.status === 'awaiting'
            ? 'Awaiting approval: a view-only link is out, and nobody has approved the plan yet.'
            : s.status === 'approved'
              ? `Approved by ${s.approval!.approved_by}, ${approvedWhen(s.approval!.approved_at)}.`
              : `Changed since ${s.approval!.approved_by} approved it, ${approvedWhen(s.approval!.approved_at)}. It can be approved again on the link.`}
      </p>
      {history.length > 0 && (
        <ul className="flex flex-col divide-y divide-wall-200" data-testid="approval-history">
          {history.map((a) => (
            <li key={a.id} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1 text-[12px] text-ink-900">
                {a.approved_by} · {approvedWhen(a.approved_at)}
                <span className="block truncate text-[11px] text-ink-500">
                  {a.note ? `“${a.note}” · ` : ''}
                  {mailInWords(a.mail)}
                </span>
              </span>
              {canRestore && (
                <Button variant="ghost" onClick={() => void openApproved(a)} title="Put the plan back as it was approved (one undo step)">
                  {opened === a.id ? 'Opened' : 'Open this version'}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] leading-relaxed text-ink-500">
        The plan is kept as it was approved (the five latest approvals). Nothing is locked: change it, and it says “changed since
        approval” here and on the link. {mailReady ? `A mail goes to ${ownerEmail || 'the owner'} and whoever made the link when it is approved.` : 'No mail is sent on approval yet: the mail service is not set up.'}
      </p>
      {(problem || error) && <p className="text-[11px] text-red-800">{problem || error}</p>}
    </section>
  );
}
