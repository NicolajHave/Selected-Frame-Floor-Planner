import { test, expect, type Page } from '@playwright/test';
import { canvas, drawRoom, openFresh, saved, toScreen, trackErrors } from './helpers';

const panel = (page: Page) => page.getByTestId('details-panel');
const room = async (page: Page) => (await saved(page)).room;

test('"Draw area" with a room already drawn adds a corner to it; starting over is asked for', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const box = await drawRoom(page); // ≈ 10 × 7 m
  // A door, to see that nothing is thrown away.
  await page.getByTitle('Place Door', { exact: true }).click();
  const door = await toScreen(page, box.minX + 7000, box.minY + 100);
  await page.mouse.click(door.x, door.y);
  await expect.poll(async () => (await room(page)).openings.length).toBe(1);

  // Draw area: the room stays, and the planner waits for a click on a wall.
  await page.getByRole('button', { name: 'Draw area' }).click();
  await expect(page.getByTestId('add-corner-panel')).toContainText('Click a wall to add a corner there');
  expect((await room(page)).corners).toHaveLength(4);
  expect((await room(page)).openings).toHaveLength(1);

  // Near a wall the spot shows; a click there is the new corner, on the wall's own line.
  const spot = await toScreen(page, box.minX + 3040, box.minY + 180);
  await page.mouse.move(spot.x, spot.y);
  await expect(page.locator('[data-corner-preview]')).toHaveCount(1);
  await page.mouse.click(spot.x, spot.y);
  let r = await room(page);
  expect(r.corners).toHaveLength(5);
  expect(r.corners[1].point).toEqual({ x: box.minX + 3000, y: box.minY });
  expect(r.openings).toHaveLength(1);
  // It is selected, to drag into place; the tool is put down.
  await expect(panel(page)).toContainText('Corner');
  await expect(page.getByTestId('add-corner-panel')).toHaveCount(0);

  // The corner's own panel has the button too. A click nowhere near a wall adds nothing and says what to do.
  await panel(page).getByRole('button', { name: 'Add a corner' }).click();
  await expect(page.getByTestId('add-corner-panel')).toBeVisible();
  const middle = await toScreen(page, box.minX + 5000, box.minY + 3500);
  await page.mouse.click(middle.x, middle.y);
  await expect(page.getByRole('status')).toContainText('Click on a wall to add a corner there.');
  expect((await room(page)).corners).toHaveLength(5);
  const right = await toScreen(page, box.maxX, box.minY + 2000);
  await page.mouse.click(right.x, right.y);
  r = await room(page);
  expect(r.corners).toHaveLength(6);
  expect(r.corners.some((c: { point: { x: number; y: number } }) => c.point.x === box.maxX && c.point.y === box.minY + 2000)).toBe(true);

  // The banner is one short line above the room: the top wall right under it can be clicked (and a click on the banner's text goes through it).
  await page.getByRole('button', { name: 'Draw area' }).click();
  const banner = (await page.getByTestId('add-corner-panel').boundingBox())!;
  const under = { x: banner.x + 30, y: (await toScreen(page, 0, box.minY)).y };
  await page.mouse.click(under.x, under.y);
  expect((await room(page)).corners).toHaveLength(7);
  await page.keyboard.press('Control+z');
  expect((await room(page)).corners).toHaveLength(6);

  // Esc puts the tool down without adding anything.
  await page.getByRole('button', { name: 'Draw area' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('add-corner-panel')).toHaveCount(0);
  expect((await room(page)).corners).toHaveLength(6);

  // Starting over is there, as a choice: asked first, and undone with Undo.
  await page.getByRole('button', { name: 'Draw area' }).click();
  page.once('dialog', (d) => void d.dismiss());
  await page.getByRole('button', { name: 'Start over instead' }).click();
  expect((await room(page)).corners).toHaveLength(6);
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Start over instead' }).click();
  r = await room(page);
  expect([r.corners.length, r.closed, r.openings.length]).toEqual([0, false, 0]);
  await page.keyboard.press('Control+z');
  r = await room(page);
  expect([r.corners.length, r.closed, r.openings.length]).toEqual([6, true, 1]);
  expect(errors).toEqual([]);
});

