import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { GOALS } from '@/domain/goalTargets';
import { useNavigate } from 'react-router-dom';
import { db } from '@/db/db';
import { logBodyweight, startSession } from '@/db/repo';
import { loadHomeRoutines } from '@/db/homeQueries';
import { dayView } from '@/db/todayQueries';
import { acknowledgeFilePickerNotice, dismissHistoryNotice, restoreHistoryNotice } from '@/db/historySafety';
import { isBackup, type Backup } from '@/db/backup';
import { useHistoryNoticeStore } from '@/state/historyNotice';
import { ZERO } from '@/domain/food';
import { fmtDateLong, fmtDateTime, fmtKg, fmtMinutes, fmtNum, plural } from '@/domain/format';
import { mostRestedRegion, openFacts } from '@/domain/homeToday';
import { regionRecency } from '@/domain/routineOrder';
import { isConsecutiveLower } from '@/domain/schedule';
import { daysBetween, dateKeyToDate, fmtDateKey, isoToDateKey } from '@/domain/dates';
import { weeklyDelta, bandStatus } from '@/domain/bodyweight';
import { lastWeekReading, weighInDue } from '@/domain/weighIn';
import type { Routine } from '@/domain/types';
import { Button } from '@/ui/components/Button';
import { Card, Divider, EmptyState, Row, SectionTitle, Stat } from '@/ui/components/Card';
import { Cabinet, LevelHeader, LevelMark, started } from '@/ui/LevelsCard';
import { BossCard } from '@/ui/BossCard';
import { bossesBeaten, ensureBoss, loadBoss } from '@/db/bossQueries';
import { loadGame } from '@/db/gameQueries';
import { WeekStrip } from '@/ui/components/CalendarHeatmap';
import { Chip, Segmented } from '@/ui/components/Chip';
import { NumberInput } from '@/ui/components/NumberField';
import { Sheet } from '@/ui/components/Sheet';
import { toast } from '@/ui/components/Toast';
import { ChevronIcon } from '@/ui/components/TopBar';
import { CoachLine } from '@/ui/CoachLine';
import { QuickSessionSheet } from '@/ui/QuickSessionSheet';
import { RestoreSheet } from '@/ui/RestoreSheet';
import { RoutineCard } from '@/ui/RoutineCard';
import { StepsStrip } from '@/ui/StepsStrip';
import { SupplementsCard } from '@/ui/SupplementsCard';
import { quoteOfTheDay, welcomeLine } from '@/domain/dailyQuote';
import { WeeklyReviewCard } from '@/ui/WeeklyReviewCard';
import { WeighInCard } from '@/ui/WeighInCard';
import {
  useActiveSession,
  useCalendar,
  useLastCompletedSession,
  useMuscleRecency,
  useNextRoutineContext,
  useRecentSessions,
  useSettings,
  useToday,
} from '@/ui/hooks';
import { useWeeklyReview } from '@/ui/useWeeklyReview';

