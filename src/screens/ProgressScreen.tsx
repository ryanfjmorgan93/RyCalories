import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { loadGame } from '@/db/gameQueries';
import { e1rmSeries } from '@/db/recordsQueries';
import { trendWindow } from '@/db/trendQueries';
import { addDays, dateKeyToDate, mondayOf } from '@/domain/dates';
import { bandStatus, movingAverage, weeklyDelta } from '@/domain/bodyweight';
import type { Ladder } from '@/domain/badges';
import { energyBalance, estimateMaintenance } from '@/domain/energy';
import { balanceText, maintenanceBasisText, maintenanceFigureText, maintenanceGateText, maintenanceRateText } from '@/domain/energyText';
import { fmtDate, fmtGrams, fmtKcal, fmtKg, fmtNum, fmtSignedKg, fmtWeekOf, muscleLabel } from '@/domain/format';
import { e1rmChange } from '@/domain/strength';
import { averagesAreMeaningful, type Average, type Trend } from '@/domain/trends';
import type { Bodyweight, Exercise, MuscleGroup, Settings } from '@/domain/types';
import { openCoach } from '@/state/coachSheet';
import { scansFromPhoto } from '@/state/inbodyPhoto';
import { BalanceGauge } from '@/ui/BalanceGauge';
import { BodyCompositionCard } from '@/ui/BodyCompositionCard';
import { BodyMap } from '@/ui/components/BodyMap';
import { Button, IconButton } from '@/ui/components/Button';
import { CalendarHeatmap, StreakDots } from '@/ui/components/CalendarHeatmap';
import { Card, EmptyState, Row, SectionTitle } from '@/ui/components/Card';
import { Segmented } from '@/ui/components/Chip';
import { LineChart, type ChartPoint } from '@/ui/components/LineChart';
import { RING_FREE, RingArc } from '@/ui/components/MacroBar';
import { BackIcon, ChevronIcon } from '@/ui/components/TopBar';
import { ExerciseHero } from '@/ui/ExerciseHero';
import { ChromeBadge } from '@/ui/GameMarks';
import { useCalendar, useExercises, useMuscleRecency, useRecentRecords, useSettings, useToday, useWeeklySets } from '@/ui/hooks';

type Window = '14' | '28' | '56';

const WINDOWS: { value: Window; label: string }[] = [
  { value: '14', label: '2 weeks' },
  { value: '28', label: '4 weeks' },
  { value: '56', label: '8 weeks' },
];

/**
 * Training and eating in one place, over a window.
 *
 * Every average here is drawn only from the days that were actually logged, and says how many
 * that was. A month with four logged days has an average, but it is an average of four days, and
 * the screen says so rather than presenting it as the month.
 */
