import { useId } from 'react';
import { fmtKcal, fmtNum } from '@/domain/format';
import { fuelGauge } from '@/domain/fuelGauge';

/**
 * The day's calories as a fuel gauge on the silver studio (Food, the hybrid of December 2026): a
 * half dial from 0, the target marked in the accent, the stretch past it tinted as over, and a dark
 * needle at what was eaten (domain/fuelGauge.ts). The words beside it say the figures; this draws them.
 */
export function FuelGauge({ eaten, target }: { eaten: number; target: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const g = fuelGauge(eaten, target);
  const [cx, cy, r] = [160, 150, 118];
  const pt = (f: number, rr: number) => [cx + rr * Math.cos(Math.PI * (1 - f)), cy - rr * Math.sin(Math.PI * (1 - f))] as const;
  const arc = (f0: number, f1: number, rr: number) => {
    const [x0, y0] = pt(f0, rr);
    const [x1, y1] = pt(f1, rr);
    return `M${x0.toFixed(1)},${y0.toFixed(1)} A${rr},${rr} 0 0 1 ${x1.toFixed(1)},${y1.toFixed(1)}`;
  };
  const ticks = Array.from({ length: 41 }, (_, i) => {
    const f = i / 40;
    const len = i % 10 === 0 ? 18 : i % 5 === 0 ? 12 : 7;
    const [x1, y1] = pt(f, r);
    const [x2, y2] = pt(f, r - len);
    return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#2a2620" strokeWidth={i % 10 === 0 ? 2.6 : i % 5 === 0 ? 1.6 : 1} strokeLinecap="round" />;
  });
  const label = (f: number, text: string) => {
    const [x, y] = pt(f, r - 36);
    return (
      <text x={x} y={y + 5} textAnchor="middle" fontSize="14" fill="#3a352c" style={{ fontFamily: 'var(--font-sans)' }}>
        {text}
      </text>
    );
  };
  const [nx, ny] = pt(g.needle, r - 22);
  const [bx, by] = pt(g.needle, -16);
  const [mx1, my1] = pt(g.mark, r + 16);
  const [mx2, my2] = pt(g.mark, r - 20);
  return (
    <svg viewBox="0 0 320 172" className="w-full max-w-[20rem]" role="img" aria-label={`${fmtKcal(eaten)} of ${fmtKcal(target)}`} data-testid="fuel-gauge" data-needle={g.needle.toFixed(3)}>
      <defs>
        <radialGradient id={`${id}h`} cx=".35" cy=".3" r=".8">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset=".5" stopColor="#b9b4ab" />
          <stop offset="1" stopColor="#6e6a62" />
        </radialGradient>
      </defs>
      <path d={arc(0, 1, r + 10)} stroke="rgba(42,38,32,.14)" strokeWidth="5" fill="none" strokeLinecap="round" />
      <path d={arc(g.mark, 1, r + 10)} style={{ stroke: 'color-mix(in srgb, var(--c-warn) 45%, transparent)' }} strokeWidth="5" fill="none" />
      {g.needle > 0 && <path d={arc(0, g.needle, r + 10)} style={{ stroke: g.over ? 'var(--c-warn)' : 'var(--c-accent)' }} strokeWidth="5" fill="none" strokeLinecap="round" />}
      {ticks}
      <line x1={mx1} y1={my1} x2={mx2} y2={my2} style={{ stroke: 'var(--c-accent)' }} strokeWidth="3" strokeLinecap="round" />
      {label(0, '0')}
      {label(g.mark / 2, fmtNum(Math.round(target / 2)))}
      {label(g.mark, fmtNum(Math.round(target)))}
      <line x1={bx} y1={by} x2={nx} y2={ny} stroke="#1c1914" strokeWidth="3.4" strokeLinecap="round" />
      <circle cx={cx} cy={cy} r="14" fill={`url(#${id}h)`} stroke="#5f5b54" strokeWidth="1" />
      <circle cx={cx} cy={cy} r="4" fill="#2a2620" />
    </svg>
  );
}
