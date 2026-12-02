import { test, expect, type Page } from '@playwright/test';
import { drawRoom, openFresh, place, saved, toScreen, trackErrors } from './helpers';
import { exportPdf, pageWith, pdfText } from './pdf';

const panel = (page: Page) => page.getByTestId('details-panel');
const zones = async (page: Page) => (await saved(page)).zones ?? [];

/** Drags out a floor zone from one plan point to another. */
async function dragZone(page: Page, x0: number, y0: number, x1: number, y1: number) {
  await page.getByRole('button', { name: '+ Zone' }).click();
  const a = await toScreen(page, x0, y0);
  const b = await toScreen(page, x1, y1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByTestId('zone-properties')).toBeVisible();
}

async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 });
  await page.mouse.up();
}

test('a part of the floor some steps up: dragged out on the plan, with its steps, its level and what stands on it', async ({ page }) => {
  test.slow();
  const errors = trackErrors(page);
  await openFresh(page);
  const room = await drawRoom(page); // ≈ 10 × 7 m

  // The back of the shop, dragged out past the walls: only what is in the shop counts.
  await dragZone(page, room.minX - 300, room.minY - 300, room.maxX + 300, room.minY + 2400);
  let [z] = await zones(page);
  expect([z.size.width, z.size.depth]).toEqual([10600, 2700]);
  await expect(page.getByTestId('zone-title')).toHaveText('Floor zone');
  await expect(page.getByTestId('zone-area')).toContainText('24.00 m²');

  // Raised: two steps to begin with, on the one side that is not at a wall.
  await panel(page).getByRole('radio', { name: 'Raised' }).click();
  await expect(page.getByTestId('zone-title')).toHaveText('Raised floor');
  await expect(page.getByTestId('zone-level')).toContainText('+340 mm: 340 mm above the shop');
  await expect(page.locator('[data-zone-tag]')).toContainText('Raised floor · 2 steps up · +340 mm');
  await expect(page.locator('[data-zone-step]')).toHaveCount(1);
  await expect(panel(page).getByRole('button', { name: 'Steps on the bottom side' })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel(page).getByRole('button', { name: 'Steps on the top side' })).toHaveAttribute('aria-pressed', 'false');

  // A third step, 150 mm each.
  const steps = panel(page).getByRole('spinbutton', { name: 'Steps', exact: true });
  await steps.fill('3');
  await steps.press('Enter');
  const rise = panel(page).getByRole('spinbutton', { name: 'Step height mm', exact: true });
  await rise.fill('150');
  await rise.press('Enter');
  [z] = await zones(page);
  expect([z.steps, z.rise, z.stairs]).toEqual([3, 150, undefined]);
  await expect(page.locator('[data-zone-step]')).toHaveCount(2);
  await expect(page.locator('[data-zone-tag]')).toContainText('3 steps up · +450 mm');

  // Its steps can be put on the sides one chooses, and back where there is no wall.
  await panel(page).getByRole('button', { name: 'Steps on the bottom side' }).click();
  expect((await zones(page))[0].stairs).toEqual([]);
  await expect(page.locator('[data-zone-step]')).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Put them where there is no wall' }).click();
  expect((await zones(page))[0].stairs).toBeUndefined();
  await expect(page.locator('[data-zone-step]')).toHaveCount(2);

  // A rack all on the raised floor is as on any floor; one across its steps is in the layout check.
  await place(page, 'Floor Rack 1400', room.minX + 3000, room.minY + 900);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-issue-object]')).toHaveCount(0);
  const onSteps = await place(page, 'Floor Rack 1400', room.minX + 6500, room.minY + 2300);
  await expect(page.locator(`[data-issue-object="${onSteps.id}"]`)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(panel(page)).toContainText(/Floor Rack 1400 stands (on the steps|across the edge) of the raised floor\./);

  // In 3D it is built, and the fixtures on it stand at its level; nothing goes wrong on the way.
  await page.getByRole('button', { name: '3D View' }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: '2D Plan' }).click();

  // Lowered instead: a pit, its level below the floor.
  await page.locator('[data-zone-tag]').click();
  await panel(page).getByRole('radio', { name: 'Lowered' }).click();
  await expect(page.getByTestId('zone-title')).toHaveText('Lowered floor');
  await expect(page.locator('[data-zone-tag]')).toContainText('Lowered floor · 3 steps down · −450 mm');
  expect((await zones(page))[0].steps).toBe(-3);
  await page.getByRole('button', { name: '3D View' }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: '2D Plan' }).click();

  // Level with the floor again, and gone with Delete.
  await page.locator('[data-zone-tag]').click();
  await panel(page).getByRole('radio', { name: 'With the floor' }).click();
  expect((await zones(page))[0].steps).toBeUndefined();
  await expect(page.locator('[data-issue-object]')).toHaveCount(0);
  await page.keyboard.press('Delete');
  expect(await zones(page)).toEqual([]);
  await expect(page.locator('[data-zone]')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  expect(await zones(page)).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('a zone in another floor, a walkway: moved, resized, named, and held by the floor plan lock', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const room = await drawRoom(page);

  // From a corner of the room: the zone's corner lands on it.
  const corner = await toScreen(page, room.minX, room.maxY);
  await page.getByRole('button', { name: '+ Zone' }).click();
  await page.mouse.move(corner.x + 4, corner.y - 3);
  await page.mouse.down();
  const end = await toScreen(page, room.minX + 4000, room.maxY - 2000);
  await page.mouse.move(end.x - 20, end.y + 20, { steps: 4 });
  await page.mouse.move(end.x, end.y, { steps: 4 });
  await page.mouse.up();
  let [z] = await zones(page);
  expect([z.position.x - z.size.width / 2, z.position.y + z.size.depth / 2]).toEqual([room.minX, room.maxY]);
  expect([z.size.width, z.size.depth]).toEqual([4000, 2000]);

  // A floor of its own: it starts as the shop's, and is chosen like the shop's.
  await panel(page).getByRole('radio', { name: 'A floor of its own' }).click();
  await panel(page).getByRole('radio', { name: 'Tiles' }).click();
  await panel(page).getByRole('radio', { name: 'Tiles: Terracotta' }).click();
  expect((await zones(page))[0].floor).toEqual({ kind: 'tiles', tone: 'terracotta', turned: false });
  await expect(page.locator('[data-zone-tag]')).toContainText('Floor zone · Tiles · Terracotta');
  await panel(page).getByRole('radio', { name: 'The shop’s floor' }).click();
  expect((await zones(page))[0].floor).toBeUndefined();
  await page.keyboard.press('Control+z');
  expect((await zones(page))[0].floor.kind).toBe('tiles');

  // A walkway: hatched on the plan, and a fixture in it is in the layout check.
  await panel(page).getByRole('checkbox', { name: /This is a walkway/ }).check();
  await expect(page.locator('[data-zone][data-walkway]')).toHaveCount(1);
  await expect(page.getByTestId('zone-title')).toHaveText('Walkway');
  const table = await place(page, 'Volume Table', room.minX + 2000, room.maxY - 1000, { alt: true });
  await expect(page.locator(`[data-issue-object="${table.id}"]`)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(panel(page)).toContainText('Volume Table stands in the walkway.');
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-issue-object]')).toHaveCount(0);

  // A name of its own is what the plan calls it.
  await page.locator('[data-zone-tag]').click();
  const name = panel(page).getByRole('textbox', { name: 'Name' });
  await name.fill('Main aisle');
  await name.press('Enter');
  await expect(page.locator('[data-zone-tag]')).toContainText('Main aisle · Tiles · Terracotta');

  // Its right side dragged a metre out; the zone dragged half a metre up and along.
  [z] = await zones(page);
  const right = page.locator('[data-zone-handle="right"]');
  const rb = (await right.boundingBox())!;
  const metre = (await toScreen(page, 1000, 0)).x - (await toScreen(page, 0, 0)).x;
  await drag(page, { x: rb.x + rb.width / 2, y: rb.y + rb.height / 2 }, metre, 0);
  let [moved] = await zones(page);
  expect(moved.size.width).toBe(5000);
  expect(moved.position.x - moved.size.width / 2).toBe(room.minX);
  const inside = await toScreen(page, room.minX + 1000, room.maxY - 700);
  await drag(page, inside, metre / 2, -metre / 2);
  [moved] = await zones(page);
  expect([moved.position.x - moved.size.width / 2, moved.position.y + moved.size.depth / 2]).toEqual([room.minX + 500, room.maxY - 500]);
  // A click alone moves nothing.
  await page.mouse.click(inside.x + metre, inside.y - metre / 2);
  expect((await zones(page))[0].position).toEqual(moved.position);

  // Turned by R, and copied by Ctrl+D.
  await page.keyboard.press('r');
  expect(Math.round(((await zones(page))[0].rotation * 180) / Math.PI)).toBe(90);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+d');
  expect(await zones(page)).toHaveLength(2);
  await page.keyboard.press('Control+z');
  expect(await zones(page)).toHaveLength(1);

  // The floor plan lock holds it: no handles, no moving, and the panel says so.
  await page.getByRole('button', { name: 'Lock floor plan' }).click();
  await page.locator('[data-zone-tag]').click();
  await expect(page.locator('[data-zone-frame]')).toHaveCount(1);
  await expect(page.locator('[data-zone-handle]')).toHaveCount(0);
  await expect(page.getByTestId('layout-locked')).toBeVisible();
  const before = (await zones(page))[0].position;
  await drag(page, await toScreen(page, room.minX + 1500, room.maxY - 1200), 60, 0);
  expect((await zones(page))[0].position).toEqual(before);
  await expect(page.getByRole('button', { name: '+ Zone' })).toBeDisabled();
  expect(errors).toEqual([]);
});

test('the PDF shows the floor zones on the plan, and the planner opens a saved plan with them', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = trackErrors(page);
  await openFresh(page);
  const room = await drawRoom(page);
  await dragZone(page, room.minX, room.minY, room.maxX, room.minY + 2000);
  await panel(page).getByRole('radio', { name: 'Raised' }).click();
  await dragZone(page, room.minX + 3000, room.minY + 3000, room.maxX, room.minY + 4400);
  await panel(page).getByRole('checkbox', { name: /This is a walkway/ }).check();
  await place(page, 'Floor Rack 1400', room.minX + 3000, room.minY + 800);

  const { file } = await exportPdf(page, {});
  const pages = await pdfText(file);
  const plan = pageWith(pages, 'Plan View');
  expect(plan).toContain('Raised floor · 2 steps up · +340 mm');
  expect(plan).toContain('Walkway');

  // After a reload the zones are there as they were.
  const kept = await zones(page);
  await page.reload();
  await expect(page.locator('[data-zone]')).toHaveCount(2);
  expect(await zones(page)).toEqual(kept);
  expect(errors).toEqual([]);
});
