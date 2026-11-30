import { test, expect, type Page } from '@playwright/test';
import { drawRoom, openFresh, place, trackErrors } from './helpers';

/** The colour in the middle of the 3D view, as [r, g, b]: a patch of it, evened out. */
async function middleOfView(page: Page): Promise<number[]> {
  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible();
  // The models load, and the picture settles.
  await page.waitForTimeout(3500);
  const png = (await canvas.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(Math.round(img.width / 2) - 8, Math.round(img.height / 2) - 8, 16, 16).data;
    const sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k]! += d[i + k]!;
    return sum.map((v) => Math.round(v / (d.length / 4)));
  }, png);
}

/** A room with a Volume Table (brushed steel all over) in the middle of it, seen in 3D. */
async function tableIn3d(page: Page) {
  const r = await drawRoom(page);
  await place(page, 'Volume Table', (r.minX + r.maxX) / 2, (r.minY + r.maxY) / 2);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '3D View' }).click();
  return middleOfView(page);
}

const steel = (c: number[], what: string) => {
  // Neither black (a metal with nothing to reflect) nor burnt out, and grey.
  for (const v of c) {
    expect(v, what).toBeGreaterThan(110);
    expect(v, what).toBeLessThan(252);
  }
  expect(Math.max(...c) - Math.min(...c), what).toBeLessThan(25);
};

test('steel shows as steel with surroundings to reflect, and in plain light where 3D is drawn in software', async ({ page }) => {
  test.slow();
  const errors = trackErrors(page);
  // As this test machine is: no graphics card, so no surroundings. The metals are toned down to show in plain light.
  await openFresh(page);
  steel(await tableIn3d(page), 'in plain light');

  // As on a machine with a graphics card: the shop of light is there to reflect.
  await openFresh(page);
  await page.evaluate(() => localStorage.setItem('sf-planner:surroundings', 'on'));
  await page.reload();
  steel(await tableIn3d(page), 'with surroundings');
  expect(errors).toEqual([]);
});
