import { test, expect, type Page } from '@playwright/test';
import { drawRoom, openFresh, place, saved, toScreen, trackErrors } from './helpers';

type P = { x: number; y: number };
const corners = async (page: Page): Promise<[number, number][]> =>
  (await saved(page)).room.corners.map((c: { point: P }) => [c.point.x, c.point.y]);

/** Press at one place on the plan (mm) and let go at another, moving in steps as a hand does. */
async function drag(page: Page, from: P, to: P) {
  const a = await toScreen(page, from.x, from.y);
  const b = await toScreen(page, to.x, to.y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
  await page.mouse.up();
}

test('drag a wall in or out: it stays parallel, its neighbours follow, and what stands against it goes with it', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const r = await drawRoom(page);
  const panel = page.locator('aside').last();
  // Where the wall is taken hold of: clear of the rack and of the window in its middle.
  const mid = r.minX + 8000;

  // A rack flush against the top wall, and a window in that wall.
  const rack = await place(page, 'Floor Rack 1400', r.minX + 2500, r.minY + 3000);
  const face = r.minY + (await saved(page)).room.wallThickness / 2;
  await drag(page, rack.position, { x: rack.position.x, y: face + rack.size.depth / 2 + 100 });
  const flush = (await saved(page)).inventory[0].position;
  expect(flush.y - rack.size.depth / 2).toBeCloseTo(face, 0);
  await page.keyboard.press('Escape');

  // A click on the wall only selects it.
  const top = await toScreen(page, mid, r.minY);
  await page.mouse.click(top.x, top.y);
  await expect(panel).toContainText('Wall 1');
  expect(await corners(page)).toEqual([[r.minX, r.minY], [r.maxX, r.minY], [r.maxX, r.maxY], [r.minX, r.maxY]]);
  await page.getByRole('button', { name: '+ Window' }).click();
  await page.getByRole('button', { name: 'On wall 1' }).click();
  const window = (await saved(page)).room.openings[0];
  const before = await saved(page);

  // Dragged 500 mm up the plan: out of the room.
  await drag(page, { x: mid, y: r.minY }, { x: mid, y: r.minY - 500 });
  expect(await corners(page)).toEqual([[r.minX, r.minY - 500], [r.maxX, r.minY - 500], [r.maxX, r.maxY], [r.minX, r.maxY]]);
  let p = await saved(page);
  expect(p.inventory[0].position).toEqual({ x: flush.x, y: flush.y - 500 });
  expect(p.room.openings[0]).toEqual(window);
  // It is still the wall selected, 500 mm further out; the walls beside it are that much longer.
  await expect(panel).toContainText('Wall 1');
  await expect(page.getByRole('spinbutton', { name: 'Length mm' })).toHaveValue(String(r.maxX - r.minX));
  const right = await toScreen(page, r.maxX, r.minY + 2000);
  await page.mouse.click(right.x, right.y);
  await expect(page.getByRole('spinbutton', { name: 'Length mm' })).toHaveValue(String(r.maxY - r.minY + 500));

  // All of it was one step.
  await page.keyboard.press('Control+z');
  p = await saved(page);
  expect(p.room).toEqual(before.room);
  expect(p.inventory).toEqual(before.inventory);

  // Inwards, with the rack and past the grid: Alt leaves the grid out of it.
  await page.keyboard.down('Alt');
  await drag(page, { x: mid, y: r.minY }, { x: mid, y: r.minY + 730 });
  await page.keyboard.up('Alt');
  const moved = (await corners(page))[0]![1] - r.minY;
  expect(moved).toBeGreaterThan(700);
  expect(moved).toBeLessThan(760);
  expect(moved % 100).not.toBe(0);
  expect((await saved(page)).inventory[0].position.y).toBeCloseTo(flush.y + moved, 6);
  await page.keyboard.press('Control+z');

  // A typed distance, from the wall's panel: out, then in again twice.
  await page.mouse.click(right.x, right.y);
  await expect(panel).toContainText('Wall 2');
  const move = page.getByTestId('wall-move');
  await move.getByRole('spinbutton', { name: 'Distance mm' }).fill('250');
  await move.getByRole('spinbutton', { name: 'Distance mm' }).press('Enter');
  await move.getByRole('button', { name: 'Out', exact: true }).click();
  expect((await corners(page))[1]).toEqual([r.maxX + 250, r.minY]);
  await move.getByRole('button', { name: 'In', exact: true }).click();
  await move.getByRole('button', { name: 'In', exact: true }).click();
  expect(await corners(page)).toEqual([[r.minX, r.minY], [r.maxX - 250, r.minY], [r.maxX - 250, r.maxY], [r.minX, r.maxY]]);
  await expect(panel).toContainText('Wall 2');
  expect(errors).toEqual([]);
});

test('a stretch of a straight wall is dragged out as a bay; a double-click still adds a corner', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const r = await drawRoom(page);
  const panel = page.locator('aside').last();

  // Two corners on the top wall, by double-clicking it.
  for (const x of [r.minX + 3000, r.minX + 7000]) {
    const s = await toScreen(page, x, r.minY);
    await page.mouse.dblclick(s.x, s.y);
  }
  expect(await corners(page)).toEqual([[r.minX, r.minY], [r.minX + 3000, r.minY], [r.minX + 7000, r.minY], [r.maxX, r.minY], [r.maxX, r.maxY], [r.minX, r.maxY]]);
  await page.keyboard.press('Escape');

  // The stretch between them, dragged 800 mm out: the two corners stay, and it stands out square.
  await drag(page, { x: r.minX + 5000, y: r.minY }, { x: r.minX + 5000, y: r.minY - 800 });
  expect(await corners(page)).toEqual([
    [r.minX, r.minY],
    [r.minX + 3000, r.minY],
    [r.minX + 3000, r.minY - 800],
    [r.minX + 7000, r.minY - 800],
    [r.minX + 7000, r.minY],
    [r.maxX, r.minY],
    [r.maxX, r.maxY],
    [r.minX, r.maxY],
  ]);
  // The wall that was dragged is the one selected: now the third.
  await expect(panel).toContainText('Wall 3');
  await expect(page.getByRole('spinbutton', { name: 'Length mm' })).toHaveValue('4000');

  // Dragged on, it is the same bay, deeper: no more corners are added.
  await drag(page, { x: r.minX + 5000, y: r.minY - 800 }, { x: r.minX + 5000, y: r.minY - 1200 });
  expect((await corners(page))[2]).toEqual([r.minX + 3000, r.minY - 1200]);
  expect(await corners(page)).toHaveLength(8);
  // Dragged back into line with the wall, the bay is gone: the two corners are what is left.
  await drag(page, { x: r.minX + 5000, y: r.minY - 1200 }, { x: r.minX + 5000, y: r.minY + 300 });
  expect(await corners(page)).toEqual([[r.minX, r.minY], [r.minX + 3000, r.minY], [r.minX + 7000, r.minY], [r.maxX, r.minY], [r.maxX, r.maxY], [r.minX, r.maxY]]);
  await expect(panel).toContainText('Wall 2');
  // Each drag was one step.
  await page.keyboard.press('Control+z');
  expect(await corners(page)).toHaveLength(8);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await corners(page)).toHaveLength(6);

  // Locked, the floor plan stays as it is, and says why.
  await page.getByRole('button', { name: 'Lock floor plan' }).click();
  await drag(page, { x: r.minX + 5000, y: r.minY }, { x: r.minX + 5000, y: r.minY - 800 });
  expect(await corners(page)).toHaveLength(6);
  await expect(page.getByText(/floor plan is locked/i).first()).toBeVisible();
  expect(errors).toEqual([]);
});
