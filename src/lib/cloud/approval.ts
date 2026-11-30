'use client';

import { create } from 'zustand';
import type { Project } from '@/model/project';
import { supabase } from './client';
import { rememberName } from './comments';
import type { Approval } from '../approvalStatus';

export * from '../approvalStatus';

/**
 * Approval of a plan through its view-only link (see
 * supabase/migrations/*_fp_approvals.sql). Someone with the link approves
 * the plan exactly as they see it, under their name; the plan as approved
 * is kept. Nothing is locked: a plan changed after its approval says so,
 * and can be approved again.
 */
/** Who approves (a visitor with the link, seeing one version of the plan) or who looks on (someone on the plan). */
export type ApprovalTarget = { kind: 'link'; token: string; version: number } | { kind: 'member'; projectId: string };

/** What people on the plan get: where it stands and what has been approved before. */
export interface ApprovalOverview {
  approval: Approval | null;
  current: boolean;
  links: number;
  approvals: Approval[];
  /** Whether a mail is sent on approval (a mail service is set up). */
  mail_ready: boolean;
}

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await (await supabase()).rpc(fn, args);
  if (error) throw Object.assign(new Error(error.message || 'The cloud request failed.'), { code: error.code });
  return data as T;
}

/** A database from before these functions, rather than a refusal or a broken connection. */
const notThere = (e: unknown) => {
  const code = (e as { code?: unknown } | null)?.code;
  return code === 'PGRST202' || code === '42883' || /could not find the function|unknown function/i.test(e instanceof Error ? e.message : '');
};

export const approvalApi = {
  approve: (token: string, name: string, note: string, version: number) =>
    call<Approval>('fp_approve_shared', { p_token: token, p_name: name, p_note: note, p_version: version }),
  overview: (projectId: string) => call<ApprovalOverview>('fp_list_approvals', { p_id: projectId }),
  /** One approval with the plan as it was approved. */
  get: (approvalId: string) => call<Approval & { data: Project }>('fp_get_approval', { p_approval: approvalId }),
  /** Where each of one's plans stands, by plan id. Empty with a database that has no approvals yet. */
  states: async (): Promise<Record<string, { approval: Approval | null; current: boolean; links: number }>> => {
    try {
      return (await call<Record<string, { approval: Approval | null; current: boolean; links: number }>>('fp_approval_states')) ?? {};
    } catch (e) {
      if (notThere(e)) return {};
      throw e;
    }
  },
};

interface ApprovalState {
  target: ApprovalTarget | null;
  /** The plan's latest approval, if it has one. */
  approval: Approval | null;
  /** People on the plan: links that work, earlier approvals, whether a mail goes out. */
  links: number;
  history: Approval[];
  mailReady: boolean;
  /** false: the database has no approvals yet, so there is nothing to show or do. */
  available: boolean;
  loaded: boolean;
  /** The visitor's panel. */
  open: boolean;
  error: string | null;
  setTarget: (t: ApprovalTarget | null, known?: Approval | null) => void;
  refresh: () => Promise<void>;
  setOpen: (open: boolean) => void;
  /** A visitor approves the plan they see. Throws with what to tell them when it cannot be. */
  approve: (name: string, note: string) => Promise<void>;
}

const sameTarget = (a: ApprovalTarget | null, b: ApprovalTarget | null) => JSON.stringify(a) === JSON.stringify(b);

export const useApproval = create<ApprovalState>()((set, get) => ({
  target: null,
  approval: null,
  links: 0,
  history: [],
  mailReady: false,
  available: true,
  loaded: false,
  open: false,
  error: null,

  setTarget: (t, known) => {
    if (sameTarget(t, get().target)) return;
    // A visitor's link came with where the plan stands; people on the plan ask.
    set({
      target: t,
      approval: known ?? null,
      links: 0,
      history: [],
      mailReady: false,
      available: true,
      loaded: t?.kind === 'link',
      error: null,
      ...(t ? {} : { open: false }),
    });
    if (t?.kind === 'member') void get().refresh();
  },

  refresh: async () => {
    const t = get().target;
    if (t?.kind !== 'member') return;
    try {
      const o = await approvalApi.overview(t.projectId);
      if (!sameTarget(t, get().target)) return;
      set({ approval: o.approval, links: o.links, history: o.approvals, mailReady: o.mail_ready, available: true, loaded: true, error: null });
    } catch (e) {
      if (!sameTarget(t, get().target)) return;
      if (notThere(e)) set({ available: false, loaded: true });
      else set({ error: e instanceof Error ? e.message : 'Something went wrong.', loaded: true });
    }
  },

  setOpen: (open) => set({ open }),

  approve: async (name, note) => {
    const t = get().target;
    if (t?.kind !== 'link') return;
    const approval = await approvalApi.approve(t.token, name.trim(), note.trim(), t.version);
    rememberName(name.trim());
    if (sameTarget(t, get().target)) set({ approval, error: null });
  },
}));
