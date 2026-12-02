import { fmtGrams, fmtKcal, fmtNum } from '@/domain/format';
import type { Macros } from '@/domain/food';

/**
 * Progress against a target. Over the target is shown, not hidden — the bar caps at full
 * width and the number keeps counting, because a wrong number that looks tidy is worse than
 * a right one that looks bad.
 */
export function TargetBar({
  label,
  value,
  target,
  unit,
  tone = 'accent',
  testId,
}: {
  label: string;
  value: number;
  target: number | null;
  unit: 'kcal' | 'g';
  tone?: 'accent' | 'ok';
  testId?: string;
}) {
  const pct = target && target > 0 ? Math.min(100, (value / target) * 100) : 0;
  const over = target !== null && value > target;
  const fmt = unit === 'kcal' ? fmtKcal : fmtGrams;
  const bar = tone === 'ok' ? 'bg-ok' : 'bg-accent';
  return (
    <div data-testid={testId}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] text-muted">{label}</span>
        <span className="num text-[13px]">
          {fmt(value)}
          {target !== null && <span className="text-muted"> / {fmt(target)}</span>}
        </span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-fg/[0.07]">
        <div className={`h-full rounded-full ${over ? 'bg-warn' : bar}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/**
 * A macro in grams as a ring (Food): what is left of its target, big, inside the ring; what was
 * eaten of the target under it, then its name; the ring filled to the share eaten. Past the target it says how far over in the warning colour,
 * with an inner arc for the overage; protein reaching its target says "hit" instead. With no target
 * it says what was eaten and that there is none. Left is the two figures shown subtracted, so the
 * three always add up.
 */
export function MacroRing({ label, eaten, target, testId, hitIsGood = false }: { label: string; eaten: number; target: number | null; testId: string; hitIsGood?: boolean }) {
  const tenth = (n: number) => Math.round(n * 10) / 10;
  const e = tenth(eaten);
  const t = target !== null && target > 0 ? tenth(target) : null;
  const state = t === null ? 'none' : e >= t && hitIsGood ? 'hit' : e > t ? 'over' : 'left';
  const big = state === 'none' || state === 'hit' ? fmtGrams(e) : fmtGrams(Math.abs(tenth(t! - e)));
  const word = state === 'none' ? 'eaten' : state;
  const small = t === null ? 'no target' : state === 'hit' ? `of ${fmtNum(t)} g` : `${fmtNum(e)} of ${fmtNum(t)} g`;
  return (
    <div className="flex flex-col items-center gap-1" data-testid={testId} data-state={state}>
      {/* data-text-ring: the share of the half-width inside the stroke, which the e2e text check holds the text to. */}
      <div data-text-ring={RING_FREE} className={`relative grid h-[6.25rem] w-[6.25rem] place-items-center text-center ${state === 'hit' ? 'drop-shadow-[0_0_6px_color-mix(in_srgb,var(--c-accent)_70%,transparent)]' : ''}`}>
        <RingArc share={t === null ? 0 : e / t} dashed={t === null} extra={state === 'over' ? (e - t!) / t! : 0} />
        <span className="relative">
          <span className={`num block text-[1.25rem] font-light leading-none ${state === 'over' ? 'text-warn' : ''}`}>{big}</span>
          <span className={`mt-1 flex items-center justify-center gap-1 text-[11px] ${state === 'over' ? 'text-warn' : 'text-muted'}`}>
            {state === 'hit' && <HexMark />}
            {word}
          </span>
        </span>
      </div>
      {/* Under the ring, not in it: "149 of 175 g" does not fit inside the stroke. */}
      <span className="num text-[11px] text-muted">{small}</span>
      <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-fg/85">{label}</span>
    </div>
  );
}

function HexMark() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.5l8 4.6v9.8l-8 4.6-8-4.6V7.1z" className="fill-accent" />
    </svg>
  );
}

/**
 * A ring filled to `share` (0 to 1, more is a full ring), in the accent, or the warning colour when
 * `over`; `extra` draws an inner arc in the warning colour for how far past full; `dashed` is an
 * unset ring.
 */
/** Inside the stroke: radius 46 less half its 4 width, of the 52 half-width. */
export const RING_FREE = 44 / 52;

export function RingArc({ share, over = false, extra = 0, dashed = false }: { share: number; over?: boolean; extra?: number; dashed?: boolean }) {
  const c = 2 * Math.PI * 46;
  const ci = 2 * Math.PI * 39;
  return (
    <svg aria-hidden="true" viewBox="0 0 104 104" className="absolute inset-0 -rotate-90">
      <circle cx="52" cy="52" r="46" fill="none" strokeWidth="4" strokeDasharray={dashed ? '2 5' : undefined} className="stroke-fg/10" />
      {share > 0 && <circle cx="52" cy="52" r="46" fill="none" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${c * Math.min(1, share)} ${c}`} className={over ? 'stroke-warn' : 'stroke-accent'} />}
      {extra > 0 && <circle cx="52" cy="52" r="39" fill="none" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${ci * Math.min(1, extra)} ${ci}`} className="stroke-warn" />}
    </svg>
  );
}

/** The three macros as a single compact line: "P 128 · C 210 · F 62". */
export function MacroLine({ m, className = '' }: { m: Macros; className?: string }) {
  return (
    <span className={`num tabular-nums ${className}`}>
      P {fmtNum(Math.round(m.protein))} · C {fmtNum(Math.round(m.carbs))} · F {fmtNum(Math.round(m.fat))}
    </span>
  );
}
