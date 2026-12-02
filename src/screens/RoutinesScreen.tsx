import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { db } from '@/db/db';
import { createRoutine, deleteRoutine, duplicateRoutine, listArchivedRoutines, reorderRoutines, restoreRoutine, startSession } from '@/db/repo';
import { loadHomeRoutines, type HomeRoutine } from '@/db/homeQueries';
import type { Routine } from '@/domain/types';
import { openCoach } from '@/state/coachSheet';
import { Button, IconButton } from '@/ui/components/Button';
import { Card, Divider, EmptyState, Row } from '@/ui/components/Card';
import { Toggle } from '@/ui/components/Chip';
import { NumberInput, TextInput } from '@/ui/components/NumberField';
import { Confirm, Sheet } from '@/ui/components/Sheet';
import { toast } from '@/ui/components/Toast';
import { ArrowIcon, ChevronIcon, MoreIcon, TopBar } from '@/ui/components/TopBar';
import { robotSrc } from '@/ui/demoPicture';
import { ExerciseHero } from '@/ui/ExerciseHero';
import { useActiveSession, useRoutines, useToday } from '@/ui/hooks';

export function RoutinesScreen() {
  const nav = useNavigate();
  const routines = useRoutines();
  const [newOpen, setNewOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<Routine | null>(null);
  const [deleteFor, setDeleteFor] = useState<Routine | null>(null);

  const exerciseCount = useLiveQuery(() => db.exercises.count(), []);

  // A routine with sessions is archived rather than deleted, and nothing else lists it.
  const archived = useLiveQuery(() => listArchivedRoutines(), []);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);

  const rxCounts = useLiveQuery(async () => {
    const all = await db.routineExercises.toArray();
    const m = new Map<string, number>();
    for (const rx of all) m.set(rx.routineId, (m.get(rx.routineId) ?? 0) + 1);
    return m;
  }, []);
  const setCounts = useLiveQuery(async () => {
    const m = new Map<string, number>();
    for (const rx of await db.routineExercises.toArray()) m.set(rx.routineId, (m.get(rx.routineId) ?? 0) + rx.targetSets);
    return m;
  }, []);

  // How rested each routine is, as Home reads it; Home's lead (the most rested) is the one shown first.
  const today = useToday();
  const rests = useLiveQuery(() => loadHomeRoutines(today), [today]);
  const restOf = useMemo(() => new Map((rests ?? []).map((r) => [r.routine.id, r])), [rests]);
  const [pickId, setPickId] = useState<string | null>(null);
  const picked = routines?.find((r) => r.id === pickId) ?? routines?.find((r) => r.id === rests?.[0]?.routine.id) ?? routines?.[0];
  const active = useActiveSession();
  const start = async (r: Routine) => {
    if (active) {
      nav(`/session/${active.id}`);
      return;
    }
    try {
      const s = await startSession(r.id);
      nav(`/session/${s.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not start', 'danger');
    }
  };

  const move = async (index: number, dir: -1 | 1) => {
    if (!routines) return;
    const to = index + dir;
    if (to < 0 || to >= routines.length) return;
    const ids = routines.map((r) => r.id);
    [ids[index], ids[to]] = [ids[to], ids[index]];
    await reorderRoutines(ids);
  };

  const subtitleFor = (r: Routine) => {
    const n = rxCounts?.get(r.id) ?? 0;
    return `${n} ${n === 1 ? 'exercise' : 'exercises'}${r.targetMinutes ? ` · ${r.targetMinutes} min` : ''}${r.isLowerBody ? ' · lower' : ''}`;
  };

  return (
    <div>
      <TopBar
        title="Routines"
        right={
          <Button size="md" variant="ghost" onClick={() => setNewOpen(true)} data-testid="new-routine">
            New routine
          </Button>
        }
      />
      <div className="px-4">
        <div className="h-2" />
        {routines === undefined && <div className="py-8 text-center text-sm text-muted">Loading…</div>}
        {routines && routines.length === 0 && <EmptyState>No routines yet.</EmptyState>}
        {routines && routines.length > 0 && (
          <>
            {/* Every routine as a capsule, in the owner's order, with the days its most rested part has had
                (Arcone's pumps, the hybrid of December 2026). Picking one shows it underneath. */}
            <div role="radiogroup" aria-label="Routines" className="no-scrollbar -mx-4 flex items-end gap-2.5 overflow-x-auto px-4 pb-1 pt-1">
              {routines.map((r) => (
                <RoutineCapsule key={r.id} routine={r} rest={restOf.get(r.id)} on={r.id === picked?.id} onPick={() => setPickId(r.id)} />
              ))}
            </div>
            {picked && (
              <RoutineStation
                routine={picked}
                rest={restOf.get(picked.id)}
                sets={setCounts?.get(picked.id) ?? 0}
                lifts={rxCounts?.get(picked.id) ?? 0}
                active={!!active}
                onMore={() => setMenuFor(picked)}
                onEdit={() => nav(`/routines/${picked.id}`)}
                onStart={() => void start(picked)}
              />
            )}
          </>
        )}
        {archived && archived.length > 0 && (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => setArchivedOpen((v) => !v)}
              aria-expanded={archivedOpen}
              data-testid="archived-toggle"
              className="flex h-11 w-full items-center justify-between rounded-xl border border-line px-3 text-sm font-semibold text-muted active:bg-surface-2"
            >
              {`Archived · ${archived.length}`}
              <ChevronIcon className={`transition-transform ${archivedOpen ? 'rotate-90' : ''}`} />
            </button>
            {archivedOpen && (
              <Card className="mt-2" data-testid="archived-list">
                {archived.map((r, i) => (
                  <div key={r.id}>
                    {i > 0 && <Divider />}
                    <Row
                      title={r.name}
                      subtitle={subtitleFor(r)}
                      right={
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={restoring !== null}
                          data-testid={`restore-routine-${r.name}`}
                          onClick={async () => {
                            // Latched before the await: a second tap while the write is in flight
                            // would compute its order against the first's.
                            if (restoring !== null) return;
                            setRestoring(r.id);
                            try {
                              await restoreRoutine(r.id);
                              toast('Routine restored');
                            } finally {
                              setRestoring(null);
                            }
                          }}
                        >
                          Restore
                        </Button>
                      }
                    />
                  </div>
                ))}
              </Card>
            )}
          </div>
        )}
        <div className="h-4" />
        <Card>
          <Row
            onClick={() => nav('/exercises')}
            left={<DumbbellIcon />}
            title="Exercise library"
            subtitle={exerciseCount === undefined ? undefined : `${exerciseCount} exercises`}
          />
        </Card>
        <div className="h-6" />
      </div>

      <NewRoutineSheet open={newOpen} onClose={() => setNewOpen(false)} />

      <Sheet open={menuFor !== null} onClose={() => setMenuFor(null)} title={menuFor?.name}>
        <div className="grid gap-3">
          {routines && menuFor && routines.length > 1 && (
            <div className="grid grid-cols-2 gap-3">
              {([-1, 1] as const).map((dir) => {
                const i = routines.findIndex((r) => r.id === menuFor.id);
                return (
                  <Button key={dir} size="lg" disabled={i + dir < 0 || i + dir >= routines.length} onClick={() => void move(i, dir)} data-testid={dir < 0 ? 'routine-move-earlier' : 'routine-move-later'}>
                    {dir < 0 ? 'Move earlier' : 'Move later'}
                  </Button>
                );
              })}
            </div>
          )}
          <Button
            size="lg"
            full
            onClick={async () => {
              if (!menuFor) return;
              const copy = await duplicateRoutine(menuFor.id);
              setMenuFor(null);
              toast('Routine duplicated');
              nav(`/routines/${copy.id}`);
            }}
          >
            Duplicate
          </Button>
          <Button
            size="lg"
            full
            variant="danger"
            onClick={() => {
              setDeleteFor(menuFor);
              setMenuFor(null);
            }}
          >
            Delete
          </Button>
        </div>
      </Sheet>

      <Confirm
        open={deleteFor !== null}
        title={`Delete ${deleteFor?.name ?? 'routine'}?`}
        body="Past sessions are kept. A routine with sessions is archived rather than deleted."
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleteFor(null)}
        onConfirm={async () => {
          if (!deleteFor) return;
          const result = await deleteRoutine(deleteFor.id);
          setDeleteFor(null);
          toast(result === 'deleted' ? 'Routine deleted' : 'Routine archived (it has sessions)');
        }}
      />
    </div>
  );
}

function NewRoutineSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [lower, setLower] = useState(false);
  const [target, setTarget] = useState<number | null>(null);

  const reset = () => {
    setName('');
    setLower(false);
    setTarget(null);
  };

  const create = async () => {
    const r = await createRoutine({ name, isLowerBody: lower, targetMinutes: target ?? undefined });
    reset();
    onClose();
    nav(`/routines/${r.id}`);
  };

  return (
    <Sheet
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="New routine"
      footer={
        <Button size="lg" variant="primary" full disabled={!name.trim()} onClick={() => void create()} data-testid="create-routine">
          Create
        </Button>
      }
    >
      <FieldLabel>Name</FieldLabel>
      <TextInput value={name} onChange={setName} placeholder="Routine name" autoFocus testId="routine-name" />
      <Toggle checked={lower} onChange={setLower} label="Lower-body day" />
      <FieldLabel>Target minutes</FieldLabel>
      <NumberInput value={target} onChange={setTarget} mode="numeric" min={1} placeholder="Optional" />
      <Button
        size="md"
        variant="outline"
        full
        className="mt-4"
        onClick={() => {
          reset();
          onClose();
          openCoach('', { build: true });
        }}
        data-testid="draft-with-coach"
      >
        Draft with coach
      </Button>
      <div className="h-2" />
    </Sheet>
  );
}

function FieldLabel({ children }: { children: string }) {
  return <div className="mb-1 mt-3 label">{children}</div>;
}



/** Moved here from the bottom navigation when the Food tab took its place. */
function DumbbellIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-muted">
      <path d="M6 7v10M18 7v10M3 9v6M21 9v6M6 12h12" />
    </svg>
  );
}

/** One routine as a capsule: the days its most rested part has had, large, and its name. */
function RoutineCapsule({ routine, rest, on, onPick }: { routine: Routine; rest: HomeRoutine | undefined; on: boolean; onPick: () => void }) {
  const days = rest?.daysSince ?? null;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onPick}
      data-testid={`routine-pick-${routine.name}`}
      className={`capsule relative isolate flex w-[76px] shrink-0 flex-col items-center overflow-hidden rounded-full px-1.5 pt-5 text-center ${on ? 'capsule-on h-44' : 'h-40'}`}
    >
      <span className={`fig ${on ? 'text-[2.25rem] text-fg' : 'text-[1.875rem] text-fg/85'}`}>{days ?? '–'}</span>
      <span className="mt-1 text-[11px] text-muted">{days === null ? 'not yet' : days === 0 ? 'today' : days === 1 ? 'day' : 'days'}</span>
      <span className={`mt-3 line-clamp-3 break-words text-[13px] leading-tight ${on ? 'text-fg' : 'text-fg/80'}`}>{routine.name}</span>
    </button>
  );
}

/**
 * The routine picked, as an object (Arcone's station card): a strip of its lifts in the silver
 * studio, its name in the serif, how rested it is, its time, lifts and sets, and what to do with it.
 */
function RoutineStation({
  routine,
  rest,
  sets,
  lifts,
  active,
  onMore,
  onEdit,
  onStart,
}: {
  routine: Routine;
  rest: HomeRoutine | undefined;
  sets: number;
  lifts: number;
  active: boolean;
  onMore: () => void;
  onEdit: () => void;
  onStart: () => void;
}) {
  const shots = [...new Set(rest?.demos ?? [])].filter((d) => robotSrc(d)).slice(0, 3);
  const facts = [routine.targetMinutes ? `${routine.targetMinutes} min` : null, `${lifts} ${lifts === 1 ? 'lift' : 'lifts'}`, `${sets} ${sets === 1 ? 'set' : 'sets'}`, routine.isLowerBody ? 'Lower body' : null].filter(
    (f): f is string => f !== null,
  );
  return (
    <Card framed className="mt-4 p-1.5 pb-4" data-testid="routine-station">
      {shots.length > 0 && (
        <div className="grid gap-1.5" style={{ gridTemplateColumns: shots.length === 3 ? '1.3fr 1fr 1fr' : `repeat(${shots.length}, 1fr)` }}>
          {shots.map((d) => (
            <ExerciseHero key={d} demo={d} studio className="h-32 rounded-[1.125rem]" />
          ))}
        </div>
      )}
      <div className="px-3.5 pt-3.5">
        <h2 className="serif break-words text-[2rem]">{routine.name}</h2>
        {rest?.label && <div className="label mt-1">{rest.label}</div>}
        <div className="num mt-3 flex flex-wrap gap-1.5">
          {facts.map((f) => (
            <span key={f} className="inline-flex h-9 items-center rounded-full px-3.5 text-[13.5px] text-fg/85 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_16%,transparent)]">
              {f}
            </span>
          ))}
        </div>
        <div className="mt-4 flex items-center gap-2">
          <IconButton label="More" onClick={onMore} data-testid={`routine-more-${routine.name}`} className="h-14 w-14 text-fg shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_22%,transparent)]">
            <MoreIcon />
          </IconButton>
          <IconButton label="Edit" onClick={onEdit} data-testid={`routine-edit-${routine.name}`} className="h-14 w-14 text-fg shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_22%,transparent)]">
            <PencilIcon />
          </IconButton>
          <Button size="lg" variant="primary" icon={<ArrowIcon />} className="flex-1" disabled={!active && lifts === 0} onClick={onStart} data-testid={`routine-start-${routine.name}`}>
            {active ? 'Resume' : 'Start'}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function PencilIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20h4L19 9l-4-4L4 16z" />
    </svg>
  );
}