export function ProgressScreen() {
  const nav = useNavigate();
  const today = useToday();
  const settings = useSettings();
  const [window, setWindow] = useState<Window>('28');

  const data = useLiveQuery(
    async () => (settings ? trendWindow(today, Number(window), settings) : undefined),
    [today, window, settings],
  );

  const calendar = useCalendar(6, today, settings);
  // The body map is always this week. The weekly-sets card below it can be stepped back through
  // earlier weeks, so it asks for its own week rather than borrowing this one.
  const thisWeek = mondayOf(today);
  const [weeksBack, setWeeksBack] = useState(0);
  const shownWeek = addDays(thisWeek, -7 * weeksBack);
  const weeklyRows = useWeeklySets(thisWeek, settings);
  const recency = useMuscleRecency(today);
  const exercises = useExercises();
  const recentRecords = useRecentRecords(10);

  const liftRows = useLiveQuery(async () => {
    if (!exercises) return [] as LiftRow[];
    const out: LiftRow[] = [];
    for (const e of exercises) {
      const series = await e1rmSeries(e.id);
      if (series.length > 0) out.push({ exercise: e, e1rm: series[series.length - 1].y, change: e1rmChange(series) });
    }
    return out;
  }, [exercises]);
  const game = useLiveQuery(() => loadGame(), []);

  const setsByGroup: Partial<Record<MuscleGroup, number>> = {};
  const targetByGroup: Partial<Record<MuscleGroup, number>> = {};
  for (const r of weeklyRows ?? []) {
    setsByGroup[r.muscleGroup] = r.sets;
    if (r.target !== null) targetByGroup[r.muscleGroup] = r.target;
  }

  return (
    <div>
      {/* Open on the stage, no bar (v5): the name in caps, the coach beside it. */}
      <div aria-hidden="true" className="fixed inset-x-0 top-0 z-30 h-[var(--inset-top)] bg-bg" />
      <header className="pt-safe flex min-h-14 items-center justify-between px-4 pt-3">
        <h1 className="cap">Progress</h1>
        <Button size="md" variant="ghost" className="-mr-3" onClick={() => openCoach()} data-testid="coach-open">
          Coach
        </Button>
      </header>
      <div className="px-4">
        <Segmented tabs value={window} onChange={setWindow} options={WINDOWS} />
        <div className="h-4" />

        {data === undefined && <div className="py-8 text-center text-sm text-muted">Loading…</div>}

        {data && (
          <>
            <SectionTitle>Bodyweight</SectionTitle>
            <BodyweightCard data={data} settings={settings!} today={today} />

            <SectionTitle>Strength</SectionTitle>
            <StrengthCards rows={liftRows ?? []} ladders={game?.ladders ?? []} />

            <SectionTitle>Eating</SectionTitle>
            <MaintenanceCard trend={data.trend} bodyweight={data.bodyweight} today={today} />
            <EatingCard trend={data.trend} />

            <SectionTitle>Body</SectionTitle>
            <BodyCompositionCard onPhoto={scansFromPhoto} />

            <SectionTitle>Weekly sets</SectionTitle>
            <div className="flex items-center gap-1 pb-2">
              <IconButton label="Previous week" onClick={() => setWeeksBack((n) => n + 1)} data-testid="week-prev">
                <BackIcon />
              </IconButton>
              <div className="min-w-0 flex-1 break-words text-center text-lg" data-testid="week-label">
                {fmtWeekOf(shownWeek, thisWeek)}
              </div>
              <IconButton label="Next week" disabled={weeksBack === 0} onClick={() => setWeeksBack((n) => Math.max(0, n - 1))} data-testid="week-next">
                <ChevronIcon className="text-current" />
              </IconButton>
            </div>
            {/* Keyed by the week. dexie-react-hooks keeps its previous result across a dependency
                change, so without a remount the week just left would sit under the new week's
                heading until IndexedDB answered. */}
            <WeeklySetsCard key={shownWeek} weekStart={shownWeek} thisWeek={thisWeek} settings={settings} />

            <SectionTitle>Body map</SectionTitle>
            <Card className="p-4">
              <BodyMap setsByGroup={setsByGroup} targetByGroup={targetByGroup} recency={recency ?? {}} />
            </Card>

            <SectionTitle>Training</SectionTitle>
            {calendar && <CalendarCard calendar={calendar} today={today} trend={data.trend} />}

            <SectionTitle>Records</SectionTitle>
            <RecentPRsCard records={recentRecords ?? []} />

            <div className="h-4" />
            <Card>
              <Row onClick={() => nav('/body')} title="Bodyweight log" subtitle="Add a reading, see every week" right={<ChevronIcon />} />
              <Row onClick={() => nav('/history')} title="Session history" right={<ChevronIcon />} />
            </Card>
          </>
        )}
        <div className="h-8" />
      </div>
    </div>
  );
}

interface LiftRow {
  exercise: Exercise;
  /** The latest e1RM, and its change over four weeks; null with one session. */
  e1rm: number;
  change: ReturnType<typeof e1rmChange>;
}

