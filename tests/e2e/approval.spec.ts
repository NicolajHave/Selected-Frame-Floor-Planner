import { test, expect, type Page } from '@playwright/test';
import { drawRoom, openFresh, place, saved, trackErrors } from './helpers';
import { FakeCloud, signIn } from './fakeCloud';
import { exportPdf, pdfText } from './pdf';

const ME = 'planner@bestseller.com';
const COLLEAGUE = 'colleague@bestseller.com';
const TOKEN = 'tokapprove';

let fake: FakeCloud;
let errors: string[];

test.beforeEach(async ({ page }) => {
  errors = trackErrors(page);
  fake = new FakeCloud();
  await openFresh(page);
  await fake.install(page);
});

test.afterEach(() => {
  expect(errors.filter((e) => !/status of 4\d\d/.test(e))).toEqual([]);
});

/** A plan with a room in the cloud, and a view-only link to it made by `by`. */
async function planWithLink(page: Page, by = ME) {
  await drawRoom(page);
  const plan = await saved(page);
  const id = fake.seed(ME, 'Store 12', { ...plan, name: 'Store 12' }, { [COLLEAGUE]: 'editor' });
  fake.links.set(TOKEN, { project_id: id, created_at: new Date().toISOString(), created_by_email: by, revoked: false, expires_at: new Date(Date.now() + 864e5).toISOString() });
  return id;
}

async function openLink(page: Page) {
  const visitor = await page.context().newPage();
  await fake.install(visitor);
  await visitor.goto(`/?share=${TOKEN}`);
  await expect(visitor.getByTestId('cloud-banner')).toContainText('view only');
  return visitor;
}

