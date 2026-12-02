import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { SET_MOMENT_FRESH_MS, useCoachMoments } from '@/state/coachMoments';
import { restDone } from '@/state/notify';
import { remainingSec, useTimer } from '@/state/timer';
import { fmtDuration } from '@/domain/format';
import { shouldNotifyRestEnd } from '@/domain/rest';
import { CoachLine } from './CoachLine';
import { useNow, useSessionDock, useSettings } from './hooks';

/**
 * Rest timer pinned to the bottom of every screen while a rest is running: a floating glass pill
 * with a lit capsule that drains (Arcone's pump, December 2026), ±15 s and Skip. Remaining time is derived from
 * the stored deadline, so it survives reloads and backgrounding.
 *
 * Colours, blur and radii come from the token layer (`src/index.css`): the shared `.glass-fixed`
 * surface, `rounded-card`, and the --c-rest / --c-done state colours.
 */
export function RestTimerBar() {
  const { endsAt, totalSec, label, firedFor, add, skip, markFired } = useTimer();
  const settings = useSettings();
  const { pathname } = useLocation();
  const inSession = pathname.startsWith('/session/');
  // Where the session dock shows, the timer stacks above it rather than covering it.
  const dockShowing = useSessionDock() !== null;
  const active = endsAt !== null;
  const now = useNow(250, active);

  // The set just logged, for the coach's line: shown for as long as the rest is, and only while it is fresh.
  const lastSet = useCoachMoments((s) => s.lastSet);
  const setFacts = lastSet && now - lastSet.at < SET_MOMENT_FRESH_MS ? lastSet.facts : null;

  const notifyOnEnd = shouldNotifyRestEnd(settings);
  const remaining = remainingSec(endsAt, now);
  const overBy = endsAt === null ? 0 : Math.floor((now - endsAt) / 1000);

  useEffect(() => {
    if (endsAt === null || firedFor === endsAt) return;
    if (now < endsAt) return;
    markFired(endsAt);
    // If we're very late (e.g. reopened the app long after), stay quiet.
    if (now - endsAt < 60_000) {
      void restDone({ vibrate: settings?.restVibrate ?? true, notify: notifyOnEnd, label });
    }
  }, [now, endsAt, firedFor, markFired, label, settings?.restVibrate, notifyOnEnd]);

  useEffect(() => {
    if (endsAt === null) return;
    if (overBy >= 20) skip();
  }, [overBy, endsAt, skip]);

  if (!active) return null;
  const done = remaining <= 0;
  const frac = totalSec > 0 ? Math.max(0, Math.min(1, remaining / totalSec)) : 0;
  const tint = done ? 'var(--c-done)' : 'var(--c-rest)';

  return (
    <div
      className={`content-max fixed inset-x-0 z-40 mx-auto px-3 ${inSession ? 'bottom-0 pb-safe' : dockShowing ? 'bottom-above-dock' : 'bottom-nav'}`}
      data-testid="rest-timer"
    >
      {/* What the coach says about the set just logged: nothing at all unless it has something to say.
          This layer floats over the page, so the note is a solid panel here, never open text on top of the screen.
          Only on the session itself: on Home or Food it covered half the screen for the whole rest (the owner's
          screenshot, November 2026), and the set it talks about is not on those screens. */}
      {setFacts && inSession && (
        <CoachLine moment="set" facts={setFacts} className="mb-2 rounded-card border border-line bg-surface px-4 py-3 shadow-[0_18px_40px_-20px_rgba(0,0,0,0.85)]" />
      )}
      {/* Look A: the running timer is one solid accent block with ink on it; when the rest is over it
          turns to the shared real glass with the done tint on its border. */}
      <div
        role="timer"
        aria-label={done ? 'Rest over' : `Rest, ${fmtDuration(remaining)} left`}
        className={`mb-3 flex items-center gap-2 rounded-full border p-2 pl-3 ${done ? 'glass-fixed' : 'glass-fixed !border-accent/40 text-fg'}`}
        style={done ? { borderColor: `color-mix(in srgb, ${tint} 35%, transparent)` } : undefined}
      >
        {!done && (
          <>
            {/* Arcone's pump: a lit capsule that drains as the rest runs down. */}
            <div aria-hidden="true" className="capsule capsule-on relative isolate ml-1 h-14 w-7 shrink-0 overflow-hidden rounded-full">
              <div className="pump-fill absolute inset-0 origin-bottom" style={{ transform: `scaleY(${frac})`, transition: 'transform 250ms linear' }} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="break-words text-xs font-medium leading-tight opacity-80">{label || 'Rest'}</div>
              <div className="fig mt-0.5 text-4xl !font-normal">{fmtDuration(remaining)}</div>
            </div>
            <button
              type="button"
              aria-label="15 seconds less"
              onClick={() => add(-15)}
              className="num h-11 min-w-11 rounded-full px-2 text-base shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_20%,transparent)] active:bg-fg/10"
            >
              −15
            </button>
            <button
              type="button"
              aria-label="15 seconds more"
              onClick={() => add(15)}
              className="num h-11 min-w-11 rounded-full px-2 text-base shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_20%,transparent)] active:bg-fg/10"
            >
              +15
            </button>
            <button type="button" onClick={skip} className="h-11 rounded-full px-4 text-base shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_20%,transparent)] active:bg-fg/10">
              Skip
            </button>
          </>
        )}
        {done && (
          <>
            <div className="min-w-0 flex-1 px-2 py-1 text-lg font-extrabold text-ok">Rest over</div>
            <button type="button" onClick={skip} className="h-11 rounded-full bg-ok px-4 text-base font-semibold text-ok-fg active:brightness-90">
              Dismiss
            </button>
          </>
        )}
      </div>
    </div>
  );
}
