import { test, expect, type Page } from '@playwright/test';
import { deg, drawRoom, openFresh, place, saved, toScreen, trackErrors } from './helpers';

const count = (page: Page) => page.getByTestId('group-count');
const panel = (page: Page) => page.getByTestId('details-panel');
const inventory = async (page: Page) => (await saved(page)).inventory as { id: string; name: string; position: { x: number; y: number }; rotation: number; groupId?: string; locked?: boolean }[];

async function dragOnPlan(page: Page, from: { x: number; y: number }, by: { x: number; y: number }) {
  const a = await toScreen(page, from.x, from.y);
  const b = await toScreen(page, from.x + by.x, from.y + by.y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}

test('grouped fixtures are selected, moved, turned and copied as one', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const room = await drawRoom(page);
  const a = await place(page, 'Floor Rack 1400', room.minX + 2500, room.minY + 3000);
  const b = await place(page, 'Floor Rack 1400', room.minX + 5000, room.minY + 3600);
  const c = await place(page, 'Floor Rack 700', room.minX + 7800, room.minY + 4400);
  await page.keyboard.press('Escape');
  const click = async (p: { x: number; y: number }, opts: { shift?: boolean } = {}) => {
    const s = await toScreen(page, p.x, p.y);
    if (opts.shift) await page.keyboard.down('Shift');
    await page.mouse.click(s.x, s.y);
    if (opts.shift) await page.keyboard.up('Shift');
  };

  // Two selected together are made a group.
  await click(a.position, { shift: true });
  await click(b.position, { shift: true });
  await expect(count(page)).toHaveText('2 selected');
  await expect(page.locator('[data-group-box]')).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Group', exact: true }).click();
  await expect(page.getByTestId('group-state')).toContainText('move, turn and copy as one');
  await expect(page.locator('[data-group-box]')).toBeVisible();
  let inv = await inventory(page);
  expect(inv[0]!.groupId).toBeTruthy();
  expect(inv[1]!.groupId).toBe(inv[0]!.groupId);
  expect(inv[2]!.groupId).toBeUndefined();

  // From then on a click on one takes both, and a drag moves both — the third stays.
  await page.keyboard.press('Escape');
  await expect(count(page)).toHaveCount(0);
  await click(a.position);
  await expect(count(page)).toHaveText('2 selected');
  await page.keyboard.press('Escape');
  await dragOnPlan(page, b.position, { x: 800, y: 400 });
  inv = await inventory(page);
  expect(inv[0]!.position.x - a.position.x).toBeCloseTo(800, -1);
  expect(inv[1]!.position.x - b.position.x).toBeCloseTo(800, -1);
  expect(inv[1]!.position.y - b.position.y).toBeCloseTo(400, -1);
  expect(inv[2]!.position).toEqual(c.position);
  // One undo step for the drag; the group is still a group.
  await page.keyboard.press('Control+z');
  inv = await inventory(page);
  expect(inv[0]!.position).toEqual(a.position);
  expect(inv[0]!.groupId).toBeTruthy();

  // R turns the group as one piece, round its middle.
  await click(a.position);
  await page.keyboard.press('r');
  inv = await inventory(page);
  expect(deg(inv[0]!.rotation)).toBe(90);
  expect(deg(inv[1]!.rotation)).toBe(90);
  expect(inv[0]!.position).not.toEqual(a.position);
  await page.keyboard.press('Control+z');

  // One of the group opened on its own: its own panel says where it belongs, and leads back.
  await click(a.position);
  await page.getByTestId('group-members').getByRole('button').first().click();
  await expect(page.getByTestId('group-note')).toContainText('One of a group of 2');
  await expect(count(page)).toHaveCount(0);
  // Even then a drag takes the whole group.
  await dragOnPlan(page, a.position, { x: 0, y: 500 });
  inv = await inventory(page);
  expect(inv[0]!.position.y - a.position.y).toBeCloseTo(500, -1);
  expect(inv[1]!.position.y - b.position.y).toBeCloseTo(500, -1);
  await page.keyboard.press('Control+z');
  await expect(count(page)).toHaveText('2 selected');

  // Shift-click takes the whole group in or out of a selection.
  await page.keyboard.press('Escape');
  await click(c.position);
  await click(a.position, { shift: true });
  await expect(count(page)).toHaveText('3 selected');
  await click(b.position, { shift: true });
  await expect(count(page)).toHaveCount(0); // only the third is left

  // A copy of the group is a group of its own.
  await click(a.position);
  await page.keyboard.press('Control+d');
  inv = await inventory(page);
  expect(inv).toHaveLength(5);
  expect(inv[3]!.groupId).toBeTruthy();
  expect(inv[3]!.groupId).toBe(inv[4]!.groupId);
  expect(inv[3]!.groupId).not.toBe(inv[0]!.groupId);
  await page.keyboard.press('Control+z');

  // With one of them locked the group stays where it is, all of it.
  await click(a.position);
  await panel(page).getByRole('button', { name: 'Lock all', exact: true }).click();
  await page.getByTestId('group-members').getByRole('button').nth(1).click();
  await panel(page).getByRole('button', { name: 'Fixture locked — unlock' }).click();
  await dragOnPlan(page, b.position, { x: 600, y: 0 });
  inv = await inventory(page);
  expect(inv[0]!.position).toEqual(a.position);
  expect(inv[1]!.position).toEqual(b.position);
  await expect(page.getByText('A group with a locked object in it stays in place as a whole.')).toBeVisible();
  await click(a.position);
  await panel(page).getByRole('button', { name: 'Unlock all', exact: true }).click();

  // Ctrl+Shift+G takes it apart: each moves alone again. Ctrl+G groups; undo brings a group back.
  await page.keyboard.press('Control+Shift+g');
  inv = await inventory(page);
  expect(inv.map((i) => i.groupId)).toEqual([undefined, undefined, undefined]);
  await expect(count(page)).toHaveText('2 selected'); // still selected, now loose
  await page.keyboard.press('Escape');
  await click(a.position);
  await expect(count(page)).toHaveCount(0);
  await page.keyboard.press('Control+z');
  expect((await inventory(page))[0]!.groupId).toBeTruthy();

  // The right-click menu has both.
  await page.keyboard.press('Escape');
  const s = await toScreen(page, a.position.x, a.position.y);
  await page.mouse.click(s.x, s.y, { button: 'right' });
  await expect(page.getByRole('menuitem', { name: /Ungroup/ })).toBeVisible();
  await page.getByRole('menuitem', { name: /Ungroup/ }).click();
  expect((await inventory(page)).every((i) => !i.groupId)).toBe(true);

  // Removing one of a group of two leaves no group behind.
  await page.keyboard.press('Control+z');
  await click(a.position);
  await page.getByTestId('group-members').getByRole('button').first().click();
  await page.keyboard.press('Delete');
  inv = await inventory(page);
  expect(inv).toHaveLength(2);
  expect(inv.every((i) => !i.groupId)).toBe(true);
  expect(errors).toEqual([]);
});

