import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { drawRoom, openFresh, place, saved, trackErrors } from './helpers';
import { FakeCloud, signIn } from './fakeCloud';
import { pdfText } from './pdf';

const ME = 'planner@bestseller.com';
const TOKEN = 'tokorder';

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Order for the supplier' });
const openOrder = async (page: Page) => {
  await page.getByRole('button', { name: 'Order for the supplier…' }).click();
  await expect(dialog(page)).toBeVisible();
};
const download = async (page: Page, button: string) => {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), dialog(page).getByRole('button', { name: button }).click()]);
  return { name: d.suggestedFilename(), file: (await d.path())! };
};

test('an order for the supplier from the parts list: a sheet to send and a spreadsheet', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const room = await drawRoom(page);
  await place(page, 'Wall Unit 1400 - Shelves', (room.minX + room.maxX) / 2, room.minY + 400);
  await place(page, 'Floor Rack 1400', room.minX + 3000, room.minY + 3500);
  await place(page, 'Floor Rack 1400', room.minX + 6000, room.minY + 3500);
  await place(page, 'Long Torso Female', room.minX + 8000, room.minY + 5000);
  // A placeholder that is not in the catalogue.
  await page.getByRole('button', { name: '+ Box' }).click();
  const box = (await page.locator('div.flex-1 > svg').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 + 120);
  await expect.poll(async () => (await saved(page)).inventory.length).toBe(5);
  await page.keyboard.press('Escape');
  const before = (await saved(page)).updatedAt;

  await openOrder(page);
  // One order: the mannequin is ordered with the fixtures, so there is nothing to choose between.
  // The wall unit brings its two columns.
  await expect(dialog(page).getByLabel('Lines from')).toHaveCount(0);
  await expect(dialog(page).getByLabel('To', { exact: true })).toHaveValue('&elements');
  // 1586 + 2 × 506 + 2 × 419 + 440 = 3876 €
  await expect(page.getByTestId('order-summary')).toContainText('5 lines · 6 units · 3.876 €');
  await expect(page.getByTestId('order-left-out')).toContainText('1 × Display table');
  // Nobody was asked to approve a plan that is only in this browser: nothing is said about it.
  await expect(page.getByTestId('order-approval')).toHaveCount(0);

  await dialog(page).getByLabel('Order reference').fill('PO 4711');
  await dialog(page).getByLabel('Deliver to').fill('Selected Aarhus\nStrøget 1\n8000 Aarhus C');
  await dialog(page).getByLabel('Wanted').fill('Week 6');
  await dialog(page).getByLabel('Note').fill('Call before delivery.');

  const sheet = await download(page, 'Order sheet (PDF)');
  expect(sheet.name).toBe('untitled-plan-order-andelements.pdf');
  expect(fs.readFileSync(sheet.file).subarray(0, 5).toString()).toBe('%PDF-');
  const text = (await pdfText(sheet.file)).join(' ');
  for (const part of ['Order', 'PO 4711', '&elements', 'Selected Aarhus', 'Strøget 1', '8000 Aarhus C', 'Week 6', 'Call before delivery.', 'Untitled plan']) {
    expect(text, part).toContain(part);
  }
  expect(text).toContain('105-99-004');
  expect(text).toContain('Wall Unit 1400 - Shelves');
  expect(text).toContain('SKU 105-99-004-A');
  expect(text).toContain('1.506 × 517 × 2.288 mm');
  expect(text).toContain('105-06-001');
  expect(text).toContain('3.876,00');
  // The mannequin is a line of it, under its own number.
  expect(text).toContain('Long Torso Female');
  expect(text).toContain('SKU 112_99_040');
  expect(text).toContain('Prices in EUR');
  expect(text).toContain('not in this order (not in the catalogue): 1 × Display table');
  expect(text).not.toContain('Approv');

  const csv = await download(page, 'Spreadsheet (CSV)');
  expect(csv.name).toBe('untitled-plan-order-andelements.csv');
  const rows = fs.readFileSync(csv.file, 'utf8');
  expect(rows.startsWith('\uFEFFOrder;PO 4711\r\nTo;&elements\r\n')).toBe(true);
  expect(rows).toContain('Floor Rack 1400;2;');
  expect(rows).toContain('112_99_040;Long Torso Female;1;');
  expect(rows).toMatch(/;;;Total;6;;;;[\d,]+;;3876,00\r\n$/);

  // Without prices: none on the sheet.
  await dialog(page).getByRole('checkbox', { name: /With prices/ }).uncheck();
  await expect(page.getByTestId('order-summary')).toHaveText(/^5 lines · 6 units/);
  await expect(page.getByTestId('order-summary')).not.toContainText('€');
  const bare = (await pdfText((await download(page, 'Order sheet (PDF)')).file)).join(' ');
  expect(bare).not.toContain('3.876,00');
  expect(bare).not.toContain('Prices in EUR');
  expect(bare).toContain('105-99-004');

  // What was filled in is there the next time — and it is not part of the plan, which has not changed.
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await openOrder(page);
  await expect(dialog(page).getByLabel('Order reference')).toHaveValue('PO 4711');
  await expect(dialog(page).getByLabel('Deliver to')).toHaveValue('Selected Aarhus\nStrøget 1\n8000 Aarhus C');
  await page.keyboard.press('Escape');
  expect((await saved(page)).updatedAt).toBe(before);
  expect(JSON.stringify(await saved(page))).not.toContain('PO 4711');
  expect(errors).toEqual([]);
});