export function HomeScreen() {
  const nav = useNavigate();
  const active = useActiveSession();
  const last = useLastCompletedSession();
  const rotation = useNextRoutineContext();
  const recent = useRecentSessions(3);
  const settings = useSettings();
  const [pending, setPending] = useState<Routine | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [tab, setTab] = useState<'week' | 'badges'>('week');

  // From the hook, never a bare toDateKey(): nothing on this screen is time-driven, so a plain
  // render-time read freezes on the day the screen mounted. Left open overnight it would show
  // yesterday's calories as today's progress, against yesterday's target.
  const todayKey = useToday();
  const calendar = useCalendar(12, todayKey, settings);

  // Every routine, most rested first. The order is the whole suggestion: sessions are picked by feel.
  const routines = useLiveQuery(() => loadHomeRoutines(todayKey), [todayKey]);
  const game = useLiveQuery(() => loadGame(), []);
  // The week's boss: picked when there is none live (it writes, so not inside a live query), and
  // looked at again whenever the game moves, so a boss beaten makes way for the next.
  useEffect(() => {
    if (settings) void ensureBoss(todayKey, settings);
  }, [todayKey, settings, game]);
  const boss = useLiveQuery(() => (settings ? loadBoss(todayKey, settings) : undefined), [todayKey, settings]);
  const beatenBosses = useLiveQuery(() => bossesBeaten(), []);

  const starting = useRef(false);
  const start = async (r: Routine) => {
    if (starting.current) return;
    if (
      rotation &&
      isConsecutiveLower(
        (routines ?? []).map((x) => x.routine),
        rotation.lastRoutineId,
        r.id,
        { lastWasLower: rotation.lastWasLower },
      ) &&
      pending?.id !== r.id
    ) {
      setPending(r);
      return;
    }
    starting.current = true;
    try {
      const s = await startSession(r.id);
      setPending(null);
      nav(`/session/${s.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not start', 'danger');
    } finally {
      starting.current = false;
    }
  };

  // One query for both halves of the day, shared with the Food screen so the two can never
  // disagree about the protein target.
  const view = useLiveQuery(async () => (settings ? dayView(todayKey, settings, todayKey) : undefined), [todayKey, settings]);
  const eaten = view?.eaten ?? ZERO;
  const kcal = view?.calories ?? null;
  const protein = view?.proteinTarget ?? null;

  // The weekly weigh-in: due from Monday until a reading is logged in the week (the reminder's rule).
  const readings = useLiveQuery(() => db.bodyweight.orderBy('date').toArray(), []);
  // Null while the readings load, so neither the card nor the bodyweight section flashes in the wrong place.
  const weighIn = readings ? weighInDue(readings.map((r) => r.date), todayKey) : null;

  const review = useWeeklyReview(todayKey, settings);

  // What the coach is told when the app opens. Held back until everything it names has loaded, so
  // it is asked once, with the facts as they are, rather than once per query that arrives.
  const recency = useMuscleRecency(todayKey);
  const rested = useMemo(() => (recency ? mostRestedRegion(regionRecency(recency)) : null), [recency]);
  const lastDay = last ? isoToDateKey(last.startedAt) : null;
  const factsReady = !!settings && view !== undefined && recency !== undefined && last !== undefined && readings !== undefined;
  const facts = openFacts({
    weekday: new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(dateKeyToDate(todayKey)),
    hour: new Date().getHours(),
    rested,
    daysSinceSession: lastDay ? daysBetween(lastDay, todayKey) : null,
    kcal: eaten.kcal,
    protein: eaten.protein,
    kcalTarget: kcal ? kcal.kcal : null,
    proteinTarget: protein,
    weighInDue: weighIn === true,
  });

  // Eaten against target, and a tap through to the day. The targets alone were only ever half the
  // number worth knowing. The figures are as they are: over target reads as over, and its bar turns.
  const todayTiles =
    settings && (kcal || protein !== null) ? (
      <button type="button" onClick={() => nav('/food')} className="grid w-full grid-cols-2 gap-5 pt-1 text-left" data-testid="today-food">
        <TodayFigure
          label="Calories"
          value={fmtNum(Math.round(eaten.kcal))}
          target={kcal ? fmtNum(kcal.kcal) : null}
          ratio={kcal ? eaten.kcal / kcal.kcal : null}
          sub={!kcal ? 'no target set' : settings.goal ? (GOALS.find((g) => g.goal === settings.goal)?.label ?? 'goal') : kcal.nextStepOn ? `+${settings.calorieStep} in ${kcal.daysUntilNextStep} d` : 'daily target'}
        />
        {protein !== null && (
          <TodayFigure
            label="Protein"
            value={fmtNum(Math.round(eaten.protein))}
            target={`${protein} g`}
            ratio={protein > 0 ? eaten.protein / protein : null}
            sub={view?.legDay ? (view.legDayBasis === 'planned' ? 'lower-body planned' : 'lower-body day') : 'default'}
          />
        )}
      </button>
    ) : null;
  // The day's numbers sit open under the routine that leads: food, then steps on a hairline.
  const todayOverlay = settings ? (
    <div className="pb-1">
      {todayTiles}
      <StepsStrip settings={settings} />
    </div>
  ) : null;

  return (
    <div>
      {/* Open on the stage, no bar (v5): the level, then the welcome and the date as one two-tone serif sentence. */}
      <header className="pt-safe px-4">
        {/* Nothing scrolls under the status bar with no bar of its own to cover it. */}
        <div aria-hidden="true" className="fixed inset-x-0 top-0 z-30 h-[var(--inset-top)] bg-bg" />
        <div className="flex min-h-12 items-center pt-4">{game && <LevelMark game={game} />}</div>
        <h1 className="serif mt-5 text-[2.25rem]">{welcomeLine(new Date().getHours())}</h1>
        <p className="serif serif-quiet text-[2.25rem]">{new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(dateKeyToDate(todayKey))}.</p>
      </header>
      <div className="px-4">
        <QuoteOfTheDay today={todayKey} />
        <HistoryNoticeCard />

        <CoachLine moment="open" facts={facts} ask={factsReady} className="mt-3" />

        {review && <WeeklyReviewCard review={review} />}

        {/* This week, and the badges a tab away once there are any. */}
        {game && started(game) && (
          <Segmented
            tabs
            className="mt-8"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'week', label: 'This week', testId: 'tab-week' },
              { value: 'badges', label: 'Badges', testId: 'tab-badges' },
            ]}
          />
        )}
        {tab === 'badges' && game && started(game) ? (
          <div className="mt-5">
            <LevelHeader game={game} />
            <Cabinet game={game} />
          </div>
        ) : (
          calendar && (
            <div className={game && started(game) ? 'mt-4' : 'mt-8'}>
              <WeekStrip week={calendar.grid[calendar.grid.length - 1]} today={todayKey} thisWeek={calendar.thisWeek} target={calendar.weeklyTarget} streak={calendar.streak} titled={!(game && started(game))} />
            </div>
          )
        )}

        <SectionTitle right={<Button size="sm" variant="ghost" className="-my-2 -mr-3" onClick={() => nav('/routines')}>Edit</Button>}>Routines</SectionTitle>
        <div className="space-y-3" data-testid="routines-list">
          {(routines ?? []).map((item, i) => (
            <Fragment key={item.routine.id}>
              <RoutineCard hero={i === 0} item={item} settings={settings} active={!!active} onStart={() => void start(item.routine)} />
              {/* The day's numbers and the boss sit under the routine that leads, so Start stays in reach above them. */}
              {i === 0 && todayOverlay}
              {i === 0 && boss !== undefined && beatenBosses && <BossCard view={boss} beaten={beatenBosses} active={!!active} today={todayKey} onFight={(r) => void start(r)} />}
            </Fragment>
          ))}
          {routines && routines.length === 0 && <EmptyState>No routines. Add one from the Routines tab.</EmptyState>}
        </div>

        {/* A short session needs no routine, so it is there with none. */}
        {!active && (
          <Button size="lg" variant="outline" full className="mt-4" onClick={() => setQuickOpen(true)} data-testid="short-session">
            Short session
          </Button>
        )}

        {/* With no routine to lay them over, the day's numbers stand on their own. */}
        {todayOverlay && (!routines || routines.length === 0) && <div className="mt-3">{todayOverlay}</div>}

        {/* The daily reminders sit under the training, small: not the first thing on opening the app. */}
        <SupplementsCard today={todayKey} />
        {weighIn === true && <WeighInCard today={todayKey} last={readings ? lastWeekReading(readings, todayKey) : null} />}

        <SectionTitle right={<Button size="sm" variant="ghost" className="-my-2 -mr-3" onClick={() => nav('/history')}>All</Button>}>Recent sessions</SectionTitle>
        <Card>
          {(recent ?? []).map((s, i) => (
            <div key={s.id}>
              {i > 0 && <Divider />}
              <Row
                onClick={() => nav(`/history/${s.id}`)}
                title={s.title}
                subtitle={`${s.source === 'coach' ? fmtDateLong(s.startedAt) : fmtDateTime(s.startedAt)}${s.durationSec ? ` · ${fmtMinutes(s.durationSec)}` : ''}${s.source === 'hevy' ? ' · Hevy' : s.source === 'coach' ? ' · Filled in' : ''}`}
                right={<ChevronIcon />}
              />
            </div>
          ))}
          {recent && recent.length === 0 && <div className="p-4"><EmptyState>No sessions yet.</EmptyState></div>}
        </Card>

        {/* While the weigh-in card is up it is the one place to log; after it, this keeps the reading and the trend in view. */}
        {weighIn === false && (
          <>
            <SectionTitle>Bodyweight</SectionTitle>
            <BodyweightQuickAdd />
          </>
        )}
        <div className="h-6" />
      </div>

      <QuickSessionSheet open={quickOpen} onClose={() => setQuickOpen(false)} />

      <Sheet open={pending !== null} onClose={() => setPending(null)} title="Two lower-body days in a row">
        <div className="text-muted">
          {last?.title ? `Last session was ${last.title}.` : ''} {pending?.name} is also lower body.
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <Button size="lg" onClick={() => setPending(null)}>
            Pick another
          </Button>
          <Button size="lg" variant="primary" onClick={() => pending && void start(pending)}>
            Start anyway
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

/**
 * "History that cannot be lost silently" (Phase 1). A fact and actions only — no explanation of
 * why it might have happened, per the no-lecturing rule. Reads src/state/historyNotice.ts, which
 * is seeded from localStorage at import time (src/db/historySafety.ts) and updated by the boot
 * check or by this card's own actions.
 */
function HistoryNoticeCard() {
  const notice = useHistoryNoticeStore((s) => s.notice);
  const setNotice = useHistoryNoticeStore((s) => s.setNotice);
  const [busy, setBusy] = useState(false);
  const [pickedBackup, setPickedBackup] = useState<Backup | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  if (!notice) return null;

  const dismiss = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await dismissHistoryNotice();
      setNotice(null);
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    if (busy || !notice.restoreCandidate) return;
    setBusy(true);
    try {
      const res = await restoreHistoryNotice(notice.restoreCandidate.filename, notice.kind === 'fresh_install' ? 'replace' : 'merge');
      if (res.ok) {
        setNotice(null);
        toast('Restored', 'ok');
      } else {
        toast(res.error ?? 'Restore failed', 'danger');
      }
    } finally {
      setBusy(false);
    }
  };

  const onFilePicked = async (file: File | undefined) => {
    if (!file) return;
    let data: unknown;
    try {
      data = JSON.parse((await file.text()).replace(/^﻿/, ''));
    } catch {
      data = null;
    }
    if (!isBackup(data)) {
      toast('Not an Iron backup', 'danger');
      return;
    }
    setPickedBackup(data);
  };

  const counted = (sessions = 0, sets = 0) => `${plural(sessions, 'session')} · ${plural(sets, 'set')}`;
  const fact =
    notice.kind === 'loss'
      ? `Workout history dropped from ${counted(notice.fromSessions, notice.fromSets)} to ${counted(notice.toSessions, notice.toSets)} since the last start.`
      : notice.kind === 'fresh_install'
        ? `A backup from before this install exists: ${counted(notice.restoreCandidate?.sessions, notice.restoreCandidate?.sets)}.`
        : 'Backups on this device could not be listed.';

  return (
    <Card className="mt-2 border-danger/50 p-4" data-testid="history-notice">
      <div className="text-sm font-semibold" data-testid="history-notice-text">
        {fact}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {notice.restoreCandidate ? (
          <Button size="lg" variant="primary" disabled={busy} onClick={() => void restore()} data-testid="history-notice-restore">
            Restore {fmtDateTime(notice.restoreCandidate.at)} · {plural(notice.restoreCandidate.sessions, 'session')}
          </Button>
        ) : (
          <Button size="lg" variant="primary" disabled={busy} onClick={() => fileInput.current?.click()} data-testid="history-notice-file">
            Restore from a file
          </Button>
        )}
        <Button size="lg" variant="outline" disabled={busy} onClick={() => void dismiss()} data-testid="history-notice-dismiss">
          Dismiss
        </Button>
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void onFilePicked(f);
        }}
      />
      <RestoreSheet
        backup={pickedBackup}
        open={pickedBackup !== null}
        onClose={() => setPickedBackup(null)}
        onRestored={() => {
          void acknowledgeFilePickerNotice();
          setNotice(null);
        }}
      />
    </Card>
  );
}

function BodyweightQuickAdd() {
  const settings = useSettings();
  const entries = useLiveQuery(() => db.bodyweight.orderBy('date').toArray(), []);
  const [kg, setKg] = useState<number | null>(null);
  const latest = entries && entries.length ? entries[entries.length - 1] : undefined;
  // Same rule as above: the hook, so the "Logged today" chip cannot go on asserting that
  // yesterday's reading is today's.
  const todayKey = useToday();
  const delta = entries ? weeklyDelta(entries, todayKey) : null;
  const status = delta && settings ? bandStatus(delta.deltaKg, settings.weeklyGainTargetMin, settings.weeklyGainTargetMax) : null;

  return (
    <Card className="p-4">
      <div className="flex items-end gap-4">
        <Stat label="Latest" value={latest ? fmtKg(latest.kg) : '—'} sub={latest ? `${fmtDateKey(latest.date)}${latest.source === 'health-connect' ? ' · Health Connect' : ''}` : 'no readings'} />
        {delta && (
          <Stat
            label="7-day"
            value={`${delta.deltaKg > 0 ? '+' : ''}${fmtNum(delta.deltaKg)} kg`}
            tone={status === 'in' ? 'ok' : status === 'above' ? 'warn' : 'accent'}
            sub={settings ? `target +${settings.weeklyGainTargetMin}–${settings.weeklyGainTargetMax}` : undefined}
          />
        )}
      </div>
      <div className="mt-3 flex gap-2">
        <NumberInput value={kg} onChange={setKg} placeholder={latest ? fmtNum(latest.kg) : 'kg'} testId="bw-input" />
        <Button
          variant="primary"
          // Same floor BodyweightScreen applies to the identical action. logBodyweight does not
          // validate, and a 0 or negative reading feeds the weekly delta, the moving average and
          // the "to target" stat — a trend the owner reverse-diets against.
          disabled={kg === null || kg <= 0}
          onClick={async () => {
            if (kg === null || kg <= 0) return;
            await logBodyweight(todayKey, kg);
            setKg(null);
            toast(`Logged ${fmtKg(kg)}`, 'ok');
          }}
        >
          Log today
        </Button>
      </div>
      {latest && latest.date === todayKey && <div className="mt-2 text-xs text-muted"><Chip size="sm" tone="ok">Logged today</Chip></div>}
    </Card>
  );
}

/** One of the day's two food figures on Home: what was eaten, large, against its target, with a hairline bar. */
function TodayFigure({ label, value, target, ratio, sub }: { label: string; value: string; target: string | null; ratio: number | null; sub: string }) {
  return (
    <span className="block min-w-0">
      <span className="label block">{label}</span>
      <span className="mt-1.5 block whitespace-nowrap">
        <span className="fig text-[2rem]">{value}</span>
        {target !== null && <span className="num text-sm text-muted"> / {target}</span>}
      </span>
      {ratio !== null && (
        <span className="mt-2.5 block h-0.5 bg-line" aria-hidden="true">
          <span className={`block h-full ${ratio > 1 ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
        </span>
      )}
      <span className="mt-1.5 block text-xs text-muted">{sub}</span>
    </span>
  );
}

/** One line a day, chosen by date from a fixed list (src/domain/dailyQuote.ts). */
function QuoteOfTheDay({ today }: { today: string }) {
  const q = quoteOfTheDay(today);
  return (
    <figure className="pt-5" data-testid="quote-of-the-day">
      <blockquote className="max-w-[36ch] text-[15px] leading-snug text-muted">“{q.text}”</blockquote>
      <figcaption className="mt-1 text-xs text-dim">{q.author}</figcaption>
    </figure>
  );
}