async function openCloudPlan(page: Page, email: string) {
  await signIn(page, email);
  await page.getByRole('button', { name: 'Cloud', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Cloud plans' });
  // The room drawn to make the plan is still on screen: yes, open the cloud plan instead.
  page.once('dialog', (d) => void d.accept());
  await dialog.getByRole('listitem').filter({ hasText: 'Store 12' }).getByRole('button', { name: 'Open' }).click();
  await expect(dialog).toBeHidden();
}

const panel = (page: Page) => page.getByRole('complementary', { name: 'Approval' });

async function approve(visitor: Page, name: string, note = '') {
  await visitor.getByTestId('approve-button').click();
  await panel(visitor).getByLabel('Your name').fill(name);
  if (note) await panel(visitor).getByLabel('Note (if you like)').fill(note);
  await panel(visitor).getByRole('button', { name: 'Approve this plan' }).click();
  await expect(panel(visitor).getByTestId('approved-note')).toBeVisible();
}

test('a visitor approves the plan on its link; the planner sees it, and how the link was used', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await planWithLink(page);
  const visitor = await openLink(page);

  // Opening the link is counted, once for a visit.
  expect(fake.links.get(TOKEN)!.opens).toBe(1);
  await visitor.reload();
  await expect(visitor.getByTestId('approve-button')).toHaveText('Approve');
  expect(fake.links.get(TOKEN)!.opens).toBe(1);

  // A name is needed; the note is up to them.
  await visitor.getByTestId('approve-button').click();
  await expect(panel(visitor)).toContainText(`Approve the plan as it is shown here: the layout, the fixtures and the parts list. ${ME} is told.`);
  await panel(visitor).getByRole('button', { name: 'Approve this plan' }).click();
  await expect(panel(visitor).getByRole('alert')).toContainText('Give your name');
  expect(fake.approvals).toHaveLength(0);
  await panel(visitor).getByLabel('Your name').fill('Anna Berg, Store 12');
  await panel(visitor).getByLabel('Note (if you like)').fill('Looks right. Go ahead.');
  await panel(visitor).getByRole('button', { name: 'Approve this plan' }).click();

  await expect(panel(visitor).getByTestId('approved-note')).toContainText('Approved by Anna Berg, Store 12');
  await expect(panel(visitor).getByTestId('approved-note')).toContainText('“Looks right. Go ahead.”');
  await expect(visitor.getByTestId('approve-button')).toHaveText('Approved ✓');
  await expect(visitor.getByTestId('banner-approval')).toContainText('approved by Anna Berg, Store 12');
  expect(fake.approvals).toHaveLength(1);
  expect(fake.approvals[0]).toMatchObject({ project_id: id, token: TOKEN, approved_by: 'Anna Berg, Store 12', note: 'Looks right. Go ahead.', version: 1, mail: 'not set up' });
  // It is still approved the next time the link is opened.
  await visitor.reload();
  await expect(visitor.getByTestId('approve-button')).toHaveText('Approved ✓');

  // The planner: under the plan's name, in the list of plans, and in Share with how the link was used.
  await openCloudPlan(page, ME);
  await expect(page.getByTestId('approval-status')).toHaveText('· Approved');
  await page.getByRole('button', { name: 'Cloud', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Cloud plans' }).getByTestId('approval-badge')).toHaveText('Approved');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const share = page.getByRole('dialog', { name: /Share/ });
  await expect(share.getByTestId('share-approval')).toContainText('Approved by Anna Berg, Store 12');
  await expect(share.getByTestId('approval-history').getByRole('listitem')).toHaveCount(1);
  await expect(share.getByTestId('approval-history')).toContainText('“Looks right. Go ahead.” · no mail (not set up)');
  await expect(share.getByTestId('share-approval')).toContainText('No mail is sent on approval yet');
  await expect(share.getByTestId('link-use')).toHaveText(/^Opened once · /);
  await page.keyboard.press('Escape');
  // Opening it oneself, signed in on the plan, is not counted.
  const mine = await page.context().newPage();
  await fake.install(mine);
  await mine.goto(`/?share=${TOKEN}`);
  await expect(mine.getByTestId('cloud-banner')).toContainText('view only');
  expect(fake.links.get(TOKEN)!.opens).toBe(1);
  await mine.close();

  // Nothing is locked. Changed, the plan says so — at once, and on the link once it is saved.
  const room = (await saved(page)).room;
  await place(page, 'Floor Rack 1400', room.corners[0].point.x + 3000, room.corners[0].point.y + 3000);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('approval-status')).toHaveText('· Changed since approval');
  await expect.poll(() => fake.projects.get(id)!.version).toBe(2);
  await visitor.reload();
  await expect(visitor.getByTestId('banner-approval')).toHaveText('· changed since it was approved');
  await expect(visitor.getByTestId('approve-button')).toHaveText('Approve');
  await visitor.getByTestId('approve-button').click();
  await expect(panel(visitor).getByTestId('changed-note')).toContainText('This plan was changed after Anna Berg, Store 12 approved it');
  // The name is remembered; approving again approves it as it is now.
  await expect(panel(visitor).getByLabel('Your name')).toHaveValue('Anna Berg, Store 12');
  await panel(visitor).getByRole('button', { name: 'Approve this plan' }).click();
  await expect(visitor.getByTestId('approve-button')).toHaveText('Approved ✓');
  expect(fake.approvals.map((a) => a.version)).toEqual([1, 2]);
  await visitor.close();

  // What was approved first is kept: the planner can put the plan back as it was then.
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(share.getByTestId('approval-history').getByRole('listitem')).toHaveCount(2);
  expect((await saved(page)).inventory).toHaveLength(1);
  page.once('dialog', (d) => void d.accept());
  await share.getByTestId('approval-history').getByRole('listitem').last().getByRole('button', { name: 'Open this version' }).click();
  await expect.poll(async () => (await saved(page)).inventory.length).toBe(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  expect((await saved(page)).inventory).toHaveLength(1);
});

test('a plan changed while the visitor had it open is not approved unseen', async ({ page }) => {
  const id = await planWithLink(page);
  const visitor = await openLink(page);
  // Meanwhile the planner saves a newer version.
  fake.saveAs(ME, id, { ...(fake.projects.get(id)!.data as object), name: 'Store 12' });
  await visitor.getByTestId('approve-button').click();
  await panel(visitor).getByLabel('Your name').fill('Anna');
  await panel(visitor).getByRole('button', { name: 'Approve this plan' }).click();
  await expect(panel(visitor).getByRole('alert')).toContainText('The plan was changed after you opened it');
  await expect(panel(visitor).getByRole('alert').getByRole('button', { name: 'Reload' })).toBeVisible();
  expect(fake.approvals).toHaveLength(0);
  // Reloaded, they see it as it is, and can approve that.
  await panel(visitor).getByRole('alert').getByRole('button', { name: 'Reload' }).click();
  await approve(visitor, 'Anna');
  expect(fake.approvals.map((a) => a.version)).toEqual([2]);
});

test('with a mail service set up, the owner and whoever made the link get a mail', async ({ page }) => {
  fake.mailReady = true;
  await planWithLink(page, COLLEAGUE);
  const visitor = await openLink(page);
  await approve(visitor, 'Anna Berg', 'Please order.');
  expect(fake.mails).toHaveLength(1);
  expect(fake.mails[0]!.to.sort()).toEqual([COLLEAGUE, ME].sort());
  expect(fake.mails[0]!.subject).toBe('Approved: Store 12');
  expect(fake.mails[0]!.text).toContain('Anna Berg approved the plan "Store 12"');
  expect(fake.mails[0]!.text).toContain('Please order.');
  await visitor.close();

  await openCloudPlan(page, ME);
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const share = page.getByRole('dialog', { name: /Share/ });
  await expect(share.getByTestId('approval-history')).toContainText('mail sent');
  await expect(share.getByTestId('share-approval')).toContainText(`A mail goes to ${ME} and whoever made the link when it is approved.`);
});

test('a link is out and nobody has approved yet; a plan with no link says nothing', async ({ page }) => {
  await planWithLink(page);
  await openCloudPlan(page, ME);
  await expect(page.getByTestId('approval-status')).toHaveText('· Awaiting approval');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const share = page.getByRole('dialog', { name: /Share/ });
  await expect(share.getByTestId('share-approval')).toContainText('Awaiting approval: a view-only link is out');
  await expect(share.getByTestId('link-use')).toHaveText('Not opened yet');
  // The link revoked: nobody is asked any more.
  await share.getByRole('button', { name: 'Revoke' }).click();
  await expect(share.getByTestId('share-approval')).toContainText('Nobody has been asked yet');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('approval-status')).toHaveCount(0);
});

test('the PDF of an approved plan is stamped; changed since, it is not', async ({ page }) => {
  test.setTimeout(90_000);
  await planWithLink(page);
  const visitor = await openLink(page);
  await approve(visitor, 'Anna Berg');
  // The visitor's own PDF is stamped too.
  const theirs = await pdfText((await exportPdf(visitor, { views: false })).file);
  expect(theirs[0]).toContain('APPROVED');
  await visitor.close();

  await openCloudPlan(page, ME);
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  await expect(page.getByTestId('pdf-approval')).toContainText('Stamped APPROVED: Anna Berg');
  await page.keyboard.press('Escape');
  const pages = await pdfText((await exportPdf(page, { views: false })).file);
  // The stamp on the cover and in the plan's title block; who and when at the top of every page.
  expect(pages[0]).toContain('APPROVED');
  expect(pages[0]).toMatch(/Anna Berg · \d+ \w+ \d{4}, \d\d:\d\d/);
  const plan = pages.find((p) => p.includes('Plan View'))!;
  expect(plan).toContain('APPROVED');
  expect(plan).toMatch(/APPROVED\s+Anna Berg/i);
  for (const p of pages) expect(p).toContain('Approved by Anna Berg');

  // Changed: no stamp, and the dialog says why.
  const room = (await saved(page)).room;
  await place(page, 'Floor Rack 1400', room.corners[0].point.x + 3000, room.corners[0].point.y + 3000);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  await expect(page.getByTestId('pdf-approval')).toHaveText('No APPROVED stamp: the plan was changed after it was approved.');
  await page.keyboard.press('Escape');
  const after = await pdfText((await exportPdf(page, { views: false })).file);
  for (const p of after) expect(p).not.toMatch(/APPROVED|Approved by/);
});

test('a database without approvals yet: nothing to approve, nothing broken', async ({ page }) => {
  fake.approvalsSupported = false;
  await planWithLink(page);
  const visitor = await openLink(page);
  await expect(visitor.getByTestId('approve-button')).toHaveCount(0);
  await expect(visitor.getByRole('button', { name: 'Comments' })).toBeVisible();
  await visitor.close();

  await openCloudPlan(page, ME);
  await expect(page.getByTestId('cloud-status')).toContainText('Saved');
  await expect(page.getByTestId('approval-status')).toHaveCount(0);
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const share = page.getByRole('dialog', { name: /Share/ });
  await expect(share.getByTestId('share-links').getByRole('listitem')).toHaveCount(1);
  await expect(share.getByTestId('share-approval')).toHaveCount(0);
  await expect(share.getByTestId('link-use')).toHaveCount(0);
});
