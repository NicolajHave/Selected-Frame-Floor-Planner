import { test, expect, type Page } from '@playwright/test';
import { canvas, deg, drawRoom, openFresh, place, saved, toScreen, trackErrors } from './helpers';

type Item = { id: string; name: string; position: { x: number; y: number }; size: { width: number; depth: number; height: number }; rotation: number };
const inventory = async (page: Page) => (await saved(page)).inventory as Item[];
const panel = (page: Page) => page.getByTestId('details-panel');

/** Drags from one plan point to another, in steps, and lets go. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, opts: { hold?: () => Promise<void> } = {}) {
  const a = await toScreen(page, from.x, from.y);
  const b = await toScreen(page, to.x, to.y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await opts.hold?.();
  await page.mouse.up();
}

test('a floor rack moved against a wall turns to lie along it, unless that is switched off', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const room = await drawRoom(page);
  const rack = await place(page, 'Floor Rack 1400', room.minX + 4000, room.minY + 3500);
  expect(deg(rack.rotation)).toBe(0);
  const tick = page.getByTestId('turn-to-wall').getByRole('checkbox');
  await expect(tick).toBeChecked();

  // Its end comes up to the left wall (a wall down the plan): it turns to 90°.
  await drag(page, rack.position, { x: room.minX + 60 + 655 + 60, y: rack.position.y });
  let [now] = await inventory(page);
  expect(deg(now!.rotation)).toBe(90);
  // Taken on to the wall, it stands flush along it.
  await drag(page, now!.position, { x: room.minX + 60 + 250 + 80, y: now!.position.y });
  [now] = await inventory(page);
  expect(now!.position.x).toBeCloseTo(room.minX + 60 + 250, 0);
  expect(deg(now!.rotation)).toBe(90);
  // Along the wall it keeps its turn; up against the top wall (a wall across the plan) it turns back to 0°.
  await drag(page, now!.position, { x: room.minX + 3000, y: room.minY + 60 + 655 + 60 });
  [now] = await inventory(page);
  expect(deg(now!.rotation)).toBe(0);
  // One step to undo, turn and all.
  await page.keyboard.press('Control+z');
  expect(deg((await inventory(page))[0]!.rotation)).toBe(90);
  await page.keyboard.press('Control+y');

  // Switched off: it stays as it is turned, and stands against the wall end on.
  await tick.uncheck();
  [now] = await inventory(page);
  await drag(page, now!.position, { x: room.minX + 60 + 655 + 60, y: room.minY + 3500 });
  [now] = await inventory(page);
  expect(deg(now!.rotation)).toBe(0);
  expect(now!.position.x).toBeCloseTo(room.minX + 60 + 655, 0);
  // That is remembered in this browser.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Draw area' })).toBeVisible();
  const s = await toScreen(page, now!.position.x, now!.position.y);
  await page.mouse.click(s.x, s.y);
  await expect(tick).not.toBeChecked();
  await tick.check();
  // A table has no such turn: nothing to switch.
  await place(page, 'Volume Table', room.minX + 6000, room.minY + 4500);
  await expect(page.getByTestId('turn-to-wall')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a row sets its own spacing: the third falls in with the first two', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const room = await drawRoom(page);
  const a = await place(page, 'Floor Rack 1400', room.minX + 3000, room.minY + 1500);
  const b = await place(page, 'Floor Rack 1400', room.minX + 3000, room.minY + 2600);
  // The second is put 169 mm under the first, by typing the distance.
  await page.locator('[data-guide="up"] [data-dimension-field]').click();
  await page.getByTestId('guide-field').fill('169');
  await page.getByTestId('guide-field').press('Enter');
  let inv = await inventory(page);
  expect(inv[1]!.position.y - 250 - (inv[0]!.position.y + 250)).toBeCloseTo(169, 6);
  expect(b.position.x).toBe(a.position.x);

  // A third, let go about there: it falls into the same 169, and both gaps are shown while it is held.
  const c = await place(page, 'Floor Rack 1400', room.minX + 3040, room.minY + 5200);
  const want = inv[1]!.position.y + 250 + 169 + 250;
  await drag(page, c.position, { x: c.position.x, y: want + 45 }, {
    hold: async () => {
      await expect(canvas(page).locator('[data-snap="gap"]')).toHaveCount(2);
      await expect(canvas(page).locator('[data-snap="gap"] text').first()).toHaveText('169');
      await expect(canvas(page).locator('[data-snap="gap"] text').last()).toHaveText('169');
    },
  });
  inv = await inventory(page);
  expect(inv[2]!.position.y).toBeCloseTo(want, 6);
  expect(inv[2]!.position.y - 250 - (inv[1]!.position.y + 250)).toBeCloseTo(169, 6);
  // In line with them as well.
  expect(inv[2]!.position.x).toBeCloseTo(inv[1]!.position.x, 6);
  expect(errors).toEqual([]);
});

test('arrow keys move what is selected a centimetre; a wall fixture is centred on its wall from the right-click menu', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const room = await drawRoom(page);
  const rack = await place(page, 'Floor Rack 1400', room.minX + 5000, room.minY + 3500);

  // A centimetre a press; ten with Shift.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  let [now] = await inventory(page);
  expect([now!.position.x - rack.position.x, now!.position.y - rack.position.y]).toEqual([20, -10]);
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowLeft');
  [now] = await inventory(page);
  expect([now!.position.x - rack.position.x, now!.position.y - rack.position.y]).toEqual([-80, 90]);
  // Each press is a step to undo.
  await page.keyboard.press('Control+z');
  [now] = await inventory(page);
  expect([now!.position.x - rack.position.x, now!.position.y - rack.position.y]).toEqual([20, 90]);
  // With nothing selected the keys move nothing.
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowRight');
  expect((await inventory(page))[0]!.position).toEqual(now!.position);

  // A wall unit off-centre on the top wall.
  const unit = await place(page, 'Wall Unit 1400 - Shelves', room.minX + 2500, room.minY + 400);
  expect(unit.position.y).toBeCloseTo(room.minY + 60 + 517 / 2, 0);
  const s = await toScreen(page, unit.position.x, unit.position.y);
  await page.mouse.click(s.x, s.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Centre on wall 1' }).click();
  let placed = (await inventory(page))[1]!;
  expect(placed.position.x).toBeCloseTo((room.minX + room.maxX) / 2, 6);
  expect(placed.position.y).toBe(unit.position.y);
  // There already: it says so, and does nothing.
  const t = await toScreen(page, placed.position.x, placed.position.y);
  await page.mouse.click(t.x, t.y, { button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Centre on wall 1' })).toBeDisabled();
  await page.keyboard.press('Escape');
  // One step to undo.
  await page.keyboard.press('Control+z');
  placed = (await inventory(page))[1]!;
  expect(placed.position.x).toBeCloseTo(unit.position.x, 6);
  // A floor rack does not hang on a wall: nothing to centre.
  const r = await toScreen(page, now!.position.x, now!.position.y);
  await page.mouse.click(r.x, r.y, { button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /Centre on wall/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('library fixtures have the size they are made in, and no names are written over them on the plan', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const room = await drawRoom(page);
  await place(page, 'Floor Rack 1400', room.minX + 5000, room.minY + 3500);
  // Shown, not typed.
  await expect(page.getByTestId('fixed-size')).toContainText('1.310 mm');
  await expect(page.getByTestId('fixed-size')).toContainText('500 mm');
  await expect(panel(page).getByRole('spinbutton', { name: 'Width mm', exact: true })).toHaveCount(0);
  await expect(panel(page).getByRole('spinbutton', { name: 'Height mm', exact: true })).toHaveCount(0);
  await expect(panel(page)).toContainText('Only a box can be resized');
  // The plan has no text on the fixture; its name is in the panel, and under the pointer.
  await expect(canvas(page).locator('text', { hasText: 'Floor Rack 1400' })).toHaveCount(0);
  await expect(canvas(page).locator('text', { hasText: '1.31 m × 500 mm' })).toHaveCount(0);
  await expect(panel(page).getByRole('textbox', { name: 'Name' })).toHaveValue('Floor Rack 1400');
  expect(await canvas(page).locator('title').allTextContents()).toContain('Floor Rack 1400');

  // A box is still any size.
  await page.getByRole('button', { name: '+ Box' }).click();
  const s = await toScreen(page, room.minX + 2500, room.minY + 5000);
  await page.mouse.click(s.x, s.y);
  await expect.poll(async () => (await inventory(page)).length).toBe(2);
  const width = panel(page).getByRole('spinbutton', { name: 'Width mm', exact: true });
  await width.fill('1500');
  await width.press('Enter');
  expect((await inventory(page))[1]!.size.width).toBe(1500);
  await expect(canvas(page).locator('text', { hasText: 'Display table' })).toHaveCount(0);
  expect(errors).toEqual([]);
});
