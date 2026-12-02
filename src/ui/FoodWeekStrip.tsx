import { useLiveQuery } from 'dexie-react-hooks';
import { trendWindow } from '@/db/trendQueries';
import { fmtDayKey, fmtKcal, fmtNum } from '@/domain/format';
import { addDays } from '@/domain/dates';
import { weekStrip, type StripDay } from '@/domain/foodWeek';
import { useSettings } from './hooks';

/**
 * Seven days as a day picker under the day's name (Food, December 2026): a column a day, each a track
 * the height of its target filled to what was eaten, a day over spilling past it in the warning
 * colour, a day with nothing logged an empty dot. Tapping a day shows it. It never flatters (see
 * `domain/foodWeek.ts`): an unlogged day is not drawn as a short bar, and each day's figure is in its
 * name for a screen reader.
 */
export function FoodWeekStrip({ date, today, onPick }: { date: string; today: string; onPick: (date: string) => void }) {
  const settings = useSettings();
  const end = date >= addDays(today, -6) ? today : date;
  const week = useLiveQuery(
    async () => (settings ? weekStrip((await trendWindow(end, 7, settings)).trend.days) : undefined),
    [end, settings],
  );
  const yesterday = addDays(today, -1);

  return (
    <div className="grid grid-cols-7 pt-1" data-testid="week-strip">
      {(week ?? placeholder(end)).map((d) => (
        <Cell key={d.date} day={d} selected={d.date === date} today={d.date === today} label={fmtDayKey(d.date, today, yesterday)} onPick={onPick} />
      ))}
    </div>
  );
}

/** Seven empty columns for the first paint, so the row is the same height before and after. */
function placeholder(date: string): StripDay[] {
  return Array.from({ length: 7 }, (_, i) => ({ date: addDays(date, i - 6), weekday: '', state: 'unlogged' as const, heightPct: 0 }));
}

function Cell({
  day,
  selected,
  today,
  label,
  onPick,
}: {
  day: StripDay;
  selected: boolean;
  today: boolean;
  label: string;
  onPick: (date: string) => void;
}) {
  const over = day.state === 'over';
  const aria =
    day.state === 'unlogged'
      ? `${label}: not logged`
      : `${label}: ${fmtKcal(day.kcal ?? 0)}${over ? `, ${fmtKcal(day.overBy ?? 0)} over target` : ''}`;
  // Filled to what was eaten against the day's own target; with no target, a full track for any food.
  const fill = day.kcal === undefined ? 0 : day.target ? Math.min(1, day.kcal / day.target) : 1;
  return (
    <button
      type="button"
      onClick={() => onPick(day.date)}
      aria-label={aria}
      aria-pressed={selected}
      data-testid={`week-day-${day.date}`}
      data-state={day.state}
      className={`mx-auto flex h-14 w-11 flex-col items-center justify-end gap-1.5 rounded-[14px] pb-1.5 active:bg-fg/[0.06] ${selected ? 'bg-fg/[0.04] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_35%,transparent)]' : ''}`}
    >
      {day.state === 'unlogged' ? (
        <span aria-hidden="true" className="mb-0.5 h-2 w-2 rounded-full shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--c-fg)_30%,transparent)]" />
      ) : (
        <span aria-hidden="true" className="relative h-[1.625rem] w-2 rounded-full bg-fg/10">
          <span className={`absolute inset-x-0 bottom-0 rounded-full ${over ? '-top-1 bg-warn' : 'bg-accent'}`} style={over ? undefined : { height: `${Math.max(8, fill * 100)}%` }} />
        </span>
      )}
      <span className={`text-[11px] leading-none ${today || selected ? 'font-medium text-fg' : 'text-muted'}`}>{day.weekday}</span>
      {day.state !== 'unlogged' && <span className="sr-only">{fmtNum(day.kcal ?? 0)}</span>}
    </button>
  );
}
