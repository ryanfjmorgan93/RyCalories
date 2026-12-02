import { useEffect, useRef, useState, type ReactNode } from 'react';
import { fmtNum, fmtSetsLine } from '@/domain/format';
import type { Exercise, SetLog } from '@/domain/types';
import type { PendingRow, PlanRow } from '@/domain/setTable';
import { Button } from '@/ui/components/Button';
import { stepValue } from '@/ui/components/NumberField';
import { CheckIcon, PlusIcon, TickIcon } from '@/ui/components/TopBar';
import type { Draft } from './types';

/** "100 × 8" / "56 kg · 40 m" / "45 s" for a not-yet-logged ghost, from its raw fields. */
function ghostLabel(kind: Exercise['kind'], weight: number | null, reps: number | null, distanceM: number | null, seconds: number | null): string {
  if (kind === 'timed') return seconds !== null ? `${fmtNum(seconds)} s` : '—';
  if (kind === 'carry') {
    const parts: string[] = [];
    if (weight !== null) parts.push(`${fmtNum(weight)} kg`);
    if (distanceM !== null) parts.push(`${fmtNum(distanceM)} m`);
    return parts.length ? parts.join(' · ') : '—';
  }
  if (weight === null && reps === null) return '—';
  const w = kind === 'bodyweight_plus' ? (weight === null ? 'BW' : weight === 0 ? 'BW' : `+${fmtNum(weight)}`) : weight === null ? '—' : fmtNum(weight);
  return `${w} × ${reps ?? '—'}`;
}

export interface SetTableProps {
  rows: PlanRow[];
  kind: Exercise['kind'];
  exerciseName: string;
  draft: Draft;
  onDraftChange: (patch: Partial<Draft>) => void;
  onLogLive: () => void;
  blockedShake: number;
  busy: boolean;
  onCopyPrevious: (row: PendingRow) => void;
  onEditSet: (set: SetLog) => void;
  /** Positions (within `rows`'s logged order) that are a real personal record. */
  prIndices: Set<number>;
  plateLine?: { label: string; onOpen: () => void } | null;
  /** What the kg stepper moves by: the lift's own increment. */
  weightStep: number;
}

/**
 * The sets of the lift in play (the Arcone workout, December 2026): every set as a pill (done ones
 * show what was lifted and open for an edit, the one in play is cream, the rest are their number),
 * then the set in play as stepper cards, Arcone's Extras, and one cream button that logs it.
 */
export function SetTable({
  rows,
  kind,
  exerciseName,
  draft,
  onDraftChange,
  onLogLive,
  blockedShake,
  busy,
  onCopyPrevious,
  onEditSet,
  prIndices,
  plateLine,
  weightStep,
}: SetTableProps) {
  let loggedI = 0;
  const live = rows.find((r): r is PendingRow => r.kind !== 'logged' && r.status === 'next');

  return (
    <div className="flex flex-col gap-3" role="group" aria-label={`${exerciseName} sets`}>
      <div className="flex flex-wrap gap-2">
        {rows.map((row) => {
          if (row.kind === 'logged') {
            const isRecord = prIndices.has(loggedI++);
            return (
              <button
                key={row.set.id}
                type="button"
                onClick={() => onEditSet(row.set)}
                data-testid="logged-row"
                className={`num inline-flex h-11 items-center gap-1.5 rounded-full px-3.5 text-[15px] active:brightness-90 ${isRecord ? 'bg-record/12 text-record shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-record)_45%,transparent)]' : 'bg-accent/12 text-accent shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-accent)_40%,transparent)]'}`}
              >
                {typeof row.badge === 'number' ? <CheckIcon size={16} /> : <span className="font-medium">{row.badge}</span>}
                {fmtSetsLine([row.set], kind)}
                {isRecord && (
                  <span data-testid="pr-chip" aria-label="Record">
                    <RecordMedal />
                  </span>
                )}
              </button>
            );
          }
          const n = row.position + 1;
          if (row === live) {
            return (
              <span key="live" aria-hidden="true" className="num inline-flex h-11 w-11 items-center justify-center rounded-full bg-fg text-[15px] font-medium text-bg">
                {n}
              </span>
            );
          }
          return (
            <span key={`later-${row.kind}-${row.position}`} className="num inline-flex h-11 min-w-11 items-center justify-center rounded-full px-3 text-[15px] text-dim shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_10%,transparent)]">
              {n}
              <span className="sr-only"> planned {ghostLabel(kind, row.ghostWeight, row.ghostReps, row.ghostDistanceM, row.ghostSeconds)}</span>
            </span>
          );
        })}
      </div>

      {live && (
        <LiveSet
          row={live}
          kind={kind}
          draft={draft}
          onDraftChange={onDraftChange}
          onLog={onLogLive}
          onCopyPrevious={() => onCopyPrevious(live)}
          busy={busy}
          shake={blockedShake}
          plateLine={plateLine}
          weightStep={weightStep}
        />
      )}
    </div>
  );
}

