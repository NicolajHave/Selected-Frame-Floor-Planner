/**
 * Where a plan's approval stands, and how to say it. (The cloud side is in
 * lib/cloud/approval.ts.)
 */
export interface Approval {
  id: string;
  approved_by: string;
  note: string | null;
  approved_at: string;
  /** The plan's cloud version that was approved. */
  version: number;
  /** The plan's name then. */
  name: string;
  /** What became of the mail about it (people on the plan only). */
  mail?: string | null;
}

/** Nobody was asked, someone was, it is approved — or was, before it changed. */
export type ApprovalStatus = 'draft' | 'awaiting' | 'approved' | 'changed';

/**
 * `version` is the plan's version as it stands now; an approval is of one
 * version. `links` is how many view-only links to the plan work. Edits not
 * saved yet (`unsaved`) are changes too.
 */
export function approvalStatus(approval: Approval | null | undefined, version: number | null | undefined, links: number, unsaved = false): ApprovalStatus {
  if (approval) return approval.version === version && !unsaved ? 'approved' : 'changed';
  return links > 0 ? 'awaiting' : 'draft';
}

export const STATUS_LABEL: Record<ApprovalStatus, string> = {
  draft: 'Draft',
  awaiting: 'Awaiting approval',
  approved: 'Approved',
  changed: 'Changed since approval',
};

/** "27 Nov 2026, 09:20". */
export const approvedWhen = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** "Opened 3 times · first 26 Nov 2026, 14:02 · last 27 Nov 2026, 09:15", for one link; empty where it is not known. */
export function linkUse(l: { opens?: number; first_opened_at?: string | null; last_opened_at?: string | null }): string {
  if (l.opens === undefined) return '';
  if (!l.opens) return 'Not opened yet';
  if (l.opens === 1 || !l.first_opened_at || !l.last_opened_at) {
    return `Opened ${l.opens === 1 ? 'once' : `${l.opens} times`} · ${approvedWhen(l.first_opened_at ?? l.last_opened_at ?? '')}`;
  }
  return `Opened ${l.opens} times · first ${approvedWhen(l.first_opened_at)} · last ${approvedWhen(l.last_opened_at)}`;
}

/** What became of the mail about an approval, in words. */
export function mailInWords(mail: string | null | undefined): string {
  if (!mail) return '';
  if (mail === 'sent') return 'mail sent';
  if (mail === 'not set up') return 'no mail (not set up)';
  return `mail not sent (${mail.replace(/^failed: /, '')})`;
}
