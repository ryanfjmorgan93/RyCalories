import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { addDays, isoToDateKey } from '@/domain/dates';
import { fmtDayKey, fmtGrams, fmtKcal, fmtNum, fmtTime, plural } from '@/domain/format';
import { ESTIMATE_MARK, isEstimate } from '@/domain/claudeFood';
import { ZERO } from '@/domain/food';
import { defaultSlot } from '@/domain/mealSlot';
import { mealSignature } from '@/domain/usualMeals';
import type { LabelNutrition } from '@/domain/products';
import type { MealItem, MealSlot } from '@/domain/types';
import { sweepKeptPhotos } from '@/state/claudeFood';
import { noteMealLogged } from '@/state/mealMoment';
import { dayView } from '@/db/todayQueries';
import { foodDays } from '@/db/gameQueries';
import { foodLadders } from '@/domain/badges';
import {
  copyDay,
  deleteItem,
  deleteMeal,
  mealCountOnDay,
  removeUsual,
  repeatMeal,
  restoreItem,
  restoreMeal,
  saveUsual,
  sumItems,
  updateItem,
  type MealWithItems,
  type NewMealItem,
} from '@/db/foodRepo';
import { Button, IconButton } from '@/ui/components/Button';
import { Card, Divider, EmptyState, Row } from '@/ui/components/Card';
import { MacroLine, TargetBar, TargetRing } from '@/ui/components/MacroBar';
import { FuelGauge } from '@/ui/FuelGauge';
import { DietCheckRow } from '@/ui/DietCheckRow';
import { Confirm, Sheet } from '@/ui/components/Sheet';
import { toast } from '@/ui/components/Toast';
import { BackIcon, ChevronIcon, MoreIcon, PlusIcon } from '@/ui/components/TopBar';
import { AddFoodSheet, CameraGlyph } from '@/ui/AddFoodSheet';
import { UsualMeals } from '@/ui/UsualMeals';
import { FoodCoachLines } from '@/ui/FoodCoachLines';
import { FoodItemSheet } from '@/ui/FoodItemSheet';
import { HexPanel, Segments } from '@/ui/GameMarks';
import { FoodWeekStrip } from '@/ui/FoodWeekStrip';
import { useDayMeals, useRecentMeals, useSettings, useToday } from '@/ui/hooks';
import { useClaudeFood } from '@/ui/useClaudeFood';
import { itemPatch } from './MealEditScreen';

/**
 * The day's food. Deliberately the whole feature on one screen: what the target is, what has
 * been eaten, and every meal, each one tap from being edited.
 */
