import { test, expect, type Page } from '@playwright/test';
import { canvas, drawRoom, openFresh, place, saved, toScreen, trackErrors } from './helpers';

const panel = (page: Page) => page.getByTestId('details-panel');

test('a pillar and a box can be round: in the plan, in 3D and in what they measure', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const room = await drawRoom(page);

  // A pillar, made round: its width is its diameter.
  await page.getByRole('button', { name: '+ Pillar' }).click();
  let s = await toScreen(page, room.minX + 3000, room.minY + 3000);
  await page.mouse.click(s.x, s.y);
  await expect.poll(async () => (await saved(page)).pillars.length).toBe(1);
  await expect(panel(page)).toContainText('Structural pillar');
  await expect(page.locator('[data-round-pillar]')).toHaveCount(0);
  const before = (await saved(page)).pillars[0];
  await panel(page).getByRole('radio', { name: 'Round' }).click();
  await expect(panel(page)).toContainText('Round pillar');
  await expect(page.locator('[data-round-pillar]')).toHaveCount(1);
  let pillar = (await saved(page)).pillars[0];
  expect(pillar.shape).toBe('round');
  expect(pillar.size.depth).toBe(pillar.size.width);
  expect(pillar.size.width).toBe(before.size.width);
  // One field for its size now.
  await expect(panel(page).getByRole('spinbutton', { name: 'Width mm', exact: true })).toHaveCount(0);
  const diameter = panel(page).getByRole('spinbutton', { name: 'Diameter mm', exact: true });
  await diameter.fill('600');
  await diameter.press('Enter');
  pillar = (await saved(page)).pillars[0];
  expect([pillar.size.width, pillar.size.depth]).toEqual([600, 600]);
  // The distance to the left wall is from its outermost point: centre less radius, to the wall's inside face.
  await expect(page.locator('[data-guide="left"] text')).toHaveText(String(Math.round(pillar.position.x - 300 - (room.minX + 60))));
  // Back to rectangular, and round again by undo.
  await panel(page).getByRole('radio', { name: 'Rectangular' }).click();
  await expect(page.locator('[data-round-pillar]')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-round-pillar]')).toHaveCount(1);

  // A box (a placeholder that is not from the catalog) the same way.
  await page.getByRole('button', { name: '+ Box' }).click();
  s = await toScreen(page, room.minX + 6500, room.minY + 3500);
  await page.mouse.click(s.x, s.y);
  await expect.poll(async () => (await saved(page)).inventory.length).toBe(1);
  await panel(page).getByRole('radio', { name: 'Round' }).click();
  await expect(page.locator('[data-round-box]')).toHaveCount(1);
  const box = (await saved(page)).inventory[0];
  expect(box.shape).toBe('round');
  expect(box.size.depth).toBe(box.size.width);
  await expect(panel(page).getByRole('spinbutton', { name: 'Diameter mm', exact: true })).toHaveValue(String(box.size.width));
  // A catalog fixture has its own shape: nothing to choose.
  await place(page, 'Floor Rack 1400', room.minX + 2500, room.minY + 5500);
  await expect(panel(page).getByRole('radio', { name: 'Round' })).toHaveCount(0);

  // In 3D they are there as well, with nothing going wrong.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '3D View' }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForTimeout(1500);
  expect(errors).toEqual([]);
});

test('the distances round a selected fixture can be typed: it moves so that they are exactly that', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const room = await drawRoom(page);
  const rack = await place(page, 'Floor Rack 1400', room.minX + 7500, room.minY + 3500);
  await page.getByRole('button', { name: '+ Box' }).click();
  const s = await toScreen(page, room.minX + 3000, room.minY + 3500);
  await page.mouse.click(s.x, s.y);
  await expect.poll(async () => (await saved(page)).inventory.length).toBe(2);
  const box = async () => (await saved(page)).inventory[1] as { position: { x: number; y: number }; size: { width: number; depth: number } };
  const start = await box();
  const field = page.getByTestId('guide-field');
  const number = (side: string) => page.locator(`[data-guide="${side}"] [data-dimension-field]`);
  const shown = (side: string) => page.locator(`[data-guide="${side}"] text`);
  const leftGap = async () => (await box()).position.x - (await box()).size.width / 2 - (room.minX + 60);
  const topGap = async () => (await box()).position.y - (await box()).size.depth / 2 - (room.minY + 60);

  // To the left wall: a click on the number, the distance, Enter.
  await expect(shown('left')).toHaveText(String(Math.round(await leftGap())));
  await number('left').click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(String(Math.round(await leftGap())));
  await field.fill('500');
  await field.press('Enter');
  await expect(field).toHaveCount(0);
  expect(await leftGap()).toBeCloseTo(500, 6);
  expect((await box()).position.y).toBe(start.position.y);
  await expect(shown('left')).toHaveText('500');
  // It is still the one selected, with its panel.
  await expect(panel(page).getByRole('textbox', { name: 'Name' })).toHaveValue('Display table');

  // To the wall above; leaving the field sets it too.
  await number('up').click();
  await field.fill('750');
  await panel(page).getByRole('textbox', { name: 'Name' }).click();
  await expect(field).toHaveCount(0);
  expect(await topGap()).toBeCloseTo(750, 6);
  expect(await leftGap()).toBeCloseTo(500, 6);

  // Up to the rack beside it, once it stands level with it: 900 between them.
  await number('down').click();
  await field.fill(String(Math.round(room.maxY - 60 - (rack.position.y + (await box()).size.depth / 2))));
  await field.press('Enter');
  expect((await box()).position.y).toBeCloseTo(rack.position.y, 0);
  await number('right').click();
  await field.fill('900');
  await field.press('Enter');
  const now = await box();
  expect(rack.position.x - rack.size.width / 2 - (now.position.x + now.size.width / 2)).toBeCloseTo(900, 6);
  await expect(shown('right')).toHaveText('900');

  // Each is one step to undo; Esc, or what is not a distance, changes nothing.
  await page.keyboard.press('Control+z');
  await expect(shown('right')).not.toHaveText('900');
  const kept = await box();
  await number('left').click();
  await field.fill('123');
  await field.press('Escape');
  await expect(field).toHaveCount(0);
  await number('left').click();
  await field.fill('nonsense');
  await field.press('Enter');
  await expect(field).toHaveCount(0);
  expect(await box()).toEqual(kept);
  // And the box is still selected: a click on a number is not a click on the plan.
  await expect(panel(page).getByRole('textbox', { name: 'Name' })).toHaveValue('Display table');
  await expect(canvas(page).locator('[data-guide]')).not.toHaveCount(0);
  expect(errors).toEqual([]);
});
