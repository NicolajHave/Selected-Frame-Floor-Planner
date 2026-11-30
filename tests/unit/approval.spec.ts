import { test, expect } from '@playwright/test';
import { STATUS_LABEL, approvalStatus, linkUse, mailInWords, type Approval } from '@/lib/approvalStatus';

const approval = (version: number): Approval => ({ id: 'a', approved_by: 'Anna', note: null, approved_at: '2026-11-27T08:20:00Z', version, name: 'Store 12' });

test('where a plan stands: nobody asked, someone asked, approved, or changed since', () => {
  // No link out and no approval: a draft. A link out: someone has been asked.
  expect(approvalStatus(null, 3, 0)).toBe('draft');
  expect(approvalStatus(null, 3, 1)).toBe('awaiting');
  // An approval is of one version of the plan.
  expect(approvalStatus(approval(3), 3, 1)).toBe('approved');
  expect(approvalStatus(approval(3), 4, 1)).toBe('changed');
  // Edits not saved yet are changes too.
  expect(approvalStatus(approval(3), 3, 1, true)).toBe('changed');
  // The link may be gone by now: the approval stands all the same.
  expect(approvalStatus(approval(3), 3, 0)).toBe('approved');
  expect(STATUS_LABEL.changed).toBe('Changed since approval');
});

test('how a link was used, in words', () => {
  expect(linkUse({})).toBe('');
  expect(linkUse({ opens: 0 })).toBe('Not opened yet');
  expect(linkUse({ opens: 1, first_opened_at: '2026-11-26T13:02:00Z', last_opened_at: '2026-11-26T13:02:00Z' })).toMatch(/^Opened once · 26 Nov 2026, \d\d:02$/);
  expect(linkUse({ opens: 3, first_opened_at: '2026-11-26T13:02:00Z', last_opened_at: '2026-11-27T08:15:00Z' })).toMatch(
    /^Opened 3 times · first 26 Nov 2026, \d\d:02 · last 27 Nov 2026, \d\d:15$/,
  );
});

test('what became of the mail, in words', () => {
  expect(mailInWords('sent')).toBe('mail sent');
  expect(mailInWords('not set up')).toBe('no mail (not set up)');
  expect(mailInWords('failed: no one to send to')).toBe('mail not sent (no one to send to)');
  expect(mailInWords(null)).toBe('');
});
