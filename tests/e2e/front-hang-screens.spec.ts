import { expect, test } from '@playwright/test';
import { drawRoom, openFresh, place, saved, trackErrors } from './helpers';

type Item = { name: string; assetRef: string; position: { x: number; y: number }; rotation: number; accessories?: { assetRef: string; side?: string; level?: number; module?: number }[] };
const inventory = async (page: import('@playwright/test').Page) => (await saved(page)).inventory as Item[];

test('front hangs go on a sidehang bar, at the left or the right end, from the unit\'s panel', async ({ page }, info) => {
  const errors = trackErrors(page);
  await openFresh(page);
  // Never placed on its own.
  await expect(page.getByTitle('Place Front Hang', { exact: true })).toHaveCount(0);

  const room = await drawRoom(page, 300, 220);
  await place(page, 'Wall Unit Sidehang', room.minX + 3000, room.minY + 300);
  const hangs = page.getByTestId('front-hangs');
  await expect(hangs).toContainText('On the sidehang bar, hole 10 from either end');
  const left = hangs.getByRole('button', { name: 'Front hang left' });
  const right = hangs.getByRole('button', { name: 'Front hang right' });
  await expect(left).toHaveAttribute('aria-pressed', 'false');
  await left.click();
  await expect(left).toHaveAttribute('aria-pressed', 'true');
  await expect(hangs).toContainText('1 added');
  expect((await inventory(page))[0]!.accessories).toEqual([expect.objectContaining({ assetRef: 'front-hang', side: 'left' })]);
  await right.click();
  expect((await inventory(page))[0]!.accessories!.map((a) => a.side)).toEqual(['left', 'right']);
  await expect(hangs).toContainText('2 added');
  // Pressing it again takes it off.
  await left.click();
  await expect(left).toHaveAttribute('aria-pressed', 'false');
  expect((await inventory(page))[0]!.accessories!.map((a) => a.side)).toEqual(['right']);
  // One undo step each.
  await page.keyboard.press('Control+z');
  expect((await inventory(page))[0]!.accessories).toHaveLength(2);

  // A unit with two bars has both ends of both.
  await place(page, 'Wall Unit 1400 - 2-level Sidehang', room.minX + 6500, room.minY + 300);
  await expect(hangs.getByRole('button')).toHaveCount(4);
  await hangs.getByRole('button', { name: 'Front hang lower bar, right' }).click();
  expect((await inventory(page))[1]!.accessories).toEqual([expect.objectContaining({ assetRef: 'front-hang', side: 'right', level: 1 })]);
  // A shelf unit has no bar, so no front hang.
  await place(page, 'Wall Unit 700 - Shelf', room.minX + 9000, room.minY + 300);
  await expect(page.getByTestId('accessories')).toBeVisible();
  await expect(hangs).toHaveCount(0);

  // They are on the plan, and count in the parts list: three, with no item number or price yet.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('plan-accessories')).toHaveCount(2);
  const row = page.getByTestId('details-panel').getByRole('listitem').filter({ hasText: 'Front Hang' });
  await expect(row).toContainText('3×');
  await expect(row).toContainText('no item number');
  await expect(row).toContainText('no price');

  await page.getByRole('button', { name: '3D View' }).click();
  await page.waitForTimeout(3000);
  await page.screenshot({ path: info.outputPath('front-hang-3d.png') });
  expect(errors, 'console errors').toEqual([]);
});

test('a wall screen in a steel frame hangs straight on the wall, in three sizes', async ({ page }, info) => {
  const errors = trackErrors(page);
  await openFresh(page);
  for (const size of ['55', '65', '75']) await expect(page.getByTitle(`Place Wall Screen ${size}" - Steel Frame`, { exact: true })).toBeVisible();

  const room = await drawRoom(page, 300, 220);
  const screen = await place(page, 'Wall Screen 65" - Steel Frame', room.minX + 4000, room.minY + 400);
  // Flush on the wall: its back on the wall's face (60 mm in from the wall line), 90 mm deep.
  expect(screen.position.y).toBeCloseTo(room.minY + 60 + 45, 0);
  expect(screen.size).toEqual({ width: 889, depth: 90, height: 1519 });
  // It says how it hangs, and what wall it needs.
  await expect(page.getByText('Wall Screen 65" - Steel Frame hangs with its bottom edge at 0.7 m. Walls must be at least 2.3 m high.')).toBeVisible();
  await expect(page.getByTestId('details-panel')).toContainText('Hangs with its bottom edge at');

  await place(page, 'Wall Screen 55" - Steel Frame', room.minX + 7000, room.minY + 400);
  await place(page, 'Wall Screen 75" - Steel Frame', room.minX + 1500, room.minY + 400);
  await page.keyboard.press('Escape');
  const list = page.getByTestId('details-panel');
  for (const size of ['55', '65', '75']) await expect(list.getByRole('listitem').filter({ hasText: `Wall Screen ${size}"` })).toContainText('no item number');
  // Nothing for the layout check to say about screens on a free wall.
  expect((await inventory(page)).map((i) => i.rotation)).toEqual([0, 0, 0]);

  await page.getByRole('button', { name: '3D View' }).click();
  await page.waitForTimeout(3000);
  await page.screenshot({ path: info.outputPath('wall-screens-3d.png') });
  expect(errors, 'console errors').toEqual([]);
});
