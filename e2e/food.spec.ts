import { expect, test, type Page } from '@playwright/test';
import { fresh, openAdvanced, waitForServiceWorker } from './fresh';

/**
 * Manual nutrition logging through the real UI. This is the path that has to work before the
 * app can take daily food logging at all — no camera, no model, no network.
 *
 * Every save is followed by waiting for the navigation the save performs. A click resolves when
 * the DOM event dispatches, not when the write commits, so navigating away first aborts the
 * IndexedDB transaction and the meal is silently lost — which is what made two of these tests
 * fail roughly one run in three.
 */

/** Fill the food sheet and save. Nutrition figures are per 100 g when `grams` is given. */
async function addFood(
  page: Page,
  food: { name: string; grams?: number; portion?: string; kcal: number; protein: number; carbs: number; fat: number },
) {
  await page.getByTestId('food-name').fill(food.name);
  if (food.grams === undefined) {
    await page.getByRole('radio', { name: 'Whole portion' }).click();
    if (food.portion) await page.getByTestId('food-portion').fill(food.portion);
  } else {
    await page.getByTestId('food-grams').fill(String(food.grams));
  }
  await page.getByTestId('food-kcal').fill(String(food.kcal));
  await page.getByTestId('food-protein').fill(String(food.protein));
  await page.getByTestId('food-carbs').fill(String(food.carbs));
  await page.getByTestId('food-fat').fill(String(food.fat));
  await page.getByTestId('save-food').click();
}

/**
 * Save Settings and wait for the write to land. Without the wait, the navigation that follows can
 * abort the transaction, leaving no reverse-diet start date and therefore no calorie target — so
 * the assertion fails on a missing element rather than a wrong number, intermittently.
 */
async function saveSettings(page: Page) {
  await page.goto('/settings');
  await page.getByTestId('save-targets').click();
  await expect(page.getByText('Saved')).toBeVisible();
}

