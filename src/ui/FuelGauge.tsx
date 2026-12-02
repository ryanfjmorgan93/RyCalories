import { useEffect, useId, useState } from 'react';
import { fmtKcal } from '@/domain/format';
import { fuelGauge } from '@/domain/fuelGauge';

/**
 * The day's calories as a watch's subdial (Food, the owner's pick of December 2026: the lit dial,
 * made small and drawn fine): a black face in a hairline chrome rim, fine ticks, E to F with the
 * target as F, the stretch past it hatched as over, the eaten arc lit thin in the accent and a slender
 * cream needle at what was eaten (domain/fuelGauge.ts). The figures are a quiet line under it. The
 * needle and the arc glide to a new reading, and sweep up from empty when the dial first shows.
 */
const GLIDE = '900ms cubic-bezier(0.22, 1, 0.36, 1)';
const [W, H, CX, CY, R] = [230, 132, 115, 118, 104];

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
    const big = i % 8 === 0;
    const [x1, y1] = pt(i / 40, R - 3);
    const [x2, y2] = pt(i / 40, R - (big ? 12 : 7));
    return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#e9dfc8" strokeOpacity={big ? 0.9 : 0.45} strokeWidth={big ? 1.4 : 0.8} />;
  });
  const letter = (f: number, text: string) => {
    const [x, y] = pt(f, R - 32);
    return (
      <text x={x} y={y + 4} textAnchor="middle" fontSize="11" letterSpacing="1.5" fill="#bdb4a2">
        {text}
      </text>
    );
  };
  const [mx1, my1] = pt(g.mark, R + 4);
  const [mx2, my2] = pt(g.mark, R - 14);
  const u = (name: string) => `url(#${id}${name})`;

  return (
    <div className="flex flex-col items-center">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-[14.5rem] max-w-full" role="img" aria-label={`${fmtKcal(eaten)} of ${fmtKcal(target)}`} data-testid="fuel-gauge" data-needle={g.needle.toFixed(3)} style={{ fontFamily: 'var(--font-sans)' }}>
        <defs>
          <radialGradient id={`${id}face`} cx=".5" cy=".85" r=".9">
            <stop offset="0" stopColor="#1d1912" />
            <stop offset="1" stopColor="#0b0a08" />
          </radialGradient>
          <linearGradient id={`${id}rim`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#f4f2ee" />
            <stop offset=".5" stopColor="#8f8b84" />
            <stop offset="1" stopColor="#d9d6d0" />
          </linearGradient>
          <radialGradient id={`${id}hub`} cx=".35" cy=".3" r=".8">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset=".55" stopColor="#b9b4ab" />
            <stop offset="1" stopColor="#5e5a53" />
          </radialGradient>
        </defs>
        <path d={arc(0, 1, R + 4)} fill="none" stroke={u('rim')} strokeWidth="1.5" />
        <path d={`${arc(0, 1, R)} L${CX + R},${CY} z`} fill={u('face')} />
        <path d={arc(0, 1, R - 16)} fill="none" stroke="rgba(243,239,230,.08)" strokeWidth="2.5" />
        {g.needle > 0 && (
          <path
            d={arc(0, 1, R - 16)}
            pathLength={1}
            strokeDasharray={`${shown} 1`}
            fill="none"
            strokeWidth="2.5"
            strokeLinecap="round"
            className="motion-reduce:!transition-none"
            style={{ stroke: g.over ? 'var(--c-warn)' : 'var(--c-accent)', filter: 'drop-shadow(0 0 4px color-mix(in srgb, var(--c-accent) 60%, transparent))', transition: `stroke-dasharray ${GLIDE}, stroke ${GLIDE}` }}
          />
        )}
        {/* Past the target, hatched: the needle can go there, and the dial says what it means. */}
        <path d={arc(g.mark, 1, R - 7)} fill="none" style={{ stroke: 'color-mix(in srgb, var(--c-warn) 45%, transparent)' }} strokeWidth="5" strokeDasharray="1.2 2.2" />
        {ticks}
        <line x1={mx1} y1={my1} x2={mx2} y2={my2} style={{ stroke: 'var(--c-accent)' }} strokeWidth="2" />
        {letter(0.06, 'E')}
        {letter(g.mark - 0.05, 'F')}
        {/* Drawn pointing at empty and turned about the hub, so a new reading is a sweep, not a jump. */}
        <line
          x1={CX + 8}
          y1={CY}
          x2={CX - (R - 10)}
          y2={CY}
          stroke="#f3efe6"
          strokeWidth="1.8"
          strokeLinecap="round"
          className="motion-reduce:!transition-none"
          style={{ transform: `rotate(${180 * shown}deg)`, transformOrigin: `${CX}px ${CY}px`, transition: `transform ${GLIDE}` }}
          data-testid="fuel-needle"
        />
        <circle cx={CX} cy={CY} r="6" fill={u('hub')} />
        <circle cx={CX} cy={CY} r="1.8" fill="#1c1914" />
      </svg>
      <div className="label num mt-2 text-center" data-testid="calories-bar">
        <span className="sr-only">Calories </span>
        {fmtKcal(eaten)} eaten · target {fmtKcal(target)}
      </div>
    </div>
  );
}
