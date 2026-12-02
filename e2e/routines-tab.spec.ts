import { expect, test } from '@playwright/test';
import { clickIfPresent, expectClass, fresh, logOneSet } from './fresh';

/**
 * The Routines tab (the hybrid, December 2026): every routine a capsule with the days its most
 * rested part has had, the one picked shown as a card with its lifts in the silver studio, its
 * order changed from its menu, and Start on it. The built app, nothing mocked.
 */
test('a capsule a routine, the picked one as a card, its order from its menu, and Start', async ({ page }) => {
  await fresh(page);
  await page.goto('/routines');
  const capsules = page.locator('[data-testid^="routine-pick-"]');
  await expect(capsules).toHaveCount(5);
  // Nothing is trained yet, so no capsule has a count of days.
  await expect(capsules.first()).toContainText('not yet');

  // The card shows the capsule that is picked, and follows a new pick.
  const station = page.getByTestId('routine-station');
  const picked = page.locator('[data-testid^="routine-pick-"][aria-checked="true"]');
  await expect(picked).toHaveCount(1);
  await expect(station.locator('h2')).toHaveText((await picked.getAttribute('data-testid'))!.replace('routine-pick-', ''));
  await page.getByTestId('routine-pick-Upper (Pull)').click();
  await expect(page.getByTestId('routine-pick-Upper (Pull)')).toHaveAttribute('aria-checked', 'true');
  await expect(station.locator('h2')).toHaveText('Upper (Pull)');
  await expect(station).toContainText('4 lifts');
  // Its lifts stand in the studio, as cut-outs.
  await expect(station.getByTestId('exercise-hero').first().locator('img')).toHaveAttribute('src', /^\/robots-studio\//);

  // Move later, from its menu: it swaps with the capsule after it.
  const order = async () => capsules.evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.replace('routine-pick-', '')));
  const before = await order();
  const i = before.indexOf('Upper (Pull)');
  const after = [...before];
  [after[i], after[i + 1]] = [after[i + 1]!, after[i]!];
  await page.getByTestId('routine-more-Upper (Pull)').click();
  await page.getByTestId('routine-move-later').click();
  await expect.poll(order).toEqual(after);
  await page.keyboard.press('Escape');

  // Start on the card starts that routine.
  await page.getByTestId('routine-start-Upper (Pull)').click();
  await expect(page).toHaveURL(/\/session\//);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Upper (Pull)');
});

test('a routine: its lifts as cards, the sets on a stepper saved as they change, the plan agreeing', async ({ page }) => {
  await fresh(page);
  await page.goto('/routines');
  await page.getByTestId('routine-pick-Upper (Push)').click();
  await page.getByTestId('routine-edit-Upper (Push)').click();
  await expect(page).toHaveURL(/\/routines\/[^/]+$/);

  const bench = 'Bench Press (Barbell)';
  const sets = page.getByTestId(`sets-${bench}`);
  await expect(sets).toHaveText('4sets');
  await page.getByTestId(`sets-up-${bench}`).click();
  await expect(sets).toHaveText('5sets');
  // The plan below says the same, and so does the routine after a reload.
  await expect(page.getByTestId(`rx-card-${bench}`)).toContainText('5 × 6–8');
  await page.reload();
  await expect(sets).toHaveText('5sets');
  await page.getByTestId(`sets-down-${bench}`).click();
  await page.getByTestId(`sets-down-${bench}`).click();
  await expect(sets).toHaveText('3sets');
  await expect(page.getByTestId(`rx-card-${bench}`)).toContainText('3 × 6–8');

  // A tap on the card opens the lift's editor.
  await page.getByTestId(`lift-card-${bench}`).getByText(bench).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('the library: a lift trained is under Used lately and opens, and each muscle is a tile with its count', async ({ page }) => {
  await fresh(page);
  await page.goto('/exercises');
  // Nothing trained yet: no Used lately.
  await expect(page.getByRole('button', { name: 'Hamstrings', exact: true })).toBeVisible();
  await expect(page.locator('[data-testid^="recent-"]')).toHaveCount(0);

  await page.goto('/');
  await page.getByTestId('start-Lower (Squat)').click();
  await clickIfPresent(page.getByRole('button', { name: 'Start anyway' }));
  await logOneSet(page, page.getByTestId('exercise-card-Barbell Back Squat'), 100, 5);
  await page.goto('/exercises');
  const recent = page.getByTestId('recent-Barbell Back Squat');
  await expect(recent).toBeVisible();

  // A tile names its muscle and how many it holds, and chooses it.
  const tile = page.getByRole('button', { name: 'Hamstrings', exact: true });
  await expect(tile).toHaveText(/^Hamstrings\d+$/);
  await tile.click();
  await expectClass(tile, 'bg-fg');
  await expect(page.locator('[data-testid^="recent-"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'All', exact: true }).click();
  await recent.click();
  await expect(page).toHaveURL(/\/exercises\/[^/]+$/);
});

test("fits a Fold's cover screen: the rows that scroll sideways stay inside it", async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await fresh(page);
  const rightEdge = async (testId: string) => {
    const b = await page.getByTestId(testId).boundingBox();
    return b ? b.x + b.width : Infinity;
  };
  await page.goto('/routines');
  await expect.poll(() => rightEdge('routine-station')).toBeLessThanOrEqual(344);
  await page.locator('[data-testid^="routine-edit-"]').click();
  await expect(page.locator('[data-testid^="rx-card-"]').first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(344);
  await page.goto('/exercises');
  await expect.poll(() => rightEdge('exercise-search')).toBeLessThanOrEqual(344);
  await expect(page.getByRole('button', { name: 'Chest', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(344);
});