test('the order says how the plan stands: approved, changed since, or not approved; a link has no order', async ({ page }) => {
  const errors = trackErrors(page);
  const fake = new FakeCloud();
  await openFresh(page);
  await fake.install(page);
  const room = await drawRoom(page);
  await place(page, 'Floor Rack 1400', room.minX + 3000, room.minY + 3500);
  await page.keyboard.press('Escape');
  const plan = await saved(page);
  const id = fake.seed(ME, 'Store 12', { ...plan, name: 'Store 12' });
  fake.links.set(TOKEN, { project_id: id, created_at: new Date().toISOString(), created_by_email: ME, revoked: false, expires_at: new Date(Date.now() + 864e5).toISOString() });

  // Whoever has the link sees the parts list, without prices — and has nothing to order with.
  const visitor = await page.context().newPage();
  await fake.install(visitor);
  await visitor.goto(`/?share=${TOKEN}`);
  await expect(visitor.getByTestId('cloud-banner')).toContainText('view only');
  await expect(visitor.getByRole('button', { name: 'Export parts list (CSV)' })).toBeVisible();
  await expect(visitor.getByRole('button', { name: 'Order for the supplier…' })).toHaveCount(0);

  await signIn(page, ME);
  await page.getByRole('button', { name: 'Cloud', exact: true }).click();
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('dialog', { name: 'Cloud plans' }).getByRole('listitem').filter({ hasText: 'Store 12' }).getByRole('button', { name: 'Open' }).click();
  await expect(page.getByRole('dialog', { name: 'Cloud plans' })).toBeHidden();

  // Not approved yet.
  await openOrder(page);
  await expect(page.getByTestId('order-approval')).toHaveText('This plan is not approved yet. The order says so.');
  expect(fs.readFileSync((await download(page, 'Spreadsheet (CSV)')).file, 'utf8')).toContain('Approval;Not approved');
  await page.keyboard.press('Escape');

  // Approved on the link.
  await visitor.getByTestId('approve-button').click();
  const approving = visitor.getByRole('complementary', { name: 'Approval' });
  await approving.getByLabel('Your name').fill('Anna Berg');
  await approving.getByRole('button', { name: 'Approve this plan' }).click();
  await expect(approving.getByTestId('approved-note')).toBeVisible();
  await visitor.close();
  await page.reload();
  await expect(page.getByTestId('cloud-status')).toBeVisible();
  await openOrder(page);
  await expect(page.getByTestId('order-approval')).toHaveText(/^Approved by Anna Berg, \d+ \w+ \d{4}, \d\d:\d\d \(version \d+\)\. The order says so\.$/);
  const sheet = (await pdfText((await download(page, 'Order sheet (PDF)')).file)).join(' ');
  expect(sheet).toMatch(/Approved by Anna Berg, \d+ \w+ \d{4}, \d\d:\d\d \(version \d+\)/);
  expect(sheet).toContain('Store 12');
  await page.keyboard.press('Escape');

  // Changed after that: the order follows the plan as it is, and says so.
  await place(page, 'Floor Rack 700', room.minX + 6000, room.minY + 3500);
  await page.keyboard.press('Escape');
  await openOrder(page);
  await expect(page.getByTestId('order-approval')).toContainText('Changed since it was approved by Anna Berg');
  await expect(page.getByTestId('order-summary')).toContainText('2 lines · 2 units');
  expect(fs.readFileSync((await download(page, 'Spreadsheet (CSV)')).file, 'utf8')).toMatch(/Approval;Changed since it was approved by Anna Berg/);
  expect(errors.filter((e) => !/status of 4\d\d/.test(e))).toEqual([]);
});