function BodyweightCard({
  data,
  settings,
  today,
}: {
  data: NonNullable<Awaited<ReturnType<typeof trendWindow>>>;
  settings: NonNullable<ReturnType<typeof useSettings>>;
  today: string;
}) {
  const { bodyweight } = data;
  if (bodyweight.length === 0) {
    return <EmptyState>No readings in this window.</EmptyState>;
  }

  const smoothed = movingAverage(bodyweight, 5);
  const points: ChartPoint[] = bodyweight.map((b) => ({ t: dateKeyToDate(b.date).getTime(), y: b.kg }));
  const line: ChartPoint[] = smoothed.map((s) => ({ t: dateKeyToDate(s.date).getTime(), y: s.kg }));
  const delta = weeklyDelta(bodyweight, today);
  const status = delta ? bandStatus(delta.deltaKg, settings.weeklyGainTargetMin, settings.weeklyGainTargetMax) : null;

  const latest = bodyweight.reduce((a, b) => (b.date > a.date ? b : a));
  const band = `${fmtNum(settings.weeklyGainTargetMin)} to ${fmtNum(settings.weeklyGainTargetMax)} kg`;

  return (
    <>
      {/* The trend said first, in the serif (v5): the last reading and the rate, then the rate against
          the owner's own band, quieter. Two readings a few days apart is not a rate; it says so. */}
      <div className="serif pb-5 text-[2rem]">
        <p data-testid="weekly-delta">
          <span className="num">{fmtNum(latest.kg)}</span> kg
          {delta && (delta.deltaKg === 0 ? ', level' : `, ${delta.deltaKg > 0 ? 'up' : 'down'} ${fmtNum(Math.abs(delta.deltaKg))} a week`)}.
        </p>
        <p className="serif-quiet">
          {!delta ? 'Not enough readings for a rate yet.' : `${status === 'in' ? 'Within' : status === 'above' ? 'Above' : 'Below'} your ${band}.`}
        </p>
      </div>
      <Card framed className="p-1.5">
        <div className="studio studio-ink rounded-[1.125rem] p-3">
          <LineChart
            points={line}
            secondary={points}
            band={{ min: settings.bodyweightTargetMin, max: settings.bodyweightTargetMax }}
            unit="kg"
          />
        </div>
      </Card>
    </>
  );
}

function EatingCard({ trend }: { trend: Trend }) {
  if (trend.loggedDays === 0) {
    return <EmptyState>No food logged in this window.</EmptyState>;
  }

  const meaningful = averagesAreMeaningful(trend);
  return (
    <>
      <div className="mt-4 flex justify-around">
        {trend.proteinHit.outOf > 0 && <CountRing label="Protein hit" n={trend.proteinHit.days} of={trend.proteinHit.outOf} testId="protein-hit" />}
        <CountRing label="Logged" n={trend.loggedDays} of={trend.days.length} testId="days-logged" warn={!meaningful} />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <Stat label="Calories a day" avg={trend.kcal} format={fmtKcal} testId="avg-kcal" note={trend.kcalTarget.value !== null ? `Target ${fmtKcal(trend.kcalTarget.value)}` : undefined} />
        <Stat label="Protein a day" avg={trend.protein} format={fmtGrams} testId="avg-protein" />
      </div>
      {!meaningful && (
        // An average of four days out of twenty-eight describes those four days. Say which it is.
        <div className="mt-2 text-xs text-warn" data-testid="thin-coverage">
          These averages cover {trend.loggedDays} {trend.loggedDays === 1 ? 'day' : 'days'}, not the window.
        </div>
      )}
    </>
  );
}

/**
 * What the window's intake and weight change add up to: eaten against maintenance on a gauge in the
 * studio, the gap in words, then the figure with the days and weigh-ins it stands on. Or the one
 * input that fell short — never a figure with a caveat beside it.
 */
function MaintenanceCard({ trend, bodyweight, today }: { trend: Trend; bodyweight: Bodyweight[]; today: string }) {
  const m = estimateMaintenance(trend.days, bodyweight, { today });
  const gate = maintenanceGateText(m);
  const b = energyBalance(m);
  return (
    <Card framed className="p-1.5" data-testid="maintenance-card">
      {b && (
        <div className="studio flex justify-center rounded-[1.125rem] px-3 pb-2 pt-4">
          <BalanceGauge b={b} />
        </div>
      )}
      <div className="p-4">
        {gate === null ? (
          <>
            {b && (
              <p className="serif pb-3 text-[1.75rem]" data-testid="balance">
                {balanceText(b)}.
              </p>
            )}
            <div className="flex items-baseline justify-between gap-3">
              <span className="label">Maintenance</span>
              <span className="fig text-[1.5rem]" data-testid="maintenance-kcal">
                {maintenanceFigureText(m)}
              </span>
            </div>
            <div className="mt-1 text-xs text-muted num tabular-nums" data-testid="maintenance-basis">
              {maintenanceBasisText(m)}
            </div>
            <div className="mt-3 border-t border-line pt-3 text-sm num tabular-nums" data-testid="maintenance-rate">
              {maintenanceRateText(m)}
            </div>
          </>
        ) : (
          <div className="text-sm text-muted num tabular-nums" data-testid="maintenance-gate">
            {gate}.
          </div>
        )}
      </div>
    </Card>
  );
}

