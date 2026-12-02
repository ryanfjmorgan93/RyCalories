import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { macrosOf } from '@/domain/food';
import { fmtDayKey, fmtGrams, fmtKcal, fmtNum } from '@/domain/format';
import { addDays } from '@/domain/dates';
import { memoryKey, normalise } from '@/domain/foodMemory';
import { holdMealMoment } from '@/state/mealMoment';
import {
  amountPlan,
  choiceFromLabel,
  choiceFromMemory,
  itemFromAmount,
  kcalFor,
  slotChoices,
  searchChoices,
  usualAmount,
  type FoodChoice,
} from '@/domain/foodChoice';
import { amountChips, chipGrams, portionText, type AmountChip, type UnitOption } from '@/domain/foodUnits';
import { defaultSlot } from '@/domain/mealSlot';
import { barcodeDigits, displayName, type LabelNutrition } from '@/domain/products';
import { MEAL_SLOTS, type FoodMemory, type MealSlot } from '@/domain/types';
import { allFoods, logItemToSlot, slotFoodCounts, undoLoggedItems, type LoggedItems, type NewMealItem } from '@/db/foodRepo';
import { lookupBarcode, lookupName } from '@/db/productRepo';
import { loadUkFoodTable, type UkFoodTable } from '@/data/ukFoodTable';
import { BarcodeScanner } from './BarcodeScanner';
import { FoodItemSheet } from './FoodItemSheet';
import { Button, IconButton } from './components/Button';
import { Card, Divider, EmptyState, Row, SectionTitle } from './components/Card';
import { Chip, Segmented } from './components/Chip';
import { NumberField, NumberInput, TextInput } from './components/NumberField';
import { Sheet } from './components/Sheet';
import { toast } from './components/Toast';
import { BackIcon, ChevronIcon } from './components/TopBar';
import { useSettings, useToday } from './hooks';
import { UsualMeals } from './UsualMeals';

/** What a hook (photo, describe, snap the label) is told about where the food is going. */
export interface AddFoodContext {
  date: string;
  slot: MealSlot;
}

/**
 * The one place to add food. Search what has been eaten before and the bundled UK table (and, on a
 * tap, Open Food Facts by name), or scan a barcode; pick a result and the amount step offers the
 * food in its own units — "Whole pack (400 g) · Half · Some", "2 eggs" — and one tap logs it
 * straight to the day's meal for the chosen slot, with an Undo.
 *
 * `onPhoto`, `onDescribe` and `onSnapLabel` are the hooks for the Claude-backed readers. Each
 * button is rendered only when its handler is passed. The sheet closes after calling one: the
 * handler owns what follows (the camera, the answer, the log), and logs through
 * `logItemsToSlot(ctx.date, ctx.slot, items)` so the photo and the chip write the same kind of item.
 * A handler that cannot start (no key, no signal) returns `false` to keep the sheet open under its
 * explanation. `onSnapLabel` is offered only on the unknown-barcode screen.
 *
 * `slot` and `start` reopen the sheet where a reader left off: on the slot already chosen, and, for
 * a label Claude has just read, straight on the amount step ("Whole pack · Half · Some").
 */
