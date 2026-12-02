import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate, useParams } from 'react-router-dom';
import { db } from '@/db/db';
import {
  addRoutineExercise,
  deleteRoutine,
  duplicateRoutine,
  reorderRoutineExercises,
  startSession,
  toggleSupersetWithNext,
  updateRoutine,
  updateRoutineExercise,
  type RoutineItem,
} from '@/db/repo';
import { targetLine } from '@/domain/format';
import type { Routine } from '@/domain/types';
import { Button, IconButton } from '@/ui/components/Button';
import { Card, EmptyState, SectionTitle } from '@/ui/components/Card';
import { Chip, Toggle } from '@/ui/components/Chip';
import { NumberInput, TextInput } from '@/ui/components/NumberField';
import { Confirm, Sheet } from '@/ui/components/Sheet';
import { toast } from '@/ui/components/Toast';
import { TopBar } from '@/ui/components/TopBar';
import { heroDemo, robotSrc } from '@/ui/demoPicture';
import { ExerciseHero } from '@/ui/ExerciseHero';
import { ExercisePicker } from '@/ui/ExercisePicker';
import { defaultRestSec, RoutineExerciseEditor } from '@/ui/RoutineExerciseEditor';
import { useActiveSession, useRoutineItems, useSettings } from '@/ui/hooks';