export function FoodScreen() {
  const nav = useNavigate();
  const today = useToday();
  const [date, setDate] = useState(today);
  const [menuFor, setMenuFor] = useState<MealWithItems | null>(null);
  const [deleteFor, setDeleteFor] = useState<MealWithItems | null>(null);
  const [copying, setCopying] = useState(false);
  const [repeatOpen, setRepeatOpen] = useState(false);
  const settings = useSettings();
  // The saved usual this meal is, if it is one: the menu then offers to remove it instead.
  const menuKey = menuFor ? mealSignature(menuFor.meal.name, menuFor.items) : null;
  const menuUsual = menuKey === null ? undefined : (settings?.usualMeals ?? []).find((u) => mealSignature(u.name, u.items) === menuKey);
  // The Add food sheet: closed (null), or open. A reader (photo, label) that closed it brings it back
  // on the same slot, and a label it read opens straight on the amount step.
  const [addFood, setAddFood] = useState<{ slot?: MealSlot; label?: LabelNutrition } | null>(null);
  const claude = useClaudeFood({
    reopen: (ctx) => setAddFood({ slot: ctx.slot }),
    onLabel: (ctx, label) => setAddFood({ slot: ctx.slot, label }),
  });

  // Kept meal photos whose meal is gone (undone or deleted) are tidied away when the screen opens.
  useEffect(() => {
    void sweepKeptPhotos();
  }, []);

  // Roll the view onto the new day if the app is left open past midnight, but only while
  // looking at today — never yank the screen away from a day being edited.
  //
  // This needs the PREVIOUS value of `today` to know whether the user was looking at "today".
  // Comparing against the new value cannot work: by the time the effect runs, `today` is already
  // the new day, so `d === today` is false for the very screen that should move, and the whole
  // effect collapses into a no-op. Left that way, a meal added at 00:20 is written to yesterday.
  // The old day is read into a local first: React may run the updater later, after the ref has moved on.
  const prevToday = useRef(today);
  useEffect(() => {
    const was = prevToday.current;
    prevToday.current = today;
    setDate((d) => (d === was ? today : d));
  }, [today]);

  const yesterday = addDays(today, -1);
  const isToday = date === today;

  // "Copy yesterday" shows on an empty day whose previous day has food. Both counts come from one
  // live query that says which day it answered for: dexie-react-hooks keeps its previous result
  // across a dependency change, so trusting a stale answer could offer the button on a day that
  // already has meals, for the length of one IndexedDB round trip.
  const dayBefore = addDays(date, -1);
  const counts = useLiveQuery(
    async () => ({ date, dayBefore, shown: await mealCountOnDay(date), before: await mealCountOnDay(dayBefore) }),
    [date, dayBefore],
  );
  const copyable = counts && counts.date === date && counts.dayBefore === dayBefore && counts.shown === 0 ? counts.before : 0;
  const [copyingDay, setCopyingDay] = useState(false);
  const copyPreviousDay = async () => {
    // Latched before the await: copyDay mints new ids on every call, so a second tap would put
    // the whole day onto this one twice.
    if (copyingDay) return;
    setCopyingDay(true);
    try {
      const n = await copyDay(dayBefore, date);
      if (n > 0) toast(`Copied ${plural(n, 'meal')}`);
    } catch {
      toast('Could not copy the day', 'danger');
    } finally {
      setCopyingDay(false);
    }
  };

  return (
    <div>
      {/* Open on the stage, no bar (v5), like Home. */}
      <div aria-hidden="true" className="fixed inset-x-0 top-0 z-30 h-[var(--inset-top)] bg-bg" />
      <h1 className="sr-only">Food</h1>

      <div className="pt-safe px-4">
        {/* Day navigation. Forward is capped at today: there is no logging food you have not eaten. */}
        <div className="-mx-2 flex items-center gap-1 pt-3">
          <IconButton label="Previous day" onClick={() => setDate(addDays(date, -1))} data-testid="prev-day">
            <BackIcon />
          </IconButton>
          <button
            type="button"
            onClick={() => setDate(today)}
            disabled={isToday}
            className="min-h-11 min-w-0 flex-1 break-words text-center text-[11px] font-medium uppercase tracking-[0.2em] disabled:opacity-100"
            data-testid="day-label"
          >
            {fmtDayKey(date, today, yesterday)}
          </button>
          <IconButton label="Next day" disabled={isToday} onClick={() => setDate(addDays(date, 1))} data-testid="next-day">
            <ChevronIcon className="text-current" />
          </IconButton>
        </div>

        {/* Keyed by the day. dexie-react-hooks keeps its previous result across a dependency
            change, so without a remount the old day's meals, calories and protein paint under the
            new day's heading until IndexedDB answers — and the Loading branch, which exists to say
            exactly that, never shows after first mount. The week strip between the two halves is
            NOT keyed: it reads a window ending on the day, and keeping it mounted lets it move from
            one window to the next without blanking. The actions sit above the meals, so Add food
            stays in reach however long the day's list grows; the week sits under them. */}
        <DaySummary key={`summary-${date}`} date={date} today={today} />
        <FoodCoachLines date={date} today={today} />
        {isToday && <UsualMeals date={date} slot={defaultSlot()} />}
        <div className="h-4" />

        {/* Add food between the two quickest ways to it: copy a meal (most food is repeat food: two
            taps, not six) and a photo of the plate. */}
        <div className="flex items-center gap-2">
          <IconButton label="Copy a meal" onClick={() => setRepeatOpen(true)} data-testid="repeat-meal" className={ROUND}>
            <RepeatIcon />
          </IconButton>
          <Button size="lg" variant="primary" icon={<PlusIcon />} className="flex-1" onClick={() => setAddFood({})} data-testid="add-food-button">
            Add food
          </Button>
          <IconButton label="Photo of a meal" onClick={() => claude.onPhoto({ date, slot: defaultSlot() })} data-testid="photo-meal" className={ROUND}>
            <CameraGlyph size={22} />
          </IconButton>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" className="font-medium" onClick={() => nav(`/food/new?date=${date}`)} data-testid="add-meal-button">
            Add meal
          </Button>
          <Button size="sm" variant="secondary" className="font-medium" onClick={() => nav(`/food/recipes?date=${date}`)} data-testid="recipes-button">
            Recipes
          </Button>
          {copyable > 0 && (
            // It says "yesterday" only while today is the day shown; on any other day the source is the
            // day before that one, and it says so.
            <Button size="sm" variant="secondary" className="font-medium" disabled={copyingDay} onClick={() => void copyPreviousDay()} data-testid="copy-yesterday">
              {`Copy ${isToday ? 'yesterday' : 'day before'} · ${plural(copyable, 'meal')}`}
            </Button>
          )}
        </div>
        <div className="h-8" />
        <DayMeals key={`meals-${date}`} date={date} isToday={isToday} onMenu={setMenuFor} />
        <div className="h-4" />
        {isToday && <DietCheckRow className="mb-4" />}
        <FoodWeekStrip date={date} today={today} onPick={setDate} />
        <div className="h-8" />
      </div>

      {addFood && (
        <AddFoodSheet
          date={date}
          {...(addFood.slot ? { slot: addFood.slot } : {})}
          {...(addFood.label ? { start: addFood.label } : {})}
          onClose={() => setAddFood(null)}
          onPhoto={claude.onPhoto}
          onDescribe={claude.onDescribe}
          onLink={claude.onLink}
          onSnapLabel={claude.onSnapLabel}
          onLogged={(logged) => noteMealLogged({ mealId: logged.mealId, itemIds: logged.itemIds })}
        />
      )}
      {claude.host}

      <RepeatSheet open={repeatOpen} date={date} onClose={() => setRepeatOpen(false)} />

      <Sheet open={menuFor !== null} onClose={() => setMenuFor(null)} title={menuFor?.meal.name}>
        <div className="grid gap-3">
          <Button
            size="lg"
            full
            disabled={copying}
            onClick={async () => {
              // Close the sheet and latch BEFORE the await. Copying reads a meal and writes two
              // tables; leaving the button live and the sheet open for that whole round trip is
              // exactly the moment a second tap lands, and repeatMeal mints a new id every call,
              // so the day quietly gains two identical meals.
              const source = menuFor;
              if (!source || copying) return;
              setCopying(true);
              setMenuFor(null);
              try {
                const id = await repeatMeal(source.meal.id, today);
                if (id) {
                  toast('Copied to today');
                  nav(`/food/${id}`);
                }
              } finally {
                setCopying(false);
              }
            }}
          >
            Copy to today
          </Button>
          {menuFor && menuFor.items.length > 0 && (
            <Button
              size="lg"
              full
              onClick={async () => {
                const source = menuFor;
                setMenuFor(null);
                if (menuUsual) {
                  await removeUsual(menuUsual.id);
                  toast('Removed from your usuals');
                } else {
                  await saveUsual(source);
                  toast('Saved as a usual', 'ok');
                }
              }}
              data-testid="usual-toggle"
            >
              {menuUsual ? 'Remove from usuals' : 'Save as usual'}
            </Button>
          )}
          <Button
            size="lg"
            full
            variant="danger"
            onClick={() => {
              setDeleteFor(menuFor);
              setMenuFor(null);
            }}
          >
            Delete
          </Button>
        </div>
      </Sheet>

      <Confirm
        open={deleteFor !== null}
        title={`Delete ${deleteFor?.meal.name ?? 'meal'}?`}
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleteFor(null)}
        onConfirm={async () => {
          if (!deleteFor) return;
          const gone = deleteFor;
          await deleteMeal(gone.meal.id);
          setDeleteFor(null);
          toast('Meal deleted', 'neutral', { label: 'Undo', onClick: () => void restoreMeal(gone) });
        }}
      />
    </div>
  );
}