test.describe('nutrition', () => {
  test.beforeEach(async ({ page }) => {
    await fresh(page);
  });

  test('log a meal by hand and see it in the day total', async ({ page }) => {
    await page.goto('/food');
    await expect(page.getByText('Nothing logged today')).toBeVisible();

    await page.getByTestId('add-meal-button').click();
    await page.getByTestId('meal-name').fill('Breakfast');
    await page.getByTestId('empty-add-food').click();
    // 100 g of oats at label values.
    await addFood(page, { name: 'Oats', grams: 100, kcal: 379, protein: 11, carbs: 60, fat: 8 });
    await expect(page.getByTestId('meal-total')).toContainText('379 kcal');

    await page.getByTestId('add-food').click();
    await addFood(page, { name: 'Whey', portion: '1 scoop', kcal: 120, protein: 24, carbs: 3, fat: 1.5 });
    await expect(page.getByTestId('meal-total')).toContainText('499 kcal');

    await page.getByTestId('save-meal').click();
    await expect(page).toHaveURL(/\/food\/[0-9a-f-]+$/);

    await page.goto('/food');
    await expect(page.getByTestId('calories-bar')).toContainText('499 kcal');
    await expect(page.getByTestId('protein-bar')).toContainText('35 of');
  });

  test('editing a weight moves the calories with it', async ({ page }) => {
    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Lunch');
    await page.getByTestId('empty-add-food').click();
    await addFood(page, { name: 'Rice', grams: 200, kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 });
    await expect(page.getByTestId('meal-total')).toContainText('260 kcal');
    await page.getByTestId('save-meal').click();
    await expect(page).toHaveURL(/\/food\/[0-9a-f-]+$/);

    // Reopen the saved food and halve the weight.
    await page.getByRole('button', { name: /Rice/ }).click();
    await page.getByTestId('food-grams').fill('100');
    await expect(page.getByTestId('food-eaten')).toContainText('130 kcal');
    await page.getByTestId('save-food').click();

    await expect(page.getByTestId('meal-total')).toContainText('130 kcal');
    await page.goto('/food');
    await expect(page.getByTestId('calories-bar')).toContainText('130 kcal');
  });

  test('macros that contradict the calorie figure are offered as a correction', async ({ page }) => {
    await page.goto('/food/new');
    await page.getByTestId('empty-add-food').click();
    await page.getByTestId('food-name').fill('Suspect');
    await page.getByTestId('food-grams').fill('100');
    // 30 g of fat alone is 270 kcal, so 200 is impossible.
    await page.getByTestId('food-kcal').fill('200');
    await page.getByTestId('food-fat').fill('30');
    const warning = page.getByTestId('atwater-warning');
    await expect(warning).toContainText('270 kcal');
    await warning.click();
    await expect(warning).toBeHidden();
    await expect(page.getByTestId('food-eaten')).toContainText('270 kcal');
  });

  test('log to a past day without touching today', async ({ page }) => {
    await page.goto('/food');
    await page.getByTestId('prev-day').click();
    await expect(page.getByTestId('day-label')).toHaveText('Yesterday');

    await page.getByTestId('add-meal-button').click();
    await page.getByTestId('meal-name').fill('Dinner');
    await page.getByTestId('empty-add-food').click();
    await addFood(page, { name: 'Curry', portion: '1 plate', kcal: 700, protein: 40, carbs: 60, fat: 30 });
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);

    await page.goto('/food');
    await expect(page.getByTestId('day-label')).toHaveText('Today');
    await expect(page.getByTestId('calories-bar')).toContainText('0 kcal');

    await page.getByTestId('prev-day').click();
    await expect(page.getByTestId('calories-bar')).toContainText('700 kcal');
  });

  test('a meal survives a reload, offline', async ({ page, context }) => {
    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Snack');
    await page.getByTestId('empty-add-food').click();
    await addFood(page, { name: 'Flapjack', portion: '1 bar', kcal: 250, protein: 10, carbs: 30, fat: 9 });
    await page.getByTestId('save-meal').click();
    await expect(page).toHaveURL(/\/food\/[0-9a-f-]+$/);

    // The precache now carries every exercise diagram, so installing the worker takes longer than
    // the few steps above; going offline before it is active would fail for the wrong reason.
    await waitForServiceWorker(page);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId('meal-total')).toContainText('250 kcal');
    await context.setOffline(false);
  });

  test('the day is a fuel gauge: the needle at what was eaten, the macros as rings, photo beside Add food', async ({ page }) => {
    await saveSettings(page);
    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Lunch');
    await page.getByTestId('empty-add-food').click();
    await addFood(page, { name: 'Pasta', portion: '1 bowl', kcal: 950, protein: 40, carbs: 120, fat: 30 });
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);

    await page.goto('/food');
    // 950 of the 1,900 target is half of it; the dial runs to a quarter past the target, so 0.4 of the sweep.
    await expect(page.getByTestId('fuel-gauge')).toHaveAttribute('data-needle', '0.400');
    // It glides there: a transition on the needle's turn, coming to rest at the reading (0.4 of 180°).
    const needle = page.getByTestId('fuel-needle');
    await expect(needle).toHaveCSS('transition-duration', '0.9s');
    await expect.poll(() => needle.evaluate((el) => { const m = new DOMMatrix(getComputedStyle(el).transform); return Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI); })).toBe(72);
    // The figures, a quiet line under the dial.
    await expect(page.getByTestId('calories-bar')).toHaveText('Calories 950 kcal of 1,900');
    await expect(page.getByTestId('protein-bar')).toContainText('40 of 200 g');
    await expect(page.getByTestId('photo-meal')).toBeVisible();
    await expect(page.getByTestId('repeat-meal')).toBeVisible();
  });

  test('going over the target says so rather than showing zero left', async ({ page }) => {
    await saveSettings(page);

    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Big one');
    await page.getByTestId('empty-add-food').click();
    // Comfortably past the 1900 kcal starting target.
    await addFood(page, { name: 'Takeaway', portion: '1', kcal: 2400, protein: 90, carbs: 250, fat: 100 });
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);

    await page.goto('/food');
    await expect(page.getByTestId('remaining')).toHaveText('500 kcal over');
    // On the gauge too: past the target's mark (0.8 of the sweep), never a full tank at the target.
    await expect(page.getByTestId('fuel-gauge')).toHaveAttribute('data-needle', '1.000');
  });

  test('the home screen shows what has been eaten against the target', async ({ page }) => {
    // A target only exists once Settings has been saved once.
    await saveSettings(page);

    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Breakfast');
    await page.getByTestId('empty-add-food').click();
    await addFood(page, { name: 'Eggs', portion: '3 eggs', kcal: 240, protein: 20, carbs: 1, fat: 18 });
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);

    await page.goto('/');
    await expect(page.getByTestId('today-food')).toContainText('240 / 1,900');
    // The seed's next routine is a lower day, so the higher protein target applies from the
    // morning — and the Food screen must show the same number for the same day.
    await expect(page.getByTestId('today-food')).toContainText('20 / 200 g');
    await page.goto('/food');
    await expect(page.getByTestId('protein-bar')).toContainText('20 of 200 g');
  });

  test('Settings reports the live schema version and the meal count', async ({ page }) => {
    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Snack');
    await page.getByTestId('empty-add-food').click();
    await addFood(page, { name: 'Yoghurt', grams: 150, kcal: 60, protein: 10, carbs: 4, fat: 0.2 });
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);

    await page.goto('/settings');
    await openAdvanced(page);
    // The line to check on the phone after a schema bump: history intact, version current.
    // Singular: this line used to render "1 meals" regardless of count. Meals is the final
    // segment, so anchor to the end to tell "1 meal" apart from "1 meals".
    await expect(page.getByTestId('data-counts')).toHaveText(/· 1 meal$/);
    // v6 (problem reports) is the current schema — see src/db/db.ts's DB_VERSION.
    await expect(page.getByTestId('db-version')).toHaveText('Database v7');
  });

  test('a back-filled day reads in meal order, without a misleading time', async ({ page }) => {
    await page.goto('/food');
    await page.getByTestId('prev-day').click();
    await expect(page.getByTestId('day-label')).toHaveText('Yesterday');

    // Catch up on yesterday out of order, which is how catching up actually goes.
    for (const [name, slot, kcal] of [
      ['Dinner', 'Dinner', 900],
      ['Breakfast', 'Breakfast', 400],
      ['Lunch', 'Lunch', 600],
    ] as const) {
      await page.getByTestId('add-meal-button').click();
      await page.getByTestId('meal-name').fill(name);
      await page.getByRole('button', { name: slot, exact: true }).click();
      await page.getByTestId('empty-add-food').click();
      await addFood(page, { name, portion: '1', kcal, protein: 10, carbs: 10, fat: 10 });
      await page.getByTestId('save-meal').click();
      await page.waitForURL(/\/food\/[0-9a-f-]+$/);
      await page.goto('/food');
      await page.getByTestId('prev-day').click();
    }

    // Ordered by the slot, not by the order they were typed.
    // The meal rows, not the foods listed under them (each food here is named after its meal).
    const names = page.getByTestId('meal-row');
    await expect(names).toHaveCount(3);
    const order = await names.allInnerTexts();
    expect(order.map((t) => t.split('\n')[0])).toEqual(['Breakfast', 'Lunch', 'Dinner']);

    // And no clock time, because the only time on record is when the row was typed — today.
    for (const t of order) expect(t).not.toMatch(/\d{2}:\d{2}/);

    await expect(page.getByTestId('calories-bar')).toContainText('1,900 kcal');
  });

  test('a food eaten before is one tap the next time', async ({ page }) => {
    // Log it the long way once.
    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Breakfast');
    await page.getByTestId('empty-add-food').click();
    await addFood(page, { name: 'Porridge oats', grams: 80, kcal: 379, protein: 11, carbs: 60, fat: 8 });
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);

    // Next time, it is offered before a single number is typed.
    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Second breakfast');
    await page.getByTestId('empty-add-food').click();
    const suggestion = page.getByTestId('suggest-Porridge oats');
    await expect(suggestion).toBeVisible();
    await expect(suggestion).toContainText('379 kcal / 100 g');
    await expect(suggestion).toContainText('usually 80 g');
    await suggestion.click();

    // Everything is filled in, at the weight last eaten, and the row is no longer offered.
    await expect(page.getByTestId('food-name')).toHaveValue('Porridge oats');
    await expect(page.getByTestId('food-grams')).toHaveValue('80');
    await expect(page.getByTestId('food-kcal')).toHaveValue('379');
    await expect(page.getByTestId('food-eaten')).toContainText('303 kcal');
    await expect(suggestion).toBeHidden();

    await page.getByTestId('save-food').click();
    await expect(page.getByTestId('meal-total')).toContainText('303 kcal');
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);

    await page.goto('/food');
    await expect(page.getByTestId('calories-bar')).toContainText('606 kcal');
  });

  test('Save says it needs a name once there is something for it to be the reason for', async ({ page }) => {
    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Snack');
    await page.getByTestId('empty-add-food').click();

    // A sheet nobody has touched stays quiet, though Save is grey.
    await expect(page.getByTestId('save-food')).toBeDisabled();
    await expect(page.getByTestId('food-needs-name')).toBeHidden();

    // A figure typed with no name.
    await page.getByTestId('food-kcal').fill('250');
    await expect(page.getByTestId('food-needs-name')).toBeVisible();
    await expect(page.getByTestId('save-food')).toBeDisabled();

    // Naming it clears the line.
    await page.getByTestId('food-name').fill('Chicken fries');
    await expect(page.getByTestId('food-needs-name')).toBeHidden();
    await expect(page.getByTestId('save-food')).toBeEnabled();
  });

  test('a name typed then emptied says Save needs one, though no figure was typed', async ({ page }) => {
    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Snack');
    await page.getByTestId('empty-add-food').click();
    await page.getByTestId('food-name').fill('Chicken fries');
    await expect(page.getByTestId('save-food')).toBeEnabled();
    await expect(page.getByTestId('food-needs-name')).toBeHidden();

    await page.getByTestId('food-name').fill('');
    await expect(page.getByTestId('food-needs-name')).toBeVisible();
    await expect(page.getByTestId('save-food')).toBeDisabled();
  });

  test('typing narrows the remembered foods, and an unweighed one is never offered', async ({ page }) => {
    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Mixed');
    await page.getByTestId('empty-add-food').click();
    await addFood(page, { name: 'Porridge oats', grams: 80, kcal: 379, protein: 11, carbs: 60, fat: 8 });
    await page.getByTestId('add-food').click();
    await addFood(page, { name: 'Chicken thigh', grams: 200, kcal: 209, protein: 26, carbs: 0, fat: 11 });
    await page.getByTestId('add-food').click();
    // A whole portion has no per-100g figures, so there is nothing generalisable to remember.
    await addFood(page, { name: 'Mystery stew', portion: '1 bowl', kcal: 500, protein: 30, carbs: 40, fat: 20 });
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);

    await page.goto('/food/new');
    await page.getByTestId('empty-add-food').click();
    await expect(page.getByTestId('food-suggestions')).toBeVisible();
    await expect(page.getByTestId('suggest-Mystery stew')).toBeHidden();

    await page.getByTestId('food-name').fill('chick');
    await expect(page.getByTestId('suggest-Chicken thigh')).toBeVisible();
    await expect(page.getByTestId('suggest-Porridge oats')).toBeHidden();
  });

  test('looking up a label fills the numbers, and says so plainly when it cannot', async ({ page }) => {
    // Answer the lookup from the test, so this never depends on a database in Paris.
    await page.route('**/*openfoodfacts.org/**', async (route) => {
      const url = route.request().url();
      const wanted = decodeURIComponent(url).toLowerCase().includes('trek');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          products: wanted
            ? [
                {
                  code: '5060088709054',
                  product_name: 'TREK PROTEIN FLAPJACKS',
                  brands: ['Trek'],
                  serving_quantity: 50,
                  nutriments: { 'energy-kcal_100g': 452, proteins_100g: 18.5, carbohydrates_100g: 44, fat_100g: 22 },
                },
              ]
            : [],
        }),
      });
    });

    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Snack');
    await page.getByTestId('empty-add-food').click();

    // Nothing to look up until there is a name.
    await expect(page.getByTestId('lookup-food')).toBeHidden();
    await page.getByTestId('food-name').fill('Protein Flapjack');
    await page.getByTestId('food-brand').fill('Trek');
    await page.getByTestId('lookup-food').click();

    // Label values, the pack's own serving weight, and a title-cased name.
    await expect(page.getByTestId('food-kcal')).toHaveValue('452');
    await expect(page.getByTestId('food-grams')).toHaveValue('50');
    await expect(page.getByTestId('food-name')).toHaveValue('Trek Protein Flapjacks');
    await expect(page.getByTestId('food-eaten')).toContainText('226 kcal');
    // Once a label has answered there is nothing left to look up.
    await expect(page.getByTestId('lookup-food')).toBeHidden();

    await page.getByTestId('save-food').click();
    await expect(page.getByTestId('meal-total')).toContainText('226 kcal');

    // A food the database does not have says so, in one line, and changes nothing.
    await page.getByTestId('add-food').click();
    await page.getByTestId('food-name').fill('Nan bread thing');
    await page.getByTestId('lookup-food').click();
    await expect(page.getByTestId('lookup-none')).toBeVisible();
    await expect(page.getByTestId('food-kcal')).toHaveValue('');
  });

  test('the label lookup can be switched off, and then makes no request at all', async ({ page }) => {
    let asked = 0;
    await page.route('**/*openfoodfacts.org/**', async (route) => {
      asked += 1;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ products: [] }) });
    });

    await page.goto('/settings');
    await openAdvanced(page);
    await page.getByRole('switch', { name: /Look up labels online/ }).click();
    await expect(page.getByText('Off.')).toBeVisible();

    await page.goto('/food/new');
    await page.getByTestId('empty-add-food').click();
    await page.getByTestId('food-name').fill('Protein Flapjack');
    await expect(page.getByTestId('lookup-food')).toBeHidden();
    expect(asked).toBe(0);
  });

  test('a lookup that cannot reach the service says so, and never hangs', async ({ page }) => {
    // The real failure this guards: the full-text search host sends no CORS header, so in a plain
    // browser the request is blocked before the response can be read. Whatever the cause, the
    // button must come back and the message must not blame the user's connection.
    await page.route('**/*openfoodfacts.org/**', (route) => route.abort('failed'));

    await page.goto('/food/new');
    await page.getByTestId('empty-add-food').click();
    await page.getByTestId('food-name').fill('Protein Flapjack');
    await page.getByTestId('food-brand').fill('Trek');
    await page.getByTestId('lookup-food').click();

    await expect(page.getByTestId('lookup-unavailable')).toBeVisible();
    await expect(page.getByTestId('lookup-offline')).toBeHidden();
    await expect(page.getByTestId('lookup-food')).toBeEnabled();
    await expect(page.getByTestId('lookup-food')).toHaveText('Look up the label');

    // And the food can still be logged by hand, which is the whole point of it degrading.
    await addFood(page, { name: 'Protein Flapjack', grams: 50, kcal: 452, protein: 18.5, carbs: 44, fat: 22 });
    await expect(page.getByTestId('meal-total')).toContainText('226 kcal');
  });

  test('a correction outranks a later label, and a remembered food can be forgotten', async ({ page }) => {
    await page.route('**/*openfoodfacts.org/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          products: [
            {
              code: '1',
              product_name: 'TREK PROTEIN FLAPJACKS',
              brands: ['Trek'],
              serving_quantity: 50,
              nutriments: { 'energy-kcal_100g': 500, proteins_100g: 3, carbohydrates_100g: 60, fat_100g: 27 },
            },
          ],
        }),
      });
    });

    // Look the label up, then correct its figures by hand.
    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Snack');
    await page.getByTestId('empty-add-food').click();
    await page.getByTestId('food-name').fill('Protein Flapjack');
    await page.getByTestId('food-brand').fill('Trek');
    await page.getByTestId('lookup-food').click();
    await expect(page.getByTestId('food-kcal')).toHaveValue('500');

    await page.getByTestId('food-kcal').fill('210');
    await page.getByTestId('save-food').click();
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);

    // Log it again the same way. The label must not undo the correction.
    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Snack two');
    await page.getByTestId('empty-add-food').click();
    await page.getByTestId('food-name').fill('Protein Flapjack');
    await page.getByTestId('food-brand').fill('Trek');
    await page.getByTestId('lookup-food').click();
    await expect(page.getByTestId('food-kcal')).toHaveValue('500');
    await page.getByTestId('save-food').click();
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);

    // The remembered figures are still the ones typed by hand.
    await page.goto('/food/new');
    await page.getByTestId('empty-add-food').click();
    const suggestion = page.getByTestId('suggest-Trek Protein Flapjacks');
    await expect(suggestion).toContainText('210 kcal / 100 g');

    // And it can be forgotten.
    await page.getByTestId('forget-Trek Protein Flapjacks').click();
    await expect(suggestion).toBeHidden();
  });

  test('a slow lookup cannot land on a food it was not asked about', async ({ page }) => {
    let release: (() => void) | null = null;
    await page.route('**/*openfoodfacts.org/**', async (route) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          products: [
            { code: '1', product_name: 'TREK PROTEIN FLAPJACKS', brands: ['Trek'], serving_quantity: 50, nutriments: { 'energy-kcal_100g': 452, proteins_100g: 18.5, carbohydrates_100g: 44, fat_100g: 22 } },
          ],
        }),
      });
    });

    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Lunch');
    await page.getByTestId('empty-add-food').click();
    await page.getByTestId('food-name').fill('Protein Flapjack');
    await page.getByTestId('food-brand').fill('Trek');
    await page.getByTestId('lookup-food').click();

    // Give up waiting and type a different food entirely.
    await page.getByTestId('food-name').fill('Chicken thigh');
    await page.getByTestId('food-brand').fill('');
    await page.getByTestId('food-grams').fill('200');
    await page.getByTestId('food-kcal').fill('209');

    await expect.poll(() => release !== null).toBe(true);
    release!();

    // The flapjack's label must not overwrite the chicken.
    await expect(page.getByTestId('food-name')).toHaveValue('Chicken thigh');
    await expect(page.getByTestId('food-kcal')).toHaveValue('209');
    await expect(page.getByTestId('food-grams')).toHaveValue('200');
  });

  test('progress averages only the days that were logged, and says how many', async ({ page }) => {
    await saveSettings(page);

    // Two logged days in a fourteen-day window: today, and yesterday via the day navigation.
    await page.goto('/food/new');
    await page.getByTestId('meal-name').fill('Today');
    await page.getByTestId('empty-add-food').click();
    await addFood(page, { name: 'Today', portion: '1', kcal: 3000, protein: 200, carbs: 100, fat: 80 });
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);

    await page.goto('/food');
    await page.getByTestId('prev-day').click();
    await page.getByTestId('add-meal-button').click();
    await page.getByTestId('meal-name').fill('Yesterday');
    await page.getByTestId('empty-add-food').click();
    await addFood(page, { name: 'Yesterday', portion: '1', kcal: 2600, protein: 200, carbs: 100, fat: 80 });
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);

    await page.goto('/progress');
    await page.getByRole('radio', { name: '2 weeks' }).click();

    // The average is of the two logged days (2,800), not of fourteen days with twelve zeros (400).
    await expect(page.getByTestId('avg-kcal')).toHaveText('2,800 kcal');
    await expect(page.getByTestId('days-logged')).toHaveText('2 of 14');
    await expect(page.getByTestId('thin-coverage')).toBeVisible();
  });

  test('a meal eaten before can be repeated onto the day being viewed', async ({ page }) => {
    // Log a breakfast yesterday.
    await page.goto('/food');
    await page.getByTestId('prev-day').click();
    await page.getByTestId('add-meal-button').click();
    await page.getByTestId('meal-name').fill('Breakfast');
    await page.getByTestId('empty-add-food').click();
    await addFood(page, { name: 'Porridge oats', grams: 80, kcal: 379, protein: 11, carbs: 60, fat: 8 });
    await page.getByTestId('add-food').click();
    await addFood(page, { name: 'Whey', portion: '1 scoop', kcal: 120, protein: 24, carbs: 3, fat: 1.5 });
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);

    // Today: two taps to have the same breakfast again.
    await page.goto('/food');
    await expect(page.getByTestId('calories-bar')).toContainText('0 kcal');
    await page.getByTestId('repeat-meal').click();
    await page.getByRole('button', { name: /^Breakfast/ }).click();
    await expect(page).toHaveURL(/\/food\/[0-9a-f-]+$/);
    await expect(page.getByTestId('meal-total')).toContainText('423 kcal');

    await page.goto('/food');
    await expect(page.getByTestId('calories-bar')).toContainText('423 kcal');

    // The day it came from still has its own copy.
    await page.getByTestId('prev-day').click();
    await expect(page.getByTestId('calories-bar')).toContainText('423 kcal');
  });

  test('the day lists each meal\'s foods, says what is left, changes a food in place and undoes a removal', async ({ page }) => {
    await page.goto('/food');
    await page.getByTestId('add-meal-button').click();
    await page.getByTestId('meal-name').fill('Breakfast');
    await page.getByTestId('empty-add-food').click();
    await addFood(page, { name: 'Oats', grams: 100, kcal: 379, protein: 11, carbs: 60, fat: 8 });
    await page.getByTestId('add-food').click();
    await addFood(page, { name: 'Whey', portion: '1 scoop', kcal: 120, protein: 24, carbs: 3, fat: 1.5 });
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);
    await page.goto('/food');

    // Each food under its meal, with its amount and its calories; protein left beside calories.
    const foods = page.getByTestId('meal-food');
    await expect(foods).toHaveText(['Oats100 g379 kcal', 'Whey1 scoop120 kcal']);
    // The day's protein target is the seed's (a leg day's or not); read it off the bar the foods have reached.
    await expect(page.getByTestId('protein-bar')).toContainText('35 of');
    const target = Number((await page.getByTestId('protein-bar').innerText()).match(/of\s*([\d,]+) g/)![1]);
    // The ring says what is left, big, from the two figures under it.
    await expect(page.getByTestId('protein-bar')).toHaveAttribute('data-state', 'left');
    await expect(page.getByTestId('protein-bar')).toContainText(`${target - 35} g`);

    // A tap on a food opens it here, on the day: halve the oats and the day follows.
    await foods.nth(0).click();
    await page.getByTestId('food-grams').fill('50');
    await page.getByTestId('save-food').click();
    await expect(foods).toHaveText(['Oats50 g190 kcal', 'Whey1 scoop120 kcal']);
    // 5.5 g from the oats is shown as 6, as on the bar, so the two never disagree: 6 + 24.
    await expect(page.getByTestId('protein-bar')).toContainText(`${target - 30} g`);

    // Removing one says so with an Undo, which puts it back where it was.
    await foods.nth(0).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(foods).toHaveText(['Whey1 scoop120 kcal']);
    await page.getByTestId('toast').getByRole('button', { name: 'Undo' }).click();
    await expect(foods).toHaveText(['Oats50 g190 kcal', 'Whey1 scoop120 kcal']);
  });

  test('a meal saved as a usual is offered when it is not on the day, logs in one tap, and comes off with Undo', async ({ page }) => {
    await page.goto('/food');
    await expect(page.getByTestId('usual-meals')).toHaveCount(0);
    await page.getByTestId('add-meal-button').click();
    await page.getByTestId('meal-name').fill('Shake');
    await page.getByTestId('empty-add-food').click();
    await addFood(page, { name: 'Whey', portion: '1 scoop', kcal: 120, protein: 24, carbs: 3, fat: 1.5 });
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);
    await page.goto('/food');

    await page.getByTestId('meal-more-Shake').click();
    await expect(page.getByTestId('usual-toggle')).toHaveText('Save as usual');
    await page.getByTestId('usual-toggle').click();
    await expect(page.getByText('Saved as a usual', { exact: true })).toBeVisible();
    // It is on the day already, so it is not offered; the menu now offers to remove it.
    await page.getByTestId('meal-more-Shake').click();
    await expect(page.getByTestId('usual-toggle')).toHaveText('Remove from usuals');
    await expect(page.getByTestId('usual-meals')).toHaveCount(0);

    // Off the day, it is offered: one tap puts it back on, and Undo takes it off again.
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('Nothing logged today')).toBeVisible();
    const usual = page.getByTestId('usual-meal');
    await expect(usual).toHaveText(['Shake120 kcal · P 24+']);
    await usual.click();
    await expect(page.getByTestId('meal-food')).toHaveText(['Whey1 scoop120 kcal']);
    await expect(page.getByTestId('usual-meals')).toHaveCount(0);
    await page.getByTestId('toast').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Nothing logged today')).toBeVisible();
    await expect(usual).toHaveCount(1);
  });

  test('reaching the protein target says so on the day, with the way to the first protein badge', async ({ page }) => {
    await page.goto('/food');
    await expect(page.getByTestId('protein-hit')).toHaveCount(0);
    await page.getByTestId('add-meal-button').click();
    await page.getByTestId('meal-name').fill('Dinner');
    await page.getByTestId('empty-add-food').click();
    await addFood(page, { name: 'Steak', portion: '1', kcal: 1200, protein: 250, carbs: 0, fat: 20 });
    await page.getByTestId('save-meal').click();
    await page.waitForURL(/\/food\/[0-9a-f-]+$/);
    await page.goto('/food');

    await expect(page.getByTestId('meal-food')).toHaveCount(1);
    // Protein past its target is a hit, not an overage: the ring says so with what was eaten.
    await expect(page.getByTestId('protein-bar')).toHaveAttribute('data-state', 'hit');
    await expect(page.getByTestId('protein-bar')).toContainText('250 g');
    // One day hit of the ten the first badge takes.
    await expect(page.getByTestId('protein-hit')).toHaveText('Protein hit9 to go · 10-day badge');
  });

  test('there is nothing to copy before anything has been eaten', async ({ page }) => {
    await page.goto('/food');
    await page.getByTestId('repeat-meal').click();
    await expect(page.getByText('Nothing to copy yet.')).toBeVisible();
  });
});

test.describe('left open overnight', () => {
  test.use({ timezoneId: 'Europe/London' });

  test('the Food screen moves on to the new day at midnight, so breakfast is not logged to yesterday', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-10-15T23:58:30+01:00') });
    await fresh(page);
    await page.goto('/food');
    await expect(page.getByTestId('day-label')).toHaveText('Today');
    await expect(page.getByTestId('week-day-2026-10-15')).toBeVisible();

    await page.clock.fastForward('03:00');
    // The new day has reached the screen (the week strip ends on it) before the label is read.
    await expect(page.getByTestId('week-day-2026-10-16')).toBeVisible();
    await expect(page.getByTestId('day-label')).toHaveText('Today');
  });
});
