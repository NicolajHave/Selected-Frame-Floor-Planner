import { test, expect, type Page } from '@playwright/test';
import { drawRoom, openFresh, place, saved, toScreen, trackErrors } from './helpers';
import { exportPdf, pageWith, pdfText } from './pdf';

const panel = (page: Page) => page.getByTestId('details-panel');
const room = async (page: Page) => (await saved(page)).room;
const curveOf = async (page: Page, wall: number) => {
  const r = await room(page);
  return r.walls?.[r.corners[wall].id]?.curve ?? 0;
};

async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 });
  await page.mouse.up();
}

type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** A point on the bottom wall when it bows `bow` mm out of the room, `dx` mm along from its middle. */
function onBottomBow(box: Box, bow: number, dx: number) {
  const chord = box.maxX - box.minX;
  const radius = (chord * chord) / (8 * bow) + bow / 2;
  return { x: (box.minX + box.maxX) / 2 + dx, y: box.maxY + bow - radius + Math.sqrt(radius * radius - dx * dx) };
}

/**
 * Clicks wall `n` (1-based) of the rectangular room, off its middle so its length label is not in the way.
 * `bow`: how far the bottom wall (3) bows out, to click it where it is.
 */
async function selectWall(page: Page, box: Box, n: number, bow = 0) {
  const curved = bow ? onBottomBow(box, bow, 2500) : null;
  const at =
    n === 1 ? [box.minX + 2500, box.minY] : n === 2 ? [box.maxX, box.minY + 1500] : n === 3 ? (curved ? [curved.x, curved.y] : [box.maxX - 2500, box.maxY]) : [box.minX, box.maxY - 1500];
  const s = await toScreen(page, at[0]!, at[1]!);
  await page.mouse.click(s.x, s.y);
  // The wall's own panel (the room's lists every wall too).
  await expect(panel(page).getByTestId('wall-move')).toBeVisible();
  await expect(panel(page)).toContainText(`Wall ${n}`);
}

