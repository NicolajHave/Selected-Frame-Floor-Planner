import { test, expect, type Page } from '@playwright/test';
import { drawRoom, openFresh, saved, trackErrors } from './helpers';
import { TOUR_STEPS } from '@/lib/tour/steps';
import { tourScene } from '@/lib/tour/demo';

const card = (page: Page) => page.getByRole('dialog', { name: 'Guided tour' });
const count = (page: Page) => page.getByTestId('tour-count');
const summary = (page: Page) => page.getByTestId('details-panel');

async function openTour(page: Page) {
  // Tests never reach the shared database.
  await page.route(/supabase\.co/, (route) => route.abort());
  await page.goto('/?tour=1');
  await expect(card(page)).toBeVisible();
}

test('the guided tour: every step lights up what it talks about, on the demo shop', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = trackErrors(page);
  await openTour(page);
  await expect(count(page)).toHaveText(`1 of ${TOUR_STEPS.length}`);
  await expect(card(page)).toContainText('The Selected Frame shop planner');
  // The first step speaks over the whole planner, dimmed; nothing is drawn yet.
  await expect(page.getByTestId('tour-shade')).toBeVisible();
  await expect(card(page).getByRole('button', { name: 'Back' })).toBeDisabled();

  for (const [i, step] of TOUR_STEPS.entries()) {
    await expect(count(page)).toHaveText(`${i + 1} of ${TOUR_STEPS.length}`);
    await expect(card(page).getByRole('heading')).toHaveText(step.title);
    // What a step points at is there to light up: a mark that was renamed or removed would leave it in the dark.
    if (step.targets) await expect(page.getByTestId('tour-light'), step.title).toBeVisible();
    else await expect(page.getByTestId('tour-shade'), step.title).toBeVisible();
    // Its picture, where it has one, is there.
    if (step.image) {
      await expect
        .poll(() => card(page).getByRole('img').evaluate((img) => (img as HTMLImageElement).naturalWidth), { message: step.image.src, timeout: 15_000 })
        .toBeGreaterThan(400);
    }
    // The planner itself is in the step's state: the plan or the 3D view …
    await expect(page.getByRole('button', { name: step.view === '3d' ? '3D View' : '2D Plan' })).toHaveAttribute('aria-pressed', 'true');
    if (step.view === '3d') await expect(page.locator('canvas')).toBeVisible();
    // … and the demo shop at its moment.
    if (step.scene === 'empty') await expect(summary(page)).toContainText('Corners0');
    if (step.scene === 'room') await expect(page.locator('[data-wall]')).toHaveCount(step.view === '2d' ? 4 : 0);
    // The step about groups has the demo's group selected: the table and its two mannequins, framed as one.
    if (step.group) {
      await expect(page.getByTestId('group-count')).toHaveText('3 selected');
      await expect(page.getByTestId('group-state')).toBeVisible();
      await expect(page.locator('[data-group-box]')).toBeVisible();
    } else if (step.view === '2d') await expect(page.locator('[data-group-box]')).toHaveCount(0);
    // The step about exact placing has one rack selected: its distances are there, each a number to click and type.
    if (step.fixture) {
      await expect(page.getByTestId('details-panel').getByRole('textbox', { name: 'Name' })).toHaveValue(step.fixture);
      await expect(page.locator('[data-guide] [data-dimension-field]').first()).toBeVisible();
    }
    if (i < TOUR_STEPS.length - 1) await page.keyboard.press('ArrowRight');
  }
  // The last step offers the two ways on.
  await expect(card(page).getByRole('button', { name: 'Try the demo shop' })).toBeVisible();
  await expect(card(page).getByRole('link', { name: 'Open the planner' })).toHaveAttribute('href', '/');
  expect(errors).toEqual([]);
});

test('going back shows the shop as it was; nothing under the shade can be used; Esc leaves', async ({ page }) => {
  // Nine steps and then the whole demo shop in 3D, drawn in software where the tests run: the usual half minute is too little there.
  test.slow();
  await openTour(page);
  const at = (title: string) => TOUR_STEPS.findIndex((s) => s.title === title);
  const goTo = async (i: number) => {
    for (let n = Number((await count(page).textContent())!.split(' ')[0]); n <= i; n++) await page.keyboard.press('ArrowRight');
    await expect(count(page)).toHaveText(`${i + 1} of ${TOUR_STEPS.length}`);
  };

  // The proposal: an empty room, then the room laid out. One step back and it is empty again.
  await goTo(at('A layout in a second'));
  await page.keyboard.press('ArrowLeft');
  await expect(count(page)).toHaveText(`${at('Or let the planner propose') + 1} of ${TOUR_STEPS.length}`);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(card(page)).toContainText('A layout in a second');
  await card(page).getByRole('button', { name: 'Back' }).click();
  await expect(card(page)).toContainText('Or let the planner propose');

  // What is lit is only shown: a click on it, or on anything under the shade, does nothing.
  const chip = (await page.getByRole('button', { name: 'Automatic proposal', exact: true }).boundingBox())!;
  await page.mouse.click(chip.x + chip.width / 2, chip.y + chip.height / 2);
  await expect(page.getByRole('dialog', { name: /proposal/i })).toHaveCount(0);
  const file = (await page.getByRole('button', { name: 'File' }).boundingBox())!;
  await page.mouse.click(file.x + file.width / 2, file.y + file.height / 2);
  await expect(page.getByRole('menuitem', { name: 'New plan' })).toHaveCount(0);
  // Nor do the planner's own keys work meanwhile.
  await page.keyboard.press('r');
  await expect(card(page)).toContainText('Or let the planner propose');

  // In the 3D view the shop can be turned while the tour talks about it.
  await goTo(at('The same plan, in 3D'));
  await expect(page.locator('canvas')).toBeVisible();

  // Esc leaves the tour. The demo shop stays, says what it is, and the tour can be taken again.
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByTestId('tour')).toHaveCount(0);
  const banner = page.getByTestId('demo-banner');
  await expect(banner).toContainText('Demo shop · try anything: nothing here is saved');
  // The foot of the planner says the same, not that the plan is autosaved.
  await expect(page.getByTestId('status-line')).toHaveText(/^Demo shop · nothing is saved/);
  // The demo is the planner itself: it can be worked in.
  await page.getByRole('button', { name: '2D Plan' }).click();
  await page.getByRole('button', { name: 'File' }).click();
  await expect(page.getByRole('menuitem', { name: 'New plan' })).toBeVisible();
  await page.keyboard.press('Escape');
  await banner.getByRole('button', { name: 'Take the tour again' }).click();
  await expect(count(page)).toHaveText(`1 of ${TOUR_STEPS.length}`);
  await card(page).getByRole('button', { name: 'Close the tour' }).click();
  await expect(card(page)).toHaveCount(0);
});

