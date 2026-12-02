import { fmtNum } from '@/domain/format';
import type { Balance } from '@/domain/energy';

/**
 * Eaten against maintenance on a straight scale, in the silver studio (Progress, December 2026):
 * the brass mark is maintenance, the dark marker what was eaten, the stretch between them tinted.
 * The words under it say the gap; this draws it.
 */
export function BalanceGauge({ b }: { b: Balance }) {
  const [w, l, r] = [320, 16, 16];
  const x = (v: number) => l + ((w - l - r) * (v - b.lo)) / (b.hi - b.lo);
  const ticks = [];
  for (let v = b.lo; v <= b.hi; v += 100) {
    const major = v % 500 === 0;
    ticks.push(<line key={v} x1={x(v)} x2={x(v)} y1={64} y2={major ? 76 : 70} stroke="#2a2620" strokeWidth={major ? 1.6 : 1} />);
    if (major) ticks.push(<text key={`t${v}`} x={x(v)} y={94} textAnchor="middle" fontSize="11" fill="#5c564b">{fmtNum(v)}</text>);
  }
  // The two names lean away from each other, so a small gap never lays one over the other.
  const under = b.eaten <= b.maintenance;
  return (
    <svg viewBox={`0 0 ${w} 100`} className="w-full max-w-[20rem]" role="img" aria-label={`${fmtNum(b.eaten)} eaten, maintenance ${fmtNum(b.maintenance)}`} data-testid="balance-gauge" style={{ fontFamily: 'var(--font-sans)' }}>
      <line x1={l} x2={w - r} y1={54} y2={54} stroke="rgba(42,38,32,.18)" strokeWidth="6" strokeLinecap="round" />
      <line x1={x(Math.min(b.eaten, b.maintenance))} x2={x(Math.max(b.eaten, b.maintenance))} y1={54} y2={54} style={{ stroke: 'color-mix(in srgb, var(--c-accent) 50%, transparent)' }} strokeWidth="6" />
      {ticks}
      <line x1={x(b.maintenance)} x2={x(b.maintenance)} y1={28} y2={62} style={{ stroke: 'var(--c-accent)' }} strokeWidth="3" strokeLinecap="round" />
      <text x={x(b.maintenance)} y={20} textAnchor={under ? 'start' : 'end'} fontSize="11.5" fill="#6b5326">maintenance</text>
      <path d={`M${x(b.eaten) - 8},34 L${x(b.eaten) + 8},34 L${x(b.eaten)},48 z`} fill="#1c1914" />
      <text x={x(b.eaten)} y={24} textAnchor={under ? 'end' : 'start'} fontSize="11.5" fill="#3a352c">eaten</text>
    </svg>
  );
}