/** The window's sessions on a plate lit in the accent like Home's week, the calendar under it. */
function CalendarCard({ calendar, today, trend }: { calendar: NonNullable<ReturnType<typeof useCalendar>>; today: string; trend: Trend }) {
  return (
    <Card framed className="p-1.5">
      <div className="relative isolate overflow-hidden rounded-[1.125rem] p-4">
        <div aria-hidden="true" className="lit-plate absolute inset-0 -z-10" />
        <div aria-hidden="true" className="lit-plate-shade absolute inset-0 -z-10" />
        <div className="flex items-baseline justify-between gap-3">
          <span>
            <span className="fig text-[2rem]" data-testid="sessions">
              {trend.sessions}
            </span>{' '}
            <span className="label">{trend.sessions === 1 ? 'session' : 'sessions'}</span>
          </span>
          <span className="num text-sm text-fg/80">
            <span data-testid="sessions-per-week">{fmtNum(Math.round(trend.sessionsPerWeek * 10) / 10)}</span> a week
          </span>
        </div>
        <StreakDots thisWeek={calendar.thisWeek} target={calendar.weeklyTarget} streak={calendar.streak} className="mt-3" />
      </div>
      <div className="px-2.5 pb-2.5 pt-4">
        <CalendarHeatmap grid={calendar.grid} today={today} />
      </div>
    </Card>
  );
}