test('a room that is not closed yet is gone on with, not begun again', async ({ page }) => {
  await openFresh(page);
  await page.getByRole('button', { name: 'Draw area' }).click();
  const c = (await canvas(page).boundingBox())!;
  await page.mouse.click(c.x + 300, c.y + 300);
  await page.mouse.click(c.x + 600, c.y + 300);
  expect((await room(page)).corners).toHaveLength(2);
  // Another tool in between, then back.
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('button', { name: 'Draw area' }).click();
  expect((await room(page)).corners).toHaveLength(2);
  await page.mouse.click(c.x + 600, c.y + 500);
  expect((await room(page)).corners).toHaveLength(3);
});

test('a corner is rounded with a radius; the curve says how long it is', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const box = await drawRoom(page);
  // The bottom right corner.
  const corner = await toScreen(page, box.maxX, box.maxY);
  await page.mouse.click(corner.x, corner.y);
  await expect(panel(page)).toContainText('Round the corner');
  const radius = panel(page).getByRole('spinbutton', { name: 'Radius mm', exact: true });
  // Too large for the walls: it says what the largest is, and changes nothing.
  await radius.fill('9000');
  await radius.press('Enter');
  await panel(page).getByRole('button', { name: 'Round it' }).click();
  await expect(page.getByRole('status')).toContainText('The largest that fits is 6.900 mm');
  expect((await room(page)).corners).toHaveLength(4);
  await page.getByRole('button', { name: 'Dismiss' }).click();

  await radius.fill('1000');
  await radius.press('Enter');
  await panel(page).getByRole('button', { name: 'Round it' }).click();
  const r = await room(page);
  expect(r.corners).toHaveLength(5);
  // The curve leaves each wall a radius from where the corner was.
  const pts = r.corners.map((c: { point: { x: number; y: number } }) => [Math.round(c.point.x), Math.round(c.point.y)]);
  expect(pts).toContainEqual([box.maxX, box.maxY - 1000]);
  expect(pts).toContainEqual([box.maxX - 1000, box.maxY]);
  const curves = Object.values(r.walls as Record<string, { curve?: number }>).map((w) => w.curve ?? 0).filter(Boolean);
  expect(curves).toHaveLength(1);
  expect(curves[0]).toBeCloseTo(1000 * (1 - Math.SQRT1_2), 1);

  // The curve is selected: its radius, and how long it is along the curve — a quarter circle.
  await expect(panel(page).getByTestId('wall-move')).toBeVisible();
  await expect(panel(page).getByRole('spinbutton', { name: 'Radius mm', exact: true })).toHaveValue('1000');
  await expect(panel(page).getByTestId('wall-arc')).toContainText('Along the curve1.571 mm');
  await expect(panel(page).getByTestId('wall-arc')).toContainText('Turns through90°');
  // And on the plan.
  await expect(page.locator('svg text', { hasText: '⌒' })).toHaveText('⌒ 1.57 m · R 1.00 m');
  await expect(page.locator('[data-wall][data-curved]')).toHaveCount(1);

  // The same curve by its radius: twice the radius between the same two corners is a flatter curve.
  const wallRadius = panel(page).getByRole('spinbutton', { name: 'Radius mm', exact: true });
  await wallRadius.fill('2000');
  await wallRadius.press('Enter');
  await expect(panel(page).getByTestId('wall-curve')).toContainText('radius');
  await expect(panel(page).getByRole('spinbutton', { name: 'Radius mm', exact: true })).toHaveValue('2000');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect((await room(page)).corners).toHaveLength(4);
  expect(errors).toEqual([]);
});

test('a note asked for in the 3D view is written on the plan: the plan comes up for it', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const box = await drawRoom(page);
  await page.getByRole('button', { name: '3D View' }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: '+ Note' }).click();
  await expect(page.getByRole('button', { name: '2D Plan' })).toHaveAttribute('aria-pressed', 'true');
  const at = await toScreen(page, box.minX + 4000, box.minY + 3000);
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await saved(page)).annotations?.length ?? 0).toBe(1);
  expect(errors).toEqual([]);
});
