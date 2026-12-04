import { test, expect, type Page } from '@playwright/test';
import { drawRoom, openFresh, place, saved, toScreen, trackErrors } from './helpers';
import { exportPdf, pageWith, pdfText } from './pdf';

const panel = (page: Page) => page.getByTestId('details-panel');
const room = async (page: Page) => (await saved(page)).room;
const liningOf = async (page: Page, wall: number) => {
  const r = await room(page);
  return r.walls?.[r.corners[wall].id]?.lining ?? 0;
};
const niches = async (page: Page) => (await room(page)).openings.filter((o: { kind: string }) => o.kind === 'niche');

type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** Clicks wall `n` (1-based) of the rectangular room, off its middle so its length label is not in the way. */
async function selectWall(page: Page, box: Box, n: number) {
  const at = n === 1 ? [box.minX + 2500, box.minY] : n === 2 ? [box.maxX, box.minY + 1500] : n === 3 ? [box.maxX - 2500, box.maxY] : [box.minX, box.maxY - 1500];
  const s = await toScreen(page, at[0]!, at[1]!);
  await page.mouse.click(s.x, s.y);
  await expect(panel(page).getByTestId('wall-move')).toBeVisible();
  await expect(panel(page)).toContainText(`Wall ${n}`);
}

const depthField = (page: Page) => panel(page).getByRole('spinbutton', { name: 'Stands out from the wall mm', exact: true });