function capitalise(s: string): string {
  return s[0]!.toUpperCase() + s.slice(1);
}

/**
 * The day's targets and what has been eaten against them. Mounted with `key` by the day, so its
 * live queries start clean on every day change rather than replaying the previous day's answer.
 */
function DaySummary({ date, today }: { date: string; today: string }) {
  const settings = useSettings();
  const view = useLiveQuery(async () => (settings ? dayView(date, settings, today) : undefined), [date, settings, today]);
  const eaten = view?.eaten ?? ZERO;
  const hit = view !== undefined && view.proteinTarget > 0 && eaten.protein >= view.proteinTarget;
  // The ladder the day counts towards, read only once the day has hit (it sweeps every day of food).
  const ladder = useLiveQuery(async () => (hit && settings ? foodLadders(await foodDays(settings)).find((l) => l.id === 'protein-days') : undefined), [hit, settings, eaten.protein]);

  return (
    <>
      {view?.legDay && (
        <div className="label pb-3 text-center">
          {view.legDayBasis === 'planned' ? 'Leg day (planned)' : 'Leg day'}
        </div>
      )}

      {hit && view && (
        <HexPanel
          mark={
            <>
              <span className="num text-lg font-medium leading-none">{fmtNum(view.proteinTarget)}</span>
              <span className="mt-0.5 text-[9px] font-semibold tracking-[0.1em]">G</span>
            </>
          }
          title="Protein hit"
          detail={`${fmtGrams(eaten.protein)} of ${fmtGrams(view.proteinTarget)}`}
          className="mb-3"
          testId="protein-hit"
        >
          {ladder?.next && (
            <>
              <Segments percent={Math.min(99, Math.floor(ladder.next.done * 100 + 1e-6))} label={`To ${ladder.next.name}`} className="mt-3 h-2" />
              <div className="num mt-1.5 flex justify-between text-xs text-muted">
                <span>{ladder.next.name}</span>
                <span className="text-accent">{ladder.next.toGo}</span>
              </div>
            </>
          )}
        </HexPanel>
      )}

      {/* The calories on a fuel gauge in the silver studio, the figures under it, then what is left. */}
      <Card framed className="p-1.5">
        {view?.calories ? (
          <div className="studio flex flex-col items-center rounded-[1.125rem] px-4 pb-3 pt-4">
            <FuelGauge eaten={eaten.kcal} target={view.calories.kcal} />
            <div className="num mt-1 text-[13px] text-[#3a352c]" data-testid="calories-bar">
              <span className="sr-only">Calories </span>
              {fmtKcal(eaten.kcal)} / {fmtKcal(view.calories.kcal)}
            </div>
          </div>
        ) : (
          <div className="p-4">
            <TargetBar label="Calories" value={eaten.kcal} target={null} unit="kcal" testId="calories-bar" />
          </div>
        )}
        {/* What is left, as a sentence in the serif (v5): the calories, then the protein, quieter.
            Over says over: a zero here would be the tidy lie the bars are written not to tell. */}
        {view && (view.calories || view.proteinTarget !== null) && (
          <div className="serif px-3.5 pb-4 pt-3.5 text-[2rem]">
            {view.calories && (
              <p>
                <Left left={view.calories.kcal - eaten.kcal} text={fmtKcal} testId="remaining" />.
              </p>
            )}
            {view.proteinTarget !== null && (
              <p className="serif-quiet">
                <Left left={view.proteinTarget - eaten.protein} text={(n) => `${fmtGrams(n)} of protein`} testId="protein-left" />.
              </p>
            )}
          </div>
        )}
      </Card>

      {/* Carbs and fat have a target only once one is set; until then their ring is empty. */}
      <div className="mt-4 flex justify-around">
        <TargetRing label="Protein" value={eaten.protein} target={view?.proteinTarget ?? null} testId="protein-bar" />
        <TargetRing label="Carbs" value={eaten.carbs} target={settings?.carbTarget ?? null} testId="carbs-bar" />
        <TargetRing label="Fat" value={eaten.fat} target={settings?.fatTarget ?? null} testId="fat-bar" />
      </div>
    </>
  );
}

