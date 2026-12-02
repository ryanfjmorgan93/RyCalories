import { describe, expect, it } from 'vitest';
import { fuelGauge, RUN_TO } from './fuelGauge';

describe('the fuel gauge', () => {
  it('puts the target at four fifths of the sweep, so there is room to show over', () => {
    expect(fuelGauge(0, 2200).mark).toBeCloseTo(0.8);
    expect(RUN_TO).toBe(1.25);
  });

  it('points at what was eaten against the dial, not against the target', () => {
    expect(fuelGauge(0, 2200)).toEqual({ needle: 0, mark: 0.8, over: false });
    expect(fuelGauge(1100, 2200).needle).toBeCloseTo(0.4);
    expect(fuelGauge(2200, 2200)).toMatchObject({ needle: 0.8, over: false });
  });

  it('reads a day over its target as over, past the mark', () => {
    const g = fuelGauge(2500, 2200);
    expect(g.over).toBe(true);
    expect(g.needle).toBeGreaterThan(g.mark);
    expect(g.needle).toBeLessThan(1);
  });

  it('rests on the stop past the end of the dial', () => {
    expect(fuelGauge(4000, 2200)).toMatchObject({ needle: 1, over: true });
  });

  it('shows nothing eaten with no target, and never points below empty', () => {
    expect(fuelGauge(500, 0)).toMatchObject({ needle: 0, over: false });
    expect(fuelGauge(-50, 2200).needle).toBe(0);
  });
});