export function RoutineEditScreen() {
  const { id } = useParams();
  const nav = useNavigate();
  // null = not found, undefined = loading.
  const routine = useLiveQuery(async () => (id ? ((await db.routines.get(id)) ?? null) : null), [id]);
  const items = useRoutineItems(id);
  const active = useActiveSession();
  const settings = useSettings();

  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const editing = editingId ? (items ?? []).find((it) => it.rx.id === editingId) ?? null : null;
  const leadKey = heroDemo((items ?? []).flatMap((it) => (it.exercise.demo ? [it.exercise.demo] : [])));
  const lead = robotSrc(leadKey) ? leadKey : undefined;

  if (routine === undefined) return <Loading />;
  if (routine === null || routine.archived) {
    return (
      <div>
        <TopBar title="Routine" back="/routines" />
        <div className="px-4 pt-8 text-center">
          <div className="text-lg font-bold">Routine not found</div>
          <Button className="mt-4" variant="outline" onClick={() => nav('/routines')}>
            Back to routines
          </Button>
        </div>
      </div>
    );
  }

  const move = async (index: number, dir: -1 | 1) => {
    if (!items) return;
    const to = index + dir;
    if (to < 0 || to >= items.length) return;
    const ids = items.map((it) => it.rx.id);
    [ids[index], ids[to]] = [ids[to], ids[index]];
    await reorderRoutineExercises(ids);
  };

  // Known empty (not merely still loading): nothing to start. A live session can still be resumed.
  const noExercises = items !== undefined && items.length === 0;

  const start = async () => {
    if (active) {
      nav(`/session/${active.id}`);
      return;
    }
    if (noExercises) return;
    try {
      const s = await startSession(routine.id);
      nav(`/session/${s.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not start', 'danger');
    }
  };

  return (
    <div>
      <TopBar
        title={routine.name}
        subtitle={[routine.isLowerBody ? 'Lower body' : null, routine.targetMinutes ? `target ${routine.targetMinutes} min` : null].filter(Boolean).join(' · ') || undefined}
        back="/routines"
        right={
          <Button size="md" variant="ghost" onClick={() => setMenuOpen(true)} data-testid="routine-menu">
            More
          </Button>
        }
      />
      <div className="px-4">
        {/* The hybrid (December 2026): the lead lift in the silver studio, then the lifts as cards
            (Arcone's extras) with their sets on a stepper, then the plan in full. */}
        {lead && (
          <Card framed className="mt-1 p-1.5">
            <ExerciseHero demo={lead} studio className="h-44 rounded-[1.125rem]" />
          </Card>
        )}
        {items && items.length > 0 && (
          <>
            <SectionTitle>Lifts</SectionTitle>
            <div className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1">
              {items.map((it) => (
                <LiftCard key={it.rx.id} item={it} onOpen={() => setEditingId(it.rx.id)} />
              ))}
            </div>
          </>
        )}
        <SectionTitle>The plan</SectionTitle>
        {items === undefined && <Loading />}
        {items && items.length === 0 && <EmptyState>No exercises yet.</EmptyState>}
        <div className="grid gap-2">
          {(items ?? []).map((it, i) => (
            <ExerciseItemCard
              key={it.rx.id}
              item={it}
              restSec={it.rx.restSecOverride ?? defaultRestSec(it.exercise, settings)}
              canUp={i > 0}
              canDown={i < (items?.length ?? 0) - 1}
              onUp={() => void move(i, -1)}
              onDown={() => void move(i, 1)}
              onOpen={() => setEditingId(it.rx.id)}
              onToggleSuperset={() => void toggleSupersetWithNext(routine.id, it.rx.id)}
            />
          ))}
        </div>
        <Button className="mt-3" variant="outline" size="lg" full onClick={() => setPickerOpen(true)} data-testid="add-exercise">
          Add exercise
        </Button>

        <div className="mt-6">
          <Button size="xl" variant="primary" full disabled={noExercises && !active} onClick={() => void start()} data-testid="start-routine">
            {active ? `Resume ${active.title}` : 'Start this routine'}
          </Button>
        </div>
        <div className="h-6" />
      </div>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title={routine.name}>
        <div className="grid gap-3">
          <Button
            size="lg"
            full
            onClick={() => {
              setMenuOpen(false);
              setSettingsOpen(true);
            }}
          >
            Rename and settings
          </Button>
          <Button
            size="lg"
            full
            onClick={async () => {
              const copy = await duplicateRoutine(routine.id);
              setMenuOpen(false);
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
              setMenuOpen(false);
              setDeleteOpen(true);
            }}
          >
            Delete
          </Button>
        </div>
      </Sheet>

      {/* Keyed on open so the form re-seeds from the routine each time the sheet opens. */}
      <RoutineSettingsSheet key={`${routine.id}:${settingsOpen}`} open={settingsOpen} routine={routine} onClose={() => setSettingsOpen(false)} />

      <Confirm
        open={deleteOpen}
        title={`Delete ${routine.name}?`}
        body="Past sessions are kept. A routine with sessions is archived rather than deleted."
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleteOpen(false)}
        onConfirm={async () => {
          const result = await deleteRoutine(routine.id);
          setDeleteOpen(false);
          toast(result === 'deleted' ? 'Routine deleted' : 'Routine archived (it has sessions)');
          nav('/routines');
        }}
      />

      <ExercisePicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        exclude={(items ?? []).map((it) => it.exercise.id)}
        onCreate={() => nav('/exercises/new')}
        onPick={async (exercise) => {
          const rx = await addRoutineExercise(routine.id, exercise.id);
          setPickerOpen(false);
          setEditingId(rx.id);
        }}
      />

      {/* Keyed on the loaded item so the form state initialises from the real record. */}
      <RoutineExerciseEditor key={editing?.rx.id ?? 'none'} open={editing !== null} item={editing} onClose={() => setEditingId(null)} />
    </div>
  );
}

function Loading() {
  return <div className="px-4 py-8 text-center text-sm text-muted">Loading…</div>;
}

function ExerciseItemCard({
  item,
  restSec,
  canUp,
  canDown,
  onUp,
  onDown,
  onOpen,
  onToggleSuperset,
}: {
  item: RoutineItem;
  restSec: number;
  canUp: boolean;
  canDown: boolean;
  onUp: () => void;
  onDown: () => void;
  onOpen: () => void;
  onToggleSuperset: () => void;
}) {
  const { rx, exercise } = item;
  const superset = rx.supersetId !== undefined;
  const chips = [
    rx.mode === 'calibrating' ? { key: 'cal', tone: 'info' as const, label: 'calibrating' } : null,
    rx.optional ? { key: 'opt', tone: 'neutral' as const, label: 'optional' } : null,
    exercise.unilateral ? { key: 'side', tone: 'neutral' as const, label: 'per side' } : null,
    superset ? { key: 'ss', tone: 'accent' as const, label: 'Superset' } : null,
  ].filter((c): c is { key: string; tone: 'info' | 'neutral' | 'accent'; label: string } => c !== null);

  return (
    <Card
      className={`overflow-hidden ${rx.optional ? 'opacity-70' : ''} ${superset ? 'border-l-4 border-l-accent' : ''}`}
      data-testid={`rx-card-${exercise.name}`}
    >
      <div className="flex items-stretch">
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 px-4 py-3 text-left active:bg-surface-2">
          <div className="break-words text-lg font-bold leading-tight">{exercise.name}</div>
          <div className="mt-1 text-sm text-muted">
            {targetLine(rx, exercise.kind)} · rest {Math.round(restSec)} s
          </div>
          {chips.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {chips.map((c) => (
                <Chip key={c.key} size="sm" tone={c.tone}>
                  {c.label}
                </Chip>
              ))}
            </div>
          )}
          {rx.cue && <div className="mt-2 border-l border-accent/60 pl-3 text-[15px] leading-snug text-fg/85">{rx.cue}</div>}
        </button>
        <div className="flex flex-col items-center justify-center border-l border-line px-1">
          <IconButton label="Move up" disabled={!canUp} onClick={onUp}>
            <UpIcon />
          </IconButton>
          <IconButton label="Move down" disabled={!canDown} onClick={onDown}>
            <DownIcon />
          </IconButton>
        </div>
      </div>
      <button
        type="button"
        onClick={onToggleSuperset}
        className="w-full border-t border-line px-4 py-2 text-left text-xs font-bold text-muted active:bg-surface-2 active:text-accent"
        data-testid={`superset-${exercise.name}`}
      >
        {superset ? 'Remove superset' : 'Superset with next'}
      </button>
    </Card>
  );
}

function RoutineSettingsSheet({ open, routine, onClose }: { open: boolean; routine: Routine; onClose: () => void }) {
  const [name, setName] = useState(routine.name);
  const [lower, setLower] = useState(routine.isLowerBody);
  const [target, setTarget] = useState<number | null>(routine.targetMinutes ?? null);

  const save = async () => {
    await updateRoutine(routine.id, { name: name.trim() || routine.name, isLowerBody: lower, targetMinutes: target ?? undefined });
    toast('Saved', 'ok');
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Rename and settings"
      footer={
        <Button size="lg" variant="primary" full onClick={() => void save()} data-testid="routine-save">
          Save
        </Button>
      }
    >
      <FieldLabel>Name</FieldLabel>
      <TextInput value={name} onChange={setName} placeholder="Routine name" autoFocus testId="routine-name" />
      <Toggle checked={lower} onChange={setLower} label="Lower-body day" />
      <FieldLabel>Target minutes</FieldLabel>
      <NumberInput value={target} onChange={setTarget} mode="numeric" min={1} placeholder="Optional" />
      <div className="h-2" />
    </Sheet>
  );
}

function FieldLabel({ children }: { children: string }) {
  return <div className="mb-1 mt-3 label">{children}</div>;
}

function UpIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 15l6-6 6 6" />
    </svg>
  );
}

function DownIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

/**
 * One lift of the routine as a card: its picture in the studio, its name and plan (a tap opens the
 * editor), and its sets on a stepper, saved as they change, 1 to 12 as the editor allows.
 */
function LiftCard({ item, onOpen }: { item: RoutineItem; onOpen: () => void }) {
  const { rx, exercise } = item;
  const setSets = (n: number) => {
    const targetSets = Math.min(12, Math.max(1, n));
    // As the editor does: an "up to" below the sets is raised to them.
    void updateRoutineExercise(rx.id, { targetSets, ...(rx.targetSetsMax !== undefined && rx.targetSetsMax < targetSets ? { targetSetsMax: targetSets } : {}) });
  };
  return (
    <div className="w-40 shrink-0 rounded-card bg-surface p-1.5 pb-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]" data-testid={`lift-card-${exercise.name}`}>
      <button type="button" onClick={onOpen} className="block w-full text-left">
        <ExerciseHero demo={exercise.demo} studio className="h-24 rounded-[1.125rem]" />
        <span className="mt-2.5 block break-words px-1.5 text-[15px] leading-tight">{exercise.name}</span>
        <span className="num mt-1 block px-1.5 text-xs text-muted">{targetLine(rx, exercise.kind)}</span>
      </button>
      <div className="mt-2.5 flex h-11 items-center justify-between rounded-full shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-fg)_16%,transparent)]">
        <IconButton label={`Fewer sets of ${exercise.name}`} disabled={rx.targetSets <= 1} onClick={() => setSets(rx.targetSets - 1)} className="text-fg" data-testid={`sets-down-${exercise.name}`}>
          <StepIcon />
        </IconButton>
        <span className="num text-center leading-none" data-testid={`sets-${exercise.name}`}>
          <span className="block text-[17px]">{rx.targetSets}</span>
          <span className="block text-[11px] text-muted">{rx.targetSets === 1 ? 'set' : 'sets'}</span>
        </span>
        <IconButton label={`More sets of ${exercise.name}`} disabled={rx.targetSets >= 12} onClick={() => setSets(rx.targetSets + 1)} className="text-fg" data-testid={`sets-up-${exercise.name}`}>
          <StepIcon plus />
        </IconButton>
      </div>
    </div>
  );
}

function StepIcon({ plus = false }: { plus?: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d={plus ? 'M12 5v14M5 12h14' : 'M5 12h14'} />
    </svg>
  );
}
