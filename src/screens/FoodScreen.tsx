import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { addDays, isoToDateKey } from '@/domain/dates';
import { fmtDayKey, fmtKcal, fmtNum, fmtTime, plural } from '@/domain/format';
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
import { MacroLine, MacroRing } from '@/ui/components/MacroBar';
import { FuelGauge } from '@/ui/FuelGauge';
import { DietCheckRow } from '@/ui/DietCheckRow';
import { Confirm, Sheet } from '@/ui/components/Sheet';
import { toast } from '@/ui/components/Toast';
import { BackIcon, ChevronIcon, MoreIcon, PlusIcon } from '@/ui/components/TopBar';
import { AddFoodSheet, CameraGlyph } from '@/ui/AddFoodSheet';
import { UsualMeals } from '@/ui/UsualMeals';
import { FoodCoachLines } from '@/ui/FoodCoachLines';
import { FoodItemSheet } from '@/ui/FoodItemSheet';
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

        {/* The week as a day picker, under the day's name. */}
        <FoodWeekStrip date={date} today={today} onPick={setDate} />

        {/* Keyed by the day. dexie-react-hooks keeps its previous result across a dependency
            change, so without a remount the old day's meals, calories and protein paint under the
            new day's heading until IndexedDB answers — and the Loading branch, which exists to say
            exactly that, never shows after first mount. Organised by job (December 2026): what is
            left, then logging, then the day's meals, then the rare things. */}
        <DaySummary key={`summary-${date}`} date={date} today={today} />

        {/* Add food never moves: nothing that comes and goes sits above it. Either side, the two
            quickest ways to it: repeat a meal (most food is repeat food) and a photo of the plate. */}
        <div className="mt-5 flex items-start gap-2">
          <Labelled label="Repeat">
            <IconButton label="Repeat a meal" onClick={() => setRepeatOpen(true)} data-testid="repeat-meal" className={ROUND}>
              <RepeatIcon />
            </IconButton>
          </Labelled>
          <Button size="lg" variant="primary" icon={<PlusIcon />} className="flex-1" onClick={() => setAddFood({})} data-testid="add-food-button">
            Add food
          </Button>
          <Labelled label="Photo">
            <IconButton label="Photo of a meal" onClick={() => claude.onPhoto({ date, slot: defaultSlot() })} data-testid="photo-meal" className={ROUND}>
              <CameraGlyph size={22} />
            </IconButton>
          </Labelled>
        </div>

        {/* One thing at a time under Add food, the first there is: the coach's word, else the
            Protein hit, else the usual meals. Each renders nothing when it has nothing. */}
        <div className="one-of mt-4">
          <FoodCoachLines date={date} today={today} />
          <ProteinHit key={`hit-${date}`} date={date} today={today} />
          {isToday && <UsualMeals date={date} slot={defaultSlot()} />}
        </div>

        <DayMeals
          key={`meals-${date}`}
          date={date}
          isToday={isToday}
          onMenu={setMenuFor}
          onAdd={(slot) => setAddFood({ slot })}
          copy={
            copyable > 0
              ? // It says "yesterday" only while today is the day shown; on any other day the source is the day before that one.
                { label: `Copy ${isToday ? "yesterday's" : "the day before's"} ${plural(copyable, 'meal')}`, busy: copyingDay, onClick: () => void copyPreviousDay() }
              : null
          }
        />

        {/* The rare things, under the day. */}
        <div className="cap mt-8 pb-2">More</div>
        <Card framed>
          <Row onClick={() => nav(`/food/new?date=${date}`)} title="Build a meal" subtitle="Name it and add its foods" right={<ChevronIcon />} testId="add-meal-button" />
          <Divider />
          <Row onClick={() => nav(`/food/recipes?date=${date}`)} title="Recipes" right={<ChevronIcon />} testId="recipes-button" />
          {isToday && (
            <>
              <Divider />
              <DietCheckRow />
            </>
          )}
        </Card>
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
 * The day's targets and what has been eaten against them, each said once: the dial, what is left
 * (or how far over) in the serif with what was eaten under it, and the macros as rings. A figure
 * that includes Claude's estimates carries ≈. Mounted with `key` by the day, so its live queries
 * start clean on every day change rather than replaying the previous day's answer.
 */