test('3D view: several are selected and moved together, and a group moves as one', async ({ page }) => {
  test.slow();
  const errors = trackErrors(page);
  await openFresh(page);
  await drawRoom(page);
  await page.getByRole('button', { name: '3D View' }).click();
  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(1500); // first WebGL frames

  const cb = (await canvas.boundingBox())!;
  const at = (fx: number, fy: number) => ({ x: cb.x + cb.width * fx, y: cb.y + cb.height * fy });
  const spots = [at(0.4, 0.62), at(0.58, 0.62), at(0.5, 0.78)];
  for (const [i, s] of spots.entries()) {
    await page.getByTitle('Place Tall Oak Podium', { exact: true }).click();
    await page.mouse.click(s.x, s.y);
    await expect.poll(async () => (await inventory(page)).length).toBe(i + 1);
  }
  await page.waitForTimeout(800); // the models load, so the ray hits them
  const before = await inventory(page);
  // A press a little above where it stands hits the podium itself.
  const on = (i: number) => ({ x: spots[i]!.x, y: spots[i]!.y - 10 });
  const drag = async (from: { x: number; y: number }, dx: number, dy: number) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + (dx * i) / 10, from.y + (dy * i) / 10);
    await page.mouse.up();
  };
  const moved = async (was: typeof before) => (await inventory(page)).map((it, i) => ({ dx: it.position.x - was[i]!.position.x, dy: it.position.y - was[i]!.position.y }));

  // Shift-click two of the three (the one placed last is still selected: let go of it first).
  await page.keyboard.press('Escape');
  await page.keyboard.down('Shift');
  await page.mouse.click(on(0).x, on(0).y);
  await page.mouse.click(on(1).x, on(1).y);
  await page.keyboard.up('Shift');
  await expect(count(page)).toHaveText('2 selected');

  // Drag one of them: both go, by the same amount; the third stays.
  await drag(on(1), 90, 25);
  let d = await moved(before);
  expect(Math.hypot(d[1]!.dx, d[1]!.dy)).toBeGreaterThan(300);
  expect(d[0]!.dx).toBeCloseTo(d[1]!.dx, 0);
  expect(d[0]!.dy).toBeCloseTo(d[1]!.dy, 0);
  expect(d[2]).toEqual({ dx: 0, dy: 0 });
  // One undo step for the whole drag.
  await page.keyboard.press('Control+z');
  expect(await inventory(page)).toEqual(before);
  await expect(count(page)).toHaveText('2 selected');

  // Grouped, a plain click on one of them is enough.
  await page.keyboard.press('Control+g');
  await expect(page.getByTestId('group-state')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(count(page)).toHaveCount(0);
  await drag(on(0), -60, 30);
  await expect(count(page)).toHaveText('2 selected');
  d = await moved(before);
  expect(Math.hypot(d[0]!.dx, d[0]!.dy)).toBeGreaterThan(200);
  expect(d[1]!.dx).toBeCloseTo(d[0]!.dx, 0);
  expect(d[1]!.dy).toBeCloseTo(d[0]!.dy, 0);
  expect(d[2]).toEqual({ dx: 0, dy: 0 });
  await page.keyboard.press('Control+z');

  // Shift-drag on the empty floor draws a box: what shows inside it joins the selection.
  await page.keyboard.press('Escape');
  const from = at(0.26, 0.5);
  const to = at(0.72, 0.9);
  await page.keyboard.down('Shift');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await expect(page.locator('[data-marquee-3d]')).toBeVisible();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(page.locator('[data-marquee-3d]')).toHaveCount(0);
  await expect(count(page)).toHaveText('3 selected');
  // The view is where it was: the same press still finds the same podium.
  await page.keyboard.press('Escape');
  await page.mouse.click(on(2).x, on(2).y);
  await expect(panel(page).getByRole('textbox', { name: 'Name' })).toHaveValue('Tall Oak Podium');
  await expect(count(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});
