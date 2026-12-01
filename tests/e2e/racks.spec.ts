import { test, expect } from '@playwright/test';
import { drawRoom, openFresh, saved, toScreen, trackErrors } from './helpers';
import { exportPdf, pageWith, pdfText } from './pdf';

test('build a wall rack, place it on a wall as one piece, then edit it', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const room = await drawRoom(page);

  await page.getByRole('button', { name: 'Build a wall rack…' }).click();
  const builder = page.getByRole('dialog', { name: 'Wall rack builder' });
  await expect(builder.getByRole('button', { name: 'Place on plan' })).toBeDisabled();
  await builder.getByTitle('Add Wall Unit Sidehang').click();
  await builder.getByTitle('Add Wall Unit 1400 - Shelves').click();
  await builder.getByTitle('Add Wall Unit 700 - Shelf').click();
  await expect(builder.getByTestId('rack-run').locator('li')).toHaveCount(3);
  await expect(builder.getByTestId('rack-summary')).toContainText('3,63 m');
  await expect(builder.getByTestId('rack-summary')).toContainText('35');
  // Swap the last two.
  await builder.getByRole('button', { name: 'Move unit 3 left' }).click();
  await builder.getByLabel('Rack name').fill('Denim wall');
  await builder.getByRole('button', { name: 'Place on plan' }).click();
  await expect(builder).toBeHidden();

  // Click near the top wall: the whole rack snaps flat against it.
  const s = await toScreen(page, room.minX + 4000, room.minY + 500);
  await page.mouse.click(s.x, s.y);
  let [rack] = (await saved(page)).inventory;
  expect(rack).toMatchObject({
    name: 'Denim wall',
    category: 'Wall rack',
    modules: ['105-99-003', '105-99-010', '105-99-004'],
    size: { width: 3632, depth: 517, height: 2288 },
    rotation: 0,
  });
  expect(rack.position.y - rack.size.depth / 2).toBe(room.minY + 60); // back on the wall's inside face

  // One fixture on the plan, three units in the parts list.
  const panel = page.locator('aside').last();
  await expect(panel.getByTestId('rack-units').locator('li')).toHaveCount(3);
  await page.keyboard.press('Escape');
  // Three units plus their columns: left, two between, right.
  await expect(page.locator('aside').last()).toContainText('Units7');
  await expect(page.locator('aside').last()).toContainText('Wall rack column – middle');
  // 252 + 1126 + 1586 + 4 × 419
  await expect(page.locator('aside').last()).toContainText('Total price4.640 €');
  await expect(page.locator('aside').last()).toContainText('Per m² floor');
  await expect(page.locator('aside').last()).toContainText('Hanger capacity35');

  // Edit: drop the 1400 shelves. It gets narrower; the back stays on the wall.
  const at = await toScreen(page, rack.position.x, rack.position.y);
  await page.mouse.click(at.x, at.y);
  await page.getByRole('button', { name: 'Edit rack…' }).click();
  const editor = page.getByRole('dialog', { name: 'Edit wall rack' });
  await editor.getByRole('button', { name: 'Remove unit 3' }).click();
  await editor.getByRole('button', { name: 'Save rack' }).click();
  [rack] = (await saved(page)).inventory;
  expect(rack.modules).toEqual(['105-99-003', '105-99-010']);
  expect(rack.size).toEqual({ width: 2221, depth: 517, height: 2288 });
  expect(rack.position.y - rack.size.depth / 2).toBe(room.minY + 60);

  await page.keyboard.press('Control+z');
  expect((await saved(page)).inventory[0].modules).toHaveLength(3);

  // The PDF plan marks it R1 and lists what it is made of; the parts list counts the units.
  const pages = await pdfText((await exportPdf(page, { views: false })).file);
  const plan = pageWith(pages, 'Plan View');
  expect(plan).toContain('R1');
  expect(plan).toContain('Denim wall');
  expect(plan).toContain('1× Wall Unit Sidehang, 1× Wall Unit 700 - Shelf, 1× Wall Unit 1400 - Shelves');
  const list = pageWith(pages, 'Parts list & checks');
  expect(list).toContain('Wall Unit 700 - Shelf');
  expect(list).not.toContain('Total €'); // prices only when asked for
  const priced = pageWith(await pdfText((await exportPdf(page, { views: false, prices: true })).file), 'Parts list & checks');
  expect(priced).toContain('Total €');
  expect(priced).toContain('4.640,00');

  await page.getByRole('button', { name: '3D View' }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForTimeout(1000);
  expect(errors).toEqual([]);
});

