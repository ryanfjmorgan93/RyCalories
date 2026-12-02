import { useEffect, useId, useState } from 'react';
import { fmtKcal } from '@/domain/format';
import { fuelGauge } from '@/domain/fuelGauge';

/**
 * The day's calories as a lit tachometer (Food, the owner's pick of December 2026, after Arcone's
 * fuel gauge): a black face in a chrome bezel, E to F with the target as F, the stretch past it
 * hatched as over, the eaten arc lit in the accent and a cream needle at what was eaten
 * (domain/fuelGauge.ts). Two pods on the base say the figures. The needle and the arc glide to a new
 * reading, and sweep up from empty when the dial first shows.
 */
const GLIDE = '900ms cubic-bezier(0.22, 1, 0.36, 1)';
const [W, H, CX, CY, R] = [392, 236, 196, 206, 186];

const pt = (f: number, r: number) => [CX + r * Math.cos(Math.PI * (1 - f)), CY - r * Math.sin(Math.PI * (1 - f))] as const;
const arc = (f0: number, f1: number, r: number) => {
  const [x0, y0] = pt(f0, r);
  const [x1, y1] = pt(f1, r);
  return `M${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 0 1 ${x1.toFixed(1)},${y1.toFixed(1)}`;
};

export function FuelGauge({ eaten, target }: { eaten: number; target: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const g = fuelGauge(eaten, target);
  // Drawn at 0 first, then at the reading on the next frame, so the transition has somewhere to come from.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(g.needle));
    return () => cancelAnimationFrame(raf);
  }, [g.needle]);

  const ticks = Array.from({ length: 41 }, (_, i) => {
    const size = i % 8 === 0 ? 3 : i % 4 === 0 ? 2 : 1;
    const [x1, y1] = pt(i / 40, R - 12);
    const [x2, y2] = pt(i / 40, R - 12 - [10, 18, 30][size - 1]);
    return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#e9dfc8" strokeWidth={[1.6, 3, 5.5][size - 1]} />;
  });
  const letter = (f: number, text: string, size: number) => {
    const [x, y] = pt(f, R - 74);
    return (
      <text x={x} y={y + 11} textAnchor="middle" fontSize={size} fontWeight="700" fill="#e9dfc8">
        {text}
      </text>
    );
  };
  const [mx1, my1] = pt(g.mark, R - 6);
  const [mx2, my2] = pt(g.mark, R - 52);
  const [ox, oy] = pt((g.mark + 1) / 2 + 0.02, R - 50);
  const u = (name: string) => `url(#${id}${name})`;

  return (
    <div className="relative -mx-4 sm:mx-auto sm:max-w-[28rem]">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={`${fmtKcal(eaten)} of ${fmtKcal(target)}`} data-testid="fuel-gauge" data-needle={g.needle.toFixed(3)} style={{ fontFamily: 'var(--font-sans)' }}>
        <defs>
          <radialGradient id={`${id}face`} cx=".5" cy="1" r="1">
            <stop offset="0" stopColor="#2a241a" />
            <stop offset=".55" stopColor="#14110c" />
            <stop offset="1" stopColor="#050403" />
          </radialGradient>
          <linearGradient id={`${id}bez`} x1="0" y1="0" x2="0" y2="1">
            {[['0', '#fdfdfc'], ['.25', '#b9b6b0'], ['.5', '#5e5b55'], ['.72', '#d8d5cf'], ['1', '#6d6a64']].map(([o, c]) => (
              <stop key={o} offset={o} stopColor={c} />
            ))}
          </linearGradient>
          <linearGradient id={`${id}base`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#e9e7e2" />
            <stop offset=".45" stopColor="#8d8a84" />
            <stop offset="1" stopColor="#3b3935" />
          </linearGradient>
          <radialGradient id={`${id}hub`} cx=".35" cy=".3" r=".8">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset=".5" stopColor="#b9b4ab" />
            <stop offset="1" stopColor="#5e5a53" />
          </radialGradient>
        </defs>
        <path d={`${arc(0, 1, R + 10)} L${CX + R + 10},${CY + 30} L${CX - R - 10},${CY + 30} z`} fill={u('bez')} />
        <path d={`${arc(0, 1, R - 6)} L${CX + R - 6},${CY} z`} fill={u('face')} />
        <path d={arc(0, 1, R - 6)} fill="none" stroke="rgba(0,0,0,.35)" strokeWidth="6" />
        <path d={arc(0, 1, R - 30)} fill="none" stroke="rgba(243,239,230,.08)" strokeWidth="10" strokeLinecap="round" />
        {g.needle > 0 && (
          <path
            d={arc(0, 1, R - 30)}
            pathLength={1}
            strokeDasharray={`${shown} 1`}
            fill="none"
            strokeWidth="10"
            strokeLinecap="round"
            className="motion-reduce:!transition-none"
            style={{ stroke: g.over ? 'var(--c-warn)' : 'var(--c-accent)', filter: 'drop-shadow(0 0 8px color-mix(in srgb, var(--c-accent) 80%, transparent))', transition: `stroke-dasharray ${GLIDE}, stroke ${GLIDE}` }}
          />
        )}
        {/* Past the target, hatched: the needle can go there, and the dial says what it means. */}
        <path d={arc(g.mark, 1, R - 18)} fill="none" style={{ stroke: 'color-mix(in srgb, var(--c-warn) 55%, transparent)' }} strokeWidth="12" strokeDasharray="3 3" />
        {ticks}
        <line x1={mx1} y1={my1} x2={mx2} y2={my2} style={{ stroke: 'var(--c-accent)' }} strokeWidth="6" strokeLinecap="round" />
        {/* Up off the base, clear of the Eaten pod. */}
        {letter(0.13, 'E', 30)}
        {letter(g.mark / 2, '½', 34)}
        {letter(g.mark, 'F', 30)}
        <text x={ox} y={oy + 4} textAnchor="middle" fontSize="11" letterSpacing="1.5" fill="#8a8172">
          OVER
        </text>
        {/* Drawn pointing at empty and turned about the hub, so a new reading is a sweep, not a jump. */}
        <line
          x1={CX + 26}
          y1={CY}
          x2={CX - (R - 20)}
          y2={CY}
          stroke="#f3efe6"
          strokeWidth="5"
          strokeLinecap="round"
          className="motion-reduce:!transition-none"
          style={{ transform: `rotate(${180 * shown}deg)`, transformOrigin: `${CX}px ${CY}px`, transition: `transform ${GLIDE}`, filter: 'drop-shadow(0 2px 2px rgba(0,0,0,.45))' }}
          data-testid="fuel-needle"
        />
        <rect x={CX - R - 10} y={CY - 4} width={2 * R + 20} height="34" fill={u('base')} />
        <circle cx={CX} cy={CY} r="24" fill={u('hub')} stroke="#4a4640" strokeWidth="1.5" />
        <circle cx={CX} cy={CY} r="6" fill="#26221c" />
      </svg>
      {/* The figures, on two pods either side of the hub. */}
      <div className="absolute inset-x-0 bottom-[2%] flex justify-center gap-20" data-testid="calories-bar">
        <span className="sr-only">Calories </span>
        <Pod label="Eaten" value={fmtKcal(eaten)} />
        <span className="sr-only"> / </span>
        <Pod label="Target" value={fmtKcal(target)} />
      </div>
    </div>
  );
}

function Pod({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex h-11 min-w-[5.5rem] flex-col items-center justify-center rounded-full bg-[linear-gradient(180deg,#2b2823,#12100c)] px-3 leading-tight shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_2px_4px_rgba(0,0,0,0.6)]">
      <span className="text-[11px] text-muted">{label}</span>
      <span className="num text-sm font-medium">{value}</span>
    </span>
  );
}
