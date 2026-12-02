import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { muscleLabel } from '@/domain/format';
import { emptyListText, filterExerciseList, groupsInList, libraryCountsLine, listHeading, LIST_PAGE_SIZE, type ExerciseListRow } from '@/domain/library';
import { robotSrc } from '@/ui/demoPicture';
import { ExerciseHero } from '@/ui/ExerciseHero';
import type { MuscleGroup } from '@/domain/types';
import { Button } from '@/ui/components/Button';
import { Card, EmptyState, SectionTitle } from '@/ui/components/Card';
import { Segmented } from '@/ui/components/Chip';
import { TextInput } from '@/ui/components/NumberField';
import { TopBar } from '@/ui/components/TopBar';
import { LibraryPreviewSheet } from '@/ui/LibraryPreviewSheet';
import { LibraryRow } from '@/ui/LibraryRow';
import { leaveExercises, viewRestored, viewToRestore } from '@/ui/exercisesView';
import { MoreRows, usePaged } from '@/ui/usePaged';
import { useLibrary } from '@/ui/useLibrary';

export { exerciseSubtitle } from '@/ui/LibraryRow';

type Filter = 'all' | MuscleGroup;
type Scope = 'yours' | 'all';

const SCOPES = [
  { value: 'yours' as const, label: 'Yours', testId: 'exercise-scope-yours' },
  { value: 'all' as const, label: 'All', testId: 'exercise-scope-all' },
];

/**
 * Every exercise the owner can use, with no typing: theirs first, then the whole library (the
 * bundled diagrams and the catalogue they have not added). The muscle chips, the search and the
 * Yours / All toggle filter that one list. A library row opens a preview with Add; an exercise of
 * theirs opens as it always has. Rows are drawn a page at a time as the list is scrolled.
 *
 * Leaving for an exercise (opening one, or adding one from the preview) and coming Back finds the
 * list as it was: the same scope, chip, search and scroll, with the rows that scroll belongs to drawn.
 */
