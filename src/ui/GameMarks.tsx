import { useId, type ReactNode } from 'react';

/**
 * The marks the game is drawn with (docs/DESIGN.md §6): a hexagon for a level, a row of blocks for
 * the way to the next one, a medallion for a badge or a lift's level. All take the accent, so they
 * follow the colour wheel.
 */

/** A level in its hexagon: an accent rim round the stage colour, or solid accent for a level-up. */
export function Hex({ size, solid, children, className = '' }: { size: 'lg' | 'md' | 'sm'; solid?: boolean; children: ReactNode; className?: string }) {
  const box = size === 'lg' ? 'h-[116px] w-[104px]' : size === 'md' ? 'h-[60px] w-[54px]' : 'h-12 w-11';
  return (
    <div className={`hex flex shrink-0 items-center justify-center bg-accent ${box} ${className}`}>
      <div className={`hex flex flex-col items-center justify-center ${solid ? 'h-full w-full text-accent-fg' : 'h-[calc(100%-5px)] w-[calc(100%-5px)] bg-bg text-fg'}`}>{children}</div>
    </div>
  );
}

/**
 * Ten blocks, some lit: how far from one mark to the next. `percent` is what a screen reader hears.
 * `up` lights a block for any part of ten (a boss's health: never shown empty until it is 0).
 */
export function Segments({ percent, label, className = '', testId, up, fill = 'bg-accent' }: { percent: number; label: string; className?: string; testId?: string; up?: boolean; fill?: string }) {
  const lit = (up ? Math.ceil : Math.floor)(percent / 10);
  return (
    <div className={`flex gap-[3px] ${className}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} data-testid={testId}>
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className={`h-full flex-1 ${i < lit ? fill : 'bg-line'}`} />
      ))}
    </div>
  );
}

/** A badge's mark or a lift's level in a ringed disc; `next` is one not yet held. */
export function Medallion({ children, next, className = '' }: { children: ReactNode; next?: boolean; className?: string }) {
  return (
    <span className={`num flex shrink-0 items-center justify-center rounded-full font-medium ${next ? 'border-[1.5px] border-dashed border-dim text-muted' : 'medallion'} ${className}`}>{children}</span>
  );
}

/** A moment the game marks (a level gained, a target hit): a solid hexagon, what happened, and what did it. */
export function HexPanel({ mark, title, detail, children, className = '', testId }: { mark: ReactNode; title: string; detail: string; children?: ReactNode; className?: string; testId?: string }) {
  return (
    <div className={`level-up border border-accent px-3.5 py-3 ${className}`} data-testid={testId}>
      <div className="flex items-center gap-3.5">
        <Hex size="md" solid>
          {mark}
        </Hex>
        <div className="min-w-0">
          <div className="text-2xl font-light leading-tight text-accent">{title}</div>
          <div className="num mt-0.5 break-words text-sm text-fg/85">{detail}</div>
        </div>
      </div>
      {children}
    </div>
  );
}

/**
 * A badge as an object (the hybrid, December 2026): a chrome hexagon with the mark raised on its
 * enamel, the enamel mixed from the accent so it follows the colour wheel. Decorative: the badge's
 * name is always written beside it.
 */
export function ChromeBadge({ mark, className = '' }: { mark: string; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  // "100 kg" is the number with its unit under it; a count stands alone.
  const [, num = mark, unit] = /^(.*?)(?: (kg|t))?$/.exec(mark) ?? [];
  const size = num.length <= 2 ? 112 : num.length === 3 ? 92 : 70;
  const hex = '130,8 242,72 242,208 130,272 18,208 18,72';
  const inset = (s: number) => `translate(130 140) scale(${s}) translate(-130 -140)`;
  const text = { fontFamily: 'var(--font-sans)', fill: `url(#${id}c)`, stroke: '#4d4636', filter: `url(#${id}e)` };
  return (
    <svg viewBox="0 0 260 300" aria-hidden="true" className={className} data-testid="chrome-badge" data-mark={mark}>
      <defs>
        <linearGradient id={`${id}c`} x1="0" y1="0" x2="1" y2="1">
          {[['0', '#ffffff'], ['.18', '#d9d7d2'], ['.38', '#8a8781'], ['.55', '#f5f3ef'], ['.72', '#a09c95'], ['.88', '#e8e6e1'], ['1', '#76736d']].map(([o, c]) => (
            <stop key={o} offset={o} stopColor={c} />
          ))}
        </linearGradient>
        <linearGradient id={`${id}d`} x1="1" y1="0" x2="0" y2="1">
          {[['0', '#5f5b54'], ['.35', '#d0ccc4'], ['.6', '#57534c'], ['1', '#bdb8ae']].map(([o, c]) => (
            <stop key={o} offset={o} stopColor={c} />
          ))}
        </linearGradient>
        <radialGradient id={`${id}n`} cx=".38" cy=".28" r=".85">
          <stop offset="0" style={{ stopColor: 'color-mix(in srgb, var(--c-accent) 40%, #fff)' }} />
          <stop offset=".42" style={{ stopColor: 'var(--c-accent)' }} />
          <stop offset="1" style={{ stopColor: 'color-mix(in srgb, var(--c-accent) 55%, #000)' }} />
        </radialGradient>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset=".25" stopColor="#fff" stopOpacity="0" />
          <stop offset=".42" stopColor="#fff" stopOpacity=".35" />
          <stop offset=".5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <filter id={`${id}e`} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="4" stdDeviation="3" floodColor="#2a1d06" floodOpacity=".75" />
        </filter>
        <clipPath id={`${id}k`}>
          <polygon points={hex} />
        </clipPath>
      </defs>
      <ellipse cx="130" cy="288" rx="92" ry="9" fill="#000" opacity=".5" />
      <polygon points={hex} fill={`url(#${id}c)`} stroke={`url(#${id}c)`} strokeWidth="16" strokeLinejoin="round" />
      <polygon points={hex} fill={`url(#${id}d)`} transform={inset(0.86)} />
      <polygon points={hex} fill={`url(#${id}n)`} stroke="#4a3410" strokeOpacity=".6" strokeWidth="3" transform={inset(0.77)} />
      <rect width="260" height="300" fill={`url(#${id}g)`} clipPath={`url(#${id}k)`} />
      <text x="130" y={unit ? 168 : 178} textAnchor="middle" fontWeight="700" fontSize={size} letterSpacing="-1" strokeWidth="1.5" style={text}>
        {num}
      </text>
      {unit && (
        <text x="130" y="214" textAnchor="middle" fontWeight="600" fontSize="30" strokeWidth=".8" style={text}>
          {unit}
        </text>
      )}
    </svg>
  );
}