/** How much of a target is left, or how far over it the day is, in the day's sentence. */
function Left({ left, text, testId }: { left: number; text: (n: number) => string; testId: string }) {
  const over = left < 0;
  return (
    <span className={`num ${over ? 'text-warn' : ''}`} data-testid={testId}>
      {text(Math.abs(left))} {over ? 'over' : 'left'}
    </span>
  );
}

/** The day's meals, each one tap from being edited. Keyed by the day, like `DaySummary`. */
function DayMeals({ date, isToday, onMenu }: { date: string; isToday: boolean; onMenu: (m: MealWithItems) => void }) {
  const nav = useNavigate();
  const meals = useDayMeals(date);
  const [editing, setEditing] = useState<MealItem | null>(null);
  const draft: NewMealItem | undefined = editing
    ? { name: editing.name, portion: editing.portion, nutrition: editing.nutrition, source: editing.source, brand: editing.brand, product: editing.product }
    : undefined;

  return (
    <>
      {meals === undefined && <div className="py-8 text-center text-sm text-muted">Loading…</div>}
      {meals && meals.length === 0 && <EmptyState>Nothing logged{isToday ? ' today' : ''}.</EmptyState>}
      {/* Each meal one card: a tap on its head opens the meal, a tap on a food opens that food without
          leaving the day. */}
      {meals && meals.length > 0 && (
        <div className="space-y-3">
          {meals.map((m) => (
            <Card framed key={m.meal.id} className="overflow-hidden">
              <div className="flex items-center gap-1 pl-4 pr-1">
                <button type="button" onClick={() => nav(`/food/${m.meal.id}`)} className="flex min-h-14 min-w-0 flex-1 items-center justify-between gap-3 py-3 text-left" data-testid="meal-row">
                  <span className="min-w-0">
                    <span className="block break-words text-lg font-medium leading-tight">{m.meal.name}</span>
                    <MealSubtitle m={m} />
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="num block text-[15px]">
                      {m.items.some(isEstimate) ? `${ESTIMATE_MARK} ` : ''}
                      {fmtKcal(m.macros.kcal)}
                    </span>
                    <MacroLine m={m.macros} className="block text-[11px] text-dim" />
                  </span>
                </button>
                <IconButton label={`More for ${m.meal.name}`} onClick={() => onMenu(m)} data-testid={`meal-more-${m.meal.name}`}>
                  <MoreIcon />
                </IconButton>
              </div>
              {m.items.length > 0 && (
                <div className="divide-y divide-line/70 border-t border-line/70">
                  {m.items.map((item) => (
                    <button key={item.id} type="button" onClick={() => setEditing(item)} className="flex min-h-12 w-full items-center gap-3 px-4 text-left active:bg-fg/[0.04]" data-testid="meal-food">
                      <span className="min-w-0 flex-1 truncate text-[15px]">{item.name}</span>
                      <span className="num max-w-[40%] shrink-0 truncate text-[13px] text-muted">{item.portion}</span>
                      <span className="num w-[4.5rem] shrink-0 text-right text-[13px] text-muted">
                        {isEstimate(item) ? `${ESTIMATE_MARK} ` : ''}
                        {fmtKcal(sumItems([item]).kcal)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <FoodItemSheet
        key={editing?.id ?? 'none'}
        open={editing !== null}
        item={draft}
        onClose={() => setEditing(null)}
        onDelete={async () => {
          const row = editing;
          setEditing(null);
          if (!row) return;
          await deleteItem(row.id);
          toast(`${row.name} removed`, 'neutral', { label: 'Undo', onClick: () => void restoreItem(row) });
        }}
        onSave={async (item) => {
          const row = editing;
          setEditing(null);
          if (!row) return;
          await updateItem(row.id, itemPatch(item), { ...(item.barcode ? { barcode: item.barcode } : {}), ...(item.units ? { units: item.units } : {}) });
        }}
      />
    </>
  );
}

/**
 * Slot, time and item count. The time is shown only when the meal was recorded on the day it
 * counts towards: on a back-filled day `loggedAt` is when it was typed, so printing it next to the
 * slot would assert that Monday's dinner was eaten at 09:14 on Tuesday.
 */
function MealSubtitle({ m }: { m: MealWithItems }) {
  const sameDay = isoToDateKey(m.meal.loggedAt) === m.meal.date;
  // The slot only when the name does not already say it ("Breakfast · Breakfast" said nothing).
  const slot = m.meal.slot && capitalise(m.meal.slot) !== m.meal.name ? capitalise(m.meal.slot) : '';
  const parts = [slot, sameDay ? fmtTime(m.meal.loggedAt) : ''].filter(Boolean);
  parts.push(`${m.items.length} ${m.items.length === 1 ? 'item' : 'items'}`);
  return <span className="mt-0.5 block text-[13px] text-muted">{parts.join(' · ')}</span>;
}

/** Pick a meal eaten before and put it on this day. */
function RepeatSheet({ open, date, onClose }: { open: boolean; date: string; onClose: () => void }) {
  const nav = useNavigate();
  const recent = useRecentMeals(open ? date : '', 8);
  const [busy, setBusy] = useState(false);

  const repeat = async (m: MealWithItems) => {
    // Latched and closed before the await, like every other write-then-navigate here: repeatMeal
    // mints a new id per call, so a second tap would put the meal on the day twice.
    if (busy) return;
    setBusy(true);
    onClose();
    try {
      const id = await repeatMeal(m.meal.id, date);
      if (id) {
        toast('Meal added');
        nav(`/food/${id}`);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Copy a meal">
      {recent === undefined && <div className="py-6 text-center text-sm text-muted">Loading…</div>}
      {recent && recent.length === 0 && <EmptyState>Nothing to copy yet.</EmptyState>}
      {recent && recent.length > 0 && (
        <Card>
          {recent.map((m, i) => (
            <div key={m.meal.id}>
              {i > 0 && <Divider />}
              <Row
                onClick={() => void repeat(m)}
                title={m.meal.name}
                subtitle={m.items.map((it) => it.name).join(', ')}
                right={
                  <div className="text-right">
                    <div className="num text-lg tabular-nums">{fmtKcal(m.macros.kcal)}</div>
                    <MacroLine m={m.macros} className="text-[11px] text-muted" />
                  </div>
                }
              />
            </div>
          ))}
        </Card>
      )}
    </Sheet>
  );
}

/** A round action beside Add food: a full tap target with a cream hairline rim. */
const ROUND = 'h-14 w-14 text-fg shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_22%,transparent)]';

function RepeatIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 9a6 6 0 0 1 11-3l2 2M19 15a6 6 0 0 1-11 3l-2-2M18 4v4h-4M6 20v-4h4" />
    </svg>
  );
}