test('an offset wall stands in front of a wall; a niche cuts it back to the real wall; fixtures stand at its face or in the niche', async ({ page }) => {
  test.slow();
  const errors = trackErrors(page);
  await openFresh(page);
  const box = await drawRoom(page); // ≈ 10 × 7 m, walls 1–4 clockwise from the top
  await expect(page.locator('[data-lining]')).toHaveCount(0);

  // The top wall: an offset wall 300 mm in front of it, by a number.
  await selectWall(page, box, 1);
  await expect(panel(page).getByTestId('wall-lining')).toContainText('Cladding or a false wall');
  await depthField(page).fill('300');
  await depthField(page).press('Enter');
  expect(await liningOf(page, 0)).toBe(300);
  await expect(page.locator('[data-lining]')).toHaveCount(1);
  // What it takes to build: its face, the panel to clad it, the floor it stands on.
  const face = panel(page).getByTestId('lining-face');
  await expect(face).toContainText('10.000 × 2.700 mm');
  await expect(face).toContainText('27,00 m²');
  await expect(face).toContainText('3,00 m²');
  // The room as it is built is as it was.
  await page.keyboard.press('Escape');
  await expect(panel(page)).toContainText('Floor area');
  expect(Number((await panel(page).textContent())!.match(/Floor area\s*([\d.]+)/)![1])).toBe(70);

  // A fixture set against the wall stands at the offset wall's face …
  const atFace = await place(page, 'Wall Unit 1400 - Shelves', box.minX + 2500, box.minY + 600);
  await page.keyboard.press('Escape');
  expect(Math.round(atFace.position.y - atFace.size.depth / 2)).toBe(box.minY + 60 + 300);
  await expect(page.locator('[data-issue-object]')).toHaveCount(0);

  // … until a niche is cut: in it, at the real wall behind.
  await selectWall(page, box, 1);
  await panel(page).getByRole('button', { name: '+ Niche', exact: true }).click();
  expect(await niches(page)).toHaveLength(1);
  const [niche] = await niches(page);
  expect([niche.offset, niche.width, niche.height, niche.sillHeight]).toEqual([5000, 1600, 2400, 0]);
  await expect(panel(page).getByTestId('niche-depth')).toContainText('300 mm deep');
  await expect(page.locator('[data-niche-recess]')).toHaveCount(1);
  // The offset wall is in two pieces now, either side of it.
  await expect(page.locator('[data-lining]')).toHaveCount(2);
  await page.keyboard.press('Escape');
  const inNiche = await place(page, 'Wall Unit 1400 - Shelves', box.minX + 5000, box.minY + 250);
  await page.keyboard.press('Escape');
  expect(Math.round(inNiche.position.y - inNiche.size.depth / 2)).toBe(box.minY + 60);
  await expect(page.locator('[data-issue-object]')).toHaveCount(0);
  // The wall's panel lists the niche, and the cladding is less by its hole.
  await selectWall(page, box, 1);
  await expect(panel(page).getByTestId('wall-niches')).toContainText('1.600 mm');
  await expect(panel(page).getByTestId('lining-face')).toContainText('23,16 m²');
  await expect(panel(page).getByRole('button', { name: '+ Niche', exact: true })).toBeVisible();
  await expect(panel(page).getByRole('button', { name: '+ Door', exact: true })).toBeVisible();

  // The niche has its own panel: no door's settings, but where its bottom is.
  await panel(page).getByTestId('wall-niches').getByRole('button').click();
  await expect(panel(page)).toContainText('Niche');
  await expect(panel(page).getByRole('radio', { name: 'Window' })).toHaveCount(0);
  await expect(panel(page)).not.toContainText('Door swing');
  // Raised off the floor it is a recess in the offset wall only: the floor ends at the face, and the unit in it stands in a wall.
  const bottom = panel(page).getByRole('spinbutton', { name: 'Bottom, above the floor mm', exact: true });
  await bottom.fill('900');
  await bottom.press('Enter');
  expect((await niches(page))[0].sillHeight).toBe(900);
  expect((await niches(page))[0].height).toBe(3300);
  await expect(page.locator('[data-niche-recess][data-raised]')).toHaveCount(1);
  await expect(page.locator('[data-lining]')).toHaveCount(1);
  await expect(panel(page).getByTestId('niche-depth')).toContainText('starts above the floor');
  await expect(page.locator('[data-issue-object]')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  expect((await niches(page))[0].sillHeight).toBe(0);
  await expect(page.locator('[data-issue-object]')).toHaveCount(0);

  // The same on every solid wall, in one step — and one undo takes it off them again.
  await selectWall(page, box, 1);
  await panel(page).getByTestId('lining-all').click();
  expect([await liningOf(page, 0), await liningOf(page, 1), await liningOf(page, 2), await liningOf(page, 3)]).toEqual([300, 300, 300, 300]);
  await expect(panel(page).getByTestId('lining-all')).toHaveCount(0);
  // Where two meet in a corner, each is as long as the room between the two beside it.
  await expect(panel(page).getByTestId('lining-face')).toContainText('9.400 × 2.700 mm');
  await page.keyboard.press('Control+z');
  expect([await liningOf(page, 0), await liningOf(page, 1), await liningOf(page, 2), await liningOf(page, 3)]).toEqual([300, 0, 0, 0]);

  // The 3D view builds it; the PDF draws it and names the niche.
  await page.getByRole('button', { name: '3D View' }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: '2D Plan' }).click();
  const { file } = await exportPdf(page, { views: false });
  const pages = await pdfText(file);
  expect(pageWith(pages, 'Niche')).toContain('Niche 1.600');

  // Taken off, its niches go with it; undo brings both back.
  await selectWall(page, box, 1);
  await panel(page).getByRole('button', { name: 'Take it off' }).click();
  expect(await liningOf(page, 0)).toBe(0);
  expect(await niches(page)).toHaveLength(0);
  await expect(page.getByRole('status')).toContainText('The niches in it went with the offset wall');
  await expect(page.locator('[data-lining]')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  expect(await liningOf(page, 0)).toBe(300);
  expect(await niches(page)).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('a niche goes only where there is an offset wall; a curved wall and an open side take none', async ({ page }) => {
  const errors = trackErrors(page);
  await openFresh(page);
  const box = await drawRoom(page);

  // No offset wall anywhere: a niche from the library is turned down, with what to do instead.
  await page.getByTitle('Place Niche', { exact: true }).click();
  const bottomWall = await toScreen(page, box.minX + 5000, box.maxY - 100);
  await page.mouse.click(bottomWall.x, bottomWall.y);
  await expect(page.getByRole('status')).toContainText('A niche is cut into an offset wall');
  expect(await niches(page)).toHaveLength(0);
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await page.keyboard.press('Escape');

  // The usual depths are one click; a wall with an offset wall takes the niche where it is clicked, at its face.
  await selectWall(page, box, 1);
  await panel(page).getByRole('button', { name: '200 mm', exact: true }).click();
  expect(await liningOf(page, 0)).toBe(200);
  await page.keyboard.press('Escape');
  await page.getByTitle('Place Niche', { exact: true }).click();
  const atFace = await toScreen(page, box.minX + 7000, box.minY + 260);
  await page.mouse.click(atFace.x, atFace.y);
  await expect.poll(async () => (await niches(page)).length).toBe(1);
  expect((await niches(page))[0].offset).toBe(7000);
  await page.keyboard.press('Escape');
  // Taken by its recess it slides along the wall — and stays in an offset wall: the bare wall beside it does not take it.
  const grab = await toScreen(page, box.minX + 7000, box.minY + 150);
  const along = await toScreen(page, box.minX + 6000, box.minY + 150);
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move((grab.x + along.x) / 2, along.y, { steps: 4 });
  await page.mouse.move(along.x, along.y, { steps: 4 });
  await page.mouse.up();
  expect((await niches(page))[0].offset).toBe(6000);
  const off = await toScreen(page, box.maxX - 100, box.minY + 3000);
  await page.mouse.move(along.x, along.y);
  await page.mouse.down();
  await page.mouse.move((along.x + off.x) / 2, (along.y + off.y) / 2, { steps: 4 });
  await page.mouse.move(off.x, off.y, { steps: 4 });
  await page.mouse.up();
  const kept = (await niches(page))[0];
  expect(kept.wallStartCornerId).toBe((await room(page)).corners[0].id);
  await page.keyboard.press('Escape');

  // Right-click: "Add niche here" is offered on that wall only.
  const lined = await toScreen(page, box.minX + 2000, box.minY);
  await page.mouse.click(lined.x, lined.y, { button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Add niche here' })).toBeVisible();
  await page.keyboard.press('Escape');
  const plain = await toScreen(page, box.maxX - 2000, box.maxY);
  await page.mouse.click(plain.x, plain.y, { button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Add door here' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Add niche here' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // A wall with an offset wall is not curved or opened until that is off it.
  await selectWall(page, box, 1);
  const bow = panel(page).getByRole('spinbutton', { name: 'Bow mm', exact: true });
  await bow.fill('600');
  await bow.press('Enter');
  expect((await room(page)).walls[(await room(page)).corners[0].id].curve ?? 0).toBe(0);
  await expect(page.getByRole('status')).toContainText('Wall 1 has an offset wall');
  await page.getByRole('button', { name: 'Dismiss' }).click();

  // A curved wall takes none, and its panel says so; nor does an open side.
  await selectWall(page, box, 3);
  await bow.fill('700');
  await bow.press('Enter');
  await expect(panel(page).getByTestId('wall-lining')).toContainText('A curved wall takes no offset wall');
  await expect(depthField(page)).toHaveCount(0);
  await selectWall(page, box, 2);
  await panel(page).getByRole('radio', { name: 'Open' }).click();
  await expect(panel(page).getByTestId('wall-lining')).toContainText('An open side has no wall');

  // Deeper than the room is wide leaves no room: it is turned down.
  await selectWall(page, box, 4);
  await depthField(page).fill('2000');
  await depthField(page).press('Enter');
  expect(await liningOf(page, 3)).toBe(2000);
  await selectWall(page, box, 1);
  await depthField(page).fill('9000');
  await depthField(page).press('Enter');
  // (Never more than 2 m.)
  expect(await liningOf(page, 0)).toBe(2000);

  // The floor-plan lock holds offset walls like the walls themselves.
  await page.getByRole('button', { name: 'Lock floor plan' }).click();
  await expect(depthField(page)).toBeDisabled();
  await expect(panel(page).getByRole('button', { name: '100 mm', exact: true })).toBeDisabled();
  expect(errors).toEqual([]);
});