/** Each muscle's sets as a pump, filled to the share of its target; lit when the target is met. */
function WeeklySetsCard({ weekStart, thisWeek, settings }: { weekStart: string; thisWeek: string; settings: Settings | undefined }) {
  const rows = useWeeklySets(weekStart, settings);
  if (rows === undefined) return <div className="py-8 text-center text-sm text-muted">Loading…</div>;
  if (rows.length === 0) {
    return <EmptyState>{weekStart === thisWeek ? 'No sets logged this week.' : 'No sets logged that week.'}</EmptyState>;
  }
  return (
    <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1" data-testid="weekly-sets">
      {rows.map((r) => {
        const met = r.target !== null && r.sets >= r.target;
        return (
          // Name first for a screen reader; drawn under its pump.
          <div key={r.muscleGroup} className="flex w-16 shrink-0 flex-col-reverse items-center gap-2" data-testid={`weekly-row-${r.muscleGroup}`}>
            <span className="break-words text-center text-xs leading-tight text-fg/85">{muscleLabel(r.muscleGroup)}</span>
            <div className={`capsule relative h-44 w-14 overflow-hidden rounded-full ${met ? 'capsule-on' : ''}`}>
              {r.target !== null && <div aria-hidden="true" className="pump-fill absolute inset-x-0 bottom-0" style={{ height: `${Math.min(1, r.sets / r.target) * 100}%` }} />}
              <span className="num relative block pt-3 text-center">
                <span className="block text-[1.375rem] font-light leading-none">{r.sets}</span>
                {r.target !== null && <span className="text-[11px] text-fg/80"> of {r.target}</span>}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * The lifts as cards (Arcone's achievements): the robot in a ring filled to the next badge on its
 * ladder, the latest e1RM and its change. The lifts with a badge ladder lead; a tap opens the lift.
 */
function StrengthCards({ rows, ladders }: { rows: LiftRow[]; ladders: readonly Ladder[] }) {
  const nav = useNavigate();
  if (rows.length === 0) return <EmptyState>No e1RM history yet.</EmptyState>;
  const next = new Map(ladders.filter((l) => l.id.startsWith('lift:')).map((l) => [l.id.slice('lift:'.length), l.next]));
  const sorted = [...rows].sort((a, b) => Number(next.has(b.exercise.id)) - Number(next.has(a.exercise.id)) || a.exercise.name.localeCompare(b.exercise.name));
  return (
    <div className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1" data-testid="strength-card">
      {sorted.map(({ exercise: e, e1rm, change }) => {
        const badge = next.get(e.id);
        return (
          <button key={e.id} type="button" onClick={() => nav(`/exercises/${e.id}`)} className="flex w-36 shrink-0 flex-col rounded-card bg-surface-2 p-3 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] active:brightness-125" data-testid={`strength-${e.name}`}>
            <span className="line-clamp-2 block min-h-[2.5em] break-words text-sm leading-tight">{e.name}</span>
            <span className="relative mx-auto mt-2 block h-24 w-24">
              <RingArc share={badge === undefined ? 0 : badge === null ? 1 : badge.done} />
              <ExerciseHero demo={e.demo} studio className="!absolute inset-[9px] rounded-full" />
            </span>
            <span className="fig mt-2 block text-[1.5rem]">{fmtKg(Math.round(e1rm))}</span>
            <span className="block text-[11px] text-muted">e1RM</span>
            {change && (
              <span className="num mt-1 block text-xs text-accent">
                {fmtSignedKg(change.delta)} {change.covered ? 'in 4 weeks' : `since ${fmtDate(new Date(change.from).toISOString())}`}
              </span>
            )}
            {badge && (
              <span className="num mt-1 block text-[11px] text-muted">
                <span className="block">{badge.chip} badge</span>
                {badge.toGo}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

const PR_KIND_LABEL: Record<string, string> = {
  weight: 'weight',
  e1rm: 'e1RM',
  set_volume: 'volume',
  reps_at_weight: 'reps',
};

/** The recent records as chrome badges: the figure struck on the badge, the lift and the day under it. */
function RecentPRsCard({ records }: { records: NonNullable<ReturnType<typeof useRecentRecords>> }) {
  if (records.length === 0) {
    return <EmptyState>No personal records yet.</EmptyState>;
  }
  return (
    <div className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1" data-testid="recent-prs">
      {records.map((r) => {
        const kindLabel = r.record.kind === 'reps_at_weight' ? `reps at ${fmtKg(r.record.weight)}` : PR_KIND_LABEL[r.record.kind];
        const mark = r.record.kind === 'set_volume' ? `${fmtNum(Math.round(r.record.value / 100) / 10)} t` : r.record.kind === 'reps_at_weight' ? String(r.record.value) : fmtKg(r.record.value);
        return (
          <div key={`${r.sessionId}-${r.record.kind}-${r.record.setIndex}`} className="w-28 shrink-0 text-center">
            <ChromeBadge mark={mark} className="mx-auto h-[5.25rem] w-[4.5rem]" />
            <div className="mt-1 line-clamp-2 break-words text-[13px] leading-tight">{r.exercise.name}</div>
            <div className="mt-0.5 text-[11px] text-muted">PR {kindLabel}</div>
            <div className="num text-[11px] text-muted">
              {fmtDate(r.date)}
              {r.record.previousSource === 'hevy' ? ' · beats Hevy' : ''}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A count against what it is out of, as a ring: "19 of 24" in it and its name under. */
function CountRing({ label, n, of, testId, warn = false }: { label: string; n: number; of: number; testId: string; warn?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div data-text-ring={RING_FREE} className="relative grid h-[6.5rem] w-[6.5rem] place-items-center text-center">
        <RingArc share={of > 0 ? n / of : 0} />
        <span className={`num relative ${warn ? 'text-warn' : ''}`} data-testid={testId}>
          <span className="text-[1.25rem] font-light">{n}</span> <span className="text-[11px] text-muted">of {of}</span>
        </span>
      </div>
      <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-fg/85">{label}</span>
    </div>
  );
}

/** An average with the days it is built from said beside it on the screen, never one without the other. */
function Stat({ label, avg, format, testId, note }: { label: string; avg: Average; format: (n: number) => string; testId: string; note?: string }) {
  return (
    <div className="rounded-card bg-surface-2 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
      <div className="label">{label}</div>
      <div className="fig mt-2 text-[1.5rem]" data-testid={testId}>
        {avg.value === null ? '—' : format(Math.round(avg.value))}
      </div>
      {note && <div className="num mt-1 text-xs text-muted">{note}</div>}
    </div>
  );
}
