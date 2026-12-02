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
 * A macro in grams against its target as a ring (Food, the hybrid): the ring filled to the share eaten, in
 * the accent, or in the warning colour once over; the figure, its target and its name inside. With
 * no target the ring stays empty and the figure stands alone.
 */
export function TargetRing({ label, value, target, testId }: { label: string; value: number; target: number | null; testId: string }) {
  const over = target !== null && value > target;
  return (
    <div data-testid={testId} className="relative grid h-[6.5rem] w-[6.5rem] shrink-0 place-items-center text-center">
      <RingArc share={target && target > 0 ? value / target : 0} over={over} />
      <span className="relative">
        <span className={`num block text-[1.25rem] font-light leading-none ${over ? 'text-warn' : ''}`}>{fmtGrams(value)}</span>
        {target !== null && <span className="num mt-1 block text-[11px] text-muted"> / {fmtGrams(target)}</span>}
        <span className="mt-1 block text-[11px] font-medium uppercase tracking-[0.14em] text-fg/85">{label}</span>
      </span>
    </div>
  );
}

/** A ring filled to `share` (0 to 1, more is a full ring), in the accent, or the warning colour when `over`. */
export function RingArc({ share, over = false }: { share: number; over?: boolean }) {
  const c = 2 * Math.PI * 46;
  return (
    <svg aria-hidden="true" viewBox="0 0 104 104" className="absolute inset-0 -rotate-90">
      <circle cx="52" cy="52" r="46" fill="none" strokeWidth="4" className="stroke-fg/10" />
      {share > 0 && <circle cx="52" cy="52" r="46" fill="none" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${c * Math.min(1, share)} ${c}`} className={over ? 'stroke-warn' : 'stroke-accent'} />}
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
