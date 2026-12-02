import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import type { MomentFacts } from '@/ai/moments';
import { db } from '@/db/db';
import { levelChange, recordsForNewSets } from '@/db/recordsQueries';
import { bossBeatenBy } from '@/db/bossQueries';
import {
  deleteSet,
  logSet,
  previousSets,
  removeExtraExercise,
  setSessionLockIn,
  clearSessionLockIn,
  keepOverrideInRoutine,
  setPlanOverride,
  setSkipped,
  setSlotFeel,
  swapExercise,
  toEngine,
  undoSwap,
  updateSet,
  type PreviousSets,
} from '@/db/repo';
import { decisionLine, effortReason, fmtSetsLine, targetLine } from '@/domain/format';
import { levelUp } from '@/domain/level';
import { lockInBlocked, suggestedLockInWeight } from '@/domain/engine';
import { DEFAULT_PLATES, plateLabel, platesPerSide } from '@/domain/plates';
import { describeOverride, judgedRx, overrideFor } from '@/domain/planOverride';
import { prescribe } from '@/domain/prescription';
import type { PersonalRecord } from '@/domain/records';
import type { RestGroupMember } from '@/domain/rest';
import { restSecondsFor, shouldStartRest } from '@/domain/rest';
import { completionOf, justCompleted, planRows, type PendingRow, type SetTableRx } from '@/domain/setTable';
import { countsForProgression, feelLabel, feelOf } from '@/domain/sets';
import type { Exercise, Session, SetLog, Settings } from '@/domain/types';
import { liveVerdict } from '@/domain/verdict';
import { flashAmbient } from '@/state/ambient';
import { setMomentFacts, useCoachMoments } from '@/state/coachMoments';
import { success, tap, warning } from '@/state/haptics';
import { primeAudio, requestNotificationsOnce } from '@/state/notify';
import { draftSlotKey, hasTypedValue, readSlotDraft, useSessionDraft } from '@/state/sessionDraft';
import { useTimer } from '@/state/timer';
import { Button, IconButton } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import { Chip } from '@/ui/components/Chip';
import { Confirm, Sheet } from '@/ui/components/Sheet';
import { toast } from '@/ui/components/Toast';
import { MoreIcon } from '@/ui/components/TopBar';
import { EditSetSheet } from '@/ui/EditSetSheet';
import { ExerciseDemo } from '@/ui/ExerciseDemo';
import { robotSrc } from '@/ui/demoPicture';
import { ExerciseHero } from '@/ui/ExerciseHero';
import { LevelLine } from '@/ui/LevelLine';
import { PlateSheet } from '@/ui/PlateSheet';
import { StrengthLine } from '@/ui/StrengthLine';
import { SwapExerciseSheet } from '@/ui/SwapExerciseSheet';
import { TodayPlanSheet } from '@/ui/TodayPlanSheet';
import { CompletionMoment } from './CompletionMoment';
import { DoneCard } from './DoneCard';
import { ChevronIcon, PencilIcon } from './icons';
import { SetTable } from './SetTable';
import { TodayPlanLine } from './TodayPlanLine';
import type { Draft, Slot } from './types';

/** "4 × 6–8 @ 110 kg" → "4 sets of 6–8 · 110 kg" — the card's own phrasing (§5), built from the
 * already-tested `targetLine`, never a second copy of its rules. */
function cardMeta(line: string): string {
  return line.replace(' × ', ' sets of ').replace(' @ ', ' · ');
}