function LiveSet({
  row,
  kind,
  draft,
  onDraftChange,
  onLog,
  onCopyPrevious,
  busy,
  shake,
  plateLine,
  weightStep,
}: {
  row: PendingRow;
  kind: Exercise['kind'];
  draft: Draft;
  onDraftChange: (patch: Partial<Draft>) => void;
  onLog: () => void;
  onCopyPrevious: () => void;
  busy: boolean;
  shake: number;
  plateLine?: { label: string; onOpen: () => void } | null;
  weightStep: number;
}) {
  const n = row.position + 1;
  // Last time's set, under the last card: a tap copies it into the cards.
  const lastTime = row.previous ? (
    <button type="button" onClick={onCopyPrevious} className="num mx-auto mt-1 block min-h-8 max-w-full break-words px-1 text-xs text-muted active:text-fg">
      Last time {row.previousText}
    </button>
  ) : null;
  const plate = plateLine ? (
    <button type="button" data-testid="plate-line" onClick={plateLine.onOpen} className="num mx-auto mt-1 block min-h-8 max-w-full break-words px-1 text-xs text-muted underline decoration-dotted underline-offset-2">
      {plateLine.label}
    </button>
  ) : null;
  const twoCards = kind !== 'timed';
  return (
    <>
      <div key={shake} className={`grid gap-2.5 ${twoCards ? 'grid-cols-2' : 'grid-cols-1'} ${shake > 0 ? 'row-shake' : ''}`} data-testid={`set-row-${n}`}>
        {kind !== 'timed' && (
          <StepCard label="kg" step={weightStep} value={draft.weight} ghost={row.ghostWeight} onChange={(v) => onDraftChange({ weight: v })} sub={plate}>
            <LiveInput
              value={draft.weight}
              onChange={(v) => onDraftChange({ weight: v })}
              mode="decimal"
              placeholder={row.ghostWeight !== null ? fmtNum(row.ghostWeight) : kind === 'bodyweight_plus' ? '0' : 'kg'}
              testId="weight-input"
              ariaLabel={`Set ${n} weight, kilograms`}
            />
          </StepCard>
        )}
        {(kind === 'reps' || kind === 'bodyweight_plus') && (
          <StepCard label="Reps" step={1} value={draft.reps} ghost={row.ghostReps} onChange={(v) => onDraftChange({ reps: v })} sub={lastTime}>
            <LiveInput
              value={draft.reps}
              onChange={(v) => onDraftChange({ reps: v })}
              mode="numeric"
              placeholder={row.ghostReps !== null ? String(row.ghostReps) : 'reps'}
              testId="reps-input"
              ariaLabel={`Set ${n} reps`}
            />
          </StepCard>
        )}
        {kind === 'carry' && (
          <StepCard label="Metres" step={5} value={draft.distanceM} ghost={row.ghostDistanceM} onChange={(v) => onDraftChange({ distanceM: v })} sub={lastTime}>
            <LiveInput
              value={draft.distanceM}
              onChange={(v) => onDraftChange({ distanceM: v })}
              mode="numeric"
              placeholder={row.ghostDistanceM !== null ? String(row.ghostDistanceM) : 'm'}
              testId="distance-input"
              ariaLabel={`Set ${n} distance, metres`}
            />
          </StepCard>
        )}
        {kind === 'timed' && (
          <StepCard label="Seconds" step={5} value={draft.seconds} ghost={row.ghostSeconds} onChange={(v) => onDraftChange({ seconds: v })} sub={lastTime}>
            <LiveInput
              value={draft.seconds}
              onChange={(v) => onDraftChange({ seconds: v })}
              mode="numeric"
              placeholder={row.ghostSeconds !== null ? String(row.ghostSeconds) : 's'}
              testId="seconds-input"
              ariaLabel={`Set ${n} seconds`}
            />
          </StepCard>
        )}
      </div>
      <Button size="lg" variant="primary" full icon={<TickIcon />} onClick={onLog} disabled={busy} data-testid="set-done" aria-label={`Log set ${n}`}>
        Log set {n}
      </Button>
    </>
  );
}