export function AddFoodSheet({
  date,
  slot: startSlot,
  start,
  onClose,
  onPhoto,
  onDescribe,
  onSnapLabel,
  onLink,
  onLogged,
}: {
  date: string;
  /** The slot to open on, when the sheet is reopened by a reader; otherwise the clock decides. */
  slot?: MealSlot;
  /** A label to open on the amount step of, e.g. one Claude has just read from a photo. */
  start?: LabelNutrition;
  onClose: () => void;
  onPhoto?: (ctx: AddFoodContext) => void | false;
  onDescribe?: (ctx: AddFoodContext) => void | false;
  onSnapLabel?: (ctx: AddFoodContext & { barcode?: string }) => void | false;
  /** A product page's link, pasted in and read as its label (the pack thrown away). */
  onLink?: (ctx: AddFoodContext) => void | false;
  /** After an item is logged, before the sheet closes. */
  onLogged?: (logged: LoggedItems, item: NewMealItem) => void;
}) {
  const today = useToday();
  // Off means off: no request is made at all, and no button for one. The barcode scan is the same
  // lookup, so it goes with it.
  const lookupEnabled = useSettings()?.productLookup !== false;
  const online = useOnline();

  const [slot, setSlot] = useState<MealSlot>(() => startSlot ?? defaultSlot());
  const [step, setStep] = useState<Step>(() => (start ? { kind: 'amount', choice: choiceFromLabel(start) } : { kind: 'search' }));
  const [q, setQ] = useState('');
  const deferredQ = useDeferredValue(q);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [typing, setTyping] = useState<Typing | null>(null);
  const [onlineState, setOnlineState] = useState<'idle' | 'searching' | 'none' | 'unavailable'>('idle');
  const [scanning, setScanning] = useState(false);
  const requestRef = useRef(0);
  // Latched before the write: logging mints new ids on every call, so a second tap would log twice.
  const loggingRef = useRef(false);
  // Foods added from the list in this visit, by choice: the sheet stays open for them, so several go on in one go.
  const [added, setAdded] = useState<ReadonlyMap<string, { logged: LoggedItems; kcal: number }>>(new Map());
  const quickRef = useRef(false);

  const memories = useLiveQuery(() => allFoods(), []) ?? NO_FOODS;
  const [table, setTable] = useState<UkFoodTable | null>(null);
  useEffect(() => {
    // Lazily, on first open: the table is ~2,850 rows and is no part of the app's first paint.
    let live = true;
    loadUkFoodTable()
      .then((t) => live && setTable(t))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // With nothing typed, the list follows the meal chosen: its own foods first, then the rest.
  const counts = useLiveQuery(() => slotFoodCounts(slot), [slot]);
  const { results, mealFoods } = useMemo(() => {
    const sources = { foods: table?.foods ?? [], aliases: table?.aliases ?? [] };
    if (deferredQ.trim()) return { results: searchChoices(deferredQ, { ...sources, memories }, 12), mealFoods: [] };
    const split = slotChoices(memories, sources, counts ?? NO_COUNTS, 8);
    return { results: split.other, mealFoods: split.usual };
  }, [deferredQ, memories, table, counts]);
  // The cards: this meal's foods that have a usual amount to log in one tap, the six eaten in it most.
  const usualCards = useMemo(() => mealFoods.filter((c) => usualAmount(c) !== null).slice(0, 6), [mealFoods]);

  const ctx: AddFoodContext = { date, slot };
  // While the sheet is open the coach waits, so it never comments on half a meal.
  useEffect(() => holdMealMoment(), []);

  /** Log one item to the day and say so. The sheet closes whether or not the toast is reached. */
  const log = async (item: NewMealItem) => {
    if (loggingRef.current) return;
    loggingRef.current = true;
    try {
      const logged = await logItemToSlot(date, slot, item);
      const kcal = Math.round(macrosOf(item.nutrition).kcal);
      onLogged?.(logged, item);
      toast(`Logged to ${slot[0]!.toUpperCase()}${slot.slice(1)} · ${kcal} kcal`, 'neutral', {
        label: 'Undo',
        onClick: () => {
          undoLoggedItems(logged)
            .then(() => toast('Removed'))
            .catch(() => toast('Could not undo', 'danger'));
        },
      });
      onClose();
    } catch {
      loggingRef.current = false;
      toast('Could not log that', 'danger');
    }
  };

  /**
   * One tap on a food eaten before: its usual amount (times a usual card's ½ · 1 · 2) goes on the day
   * and the sheet stays open, the row ticked. A second tap on the tick takes it off again.
   */
  const quickAdd = async (choice: FoodChoice, factor = 1) => {
    if (quickRef.current) return;
    quickRef.current = true;
    try {
      const had = added.get(choice.key);
      if (had) {
        await undoLoggedItems(had.logged);
        setAdded((prev) => new Map([...prev].filter(([key]) => key !== choice.key)));
        return;
      }
      const usual = usualAmount(choice);
      if (!usual) return;
      const item = itemFromAmount(choice, usual.unit, usual.qty * factor, usual.options);
      const logged = await logItemToSlot(date, slot, item);
      onLogged?.(logged, item);
      setAdded((prev) => new Map(prev).set(choice.key, { logged, kcal: Math.round(macrosOf(item.nutrition).kcal) }));
    } catch {
      toast('Could not log that', 'danger');
    } finally {
      quickRef.current = false;
    }
  };

  /** A label (or a remembered food) found for a name or a scan, as the next step. */
  const pickLabel = (label: LabelNutrition) => {
    const probe = choiceFromLabel(label);
    const known = memories.find((m) => m.key === memoryKey(probe));
    setStep({ kind: 'amount', choice: choiceFromLabel(label, known) });
  };

  const lookUpOnline = async () => {
    const text = q.trim();
    if (!text || onlineState === 'searching') return;
    const ticket = (requestRef.current += 1);
    setOnlineState('searching');
    try {
      const result = await lookupName({ text });
      if (ticket !== requestRef.current) return;
      if (result.label) {
        setOnlineState('idle');
        pickLabel(result.label);
      } else {
        setOnlineState(result.from === 'network' || result.from === 'cache' ? 'none' : 'unavailable');
      }
    } catch {
      if (ticket === requestRef.current) setOnlineState('unavailable');
    }
  };

  const onScanCode = async (code: string) => {
    setScannerOpen(false);
    const ticket = (requestRef.current += 1);
    setScanning(true);
    const digits = barcodeDigits(code) ?? undefined;
    try {
      const result = await lookupBarcode(code);
      if (ticket !== requestRef.current) return;
      setScanning(false);
      if (result.from === 'memory' && result.memory) {
        // Typed in against this pack before: the owner's own entry, units and all.
        setStep({ kind: 'amount', choice: choiceFromMemory(result.memory) });
      } else if (result.label) {
        pickLabel(result.label);
      } else {
        const reason: MissReason = result.partial
          ? 'nofigures'
          : result.from === 'invalid'
            ? 'invalid'
            : result.from === 'offline'
              ? 'offline'
              : result.from === 'network' || result.from === 'cache'
                ? 'notfound'
                : 'unavailable';
        setStep({ kind: 'missed', reason, ...(digits ? { barcode: digits } : {}), ...(result.partial ? { partial: result.partial } : {}) });
      }
    } catch {
      if (ticket === requestRef.current) {
        setScanning(false);
        setStep({ kind: 'missed', reason: 'unavailable', ...(digits ? { barcode: digits } : {}) });
      }
    }
  };

  /** Hand over to a Claude-backed reader, which owns everything from here (unless it declines to start). */
  const handOff = (handler: (c: AddFoodContext) => void | false) => {
    if (handler(ctx) !== false) onClose();
  };

  const hooks = [onPhoto, onDescribe, onLink].filter(Boolean).length;

  const list = (choices: FoodChoice[]) => (
    <Card>
      {choices.map((c, i) => (
        <div key={c.key}>
          {i > 0 && <Divider />}
          <Row
            onClick={() => setStep({ kind: 'amount', choice: c })}
            testId={`result-${c.name}`}
            title={c.name}
            subtitle={<ResultLine choice={c} />}
            right={<QuickAdd choice={c} on={added.has(c.key)} onTap={() => void quickAdd(c)} />}
          />
        </div>
      ))}
    </Card>
  );

  return (
    <>
      <Sheet open onClose={onClose} title="Add food">
        {/* grid-cols-1: one column the sheet's own width; a bare grid grew to the usual cards' full row. */}
        <div className="grid grid-cols-1 gap-4" data-testid="add-food-sheet">
          <div className="grid gap-2">
            <div className="flex items-baseline justify-between">
              <span className="label">Log to</span>
              <span className="text-xs text-muted" data-testid="add-food-day">
                {fmtDayKey(date, today, addDays(today, -1))}
              </span>
            </div>
            <Segmented<MealSlot>
              value={slot}
              onChange={setSlot}
              options={MEAL_SLOTS.map((s) => ({ value: s, label: s[0]!.toUpperCase() + s.slice(1), testId: `slot-${s}` }))}
            />
          </div>

          {step.kind === 'search' && (
            <>
              <TextInput value={q} onChange={(v) => { setQ(v); setOnlineState('idle'); }} placeholder="Search for a food" testId="add-food-search" />

              <div className={`grid gap-2 ${gridCols(1 + hooks)}`}>
                {lookupEnabled && <WayTile label={scanning ? 'Looking up…' : 'Scan'} hint="a barcode" icon={<ScanGlyph />} disabled={scanning} onClick={() => setScannerOpen(true)} testId="add-food-scan" />}
                {onPhoto && <WayTile label="Photo" hint="a plate" icon={<CameraGlyph />} onClick={() => handOff(onPhoto)} testId="add-food-photo" />}
                {onDescribe && <WayTile label="Describe" hint="a sentence" icon={<TalkGlyph />} onClick={() => handOff(onDescribe)} testId="add-food-describe" />}
                {onLink && <WayTile label="Link" hint="a product page" icon={<LinkGlyph />} onClick={() => handOff(onLink)} testId="add-food-link" />}
              </div>

              {!deferredQ.trim() && <UsualMeals date={date} slot={slot} onLogged={onClose} />}

              {!deferredQ.trim() && usualCards.length > 0 && (
                <section>
                  <SectionTitle className="!pt-0" right={<span className="label">One tap</span>}>{`Usual at ${slot}`}</SectionTitle>
                  <div className="no-scrollbar -mx-5 flex gap-2.5 overflow-x-auto px-5 pb-1">
                    {usualCards.map((c) => (
                      <UsualCard key={c.key} choice={c} on={added.has(c.key)} onAdd={(factor) => void quickAdd(c, factor)} />
                    ))}
                  </div>
                </section>
              )}

              <div data-testid="add-food-results">
                {mealFoods.length > 0 && (
                  <section data-testid="add-food-meal-foods">
                    <SectionTitle className="!pt-2">{`${slot[0]!.toUpperCase()}${slot.slice(1)} foods`}</SectionTitle>
                    {list(mealFoods)}
                  </section>
                )}
                {results.length > 0 ? (
                  <section data-testid="add-food-other-foods">
                    {!deferredQ.trim() && <SectionTitle className={mealFoods.length > 0 ? '' : '!pt-2'}>{mealFoods.length > 0 ? 'Other foods' : 'Recent'}</SectionTitle>}
                    {list(results)}
                  </section>
                ) : (
                  mealFoods.length === 0 && <EmptyState>{deferredQ.trim() ? 'Nothing found.' : lookupEnabled ? 'Type a food or scan a barcode.' : 'Type a food.'}</EmptyState>
                )}
              </div>

              {lookupEnabled && online && q.trim().length >= 3 && (
                <div className="grid gap-1">
                  <Button size="md" variant="outline" full disabled={onlineState === 'searching'} onClick={() => void lookUpOnline()} data-testid="add-food-online">
                    {onlineState === 'searching' ? 'Looking up…' : 'Search online'}
                  </Button>
                  {onlineState === 'none' && (
                    <div className="text-xs text-muted" data-testid="add-food-online-none">
                      No matching product.
                    </div>
                  )}
                  {onlineState === 'unavailable' && (
                    <div className="text-xs text-muted" data-testid="add-food-online-unavailable">
                      Lookup unavailable.
                    </div>
                  )}
                </div>
              )}

              {added.size > 0 && (
                <div className="flex items-center justify-between gap-3 rounded-[14px] border border-accent/45 bg-surface px-4 py-3">
                  <span className="num min-w-0 text-sm" data-testid="add-food-tray">
                    {added.size} {added.size === 1 ? 'food' : 'foods'} · {[...added.values()].reduce((n, a) => n + a.kcal, 0)} kcal added
                  </span>
                  <Button size="md" variant="primary" onClick={onClose} data-testid="add-food-done">
                    Done
                  </Button>
                </div>
              )}

              <Button size="md" variant="ghost" full onClick={() => setTyping({ title: 'Type it in', ...(q.trim() ? { name: q.trim() } : {}) })} data-testid="add-by-hand">
                Type it in
              </Button>
            </>
          )}

          {step.kind === 'amount' && (
            <AmountStep key={step.choice.key} choice={step.choice} onBack={() => setStep({ kind: 'search' })} onLog={(item) => void log(item)} />
          )}

          {step.kind === 'missed' && (
            <MissedStep
              miss={step}
              onBack={() => setStep({ kind: 'search' })}
              onType={() =>
                setTyping({
                  title: 'Type the label',
                  ...(step.partial ? { name: displayName({ brand: step.partial.brand ?? '', name: step.partial.name }), product: step.partial.name } : {}),
                  ...(step.partial?.brand ? { brand: step.partial.brand } : {}),
                  ...(step.barcode ? { barcode: step.barcode } : {}),
                })
              }
              onScanAgain={() => setScannerOpen(true)}
              onSnap={onSnapLabel ? () => handOff(() => onSnapLabel({ ...ctx, ...(step.barcode ? { barcode: step.barcode } : {}) })) : undefined}
            />
          )}
        </div>
      </Sheet>

      <BarcodeScanner open={scannerOpen} onClose={() => setScannerOpen(false)} onCode={(code) => void onScanCode(code)} />

      {typing && (
        <FoodItemSheet
          key={`${typing.name ?? ''}|${typing.barcode ?? ''}`}
          open
          title={typing.title}
          prefill={typing}
          onClose={() => setTyping(null)}
          onSave={(item) => {
            setTyping(null);
            void log(item);
          }}
        />
      )}
    </>
  );
}

const NO_FOODS: FoodMemory[] = [];
const NO_COUNTS: ReadonlyMap<string, number> = new Map();

type MissReason = 'notfound' | 'nofigures' | 'offline' | 'unavailable' | 'invalid';

type Step =
  | { kind: 'search' }
  | { kind: 'amount'; choice: FoodChoice }
  | { kind: 'missed'; reason: MissReason; barcode?: string; partial?: { name: string; brand?: string } };

interface Typing {
  /** The sheet's heading: "Type the label" after a scan found nothing, "Type it in" otherwise. */
  title: string;
  name?: string;
  brand?: string;
  product?: string;
  barcode?: string;
}

/**
 * The end of a result row. A food eaten before carries its usual amount and a button that adds
 * that much without leaving the list (ticked once added; a tap on the tick takes it off). Any other
 * food shows the way on to the amount step, which the row itself opens either way.
 */
function QuickAdd({ choice, on, onTap }: { choice: FoodChoice; on: boolean; onTap: () => void }) {
  const usual = useMemo(() => usualAmount(choice), [choice]);
  if (!usual) return <ChevronIcon className="mr-1 text-muted" />;
  const amount = portionText(usual.unit, usual.qty);
  return (
    <button
      type="button"
      onClick={onTap}
      aria-label={on ? `Take off ${amount} of ${choice.name}` : `Add ${amount} of ${choice.name}`}
      aria-pressed={on}
      className="-mr-2 flex min-h-11 shrink-0 items-center gap-2 pl-2"
      data-testid={`quick-${choice.name}`}
    >
      <span className="num text-xs text-muted">{amount}</span>
      <span aria-hidden="true" className={`flex h-8 w-8 items-center justify-center rounded-full text-lg font-medium leading-none ${on ? 'bg-accent text-accent-fg' : 'bg-fg text-bg'}`}>
        {on ? <span className="mb-0.5 block h-3 w-1.5 rotate-45 border-b-2 border-r-2 border-current" /> : '+'}
      </span>
    </button>
  );
}

function gridCols(n: number): string {
  // Four go two by two: four across leaves no room for "Describe" on a phone.
  return n === 3 ? 'grid-cols-3' : n >= 2 ? 'grid-cols-2' : 'grid-cols-1';
}

/** Whether the device thinks it has a connection, kept current. */
function useOnline(): boolean {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

const SOURCE_NOTE: Record<FoodChoice['source'], string> = {
  label: 'Label',
  table: 'UK table',
  user: 'Your figures',
  memory: 'Remembered',
  model: '≈ Estimate',
};

/** "165 kcal / 100 g · UK table" — what a result row says about itself. */
function ResultLine({ choice }: { choice: FoodChoice }) {
  const { options } = amountPlan(choice);
  const pack = options.find((o) => o.kind === 'pack');
  const item = options.find((o) => o.kind === 'item');
  const brand = choice.brand && !normalise(choice.name).includes(normalise(choice.brand)) ? choice.brand : '';
  const parts = [
    brand,
    `${fmtKcal(choice.per100.kcal)} / 100 g`,
    pack ? `${fmtGrams(pack.grams)} pack` : item ? `${item.noun} ${choice.source === 'table' ? '≈ ' : ''}${fmtGrams(item.grams)}` : '',
  ].filter(Boolean);
  return <span className="num">{parts.join(' · ')}</span>;
}

// ---------------------------------------------------------------------------
// The amount step

type Panel = 'none' | 'some' | 'grams';

/**
 * A food and the ways to eat it: one tap on a chip logs it. "Some" and "Grams" open a field
 * instead, because those need a number, and log with a button of their own.
 */
function AmountStep({ choice, onBack, onLog }: { choice: FoodChoice; onBack: () => void; onLog: (item: NewMealItem) => void }) {
  const plan = useMemo(() => amountPlan(choice), [choice]);
  const countable = plan.options.filter((o) => o.kind !== 'grams');
  const [unitKey, setUnitKey] = useState(plan.unit.key);
  const unit = plan.options.find((o) => o.key === unitKey) ?? plan.unit;
  const [panel, setPanel] = useState<Panel>('none');
  const chips = amountChips(unit);
  const logQty = (u: UnitOption, qty: number) => onLog(itemFromAmount(choice, u, qty, plan.options));
  /** A weight typed in grams is the grams unit with that many of it. */
  const gramsUnit = plan.options.find((o) => o.kind === 'grams')!;
  const logGrams = (grams: number) => onLog(itemFromAmount(choice, { ...gramsUnit, grams: 1 }, grams, plan.options));

  const buttons: Array<{ id: string; label: string; detail?: string; active?: boolean; onClick: () => void; testId: string }> = [
    ...chips.map((c) => ({
      id: c.id,
      label: c.label,
      detail: chipDetail(choice, unit, c),
      onClick: () => logQty(unit, c.qty),
      testId: `amount-${c.id}`,
    })),
    { id: 'some', label: 'Some', active: panel === 'some', onClick: () => setPanel(panel === 'some' ? 'none' : 'some'), testId: 'amount-some' },
    // A weight can always be typed; for the grams unit "Some" already is that.
    ...(unit.kind !== 'grams'
      ? [{ id: 'grams', label: 'Grams', active: panel === 'grams', onClick: () => setPanel(panel === 'grams' ? 'none' : 'grams'), testId: 'amount-grams' }]
      : []),
  ];

  const m = choice.per100;
  return (
    <div className="grid gap-4" data-testid="amount-step">
      <div className="flex items-start gap-2">
        <IconButton label="Back to search" onClick={onBack} data-testid="amount-back" className="-ml-2">
          <BackIcon />
        </IconButton>
        <div className="min-w-0 flex-1 pt-1.5">
          <div className="text-lg font-bold leading-tight" data-testid="amount-name">
            {choice.name}
          </div>
          <div className="num mt-1 text-sm text-muted">
            {fmtKcal(m.kcal)} · P {Math.round(m.protein)} · C {Math.round(m.carbs)} · F {Math.round(m.fat)} per 100 g
          </div>
          <div className="mt-0.5 text-xs text-dim">{SOURCE_NOTE[choice.source]}</div>
        </div>
      </div>

      {countable.length > 1 && (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Count in">
          {countable.map((o) => (
            <Chip key={o.key} size="lg" active={o.key === unit.key} onClick={() => { setUnitKey(o.key); setPanel('none'); }} testId={`unit-${o.key}`}>
              {o.label[0]!.toUpperCase() + o.label.slice(1)}
            </Chip>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        {/* The default amount spans the row. The rest pair up, and an odd one out spans a row of its
            own rather than sitting alone beside a gap. */}
        {buttons.map((b, i) => (
          <AmountButton
            key={b.id}
            primary={i === 0}
            wide={i === 0 || (i === buttons.length - 1 && buttons.length % 2 === 0)}
            label={b.label}
            detail={b.detail}
            active={b.active}
            onClick={b.onClick}
            testId={b.testId}
          />
        ))}
      </div>

      {panel === 'some' && <SomePanel choice={choice} unit={unit} gramsUnit={gramsUnit} onLogQty={logQty} onLogGrams={logGrams} />}
      {panel === 'grams' && <GramsPanel choice={choice} start={Math.round(unit.kind === 'grams' ? unit.grams : 100)} onLog={logGrams} />}
    </div>
  );
}

/**
 * What sits under a chip's label: the weight (unless the label already says it) and the
 * kilocalories. One egg's weight is the app's estimate, so a count-based weight carries "≈".
 */
function chipDetail(choice: FoodChoice, unit: UnitOption, chip: AmountChip): string {
  const kcal = fmtKcal(kcalFor(choice, chip.grams));
  if (/\d\s?g\b/.test(chip.label)) return kcal;
  return `${unit.kind === 'item' ? '≈ ' : ''}${fmtGrams(chip.grams)} · ${kcal}`;
}

function AmountButton({
  label,
  detail,
  onClick,
  primary,
  wide,
  active,
  testId,
}: {
  label: string;
  detail?: string;
  onClick: () => void;
  primary?: boolean;
  wide?: boolean;
  active?: boolean;
  testId: string;
}) {
  const look = primary
    ? 'fill-highlight bg-accent text-accent-fg'
    : active
      ? 'border border-fg bg-fg text-bg'
      : 'border border-line bg-surface-2 text-fg';
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={`flex min-h-14 select-none flex-col items-center justify-center rounded-control px-3 py-2 text-center active:brightness-90 ${wide ? 'col-span-2' : ''} ${look}`}
    >
      <span className="text-base font-bold leading-tight">{label}</span>
      {detail && <span className="num text-xs leading-tight opacity-80">{detail}</span>}
    </button>
  );
}

/** A live line under an input: what the amount comes to, so the figure being logged is never a surprise. */
function Preview({ choice, grams, text }: { choice: FoodChoice; grams: number; text?: string }) {
  return (
    <div className="num flex items-baseline justify-between rounded-xl bg-surface-2 px-3 py-3 text-sm" data-testid="amount-preview">
      <span className="text-muted">{text ?? fmtGrams(grams)}</span>
      <span className="num text-lg tabular-nums">
        {text ? `${fmtGrams(grams)} · ` : ''}
        {fmtKcal(kcalFor(choice, grams))}
      </span>
    </div>
  );
}

/**
 * "Some": a share of a pack on a slider, or a count of servings or items to step to. For the grams
 * unit it is simply the weight.
 */
function SomePanel({
  choice,
  unit,
  gramsUnit,
  onLogQty,
  onLogGrams,
}: {
  choice: FoodChoice;
  unit: UnitOption;
  gramsUnit: UnitOption;
  onLogQty: (u: UnitOption, qty: number) => void;
  onLogGrams: (grams: number) => void;
}) {
  if (unit.kind === 'grams') return <GramsPanel choice={choice} start={gramsUnit.grams} onLog={onLogGrams} />;
  if (unit.kind === 'pack') return <ShareOfPack choice={choice} unit={unit} onLog={(qty) => onLogQty(unit, qty)} />;
  return <CountOf choice={choice} unit={unit} onLog={(qty) => onLogQty(unit, qty)} />;
}

function ShareOfPack({ choice, unit, onLog }: { choice: FoodChoice; unit: UnitOption; onLog: (qty: number) => void }) {
  const [pct, setPct] = useState(25);
  const qty = pct / 100;
  return (
    <div className="grid gap-3" data-testid="some-panel">
      <label className="grid gap-2">
        <span className="label">How much of the {unit.noun}</span>
        <input
          type="range"
          min={5}
          max={100}
          step={5}
          value={pct}
          onChange={(e) => setPct(Number(e.target.value))}
          data-testid="some-slider"
          aria-label={`Share of the ${unit.noun}, per cent`}
          className="h-11 w-full accent-accent"
        />
      </label>
      <Preview choice={choice} grams={chipGrams(unit, qty)} text={`${pct}% of the ${unit.noun}`} />
      <Button size="lg" variant="primary" full onClick={() => onLog(qty)} data-testid="amount-log">
        Log
      </Button>
    </div>
  );
}

function CountOf({ choice, unit, onLog }: { choice: FoodChoice; unit: UnitOption; onLog: (qty: number) => void }) {
  const [qty, setQty] = useState<number | null>(unit.kind === 'serving' ? 3 : unit.grams < 60 ? 4 : 3);
  const n = qty ?? 0;
  return (
    <div className="grid gap-3" data-testid="some-panel">
      <NumberField
        value={qty}
        onChange={setQty}
        step={unit.kind === 'serving' ? 0.5 : 1}
        min={0}
        max={99}
        label={unit.nouns[0]!.toUpperCase() + unit.nouns.slice(1)}
        testId="some-count"
      />
      <Preview choice={choice} grams={chipGrams(unit, n)} text={n > 0 ? portionText(unit, n).replace(/ \([^)]*\)$/, '') : undefined} />
      <Button size="lg" variant="primary" full disabled={n <= 0} onClick={() => onLog(n)} data-testid="amount-log">
        Log
      </Button>
    </div>
  );
}

function GramsPanel({ choice, start, onLog }: { choice: FoodChoice; start: number; onLog: (grams: number) => void }) {
  const [grams, setGrams] = useState<number | null>(start);
  const g = grams ?? 0;
  return (
    <div className="grid gap-3" data-testid="grams-panel">
      <div>
        <div className="mb-1 label">Weight (g)</div>
        <NumberInput value={grams} onChange={setGrams} mode="numeric" min={0} placeholder="100" testId="amount-grams-field" />
      </div>
      <Preview choice={choice} grams={g} />
      <Button size="lg" variant="primary" full disabled={g <= 0} onClick={() => onLog(g)} data-testid="amount-log">
        Log
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// A barcode the database could not fill

const MISS_LINE: Record<MissReason, string> = {
  notfound: 'Not in the database.',
  nofigures: 'In the database, but with no figures.',
  offline: 'No connection.',
  unavailable: 'Lookup unavailable.',
  invalid: 'Not a product barcode.',
};

function MissedStep({
  miss,
  onBack,
  onType,
  onScanAgain,
  onSnap,
}: {
  miss: Extract<Step, { kind: 'missed' }>;
  onBack: () => void;
  onType: () => void;
  onScanAgain: () => void;
  onSnap?: () => void;
}): ReactNode {
  return (
    <div className="grid gap-4" data-testid="missed-step">
      <div className="flex items-start gap-2">
        <IconButton label="Back to search" onClick={onBack} data-testid="amount-back" className="-ml-2">
          <BackIcon />
        </IconButton>
        <div className="min-w-0 flex-1 pt-1.5">
          {miss.partial && <div className="text-lg font-bold leading-tight">{[miss.partial.brand, miss.partial.name].filter(Boolean).join(' ')}</div>}
          <div className={miss.partial ? 'mt-1 text-sm text-muted' : 'text-base'} data-testid="barcode-line">
            {MISS_LINE[miss.reason]}
          </div>
        </div>
      </div>
      <div className="grid gap-2">
        <Button size="lg" variant="primary" full onClick={onType} data-testid="type-label">
          Type the label
        </Button>
        {onSnap && (
          <Button size="lg" variant="secondary" full onClick={onSnap} data-testid="snap-label">
            Snap the label
          </Button>
        )}
        <Button size="md" variant="ghost" full onClick={onScanAgain} data-testid="scan-again">
          Scan again
        </Button>
      </div>
    </div>
  );
}

/** One way to add food as a tile: its name, a big quiet glyph, and what it reads in a small pill. */
function WayTile({ label, hint, icon, onClick, disabled, testId }: { label: string; hint: string; icon: ReactNode; onClick: () => void; disabled?: boolean; testId: string }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} data-testid={testId} className="capsule relative flex h-24 flex-col justify-between overflow-hidden rounded-card p-4 text-left active:brightness-125 disabled:opacity-40">
      <span aria-hidden="true" className="absolute right-3 top-3 text-fg/25">
        {icon}
      </span>
      <span className="text-[16px] leading-tight">{label}</span>
      <span className="self-start rounded-full px-2.5 py-1 text-[12px] text-muted shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_18%,transparent)]">{hint}</span>
    </button>
  );
}

/**
 * A food usually eaten at this meal as a card: what the portion picked comes to (half, the usual,
 * double), and Add, which logs it and, tapped again, takes it back off, as the list's + does.
 */
function UsualCard({ choice, on, onAdd }: { choice: FoodChoice; on: boolean; onAdd: (factor: number) => void }) {
  const [factor, setFactor] = useState<'0.5' | '1' | '2'>('1');
  const usual = usualAmount(choice);
  if (!usual) return null;
  const item = itemFromAmount(choice, usual.unit, usual.qty * Number(factor), usual.options);
  const m = macrosOf(item.nutrition);
  const est = choice.source === 'model' ? '≈ ' : '';
  return (
    <div className="w-44 shrink-0 rounded-card bg-surface-2 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]" data-testid={`usual-card-${choice.name}`}>
      <div className="fig text-[2rem]">
        {est}
        {fmtNum(Math.round(m.kcal))}
        <span className="ml-1 text-[13px] tracking-normal text-muted">kcal</span>
      </div>
      <div className="mt-2 line-clamp-2 min-h-[2.5em] break-words text-[15px] leading-tight">{choice.name}</div>
      <div className="num mt-1 truncate text-xs text-muted">{item.portion}</div>
      <div className="num truncate text-xs text-muted">
        {est}
        {fmtGrams(m.protein)} protein
      </div>
      <Segmented
        className="mt-3"
        value={factor}
        onChange={setFactor}
        options={[
          { value: '0.5', label: '½' },
          { value: '1', label: '1' },
          { value: '2', label: '2' },
        ]}
      />
      <Button size="sm" variant={on ? 'primary' : 'secondary'} full className="mt-2" aria-pressed={on} onClick={() => onAdd(Number(factor))} data-testid={`usual-add-${choice.name}`}>
        {on ? 'Added' : 'Add'}
      </Button>
    </div>
  );
}

function ScanGlyph() {
  return (
    <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M8 9v6M11 9v6M14 9v6M17 9v6" />
    </svg>
  );
}

export function CameraGlyph({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8h3l2-2.5h6L17 8h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

function TalkGlyph() {
  return (
    <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
      <path d="M5 6h14v9H10l-4 3v-3H5z" />
    </svg>
  );
}

function LinkGlyph() {
  return (
    <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
      <path d="M10 14a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11.5 6.8M14 10a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.3-1.3" />
    </svg>
  );
}
