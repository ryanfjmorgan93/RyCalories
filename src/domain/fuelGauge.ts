/**
 * The day's calories as a fuel gauge (Food, the hybrid of December 2026): a half dial from 0 past
 * the target, so a day over its target reads as over, the needle beyond the target's mark, and
 * never as a full tank. Pure: the figures come in, where things sit on the dial goes out.
 */

/** The dial runs to this much of the target; the target's mark sits at 1 / RUN_TO of the sweep. */
export const RUN_TO = 1.25;

export interface Gauge {
  /** Where the needle points, 0 (empty) to 1 (the end of the dial). */
  needle: number;
  /** Where the target's mark sits on the same scale. */
  mark: number;
  /** Eaten past the target; past the end of the dial the needle rests on the stop. */
  over: boolean;
}

export function fuelGauge(eaten: number, target: number): Gauge {
  const needle = target > 0 ? Math.min(1, Math.max(0, eaten) / (target * RUN_TO)) : 0;
  return { needle, mark: 1 / RUN_TO, over: target > 0 && eaten > target };
}