function DaySummary({ date, today }: { date: string; today: string }) {
  const nav = useNavigate();
  const settings = useSettings();
  const view = useLiveQuery(async () => (settings ? dayView(date, settings, today) : undefined), [date, settings, today]);
  const meals = useDayMeals(date);
  const eaten = view?.eaten ?? ZERO;
  const est = meals?.some((m) => m.items.some(isEstimate)) ? `${ESTIMATE_MARK} ` : '';

  return (
    <>
      {view?.legDay && (
        <div className="flex justify-center pt-2">
          <span className="rounded-full px-2.5 py-1 text-[11px] text-fg/85 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_18%,transparent)]">
            {view.legDayBasis === 'planned' ? 'Leg day (planned)' : 'Leg day'}
          </span>
        </div>
      )}

      {/* The dial, then what is left in the serif. Over says over: a zero here would be the tidy lie
          the dial is drawn not to tell. With no calorie target, the dial waits unset. */}
      <div className={`mt-3 ${view?.calories ? '' : 'opacity-45'}`}>
        <FuelGauge eaten={eaten.kcal} target={view?.calories?.kcal ?? 0} />
      </div>
      {view &&
        (view.calories ? (
          <div className="pt-2 text-center">
            <p className="serif text-[2rem]">
              <Left left={view.calories.kcal - Math.round(eaten.kcal)} text={(n) => `${est}${fmtKcal(n)}`} testId="remaining" />
            </p>
            <p className="label num mt-1" data-testid="calories-bar">
              <span className="sr-only">Calories </span>
              {est}
              {fmtKcal(eaten.kcal)} of {fmtNum(view.calories.kcal)}
            </p>
          </div>
        ) : (
          <div className="pt-2 text-center">
            <p className="serif text-[2rem]" data-testid="calories-bar">
              <span className="sr-only">Calories </span>
              {est}
              {fmtKcal(eaten.kcal)} eaten
            </p>
            <p className="label mt-1">
              No calorie target yet ·{' '}
              <button type="button" onClick={() => nav('/settings')} className="min-h-11 text-accent">
                Set targets
              </button>
            </p>
          </div>
        ))}

      <div className="mt-4 flex justify-around">
        <MacroRing label="Protein" eaten={eaten.protein} target={view && view.proteinTarget > 0 ? view.proteinTarget : null} testId="protein-bar" hitIsGood />
        <MacroRing label="Carbs" eaten={eaten.carbs} target={settings?.carbTarget ?? null} testId="carbs-bar" />
        <MacroRing label="Fat" eaten={eaten.fat} target={settings?.fatTarget ?? null} testId="fat-bar" />
      </div>
    </>
  );
}

/**
 * The day reached its protein target: one row under Add food, with what is left to the next badge
 * on the protein ladder. Nothing on a day that has not.
 */
function ProteinHit({ date, today }: { date: string; today: string }) {
  const settings = useSettings();
  const view = useLiveQuery(async () => (settings ? dayView(date, settings, today) : undefined), [date, settings, today]);
  const hit = view !== undefined && view.proteinTarget > 0 && view.eaten.protein >= view.proteinTarget;
  // The ladder the day counts towards, read only once the day has hit (it sweeps every day of food).
  const ladder = useLiveQuery(async () => (hit && settings ? foodLadders(await foodDays(settings)).find((l) => l.id === 'protein-days') : undefined), [hit, settings]);
  if (!hit) return null;
  return (
    <div className="flex min-h-12 items-center gap-2.5 rounded-full px-4 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-accent)_45%,transparent)]" data-testid="protein-hit">
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2.5l8 4.6v9.8l-8 4.6-8-4.6V7.1z" className="fill-accent" />
      </svg>
      <span className="text-[15px]">Protein hit</span>
      {ladder?.next && <span className="num ml-auto text-right text-xs text-muted">{`${ladder.next.toGo} · ${ladder.next.chip}-day badge`}</span>}
    </div>
  );
}

/** A round action with its name under it, so no icon has to be guessed. */
function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span className="flex w-14 shrink-0 flex-col items-center gap-1">
      {children}
      <span aria-hidden="true" className="whitespace-nowrap text-center text-[11px] leading-tight text-muted">
        {label}
      </span>
    </span>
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

const SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner', 'snack'];

/**
 * The day's meals, each one tap from being edited and each with its own Add, so food never lands in
 * the wrong meal; a meal not logged yet is one line to add to. An empty day offers to copy the day
 * before, where it is needed. Keyed by the day, like `DaySummary`.
 */
function DayMeals({
  date,
  isToday,
  onMenu,
  onAdd,
  copy,
}: {
  date: string;
  isToday: boolean;
  onMenu: (m: MealWithItems) => void;
  onAdd: (slot: MealSlot) => void;
  copy: { label: string; busy: boolean; onClick: () => void } | null;
}) {
  const nav = useNavigate();
  const meals = useDayMeals(date);
  const [editing, setEditing] = useState<MealItem | null>(null);
  const draft: NewMealItem | undefined = editing
    ? { name: editing.name, portion: editing.portion, nutrition: editing.nutrition, source: editing.source, brand: editing.brand, product: editing.product }
    : undefined;

  return (
    <>
      <div className="mt-6 flex items-baseline justify-between pb-2">
        <span className="cap">Meals</span>
        {meals && meals.length > 0 && <span className="label num">{plural(meals.length, 'meal')}</span>}
      </div>
      {meals === undefined && <div className="py-8 text-center text-sm text-muted">Loading…</div>}
      {meals && meals.length === 0 && (
        <>
          <EmptyState>Nothing logged{isToday ? ' today' : ''}.</EmptyState>
          {copy && (
            <Button size="lg" variant="outline" full disabled={copy.busy} onClick={copy.onClick} icon={<CopyIcon />} data-testid="copy-yesterday">
              {copy.label}
            </Button>
          )}
        </>
      )}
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
                    <MacroLine m={m.macros} className="block text-xs text-muted" />
                  </span>
                </button>
                <IconButton label={`More for ${m.meal.name}`} onClick={() => onMenu(m)} data-testid={`meal-more-${m.meal.name}`}>
                  <MoreIcon />
                </IconButton>
              </div>
              {m.items.length > 0 && (
                <div className="divide-y divide-line/70 border-t border-line/70">
                  {m.items.map((item) => (
                    <button key={item.id} type="button" onClick={() => setEditing(item)} className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left active:bg-fg/[0.04]" data-testid="meal-food">
                      {/* The name wraps rather than losing to the portion, which sits under it. */}
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-[15px] leading-snug">{item.name}</span>
                        <span className="num block text-[13px] text-muted">{item.portion}</span>
                      </span>
                      <span className="num w-[4.5rem] shrink-0 text-right text-[13px] text-muted">
                        {isEstimate(item) ? `${ESTIMATE_MARK} ` : ''}
                        {fmtKcal(sumItems([item]).kcal)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {/* A meal with a slot takes more food straight into it; one built by name opens on its own screen. */}
              {m.meal.slot && (
                <button type="button" onClick={() => onAdd(m.meal.slot!)} className="flex min-h-12 w-full items-center gap-2 border-t border-line/70 px-4 text-left text-[15px] text-accent active:bg-fg/[0.04]" data-testid={`meal-add-${m.meal.slot}`}>
                  <PlusIcon />
                  Add to {m.meal.slot}
                </button>
              )}
            </Card>
          ))}
          {SLOTS.filter((slot) => !meals.some((m) => m.meal.slot === slot)).map((slot) => (
            <button key={slot} type="button" onClick={() => onAdd(slot)} className="flex min-h-12 w-full items-center justify-between rounded-card px-4 text-left text-[15px] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_10%,transparent)] active:bg-fg/[0.04]" data-testid={`slot-add-${slot}`}>
              {capitalise(slot)}
              <span className="flex items-center gap-1.5 text-accent">
                <PlusIcon />
                Add
              </span>
            </button>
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

/** Two sheets, one over the other: a whole day copied, not one meal repeated. */
function CopyIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
      <rect x="8" y="8" width="11" height="12" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h8" />
    </svg>
  );
}

function RepeatIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 9a6 6 0 0 1 11-3l2 2M19 15a6 6 0 0 1-11 3l-2-2M18 4v4h-4M6 20v-4h4" />
    </svg>
  );
}