test('a wall is bowed into a curve by its handle or by a number, and the room follows: plan, measures, 3D', async ({ page }) => {
  test.slow();
  const errors = trackErrors(page);
  await openFresh(page);
  const box = await drawRoom(page); // ≈ 10 × 7 m, walls 1–4 clockwise from the top
  await expect(page.locator('[data-wall][data-curved]')).toHaveCount(0);

  // The bottom wall, selected: a handle in its middle. Dragged out of the room, the wall bows.
  await selectWall(page, box, 3);
  const handle = page.locator('[data-curve-handle] circle');
  await expect(handle).toHaveCount(1);
  const hb = (await handle.boundingBox())!;
  const mm = (await toScreen(page, 1000, 0)).x - (await toScreen(page, 0, 0)).x; // px per metre
  await drag(page, { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 }, 0, mm * 0.76);
  // In steps of 50 mm.
  expect(await curveOf(page, 2)).toBe(750);
  await expect(page.locator('[data-wall][data-curved]')).toHaveCount(1);
  await expect(page.locator('[data-wall][data-curved]')).toHaveAttribute('d', /^M[\d.,-]+ A[\d.]+,[\d.]+ 0 0 [01] [\d.,-]+$/);
  await expect(panel(page).getByTestId('wall-curve')).toContainText('bows 750 mm out of the room');
  await expect(panel(page).getByTestId('wall-curve')).toContainText('10,15 m along the wall');
  await expect(panel(page)).toContainText('curved');
  // One undo step for the whole drag.
  await page.keyboard.press('Control+z');
  expect(await curveOf(page, 2)).toBe(0);
  await page.keyboard.press('Control+Shift+z');
  expect(await curveOf(page, 2)).toBe(750);

  // The floor has the bow in it, and the wall is as long as its curve.
  await page.keyboard.press('Escape');
  await expect(panel(page)).toContainText('Floor area');
  const area = Number((await panel(page).textContent())!.match(/Floor area\s*([\d.]+)/)![1]);
  expect(area).toBeGreaterThan(74.5);
  expect(area).toBeLessThan(75.5);
  await expect(page.locator('svg text', { hasText: '⌒' })).toHaveCount(1);

  // Another wall by its number: into the room with a minus. Never more than a half circle.
  await selectWall(page, box, 2);
  const bow = panel(page).getByRole('spinbutton', { name: 'Bow mm', exact: true });
  await bow.fill('-700');
  await bow.press('Enter');
  expect(await curveOf(page, 1)).toBe(-700);
  await expect(panel(page).getByTestId('wall-curve')).toContainText('bows 700 mm into the room');
  await bow.fill('9000');
  await bow.press('Enter');
  expect(await curveOf(page, 1)).toBe(3500);
  await panel(page).getByRole('button', { name: 'Make it straight' }).click();
  expect(await curveOf(page, 1)).toBe(0);
  await expect(page.locator('[data-wall][data-curved]')).toHaveCount(1);

  // A fixture in the bow is in the room; the layout check knows the room's real shape.
  await place(page, 'Floor Rack 1400', (box.minX + box.maxX) / 2 - 2000, box.maxY + 100, { alt: true });
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-issue-object]')).toHaveCount(0);

  // In 3D the floor and the wall follow the curve; nothing goes wrong on the way.
  await page.getByRole('button', { name: '3D View' }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: '2D Plan' }).click();

  // A double-click on the handle and the wall is straight again; the rack in the bow is then outside.
  await selectWall(page, box, 3, 750);
  await page.locator('[data-curve-handle] circle').dblclick();
  expect(await curveOf(page, 2)).toBe(0);
  await expect(page.locator('[data-wall][data-curved]')).toHaveCount(0);
  await expect(page.locator('[data-issue-object]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a curved wall takes no doors; a corner added to it lies on the curve; the lock holds it', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const box = await drawRoom(page);

  // A wall with a door in it is not curved until the door is off it.
  await page.getByTitle('Place Door', { exact: true }).click();
  const door = await toScreen(page, box.minX + 5000, box.minY + 100);
  await page.mouse.click(door.x, door.y);
  await expect.poll(async () => (await room(page)).openings.length).toBe(1);
  await selectWall(page, box, 1);
  const bow = panel(page).getByRole('spinbutton', { name: 'Bow mm', exact: true });
  await bow.fill('600');
  await bow.press('Enter');
  expect(await curveOf(page, 0)).toBe(0);
  await expect(page.getByRole('status')).toContainText('Take the doors, windows and wall points off this wall');
  await page.getByRole('button', { name: 'Dismiss' }).click();

  // The bottom wall curved: a door clicked onto it is turned down, and the panel offers none.
  await selectWall(page, box, 3);
  await bow.fill('800');
  await bow.press('Enter');
  expect(await curveOf(page, 2)).toBe(800);
  await expect(panel(page)).toContainText('A curved wall takes no doors, windows or wall points yet.');
  await expect(panel(page).getByRole('button', { name: '+ Door', exact: true })).toHaveCount(0);
  await page.getByTitle('Place Door', { exact: true }).click();
  const onCurve = await toScreen(page, box.minX + 5000, box.maxY + 780);
  await page.mouse.click(onCurve.x, onCurve.y);
  await expect(page.getByRole('status')).toContainText('A curved wall takes no doors, windows or wall points yet.');
  expect((await room(page)).openings).toHaveLength(1);
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await page.keyboard.press('Escape');

  // A corner added to the curve lies on it, and both stretches stay on the same circle.
  const before = await room(page);
  const on = onBottomBow(box, 800, -2400);
  const spot = await toScreen(page, on.x, on.y);
  await page.mouse.dblclick(spot.x, spot.y);
  await expect.poll(async () => (await room(page)).corners.length).toBe(5);
  const after = await room(page);
  const added = after.corners.find((c: { id: string }) => !before.corners.some((b: { id: string }) => b.id === c.id));
  // On the circle through the wall's ends and its middle (radius 16,025 mm about a point above the wall).
  const radius = (10000 * 10000) / (8 * 800) + 800 / 2;
  const centre = { x: box.minX + 5000, y: box.maxY + 800 - radius };
  expect(Math.hypot(added.point.x - centre.x, added.point.y - centre.y)).toBeCloseTo(radius, 0);
  const curves = Object.values(after.walls as Record<string, { curve?: number }>).map((w) => w.curve ?? 0).filter(Boolean);
  expect(curves).toHaveLength(2);
  for (const c of curves) expect(c).toBeGreaterThan(50);
  await expect(page.locator('[data-wall][data-curved]')).toHaveCount(2);
  await page.keyboard.press('Control+z');
  expect((await room(page)).corners).toHaveLength(4);

  // The PDF's plan draws the curve and says how long it is along it.
  const { file } = await exportPdf(page, { views: false });
  expect(pageWith(await pdfText(file), 'Plan View')).toContain('along the curve');

  // Locked, the wall keeps its curve: no handle to drag.
  await page.getByRole('button', { name: 'Lock floor plan' }).click();
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await selectWall(page, box, 3, 800);
  await expect(page.locator('[data-curve-handle]')).toHaveCount(0);
  await expect(page.getByTestId('layout-locked')).toBeVisible();
  expect(await curveOf(page, 2)).toBe(800);
  expect(errors).toEqual([]);
});