export function ExercisesScreen() {
  const nav = useNavigate();
  const { rows, counts, status, exercises } = useLibrary();
  // Where the list was left, if it was left for an exercise; read once, offered once.
  const [start] = useState(viewToRestore);
  useEffect(() => {
    viewRestored();
  }, []);
  const [q, setQ] = useState(start?.q ?? '');
  const [filter, setFilter] = useState<Filter>(start?.filter ?? 'all');
  const [scope, setScope] = useState<Scope>(start?.scope ?? 'all');
  const [preview, setPreview] = useState<ExerciseListRow | null>(null);

  const groups = useMemo(() => groupsInList(rows), [rows]);
  // Each muscle as a tile (the hybrid, December 2026): how many it has in this scope, and a robot from it.
  const tiles = useMemo(
    () =>
      (['all', ...groups] as Filter[]).map((g) => {
        const inIt = filterExerciseList(rows, { scope, muscle: g, query: '' });
        return { g, count: inIt.length, demo: inIt.map((r) => r.pictureKey).find((k) => robotSrc(k)) };
      }),
    [rows, groups, scope],
  );
  // The owner's own lifts done most lately, newest first.
  const recentIds = useLiveQuery(async () => [...new Set((await db.setLogs.orderBy('completedAt').reverse().limit(300).toArray()).map((l) => l.exerciseId))].slice(0, 8), []);
  const recent = useMemo(() => (recentIds ?? []).flatMap((id) => rows.filter((r) => r.exercise?.id === id).slice(0, 1)), [recentIds, rows]);
  const list = useMemo(() => filterExerciseList(rows, { scope, muscle: filter, query: q }), [rows, scope, filter, q]);
  const { shown, more, loadMore, sentinelRef, pages } = usePaged(list.length, `${scope}|${filter}|${q}`, LIST_PAGE_SIZE, start?.pages);
  const visible = useMemo(() => list.slice(0, shown), [list, shown]);

  const loading = exercises === undefined;

  // Back at the scroll the list was left at, once the rows it belongs to are on the page. After the
  // route's own scroll-to-top, which runs first, and only once.
  const scrolled = useRef(false);
  useEffect(() => {
    if (loading || scrolled.current) return;
    scrolled.current = true;
    if (start && start.scrollY > 0) window.scrollTo(0, start.scrollY);
  }, [loading, start]);

  // The handlers the rows hold must not change as the list does, or every row is drawn again for it:
  // what they remember is read from a ref at the moment of the tap.
  const where = useRef({ scope, filter, q, pages });
  useLayoutEffect(() => {
    where.current = { scope, filter, q, pages };
  });
  const leaveFor = useCallback(
    (path: string) => {
      leaveExercises({ ...where.current, scrollY: window.scrollY });
      nav(path);
    },
    [nav],
  );
  const openOwned = useCallback((id: string) => leaveFor(`/exercises/${id}`), [leaveFor]);

  const emptyText = emptyListText({ status, scope, owned: counts.owned, query: q, muscle: filter });

  return (
    <div>
      <TopBar
        title="Exercises"
        back="/routines"
        right={
          <Button size="md" variant="ghost" className="mr-1" onClick={() => leaveFor('/exercises/new')} data-testid="add-exercise">
            New exercise
          </Button>
        }
      />
      <div className="px-4">
        <div className="pb-2 pt-1 text-sm text-muted" data-testid="exercise-counts">
          {loading ? 'Loading…' : libraryCountsLine(counts, status)}
        </div>
        <TextInput value={q} onChange={setQ} placeholder="Search" testId="exercise-search" />
        <Segmented tabs className="mt-3" value={scope} onChange={setScope} options={SCOPES} />

        {recent.length > 0 && !q && filter === 'all' && (
          <>
            <SectionTitle>Used lately</SectionTitle>
            <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
              {recent.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  onClick={() => row.exercise && openOwned(row.exercise.id)}
                  className="flex h-14 shrink-0 items-center gap-2.5 rounded-full bg-surface py-1.5 pl-1.5 pr-4 text-[14px] active:bg-surface-2"
                  data-testid={`recent-${row.name}`}
                >
                  <ExerciseHero demo={row.pictureKey} studio className="h-11 w-11 rounded-full" />
                  {row.name}
                </button>
              ))}
            </div>
          </>
        )}

        {/* The muscle filter as tiles, each with a robot from it; the one chosen is cream. */}
        <div className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4">
          {tiles.map(({ g, count, demo }) => (
            <button
              key={g}
              type="button"
              aria-label={g === 'all' ? 'All' : muscleLabel(g)}
              onClick={() => setFilter(g === 'all' || filter === g ? 'all' : g)}
              className={`flex h-36 w-28 shrink-0 flex-col overflow-hidden rounded-card p-1.5 text-left ${filter === g ? 'bg-fg text-bg' : 'bg-surface text-fg active:bg-surface-2'}`}
            >
              <span className="block px-2 pt-1 text-[14px] leading-tight">{g === 'all' ? 'All' : muscleLabel(g)}</span>
              <span className={`num block px-2 text-[12px] ${filter === g ? 'text-bg/70' : 'text-muted'}`}>{count}</span>
              {demo && <ExerciseHero demo={demo} studio className="mt-auto h-[4.5rem] rounded-[1.125rem]" />}
            </button>
          ))}
        </div>

        <SectionTitle>{loading ? 'Exercises' : listHeading(list.length, status, scope)}</SectionTitle>
        {loading ? (
          <div className="py-4 text-sm text-muted">Loading…</div>
        ) : list.length === 0 ? (
          <EmptyState>{emptyText}</EmptyState>
        ) : (
          <Card>
            {visible.map((row, i) => (
              <LibraryRow key={row.key} row={row} first={i === 0} onOpenOwned={openOwned} onPreview={setPreview} />
            ))}
            {more && <MoreRows sentinelRef={sentinelRef} onMore={loadMore} />}
          </Card>
        )}
        <div className="h-6" />
      </div>

      <LibraryPreviewSheet
        row={preview}
        onClose={() => setPreview(null)}
        onAdded={(exercise) => {
          setPreview(null);
          leaveFor(`/exercises/${exercise.id}`);
        }}
      />
    </div>
  );
}
