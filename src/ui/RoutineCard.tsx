import { useState } from 'react';
import type { HomeRoutine } from '@/db/homeQueries';
import { planRow } from '@/domain/homeToday';
import { plural } from '@/domain/format';
import type { Settings } from '@/domain/types';
import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import { Chip } from '@/ui/components/Chip';
import { ArrowIcon, ChevronIcon } from '@/ui/components/TopBar';
import { heroDemo, robotSrc } from '@/ui/demoPicture';
import { ExerciseHero, RobotThumb } from '@/ui/ExerciseHero';
import { useNextSessionPlan } from '@/ui/hooks';

/**
 * One routine on Home, as a card. The head says what the routine is and how long since what it
 * trains was last trained ("Back last trained 6 days ago"), with the lead lift's top set from last
 * time; the cards are ordered by that, most rested first, and the order is the whole suggestion:
 * sessions are picked by feel. Start is on the card. Tapping the rest of the card opens what the
 * next session would be (weight, sets by reps, how the weight moved) before committing to it.
 *
 * `active` is true while a session is running: Start is then not offered (the session dock is the
 * way back in), but the plan can still be read.
 */
export function RoutineCard({
  item,
  settings,
  active,
  onStart,
  hero = false,
}: {
  item: HomeRoutine;
  settings: Settings | undefined;
  active: boolean;
  onStart: () => void;
  /** The first, most rested routine: drawn as a cover with its lead lift's render. */
  hero?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { routine } = item;
  const empty = item.exerciseCount === 0;
  const detail = [empty ? 'No exercises' : plural(item.exerciseCount, 'exercise'), routine.targetMinutes ? `${routine.targetMinutes} min` : null, routine.isLowerBody ? 'lower' : null]
    .filter(Boolean)
    .join(' · ');

  const startButton = () =>
    !active && (
      <Button
        size="sm"
        variant="outline"
        data-testid={`start-${routine.name}`}
        disabled={empty}
        onClick={(e) => {
          e.stopPropagation();
          onStart();
        }}
      >
        Start
      </Button>
    );
  const demo = heroDemo(item.demos);

  return (
    <Card framed={hero} data-testid={`routine-card-${routine.name}`} className={hero ? 'overflow-hidden' : ''}>
      {hero ? (
        // The most rested routine leads Home as an object: its lead lift's robot render in the silver
        // studio, set into the card (or the glow), nothing written over it, then the name in the serif,
        // how rested it is, and Start as the full-width cream pill.
        <>
          <ExerciseHero demo={demo} studio className={robotSrc(demo) ? 'm-1.5 h-56 rounded-[1.125rem]' : 'h-16'} />
          <div className="px-5 pb-5 pt-4">
            <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid={`routine-toggle-${routine.name}`} className="block w-full text-left">
              <div className="serif break-words text-[2.375rem]">{routine.name}</div>
              <div className="mt-2 flex items-baseline justify-between gap-3">
                {item.label ? (
                  <div className="label min-w-0" data-testid={`routine-rest-${routine.name}`}>
                    {item.label}
                  </div>
                ) : (
                  <span />
                )}
                <div className="num shrink-0 text-xs text-muted">{detail}</div>
              </div>
              {item.lastTop && (
                <div className="mt-1 break-words text-[13px] text-muted" data-testid={`routine-top-${routine.name}`}>
                  Last: {keepTogether(item.lastTop)}
                </div>
              )}
            </button>
            {!active && (
              <Button
                size="lg"
                full
                variant="primary"
                icon={<ArrowIcon />}
                className="mt-5"
                data-testid={`start-${routine.name}`}
                disabled={empty}
                onClick={onStart}
              >
                Start
              </Button>
            )}
          </div>
        </>
      ) : (
        <div className="flex items-stretch">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            data-testid={`routine-toggle-${routine.name}`}
            className="flex min-w-0 flex-1 items-center gap-3 py-3.5 pl-4 pr-2 text-left active:bg-surface-2"
          >
            <RobotThumb demo={demo} />
            <div className="min-w-0 flex-1">
              <div className="break-words text-xl leading-tight tracking-[-0.01em]">{routine.name}</div>
              {item.label && (
                <div className="mt-1 text-sm text-fg/80" data-testid={`routine-rest-${routine.name}`}>
                  {item.label}
                </div>
              )}
              {item.lastTop && (
                <div className="mt-0.5 break-words text-sm text-muted" data-testid={`routine-top-${routine.name}`}>
                  Last: {keepTogether(item.lastTop)}
                </div>
              )}
              <div className="mt-0.5 break-words text-xs text-muted">{detail}</div>
            </div>
            <ChevronIcon className={`shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} />
          </button>
          {!active && <div className="flex items-center pl-1 pr-4">{startButton()}</div>}
        </div>
      )}
      {open && <RoutinePlan routineId={routine.id} name={routine.name} settings={settings} />}
    </Card>
  );
}

/** The next session of a routine, exercise by exercise. Mounted only while its card is open, so a closed card costs no query. */
function RoutinePlan({ routineId, name, settings }: { routineId: string; name: string; settings: Settings | undefined }) {
  const plan = useNextSessionPlan(routineId, settings);
  return (
    <div className="border-t border-line px-4 pb-2 pt-1" data-testid={`routine-plan-${name}`}>
      {plan === undefined && <div className="py-3 text-sm text-muted">Loading the plan…</div>}
      {plan === null && <div className="py-3 text-sm text-muted">This routine is gone.</div>}
      {plan && plan.items.length === 0 && <div className="py-3 text-sm text-muted">No exercises yet.</div>}
      {plan?.items.map(({ rx, exercise, prescription }) => {
        const row = planRow({ kind: exercise.kind, rx, prescription });
        return (
          <div key={rx.id} className="flex items-center justify-between gap-3 py-2.5" data-testid="plan-row">
            <div className="min-w-0">
              <div className="break-words font-semibold" data-testid="plan-row-name">
                {exercise.name}
              </div>
              <div className="num text-sm text-muted" data-testid="plan-row-scheme">
                {row.scheme}
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              {row.weight && (
                <div className="num font-bold" data-testid="plan-row-weight">
                  {row.weight}
                </div>
              )}
              {(row.change || row.flags.length > 0) && (
                <div className="flex gap-1">
                  {row.change && (
                    <Chip size="sm" tone={row.change.tone} testId="plan-row-change">
                      {row.change.text}
                    </Chip>
                  )}
                  {row.flags.map((f) => (
                    <Chip key={f} size="sm" tone="warn">
                      {f}
                    </Chip>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** "75 kg × 8" never breaks between the number, its unit and the reps: no-break spaces inside it. */
function keepTogether(s: string): string {
  return s.replace(/(\d) (kg) × (\d)/g, '$1\u00a0$2\u00a0×\u00a0$3');
}