test('the rack\'s drawing is the editor: pick a unit in it to move, change, turn or remove it, and hang a front hang on it', async ({ page }, info) => {
  test.slow(); // many steps beside a 3D drawing, which the test machine draws in software
  const errors = trackErrors(page);
  await openFresh(page);
  const room = await drawRoom(page);
  await page.getByRole('button', { name: 'Build a wall rack…' }).click();
  const builder = page.getByRole('dialog', { name: 'Wall rack builder' });
  const tools = builder.getByTestId('rack-unit-tools');
  const run = builder.getByTestId('rack-run').locator('li');

  // Nothing picked: a new unit goes in at the end, and is the one picked.
  await expect(builder.getByTestId('rack-add-hint')).toHaveText('A unit you click here goes in at the right-hand end.');
  await builder.getByTitle('Add Wall Unit 1400 - Mirror Sidehang').click();
  await expect(tools).toContainText('Unit 1 · 1400 - Mirror Sidehang');
  await builder.getByTitle('Add Wall Unit 1400 - Shelves').click();
  await builder.getByTitle('Add Wall Unit - Category Library').click();
  await expect(tools).toContainText('Unit 3 · Category Library');
  await expect(run).toHaveCount(3);

  // A click on a unit in the drawing picks it: the one in the middle is the shelves.
  await page.waitForTimeout(1500); // the models load
  const drawing = (await builder.getByTestId('rack-preview').locator('canvas').boundingBox())!;
  await page.mouse.click(drawing.x + drawing.width * 0.47, drawing.y + drawing.height * 0.62);
  await expect(tools).toContainText('Unit 2 · 1400 - Shelves');
  await expect(run.nth(1)).toHaveAttribute('aria-current', 'true');
  // The shelves are the same both ways and have no bar: nothing to turn, nothing to hang.
  await expect(tools.getByTestId('rack-unit-side')).toHaveCount(0);
  await expect(tools.getByTestId('rack-unit-hangs')).toHaveCount(0);
  // A click beside the rack lets go of it.
  await page.mouse.click(drawing.x + 12, drawing.y + drawing.height - 12);
  await expect(tools).toHaveCount(0);

  // The mirror: on the left as drawn; turn it to the right, and hang a front hang at the right end of its bar.
  await builder.getByRole('button', { name: 'Pick unit 1' }).click();
  await expect(tools.getByRole('button', { name: 'Mirror on the left' })).toHaveAttribute('aria-pressed', 'true');
  await tools.getByRole('button', { name: 'Mirror on the right' }).click();
  await expect(tools.getByRole('button', { name: 'Mirror on the right' })).toHaveAttribute('aria-pressed', 'true');
  await tools.getByRole('button', { name: 'Front hang right' }).click();
  await expect(run.nth(0)).toContainText('mirror right');
  await expect(run.nth(0)).toContainText('1 front hang');
  await builder.screenshot({ path: info.outputPath('rack-editor.png') });

  // Moved one place to the right, it is still the one picked, and what hangs on it goes with it.
  await tools.getByRole('button', { name: 'Move the picked unit right' }).click();
  await expect(tools).toContainText('Unit 2 · 1400 - Mirror Sidehang');
  await expect(run.nth(1)).toContainText('1 front hang');
  await expect(tools.getByRole('button', { name: 'Move the picked unit right' })).toBeEnabled();

  // The Category Library: its library section to the left instead.
  await builder.getByRole('button', { name: 'Pick unit 3' }).click();
  await expect(tools.getByRole('button', { name: 'Library section on the right' })).toHaveAttribute('aria-pressed', 'true');
  await tools.getByRole('button', { name: 'Library section on the left' }).click();
  await expect(run.nth(2)).toContainText('library section left');

  // With a unit picked, a new one goes in after it; changed for another, a unit keeps its place.
  await builder.getByRole('button', { name: 'Pick unit 1' }).click();
  await expect(builder.getByTestId('rack-add-hint')).toHaveText('A unit you click here goes in after unit 1.');
  await builder.getByTitle('Add Wall Unit 700 - Sidehang').click();
  await expect(tools).toContainText('Unit 2 · 700 - Sidehang');
  await expect(run).toHaveCount(4);
  await tools.getByLabel('Change unit 2 to').selectOption({ label: '700 - Shelf' });
  await expect(tools).toContainText('Unit 2 · 700 - Shelf');
  // And out again, from the drawing's own tools.
  await tools.getByRole('button', { name: 'Remove the picked unit' }).click();
  await expect(run).toHaveCount(3);
  await expect(tools).toHaveCount(0);

  await builder.getByRole('button', { name: 'Place on plan' }).click();
  const s = await toScreen(page, room.minX + 5000, room.minY + 500);
  await page.mouse.click(s.x, s.y);
  let [rack] = (await saved(page)).inventory;
  expect(rack.modules).toEqual(['105-99-004', '105-99-007', '105-99-008']);
  expect(rack.mirrored).toEqual([false, true, true]);
  expect(rack.accessories).toEqual([expect.objectContaining({ assetRef: 'front-hang', side: 'right', module: 1 })]);
  // The front hang counts in the parts list.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('details-panel').getByRole('listitem').filter({ hasText: 'Front Hang' })).toContainText('1×');

  // Edited later: the mirror unit moved to the front of the run takes its front hang and its side along.
  const at = await toScreen(page, rack.position.x, rack.position.y);
  await page.mouse.click(at.x, at.y);
  // The same hang is there in the rack's own panel, on its unit.
  await expect(page.getByTestId('front-hangs').getByRole('button', { name: 'Front hang right on unit 2' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Edit rack…' }).click();
  const editor = page.getByRole('dialog', { name: 'Edit wall rack' });
  await expect(editor.getByTestId('rack-run').locator('li').nth(1)).toContainText('mirror right');
  await editor.getByRole('button', { name: 'Move unit 2 left' }).click();
  await editor.getByRole('button', { name: 'Save rack' }).click();
  [rack] = (await saved(page)).inventory;
  expect(rack.modules).toEqual(['105-99-007', '105-99-004', '105-99-008']);
  expect(rack.mirrored).toEqual([true, false, true]);
  expect(rack.accessories).toEqual([expect.objectContaining({ assetRef: 'front-hang', side: 'right', module: 0 })]);
  // One undo step for the edit.
  await page.keyboard.press('Control+z');
  expect((await saved(page)).inventory[0].mirrored).toEqual([false, true, true]);
  expect(errors).toEqual([]);
});

test('a mirror unit on its own is turned from its panel', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const room = await drawRoom(page);
  await page.getByTitle('Place Wall Unit 1400 - Mirror Sidehang', { exact: true }).click();
  const s = await toScreen(page, room.minX + 4000, room.minY + 400);
  await page.mouse.click(s.x, s.y);
  await expect.poll(async () => (await saved(page)).inventory.length).toBe(1);
  const side = page.getByTestId('unit-side');
  await expect(side.getByRole('button', { name: 'Mirror on the left' })).toHaveAttribute('aria-pressed', 'true');
  const before = await page.getByTestId('plan-shape').first().innerHTML();
  await side.getByRole('button', { name: 'Mirror on the right' }).click();
  await expect(side.getByRole('button', { name: 'Mirror on the right' })).toHaveAttribute('aria-pressed', 'true');
  expect((await saved(page)).inventory[0].mirrored).toEqual([true]);
  // The plan draws it the other way round.
  expect(await page.getByTestId('plan-shape').first().innerHTML()).not.toBe(before);
  // Back again leaves no trace in the plan's data.
  await side.getByRole('button', { name: 'Mirror on the left' }).click();
  expect((await saved(page)).inventory[0].mirrored).toBeUndefined();
  // A unit that is the same both ways has no such choice.
  await page.getByTitle('Place Wall Unit Sidehang', { exact: true }).click();
  const t = await toScreen(page, room.minX + 7000, room.minY + 400);
  await page.mouse.click(t.x, t.y);
  await expect.poll(async () => (await saved(page)).inventory.length).toBe(2);
  await expect(side).toHaveCount(0);
  expect(errors).toEqual([]);
});