/** One of the set's figures as a card: its name, the big figure (typed into), − and + under it. */
function StepCard({
  label,
  step,
  value,
  ghost,
  onChange,
  sub,
  children,
}: {
  label: string;
  step: number;
  value: number | null;
  ghost: number | null;
  onChange: (v: number) => void;
  sub: ReactNode;
  children: ReactNode;
}) {
  const bump = (dir: 1 | -1) => onChange(stepValue(value, dir, step, 0, 9999, ghost ?? undefined));
  return (
    <div className="min-w-0 rounded-[1.25rem] bg-surface-2/60 px-2 pb-2 pt-3 text-center shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_9%,transparent)] focus-within:shadow-[inset_0_0_0_1px_var(--c-accent)]">
      <div className="cap !text-muted">{label}</div>
      {children}
      <div className="mt-1.5 flex h-11 items-center justify-between rounded-full shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_16%,transparent)]">
        <button type="button" aria-label={`${label} minus ${fmtNum(step)}`} onClick={() => bump(-1)} className="flex h-11 w-11 items-center justify-center rounded-full text-fg active:bg-surface-2">
          <MinusIcon />
        </button>
        <span aria-hidden="true" className="num text-xs text-muted">
          {fmtNum(step)}
        </span>
        <button type="button" aria-label={`${label} plus ${fmtNum(step)}`} onClick={() => bump(1)} className="flex h-11 w-11 items-center justify-center rounded-full text-fg active:bg-surface-2">
          <PlusIcon />
        </button>
      </div>
      {sub}
    </div>
  );
}

function MinusIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <path d="M5 12h14" />
    </svg>
  );
}

/**
 * The set in play's own weight/reps/distance/seconds field: a bare, big, centred `<input>` in its
 * stepper card, so a figure can be typed as well as stepped; the card shows focus.
 */
function LiveInput({
  value,
  onChange,
  mode,
  placeholder,
  testId,
  ariaLabel,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  mode: 'decimal' | 'numeric';
  placeholder: string;
  testId: string;
  ariaLabel: string;
}) {
  const [text, setText] = useState(value === null ? '' : String(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(value === null ? '' : String(value));
  }, [value]);

  return (
    <input
      data-testid={testId}
      type="text"
      inputMode={mode}
      pattern={mode === 'numeric' ? '[0-9]*' : '[0-9]*[.,]?[0-9]*'}
      enterKeyHint="done"
      aria-label={ariaLabel}
      value={text}
      placeholder={placeholder}
      onFocus={(e) => {
        focused.current = true;
        e.currentTarget.select();
      }}
      onBlur={() => {
        focused.current = false;
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const t = raw.replace(',', '.').trim();
        if (t === '') {
          onChange(null);
          return;
        }
        const n = Number(t);
        if (!Number.isFinite(n)) return;
        onChange(mode === 'numeric' ? Math.round(n) : Math.round(n * 100) / 100);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
      className="fig mt-1 h-12 w-full min-w-0 rounded-none border-0 bg-transparent px-1 text-center text-[2.5rem] text-fg outline-none placeholder:text-dim"
    />
  );
}

function RecordMedal() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="14.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M8.6 9.6 6 3.5h4l2 4 2-4h4l-2.6 6.1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}