export function ExerciseCard({
  session,
  slot,
  groupSlots,
  setsBySlot,
  skipped,
  sessionExerciseIds,
  sets,
  settings,
  isCurrent,
  isSkipped,
  isGroupExpanded,
  onToggleGroupExpand,
  claimFocus,
  onFocusClaimed,
  onCompletionFocusHandoff,
}: {
  session: Session;
  slot: Slot;
  /** Every member of this slot's group (a lone slot is a group of one) — the rest-timer rule
   * needs every member's own counted-set total, not just this one. */
  groupSlots: Slot[];
  setsBySlot: Map<string, SetLog[]>;
  skipped: Set<string>;
  sessionExerciseIds: string[];
  sets: SetLog[];
  settings: Settings;
  isCurrent: boolean;
  isSkipped: boolean;
  isGroupExpanded: boolean;
  onToggleGroupExpand: () => void;
  /** True for exactly one render, on the slot the session screen wants to hand keyboard focus to
   * (the card that just became current after a completion whose own card had focus — §2). The
   * card must consume it via `onFocusClaimed` once it has actually moved focus, so the intent
   * doesn't linger and re-fire on the card's own later re-renders. */
  claimFocus: boolean;
  onFocusClaimed: () => void;
  /** Called once, at the moment this slot's own log crosses its target, but only when focus was
   * inside this card just before that log — the session screen uses it to know the NEXT card
   * should claim focus once it opens, rather than silently dropping to `<body>` (§2). */
  onCompletionFocusHandoff: () => void;
}) {
  const nav = useNavigate();
  const { rx, exercise } = slot;
  const kind = exercise.kind;
  const ref = useRef<HTMLDivElement>(null);
  const completionRef = useRef<HTMLDivElement>(null);
  // Captured synchronously, at the top of a log handler / a toggle click — never read stale, since
  // the effect that consumes it always fires off the very next render.
  const focusWasInsideRef = useRef(false);
  const toggleFocusPendingRef = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [skipConfirm, setSkipConfirm] = useState(false);
  const [removeConfirm, setRemoveConfirm] = useState(false);
  const [editing, setEditing] = useState<SetLog | null>(null);
  const [plateSheetOpen, setPlateSheetOpen] = useState(false);
  const [swapOpen, setSwapOpen] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  // A typed-but-unlogged draft, and the "Add a set" rows, outlive a reload: read once, on mount,
  // from the persisted store (src/state/sessionDraft.ts). Logged sets are already in IndexedDB.
  const slotKey = draftSlotKey(rx?.id, exercise.id);
  const [stored] = useState(() => readSlotDraft(useSessionDraft.getState().sessions, session.id, slotKey));
  const [extraRows, setExtraRows] = useState(stored?.extraRows ?? 0);
  // An open "Add a set" row is what reopens a finished card, so it brings the card back open too.
  const [reopened, setReopened] = useState(!!stored?.extraRows);
  const [shakeKey, setShakeKey] = useState(0);
  const [lockingIn, setLockingIn] = useState(false);
  const timer = useTimer();

  const prev = useLiveQuery<PreviousSets | null>(() => previousSets(rx?.id ?? null, exercise.id, session.id), [rx?.id, exercise.id, session.id]);

  const barKg = settings.barKg ?? DEFAULT_PLATES.barKg;
  const plateSizes = settings.plates ?? DEFAULT_PLATES.plates;

  const prescription = useMemo(
    () => (rx ? prescribe({ rx, kind, equipment: exercise.equipment, deload: !!session.deload, settings }) : null),
    [rx, kind, exercise.equipment, session.deload, settings],
  );

  // The weight this slot is actually working at right now: deload-adjusted when the session is a
  // deload, otherwise the plain prescription. Null for calibrating/carry/timed/extras.
  const workingWeight = useMemo(() => {
    if (!rx || rx.mode !== 'normal' || kind === 'carry' || kind === 'timed') return null;
    return session.deload ? (prescription?.weight ?? null) : rx.currentWeight;
  }, [rx, kind, session.deload, prescription]);

  const target = rx?.targetSets ?? 3;
  const { countedDone, complete } = completionOf(sets, target);

  const setTableRx: SetTableRx = useMemo(
    () =>
      rx
        ? { targetSets: rx.targetSets, repMin: rx.repMin, repMax: rx.repMax, mode: rx.mode, increment: rx.increment, distanceMinM: rx.distanceMinM, distanceMaxM: rx.distanceMaxM }
        : { targetSets: 3, repMin: 8, repMax: 12, mode: 'normal', increment: exercise.defaultIncrement },
    [rx, exercise.defaultIncrement],
  );

  const rows = useMemo(
    () =>
      planRows({
        kind,
        rx: setTableRx,
        loggedSets: sets,
        previousSets: prev?.sets ?? [],
        prescribedWeight: rx ? workingWeight : null,
        extraRows,
      }),
    [kind, setTableRx, sets, prev, rx, workingWeight, extraRows],
  );

  const nextRow = useMemo(() => rows.find((r): r is PendingRow => (r.kind === 'target' || r.kind === 'extra') && r.status === 'next'), [rows]);

  const defaultDraft = useCallback(
    (): Draft => ({
      weight: nextRow?.ghostWeight ?? null,
      reps: nextRow?.ghostReps ?? null,
      distanceM: nextRow?.ghostDistanceM ?? null,
      seconds: nextRow?.ghostSeconds ?? null,
    }),
    [nextRow],
  );

  // A stored draft is a typed value, so it seeds the row and counts as touched: the ghost refresh
  // below must not replace what the user had typed. A field they never typed (absent) still shows
  // its ghost.
  const [draft, setDraft] = useState<Draft>(() => {
    const ghost = defaultDraft();
    if (!hasTypedValue(stored)) return ghost;
    return {
      weight: stored?.weight !== undefined ? stored.weight : ghost.weight,
      reps: stored?.reps !== undefined ? stored.reps : ghost.reps,
      distanceM: stored?.distanceM !== undefined ? stored.distanceM : ghost.distanceM,
      seconds: stored?.seconds !== undefined ? stored.seconds : ghost.seconds,
    };
  });
  const touched = useRef(hasTypedValue(stored));

  // Mirror the row into the store on every change. An untouched draft is only the ghost, which the
  // card recomputes on its own, so it is not stored; open "Add a set" rows are. Logging a set clears
  // `touched` and the ghost refresh above replaces the draft, so this also wipes what was typed —
  // a reload must not bring a logged set back as a draft.
  useEffect(() => {
    const typed = touched.current;
    useSessionDraft.getState().setDraft(session.id, slotKey, {
      weight: typed ? draft.weight : undefined,
      reps: typed ? draft.reps : undefined,
      distanceM: typed ? draft.distanceM : undefined,
      seconds: typed ? draft.seconds : undefined,
      extraRows: extraRows > 0 ? extraRows : undefined,
    });
  }, [draft, extraRows, session.id, slotKey]);

  // Refresh the (untouched) draft whenever the live row's own ghost values move on: after a log,
  // when history finally loads, or when a deload toggle changes the prescription.
  useEffect(() => {
    if (!touched.current) setDraft(defaultDraft());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextRow]);

  useEffect(() => {
    if (isCurrent && ref.current) {
      const top = ref.current.getBoundingClientRect().top + window.scrollY - 64;
      if (Math.abs(window.scrollY - top) > 40) window.scrollTo({ top, behavior: 'smooth' });
    }
  }, [isCurrent]);

  // The completion moment holds for ~1.8s so it can actually be seen, and settles instantly under
  // reduced motion rather than being skipped outright — the end state (the done card) is the same
  // either way, just reached without the pause. LiveSessionScreen holds this slot as `currentKey`
  // for the same window (see its own comment), so `isCurrent` — and the scroll effect above —
  // don't move on to the next card while this one is still playing.
  useEffect(() => {
    if (!celebrating) return;
    let reduced = false;
    try {
      reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      /* matchMedia unavailable — treat as full motion */
    }
    const t = window.setTimeout(() => setCelebrating(false), reduced ? 0 : 1800);
    return () => window.clearTimeout(t);
  }, [celebrating]);

  // Keyboard/screen-reader focus follows the card's own state change instead of dropping to
  // `<body>` (§2): focus was inside this card at the moment it finished → move focus onto the
  // completion moment's own `role="status"` root, right after it mounts, so the announcement is
  // heard and the user keeps their place.
  useEffect(() => {
    if (celebrating && focusWasInsideRef.current) completionRef.current?.focus();
  }, [celebrating]);

  // The session screen asks this specific card to claim focus (it became current right after a
  // completion whose own card had focus) — move it onto the first live input, once, then tell the
  // screen the handoff has been used.
  useEffect(() => {
    if (!claimFocus) return;
    const firstInput = ref.current?.querySelector<HTMLElement>(
      '[data-testid="weight-input"], [data-testid="seconds-input"]',
    );
    firstInput?.focus();
    onFocusClaimed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claimFocus]);

  // A collapse/expand toggle swaps in a differently-shaped subtree at the same spot — different
  // element, so React mounts a new one and focus would otherwise drop to `<body>`. Every toggle
  // handler below marks `toggleFocusPendingRef` first when focus was on it; once the branch
  // actually changes, move focus onto whichever control replaced it (every toggle in this card
  // carries `aria-expanded`, so it's always the first match).
  useEffect(() => {
    if (!toggleFocusPendingRef.current) return;
    toggleFocusPendingRef.current = false;
    ref.current?.querySelector<HTMLElement>('[aria-expanded]')?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGroupExpanded, reopened]);

  /** Wrap a toggle's own click handler: capture whether focus was on it first, so the effect above
   * knows to hand focus to whatever replaces it. */
  const withToggleFocus = (fn: () => void) => () => {
    toggleFocusPendingRef.current = !!ref.current && ref.current.contains(document.activeElement);
    fn();
  };

  const update = (patch: Partial<Draft>) => {
    touched.current = true;
    setDraft((d) => ({ ...d, ...patch }));
  };

  const canLog =
    kind === 'carry'
      ? draft.weight !== null && (draft.distanceM !== null || draft.seconds !== null)
      : kind === 'timed'
        ? draft.seconds !== null
        : draft.reps !== null && (draft.weight !== null || kind === 'bodyweight_plus');

  const prRecords = useLiveQuery<PersonalRecord[]>(
    () => recordsForNewSets(exercise.id, session.id, sets, { calibrating: rx?.mode === 'calibrating' }),
    [exercise.id, session.id, sets, rx?.mode],
  );
  const prIndices = useMemo(() => new Set((prRecords ?? []).map((r) => r.setIndex)), [prRecords]);

  const swappedToId = rx ? session.swaps?.[rx.id] : undefined;
  const swappedExercise = useLiveQuery(() => (swappedToId ? db.exercises.get(swappedToId) : undefined), [swappedToId]);

  // The engine judges today's sets and rep range against the SAVED weight (see `judgedRx`).
  const planOverrides = session.planOverrides;
  const engineRx = useMemo(
    () => (rx ? toEngine(judgedRx(slot.savedRx ?? rx, { planOverrides }), exercise) : null),
    [rx, slot.savedRx, planOverrides, exercise],
  );
  // A quick session decides no weight, so there is no verdict to show and nothing to lock in.
  const quick = !!session.quick;
  const verdict = useMemo(
    () => (engineRx && !quick ? liveVerdict(engineRx, sets, { deload: !!session.deload }) : null),
    [engineRx, sets, session.deload, quick],
  );
  const doneLine = sets.length ? fmtSetsLine(sets, kind) : '';

  const selectedFeel = kind === 'reps' || kind === 'bodyweight_plus' ? feelOf(sets) : null;
  // What the coach is told when this exercise is done (the sets, what they decide, and why the effort
  // answer moved it), and when to ask: once the effort question has been answered, or at once for an
  // exercise that has none. Only built for the done card.
  const exerciseFacts = useMemo<MomentFacts | null>(() => {
    if (!complete) return null;
    const decision = verdict?.decision;
    return {
      exercise: exercise.name,
      target: rx ? cardMeta(targetLine(rx, kind)) : null,
      sets: doneLine,
      decision: decision ? decisionLine(decision, kind) : null,
      effort: feelLabel(selectedFeel ?? undefined),
      effortReason: decision ? effortReason(decision, kind) : null,
    };
  }, [complete, verdict, exercise.name, rx, kind, doneLine, selectedFeel]);
  const askExerciseLine = kind !== 'reps' && kind !== 'bodyweight_plus' ? true : selectedFeel !== null;

  const handlePickFeel = async (rir: number) => {
    // Same chip again clears it. Compared by chip, not number: an older answer (a Maxed 0, an
    // import's 4) sits on the Hard / Easy chip it now reads as.
    await setSlotFeel(session.id, rx?.id ?? null, exercise.id, feelLabel(selectedFeel ?? undefined) === feelLabel(rir) ? null : rir);
  };

  // "Today: …" with Keep in routine / Undo, while this slot's plan is changed for today.
  const override = rx ? overrideFor(rx.id, session) : undefined;
  const todayLine =
    rx && override ? (
      <TodayPlanLine
        text={describeOverride(rx, override, kind)}
        onKeep={() => void keepOverrideInRoutine(session.id, rx.id)}
        onUndo={() => void setPlanOverride(session.id, rx.id, null)}
      />
    ) : null;

  const pendingLockIn = rx ? session.lockIns?.[rx.id] : undefined;
  const lockInSuggested = rx?.mode === 'calibrating' ? suggestedLockInWeight(sets) : null;
  const showLockIn = !quick && !!rx && rx.mode === 'calibrating' && !lockInBlocked(lockInSuggested, kind);
  const handleLockIn = async () => {
    if (!rx || lockInSuggested === null || lockingIn) return;
    setLockingIn(true);
    try {
      await setSessionLockIn(session.id, rx.id, lockInSuggested);
    } finally {
      setLockingIn(false);
    }
  };
  const handleUndoLockIn = async () => {
    if (!rx) return;
    await clearSessionLockIn(session.id, rx.id);
  };

  const copyPrevious = (row: PendingRow) => {
    const p = row.previous;
    if (!p) return;
    touched.current = true;
    setDraft((d) => ({
      weight: p.weight,
      reps: p.reps ?? d.reps,
      distanceM: p.distanceM ?? d.distanceM,
      seconds: p.seconds ?? d.seconds,
    }));
  };

  const busy = useRef(false);
  const [busyUi, setBusyUi] = useState(false);

  /** Everything that follows a log, whichever row logged it: haptics, the rest timer (via the
   * shared superset rule), a record toast, feel inheritance, and the completion moment. */
  const afterLog = async (newSet: SetLog, countedBefore: number) => {
    void tap();

    const members: RestGroupMember[] = groupSlots.map((s) => {
      const memberSkipped = s.rx ? skipped.has(s.rx.id) : false;
      const base = (setsBySlot.get(s.key) ?? []).filter((x) => countsForProgression(x.type)).length;
      const counted = s.key === slot.key ? base + (countsForProgression(newSet.type) ? 1 : 0) : base;
      return { key: s.key, targetSets: s.rx?.targetSets ?? 3, skipped: memberSkipped, counted };
    });
    // What the coach may say about this set, in the rest bar while the rest runs (src/ui/RestTimerBar.tsx).
    // Written before the timer starts, so the bar never shows a rest without it.
    const countedAfter = countedBefore + (countsForProgression(newSet.type) ? 1 : 0);
    const existingFeel = newSet.type === 'working' ? feelOf(sets) : null;
    useCoachMoments.getState().noteSet(
      setMomentFacts({
        exercise,
        set: newSet,
        setNumber: countedAfter,
        of: rx ? target : undefined,
        repMin: rx?.repMin,
        repMax: rx?.repMax,
        previous: prev?.sets,
        effortRir: existingFeel,
      }),
    );

    if (shouldStartRest(members, slot.key, { type: newSet.type })) {
      timer.start(restSecondsFor(rx, exercise, settings), exercise.name);
    }

    const newRecords = await recordsForNewSets(exercise.id, session.id, [newSet], { calibrating: rx?.mode === 'calibrating' });
    const change = await levelChange(exercise.id, session.id, [newSet.id]);
    const up = levelUp(change.from, change.to);
    const bossDown = await bossBeatenBy(newSet.id);
    if (newRecords.length > 0 || up || bossDown) {
      const set = fmtSetsLine([newSet], kind);
      const said = newRecords.length > 0 ? (up ? `Record · ${set} · Level ${up.to}` : `Record · ${set}`) : up ? `Level ${up.to} · ${set}` : null;
      toast(said ? (bossDown ? `${said} · Boss beaten` : said) : `Boss beaten · ${set}`, 'ok');
      flashAmbient('record');
    }

    // A set logged into a slot that already has a feel answer inherits it — otherwise one late
    // extra set would silently look unanswered next to the rest.
    if (existingFeel !== null) await updateSet(newSet.id, { rir: existingFeel });

    // One fewer pending "Add a set" slot once a post-target set actually lands.
    if (countedBefore >= target && extraRows > 0) setExtraRows((n) => Math.max(0, n - 1));

    if (justCompleted(countedBefore, countedAfter, target)) {
      setCelebrating(true);
      setReopened(false);
      void success();
      flashAmbient('done');
      // Focus was captured, before the log, by whichever handler called this — hand off to the
      // session screen only when it mattered, so a log fired from outside the card (there isn't
      // one today, but nothing here should assume it) never steals focus (§2).
      if (focusWasInsideRef.current) onCompletionFocusHandoff();
    }
  };

  const logLive = async () => {
    if (!nextRow || busy.current) return;
    if (!canLog) {
      setShakeKey((k) => k + 1);
      void warning();
      return;
    }
    // Captured before anything async runs — this is the moment that matters, not whatever has
    // focus once the write and its re-renders have settled.
    focusWasInsideRef.current = !!ref.current && ref.current.contains(document.activeElement);
    busy.current = true;
    setBusyUi(true);
    primeAudio();
    void requestNotificationsOnce();
    try {
      const newSet = await logSet({
        sessionId: session.id,
        routineExerciseId: rx?.id ?? null,
        exerciseId: exercise.id,
        type: 'working',
        weight: draft.weight ?? 0,
        reps: kind === 'reps' || kind === 'bodyweight_plus' ? (draft.reps ?? undefined) : undefined,
        distanceM: kind === 'carry' ? (draft.distanceM ?? undefined) : undefined,
        seconds: kind === 'carry' || kind === 'timed' ? (draft.seconds ?? undefined) : undefined,
      });
      touched.current = false;
      await afterLog(newSet, countedDone);
    } finally {
      busy.current = false;
      setBusyUi(false);
    }
  };

  const inc = rx?.increment ?? exercise.defaultIncrement;
  const rawTLine = rx ? (session.deload && prescription ? prescription.line : targetLine(rx, kind)) : 'this session only';
  const tLine = cardMeta(rawTLine);
  const perSide = exercise.unilateral ? ' · per side' : '';
  const dimmed = isSkipped || (slot.optional && !isCurrent && sets.length === 0);
  const subtitle = `${tLine}${perSide} · ${countedDone} of ${target}`;
  const testId = `exercise-card-${exercise.name}`;
  const chipCalibrating = rx?.mode === 'calibrating' && kind !== 'carry' && pendingLockIn === undefined;

  const plateLoad =
    exercise.equipment === 'barbell' && draft.weight !== null && Number.isFinite(draft.weight) && draft.weight >= barKg
      ? platesPerSide(draft.weight, { barKg, plates: plateSizes })
      : null;
  const plateLineInfo = plateLoad ? { label: plateLabel(plateLoad), onOpen: () => setPlateSheetOpen(true) } : null;

  const chips = (
    <>
      {chipCalibrating && <Chip size="sm" tone="info">calibrating</Chip>}
      {slot.optional && <Chip size="sm">optional</Chip>}
      {!rx && <Chip size="sm">extra</Chip>}
      {isSkipped && <Chip size="sm" tone="warn">skipped</Chip>}
      {session.deload && rx && <Chip size="sm" tone="info">deload</Chip>}
    </>
  );

  const openMenu = () => setMenuOpen(true);

  // Skipped exercises never celebrate and never show the entry table — just what was logged
  // before the skip (if anything) and the way back (Undo a swap, or Unskip).
  if (isSkipped) {
    return (
      <div ref={ref} className="pt-3" data-current={isCurrent ? 'true' : undefined}>
        <Card framed className={`overflow-hidden ${isCurrent ? 'border-accent shadow-[0_0_0_1px_var(--c-accent)]' : ''} opacity-60`} data-testid={testId} data-current={isCurrent ? 'true' : undefined}>
          <div className="flex items-center gap-1 pr-1">
            <button type="button" onClick={withToggleFocus(onToggleGroupExpand)} aria-expanded={isGroupExpanded} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left active:bg-surface-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h2 className="break-words text-lg font-normal leading-tight tracking-[-0.01em]">{exercise.name}</h2>
                  {chips}
                </div>
                <div className="mt-0.5 break-words text-sm text-muted">{doneLine || subtitle}</div>
              </div>
              <span className="shrink-0 text-dim">
                <ChevronIcon expanded={isGroupExpanded} />
              </span>
            </button>
          </div>
          {isGroupExpanded && rx && (
            <div className="px-4 pb-4 pt-1">
              {swappedToId ? (
                <>
                  <div className="mb-2 text-sm text-muted">Swapped for {swappedExercise?.name ?? '…'}</div>
                  <Button
                    full
                    variant="ghost"
                    onClick={async () => {
                      await undoSwap(session.id, rx.id);
                      useSessionDraft.getState().clearSlot(session.id, draftSlotKey(undefined, swappedToId));
                    }}
                  >
                    Undo
                  </Button>
                </>
              ) : (
                <Button full variant="ghost" onClick={() => void setSkipped(session.id, rx.id, false)}>
                  Unskip
                </Button>
              )}
            </div>
          )}
        </Card>
      </div>
    );
  }

  if (celebrating) {
    return (
      <div ref={ref} className="pt-3" data-current={isCurrent ? 'true' : undefined}>
        <Card framed className="overflow-hidden border-ok/40" data-testid={testId} data-current={isCurrent ? 'true' : undefined}>
          <CompletionMoment ref={completionRef} doneLine={doneLine} verdictLine={verdict?.line ?? null} verdictTone={verdict?.tone ?? null} />
        </Card>
      </div>
    );
  }

  if (complete && !reopened) {
    return (
      <div ref={ref} className="pt-3" data-current={isCurrent ? 'true' : undefined}>
        <DoneCard
          exerciseName={exercise.name}
          doneLine={doneLine}
          verdictLine={verdict?.line ?? null}
          verdictTone={verdict?.tone ?? null}
          kind={kind}
          showFeel={kind === 'reps' || kind === 'bodyweight_plus'}
          selectedFeel={selectedFeel}
          onPickFeel={(rir) => void handlePickFeel(rir)}
          showLockIn={showLockIn}
          lockInWeight={lockInSuggested}
          lockInPending={pendingLockIn}
          onLockIn={() => void handleLockIn()}
          onUndoLockIn={() => void handleUndoLockIn()}
          lockingBusy={lockingIn}
          reopened={reopened}
          onToggle={withToggleFocus(() => setReopened(true))}
          onMenu={openMenu}
          isCurrent={isCurrent}
          dimmed={dimmed}
          testId={testId}
          todayLine={todayLine}
          coachFacts={exerciseFacts}
          coachAsk={askExerciseLine}
        />
        <CardMenuAndSheets
          session={session}
          slot={slot}
          exercise={exercise}
          sessionExerciseIds={sessionExerciseIds}
          menuOpen={menuOpen}
          setMenuOpen={setMenuOpen}
          skipConfirm={skipConfirm}
          setSkipConfirm={setSkipConfirm}
          removeConfirm={removeConfirm}
          setRemoveConfirm={setRemoveConfirm}
          swapOpen={swapOpen}
          setSwapOpen={setSwapOpen}
          howToOpen={howToOpen}
          setHowToOpen={setHowToOpen}
          setsCount={sets.length}
          onAddSet={() => {
            setExtraRows((n) => n + 1);
            setReopened(true);
          }}
        />
      </div>
    );
  }

  if (!isGroupExpanded && !reopened) {
    return (
      <div ref={ref} className="pt-3" data-current={isCurrent ? 'true' : undefined}>
        <Card framed className={`overflow-hidden ${isCurrent ? 'border-accent shadow-[0_0_0_1px_var(--c-accent)]' : ''} ${dimmed ? 'opacity-60' : ''}`} data-testid={testId} data-current={isCurrent ? 'true' : undefined}>
          <button type="button" onClick={withToggleFocus(onToggleGroupExpand)} aria-expanded={false} className="flex w-full items-center gap-3 py-1.5 pl-1.5 pr-4 text-left active:bg-surface-2">
            {/* A lift to come as Arcone's Extras card: its render in the studio, its plan, its sets as bars. */}
            <ExerciseHero demo={exercise.demo} studio className="h-16 w-16 shrink-0 rounded-[1.125rem]" />
            <div className="min-w-0 flex-1 py-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 className="break-words text-lg font-normal leading-tight tracking-[-0.01em]">{exercise.name}</h2>
                {chips}
              </div>
              <div className="mt-0.5 break-words text-sm text-muted">{subtitle}</div>
              <div aria-hidden="true" className="mt-2 flex gap-1" data-testid="set-bars">
                {Array.from({ length: target }, (_, i) => (
                  <span key={i} className={`h-1 flex-1 rounded-full ${i < countedDone ? 'bg-accent' : 'bg-fg/12'}`} />
                ))}
              </div>
            </div>
            <span className="shrink-0 text-dim">
              <ChevronIcon />
            </span>
          </button>
        </Card>
      </div>
    );
  }

  return (
    <div ref={ref} className="pt-3" data-current={isCurrent ? 'true' : undefined}>
      <Card framed className={`overflow-hidden ${isCurrent ? 'border-accent shadow-[0_0_0_1px_var(--c-accent)]' : ''}`} data-testid={testId} data-current={isCurrent ? 'true' : undefined}>
        {/* The lift in play as an object: its render with nothing written over it, then its name. */}
        <ExerciseHero demo={exercise.demo} studio className={robotSrc(exercise.demo) ? 'm-1.5 h-52 rounded-[1.125rem]' : 'h-12'}>
          <div className="absolute right-1 top-1 flex">
            <IconButton label="Collapse" aria-expanded="true" className={robotSrc(exercise.demo) ? 'text-bg' : 'text-fg'} onClick={withToggleFocus(() => (reopened ? setReopened(false) : onToggleGroupExpand()))}>
              <ChevronIcon expanded />
            </IconButton>
            <IconButton label="More" className={robotSrc(exercise.demo) ? 'text-bg' : 'text-fg'} onClick={openMenu}>
              <MoreIcon />
            </IconButton>
          </div>
        </ExerciseHero>
        <button type="button" className="block w-full px-4 pb-1 pt-2.5 text-left" onClick={() => nav(`/exercises/${exercise.id}`)}>
          {/* The plan as chips under the picture, the count done last, in brass. The dots between them
              stay for a screen reader (and the card's text reads as the one line it always was). */}
          <div className="num flex flex-wrap gap-1.5" data-testid="card-meta">
            {subtitle.split(' · ').map((part, i, all) => (
              <span key={i} className="contents">
                {i > 0 && <span className="sr-only"> · </span>}
                <span className={`inline-flex h-8 items-center rounded-full px-3 text-[13px] ${i === all.length - 1 ? 'bg-accent/15 text-accent' : 'text-fg/85 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_16%,transparent)]'}`}>{part}</span>
              </span>
            ))}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="serif text-[2rem]">{exercise.name}</h2>
            {chips}
          </div>
          <LevelLine exercise={exercise} sessionId={session.id} workingWeight={workingWeight} />
          <StrengthLine exercise={exercise} settings={settings} />
        </button>

        {rx?.cue && (
          <div className="mx-4 mt-2 flex items-start gap-2 border-l border-accent/60 pl-3 text-[15px] leading-snug text-fg/90">
            <span className="mt-0.5 shrink-0 text-dim">
              <PencilIcon />
            </span>
            <span>{rx.cue}</span>
          </div>
        )}

        {todayLine && <div className="px-4 pt-1">{todayLine}</div>}

        <div className="px-3 pb-3 pt-2">
          <SetTable
            rows={rows}
            kind={kind}
            exerciseName={exercise.name}
            draft={draft}
            onDraftChange={update}
            onLogLive={() => void logLive()}
            blockedShake={shakeKey}
            busy={busyUi}
            onCopyPrevious={copyPrevious}
            onEditSet={setEditing}
            prIndices={prIndices}
            plateLine={plateLineInfo}
            weightStep={inc}
          />
        </div>

        {slot.optional && sets.length === 0 && (
          <div className="px-4 pb-4">
            <Button full variant="ghost" onClick={() => rx && void setSkipped(session.id, rx.id, true)}>
              Skip
            </Button>
          </div>
        )}
        {sets.length === 0 && !slot.optional && <div className="h-3" />}
      </Card>

      <CardMenuAndSheets
        session={session}
        slot={slot}
        exercise={exercise}
        sessionExerciseIds={sessionExerciseIds}
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
        skipConfirm={skipConfirm}
        setSkipConfirm={setSkipConfirm}
        removeConfirm={removeConfirm}
        setRemoveConfirm={setRemoveConfirm}
        swapOpen={swapOpen}
        setSwapOpen={setSwapOpen}
        howToOpen={howToOpen}
        setHowToOpen={setHowToOpen}
        setsCount={sets.length}
        onAddSet={() => setExtraRows((n) => n + 1)}
      />

      {editing && (
        <EditSetSheet
          set={editing}
          kind={kind}
          increment={inc}
          onClose={() => setEditing(null)}
          onDelete={async () => {
            await deleteSet(editing.id);
            setEditing(null);
          }}
          onSave={async (patch) => {
            await updateSet(editing.id, patch);
            setEditing(null);
          }}
        />
      )}

      {plateLoad && draft.weight !== null && (
        <PlateSheet open={plateSheetOpen} onClose={() => setPlateSheetOpen(false)} weight={draft.weight} plates={{ barKg, plates: plateSizes }} />
      )}
    </div>
  );
}