test('in the step about exact placing a distance is typed as anywhere else: Enter sets it, the arrow keys stay in the field', async ({ page }) => {
  const errors = trackErrors(page);
  await openTour(page);
  const step = TOUR_STEPS.findIndex((s) => s.fixture);
  for (let n = 0; n < step; n++) await page.keyboard.press('ArrowRight');
  const here = `${step + 1} of ${TOUR_STEPS.length}`;
  await expect(count(page)).toHaveText(here);
  const guide = (side: string) => page.locator(`[data-guide="${side}"]`);
  const distance = async (side: string) => Number((await guide(side).textContent())!.replace(/\D/g, ''));
  // The rack stands back to back with another: there is no distance on that side, and the others are to what is really there.
  await expect(page.locator('[data-guide]')).toHaveCount(3);
  await expect(guide('right')).toHaveCount(0);
  const up = await distance('up');
  const down = await distance('down');
  expect(up).toBeGreaterThan(700);
  expect(down).toBeGreaterThan(700);

  await guide('up').locator('[data-dimension-field]').click();
  const field = page.getByTestId('guide-field');
  await expect(field).toBeFocused();
  // Keys that would turn the tour's pages are the field's now: the arrows move in the number, the space bar types.
  await page.keyboard.type(String(up - 400));
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect(field).toHaveValue(`${up - 400} `);
  await expect(count(page)).toHaveText(here);
  await page.keyboard.press('Enter');
  // Enter sets it: 400 nearer what is above it, 400 further from what is below.
  await expect(field).toHaveCount(0);
  await expect(guide('up')).toContainText(String(up - 400));
  await expect(guide('down')).toContainText(String(down + 400));
  await expect(count(page)).toHaveText(here);

  // Esc in the field leaves the field, not the tour.
  await guide('down').locator('[data-dimension-field]').click();
  await page.keyboard.type('200');
  await page.keyboard.press('Escape');
  await expect(field).toHaveCount(0);
  await expect(guide('down')).toContainText(String(down + 400));
  await expect(card(page)).toBeVisible();
  // Out of the field the arrows turn the pages again.
  await page.keyboard.press('ArrowRight');
  await expect(count(page)).toHaveText(`${step + 2} of ${TOUR_STEPS.length}`);
  expect(errors).toEqual([]);
});

test('the tour is opened from the File menu, and one\'s own plan is as it was afterwards', async ({ page }) => {
  // Every step of the tour, the demo shop in 3D twice, then back to the planner: more than half a minute where 3D is drawn in software.
  test.slow();
  await openFresh(page);
  await drawRoom(page);
  const mine = await saved(page);
  expect(mine.room.corners).toHaveLength(4);

  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: 'Guided tour' }).click();
  await expect(card(page)).toBeVisible();
  await expect(page).toHaveURL(/\?tour=1$/);
  // The demo shop is on screen, not the plan that was.
  await page.keyboard.press('End');
  // On to the first step that shows the shop laid out.
  for (let i = 0; i < TOUR_STEPS.findIndex((s) => s.scene === 'layout'); i++) await page.keyboard.press('ArrowRight');
  await expect(summary(page)).toContainText(`Inventory items${tourScene('layout').inventory.length}`);
  // Nothing of it reaches this browser's own plan.
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('sf-planner:project') ?? 'null')?.state?.project);
  expect(kept.id).toBe(mine.id);
  expect(kept.inventory).toHaveLength(0);

  // On to the end, and into the planner: one's own plan, as it was.
  for (let i = 0; i < TOUR_STEPS.length; i++) await page.keyboard.press('ArrowRight');
  await expect(card(page)).toHaveCount(0);
  await page.getByTestId('demo-banner').getByRole('link', { name: 'Open the planner' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('demo-banner')).toHaveCount(0);
  await expect.poll(async () => (await saved(page))?.id).toBe(mine.id);
  const back = await saved(page);
  expect(back.room.corners).toEqual(mine.room.corners);
  expect(back.inventory).toHaveLength(0);
  expect(back.name).toBe(mine.name);
});
