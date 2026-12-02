/**
 * The words for a maintenance estimate. Pure: a `Maintenance` in, plain strings out.
 *
 * Each line states a fact and stops. A figure always comes with the days and weigh-ins it stands
 * on; a gated estimate says which input fell short and by how much, and nothing about what to do.
 */

import { fmtDateKey } from './dates';
import { MIN_SPAN_DAYS, loggedDaysNeeded, type Balance, type Maintenance } from './energy';
import { fmtNum, fmtSignedKg } from './format';

/** "≈ 2,600 kcal a day". Null when the estimate is gated. */
export function maintenanceFigureText(m: Maintenance): string | null {
  return m.maintenanceKcal === null ? null : `≈ ${fmtNum(m.maintenanceKcal)} kcal a day`;
}

/** "1–5 Sep", "28 Aug–3 Sep" or "5 Sep": the days a group of weigh-ins fell on. */
export function dateRangeText(from: string, to: string): string {
  if (from === to) return fmtDateKey(from);
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8, 10))}–${fmtDateKey(to)}`;
  return `${fmtDateKey(from)}–${fmtDateKey(to)}`;
}

/** "22 of 28 days logged · weigh-ins 1–7 Sep (3) and 19–25 Sep (2)". Null when gated. */
export function maintenanceBasisText(m: Maintenance): string | null {
  if (m.basis !== 'ok' || !m.startRange || !m.endRange) return null;
  const start = `${dateRangeText(m.startRange.from, m.startRange.to)} (${m.weighInsStart})`;
  const end = `${dateRangeText(m.endRange.from, m.endRange.to)} (${m.weighInsEnd})`;
  return `${m.loggedDays} of ${m.totalDays} days logged · weigh-ins ${start} and ${end}`;
}

/** "At your logged 2,400 a day, about −0.2 kg a week". Null when gated. */
export function maintenanceRateText(m: Maintenance): string | null {
  if (m.rateAtIntakeKgPerWeek === null || m.intakeAvg === null) return null;
  const rate = Math.round(m.rateAtIntakeKgPerWeek * 10) / 10;
  // fmtSignedKg would say "no change" here, which reads as nonsense after "about".
  const kg = rate === 0 ? '0 kg' : fmtSignedKg(rate);
  return `At your logged ${fmtNum(Math.round(m.intakeAvg))} a day, about ${kg} a week`;
}

/** The one fact that stands in for the figure when there is none. Null when there is a figure. */
export function maintenanceGateText(m: Maintenance): string | null {
  switch (m.basis) {
    case 'ok':
      return null;
    case 'window_too_short':
      return 'Needs the 4 or 8 week window';
    case 'too_few_weighins':
      if (m.weighInsStart === 0 && m.weighInsEnd === 0) return 'No weigh-ins in the first and last weeks';
      return m.weighInsStart === 0 ? 'No weigh-in in the first week of the window' : 'No weigh-in in the last week of the window';
    case 'too_short':
      return `Needs ${MIN_SPAN_DAYS} days between weigh-ins (${m.spanDays})`;
    case 'too_few_logged_days':
      return `Needs ${loggedDaysNeeded(m.totalDays)} of ${m.totalDays} days logged (${m.loggedDays} of ${m.totalDays})`;
  }
}

/**
 * Everything the measured figure still needs, all at once, with the owner's counts: "Still needs
 * food logged on 22 of the last 27 days (15 so far), and a weigh-in in the first of the 4 weeks".
 * Null when there is a figure.
 */
export function maintenanceNeedsText(m: Maintenance): string | null {
  if (m.basis === 'ok') return null;
  const needs: string[] = [];
  const want = loggedDaysNeeded(m.totalDays);
  if (m.loggedDays < want) needs.push(`food logged on ${want} of the last ${m.totalDays} days (${m.loggedDays} so far)`);
  const weeks = `of the ${Math.ceil(m.totalDays / 7)} weeks`;
  if (m.weighInsStart === 0 && m.weighInsEnd === 0) needs.push(`a weigh-in in the first and the last ${weeks}`);
  else if (m.weighInsStart === 0) needs.push(`a weigh-in in the first ${weeks}`);
  else if (m.weighInsEnd === 0) needs.push(`a weigh-in in the last ${weeks}`);
  else if (m.spanDays < MIN_SPAN_DAYS) needs.push(`weigh-ins at least ${MIN_SPAN_DAYS} days apart`);
  return needs.length > 0 ? `Still needs ${needs.join(', and ')}` : maintenanceGateText(m);
}

/** "210 kcal a day under": the gap between eaten and maintenance, said, never hidden at zero. */
export function balanceText(b: Balance): string {
  if (b.gap === 0) return 'Level with maintenance';
  return `${fmtNum(Math.abs(b.gap))} kcal a day ${b.gap < 0 ? 'under' : 'over'}`;
}