/**
 * The ⋯ menu and its confirms/sheets — shared by the open card and the done card, since "Add a
 * set" must be reachable from a finished exercise too. `editing`/plates/how-to stay with the open
 * card (they need `draft`/`rows` state that the done card doesn't carry).
 */
function CardMenuAndSheets({
  session,
  slot,
  exercise,
  sessionExerciseIds,
  menuOpen,
  setMenuOpen,
  skipConfirm,
  setSkipConfirm,
  removeConfirm,
  setRemoveConfirm,
  swapOpen,
  setSwapOpen,
  howToOpen,
  setHowToOpen,
  setsCount,
  onAddSet,
}: {
  session: Session;
  slot: Slot;
  exercise: Exercise;
  sessionExerciseIds: string[];
  menuOpen: boolean;
  setMenuOpen: (v: boolean) => void;
  skipConfirm: boolean;
  setSkipConfirm: (v: boolean) => void;
  removeConfirm: boolean;
  setRemoveConfirm: (v: boolean) => void;
  swapOpen: boolean;
  setSwapOpen: (v: boolean) => void;
  howToOpen: boolean;
  setHowToOpen: (v: boolean) => void;
  setsCount: number;
  onAddSet: () => void;
}) {
  const nav = useNavigate();
  const { rx } = slot;
  const swappedToId = rx ? session.swaps?.[rx.id] : undefined;
  const [todayOpen, setTodayOpen] = useState(false);
  return (
    <>
      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title={exercise.name}>
        <div className="grid gap-2">
          <Button
            full
            size="lg"
            data-testid="add-set"
            onClick={() => {
              setMenuOpen(false);
              onAddSet();
            }}
          >
            Add a set
          </Button>
          <Button
            full
            size="lg"
            onClick={() => {
              setMenuOpen(false);
              nav(`/exercises/${exercise.id}`);
            }}
          >
            History and details
          </Button>
          {exercise.demo && (
            <Button
              full
              size="lg"
              onClick={() => {
                setMenuOpen(false);
                setHowToOpen(true);
              }}
            >
              How to
            </Button>
          )}
          {rx && (
            <Button
              full
              size="lg"
              data-testid="change-today"
              onClick={() => {
                setMenuOpen(false);
                setTodayOpen(true);
              }}
            >
              Change today
            </Button>
          )}
          {rx && !swappedToId && (
            <Button
              full
              size="lg"
              onClick={() => {
                setMenuOpen(false);
                setSwapOpen(true);
              }}
            >
              Swap exercise
            </Button>
          )}
          {rx && (
            <Button
              full
              size="lg"
              onClick={() => {
                setMenuOpen(false);
                setSkipConfirm(true);
              }}
            >
              Skip this exercise
            </Button>
          )}
          {!rx && (
            <Button
              full
              size="lg"
              variant="danger"
              onClick={() => {
                setMenuOpen(false);
                setRemoveConfirm(true);
              }}
            >
              Remove from session
            </Button>
          )}
        </div>
      </Sheet>

      <Confirm
        open={skipConfirm}
        title={`Skip ${exercise.name}?`}
        body={setsCount > 0 ? 'Logged sets stay, but the exercise is marked skipped.' : 'It will be marked skipped for this session.'}
        confirmLabel="Skip"
        onCancel={() => setSkipConfirm(false)}
        onConfirm={() => {
          setSkipConfirm(false);
          if (rx) void setSkipped(session.id, rx.id, true);
        }}
      />

      <Confirm
        open={removeConfirm}
        title={`Remove ${exercise.name}?`}
        body={setsCount > 0 ? `${setsCount} logged ${setsCount === 1 ? 'set is' : 'sets are'} deleted.` : 'It was added for this session only.'}
        confirmLabel="Remove"
        danger
        onCancel={() => setRemoveConfirm(false)}
        onConfirm={async () => {
          setRemoveConfirm(false);
          await removeExtraExercise(session.id, exercise.id);
          useSessionDraft.getState().clearSlot(session.id, draftSlotKey(null, exercise.id));
        }}
      />

      {rx && (
        <SwapExerciseSheet
          open={swapOpen}
          onClose={() => setSwapOpen(false)}
          muscleGroup={exercise.muscleGroup}
          exclude={sessionExerciseIds}
          onPick={(picked) => {
            setSwapOpen(false);
            void swapExercise(session.id, rx.id, picked.id);
          }}
        />
      )}

      {rx && slot.savedRx && (
        <TodayPlanSheet open={todayOpen} onClose={() => setTodayOpen(false)} session={session} saved={slot.savedRx} today={rx} exercise={exercise} />
      )}

      {exercise.demo && (
        <Sheet open={howToOpen} onClose={() => setHowToOpen(false)} title={exercise.name}>
          <ExerciseDemo slug={exercise.demo} name={exercise.name} videoUrl={exercise.videoUrl} />
        </Sheet>
      )}
    </>
  );
}
