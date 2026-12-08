import { useEffect, useMemo, useState } from 'react';
import type { LogProps } from '../App';
import { drafts, newId, store } from '../data/store';
import { windowInfo } from '../data/useClock';
import { chronological, computeBlockState, lastNote } from '../engine/block';
import { blockDay } from '../engine/schedule';
import { scoreSession } from '../engine/session';
import { type Prescription, performances, prescribe, prescribeFrom } from '../engine/strength';
import type { Entry, Exercise, PlannedExercise, Session } from '../engine/types';
import { Icon, RxTag, rankLabel, rxHint } from '../ui/components';
import { fmtDate } from './Today';

interface DraftSet {
  load: string;
  value: string;
  warmup?: boolean;
  failed?: boolean;
  /** Loaded from a saved workout: no placeholder weight, so a blank weight stays blank. */
  saved?: boolean;
}
interface DraftEntry {
  exerciseId: string;
  skipped: boolean;
  sets: DraftSet[];
  note?: string;
}
interface Draft {
  kind: 'strength';
  blockId: string;
  windowDate: string;
  entries: Record<string, DraftEntry>;
}

const num = (s: string) => (s.trim() === '' ? undefined : Number(s));

/** Turn a saved entry back into editable form. */
function toDraftEntry(e: Entry): DraftEntry {
  return {
    exerciseId: e.exerciseId,
    skipped: !!e.skipped,
    note: e.note,
    sets: e.sets.map((s) => ({
      load: s.load?.toString() ?? '',
      value: (s.reps ?? s.seconds)?.toString() ?? '',
      warmup: s.warmup,
      failed: s.failed,
      saved: true,
    })),
  };
}

export function LogStrength({ data, block, exercises, state, clock, date, existing, onClose, onDone }: LogProps) {
  const day = blockDay(block, date)!;
  // An existing session keeps the workout it was logged against.
  const templateId = existing?.templateId ?? day.template!.id;
  const template = {
    ...(block.templates[templateId] ?? day.template!),
    exercises: existing?.planned ?? day.template!.exercises,
  };
  const today = date === clock.today;
  const useDraft = today && !existing;
  const prior = useMemo(
    () => data.sessions.filter((s) => s.windowDate < date).sort(chronological),
    [data.sessions, date],
  );
  const dayState = state.days.find((d) => d.day.date === date);

  const onPlan = (p: PlannedExercise) => [p.exerciseId, ...(p.alternatives ?? [])];
  // Prescriptions only change with history, but are read several times per keystroke: cache them.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the deps reset the cache when history changes
  const rxCache = useMemo(() => new Map<string, Prescription>(), [prior, exercises]);
  const rxFor = (p: PlannedExercise, exerciseId: string): Prescription => {
    const key = `${p.id}|${exerciseId}`;
    let rx = rxCache.get(key);
    if (!rx) {
      const ex = exercises[exerciseId]!;
      rx = onPlan(p).includes(exerciseId) ? prescribeFrom(p, ex, performances(exerciseId, prior)) : prescribe(p, ex);
      rxCache.set(key, rx);
    }
    return rx;
  };
  /**
   * Placeholder weight for each draft set: the same working set's weight last time, else the
   * first set's. Warm-ups and sets from a saved workout have none. A set saved with an empty
   * weight gets this one.
   */
  const defaultLoads = (p: PlannedExercise, exerciseId: string, sets: DraftSet[]): (number | undefined)[] => {
    const rx = rxFor(p, exerciseId);
    let work = 0;
    return sets.map((s) => {
      if (s.warmup) return undefined;
      const load = rx.loads?.[work++] ?? rx.load;
      return s.saved ? undefined : load;
    });
  };
  // Weights start empty and show defaultLoads as placeholders, like the reps.
  const freshEntry = (p: PlannedExercise, exerciseId: string): DraftEntry => ({
    exerciseId,
    skipped: false,
    sets: Array.from({ length: p.sets }, () => ({ load: '', value: '' })),
  });

  const [draft, setDraft] = useState<Draft>(() => {
    if (existing) {
      const byId = Object.fromEntries(existing.entries.map((e) => [e.plannedExerciseId, e]));
      return {
        kind: 'strength',
        blockId: block.id,
        windowDate: date,
        entries: Object.fromEntries(
          template.exercises.map((p) => {
            const e = byId[p.id];
            if (e && (e.sets.length > 0 || e.skipped)) return [p.id, toDraftEntry(e)];
            // Nothing was logged for it: give it fresh set rows to fill in.
            return [p.id, { ...freshEntry(p, e?.exerciseId ?? p.exerciseId), note: e?.note }];
          }),
        ),
      };
    }
    const saved = useDraft ? drafts.load<Draft>() : undefined;
    if (saved?.kind === 'strength' && saved.blockId === block.id && saved.windowDate === date) {
      // The template may have been edited since the draft was saved.
      const entries = Object.fromEntries(
        template.exercises.map((p) => [p.id, saved.entries[p.id] ?? freshEntry(p, p.exerciseId)]),
      );
      return { ...saved, entries };
    }
    return {
      kind: 'strength',
      blockId: block.id,
      windowDate: date,
      entries: Object.fromEntries(template.exercises.map((p) => [p.id, freshEntry(p, p.exerciseId)])),
    };
  });
  useEffect(() => {
    if (useDraft) drafts.save(draft);
  }, [draft, useDraft]);

  const update = (pid: string, fn: (e: DraftEntry) => DraftEntry) =>
    setDraft((d) => ({ ...d, entries: { ...d.entries, [pid]: fn(d.entries[pid]!) } }));

  const win = windowInfo(clock, data.profile.windowStart, data.profile.windowEnd);
  // Only a new session for today is held to the window; back-filled days count as logged on time.
  const outsideWindow = existing ? !!existing.outsideWindow : today && win.state !== 'open';
  const toSession = (): Session => ({
    id: existing?.id ?? newId(),
    blockId: block.id,
    windowDate: date,
    loggedAt: existing?.loggedAt ?? new Date().toISOString(),
    stat: 'strength',
    templateId: template.id,
    planned: template.exercises,
    outsideWindow,
    entries: template.exercises.map((p): Entry => {
      const e = draft.entries[p.id]!;
      const ex = exercises[e.exerciseId]!;
      const defaults = defaultLoads(p, e.exerciseId, e.sets);
      return {
        plannedExerciseId: p.id,
        exerciseId: e.exerciseId,
        swap: onPlan(p).includes(e.exerciseId) ? 'none' : 'oneDay',
        skipped: e.skipped,
        note: e.note?.trim() || undefined,
        sets: e.sets
          .map((s, i) => ({ s, defaultLoad: defaults[i] }))
          .filter(({ s }) => num(s.value))
          .map(({ s, defaultLoad }) => {
            const flags = { warmup: s.warmup || undefined, failed: s.failed || undefined };
            // An empty weight means the placeholder weight was used.
            const load = ex.type === 'weighted_reps' ? (num(s.load) ?? defaultLoad) : undefined;
            return ex.type === 'timed_hold'
              ? { seconds: num(s.value), ...flags }
              : { reps: num(s.value), load, ...flags };
          }),
      };
    }),
  });

  const session = toSession();
  const preview = scoreSession(session, day, dayState?.stats.strength?.base ?? state.strength.base, exercises, prior);

  const finish = () => {
    store.saveSession(session);
    if (useDraft) drafts.clear();
    const others = data.sessions.filter((s) => s.id !== session.id);
    const next = computeBlockState(block, [...others, session], exercises, clock, data.profile.windowEnd);
    const gained = Math.round(next.strength.xp - state.strength.xp);
    const rankedUp = next.strength.rank > state.strength.rank;
    const past = !today || !!existing;
    onDone({
      stat: 'strength',
      title: rankedUp
        ? `Rank up! Strength ${rankLabel(next.strength.rank)}`
        : past
          ? `Saved ${fmtDate(date)}`
          : preview.tier === 'none'
            ? 'Session logged'
            : 'Workout Complete',
      body: past
        ? `Strength XP ${gained >= 0 ? '+' : ''}${gained} after recalculating`
        : preview.tier === 'none'
          ? 'Not enough for credit — window still open.'
          : `Time to rest and recover · +${gained} XP`,
    });
    onClose();
  };

  // Group consecutive superset members.
  const groups: PlannedExercise[][] = [];
  template.exercises.forEach((p) => {
    const last = groups[groups.length - 1];
    if (p.supersetGroup !== undefined && last?.[0]?.supersetGroup === p.supersetGroup) last.push(p);
    else groups.push([p]);
  });

  return (
    <div className="sheet">
      <div className="app">
        <div className="sheet-head">
          <button className="btn ghost small" onClick={onClose} aria-label="Back">
            {Icon.back(18)}
          </button>
          <h2>
            {template.name}
            {!today && <small className="note"> · {fmtDate(date)}</small>}
          </h2>
          {useDraft && (
            <button
              className="link"
              onClick={() => {
                if (confirm('Discard this workout?')) {
                  drafts.clear();
                  onClose();
                }
              }}
            >
              Discard
            </button>
          )}
        </div>
        <p className="note">
          {existing
            ? 'Editing a logged workout. XP is recalculated when you save.'
            : 'Grey numbers are what you did last time.'}{' '}
          Tap ✓ to log a set as prescribed, or type what you did. Tap a set number to mark it as a failure or remove it.
        </p>

        {groups.map((g) => {
          const cards = g.map((p) => (
            <ExerciseCard
              key={p.id}
              planned={p}
              entry={draft.entries[p.id]!}
              exercise={exercises[draft.entries[p.id]!.exerciseId]!}
              rx={rxFor(p, draft.entries[p.id]!.exerciseId)}
              options={exerciseOptions(p, exercises)}
              isSwap={!onPlan(p).includes(draft.entries[p.id]!.exerciseId)}
              prevNote={lastNote(draft.entries[p.id]!.exerciseId, prior)}
              defaultLoads={defaultLoads(p, draft.entries[p.id]!.exerciseId, draft.entries[p.id]!.sets)}
              onChange={(fn) => update(p.id, fn)}
              onSwap={(id) => update(p.id, () => freshEntry(p, id))}
            />
          ));
          return g.length > 1 ? (
            <div className="superset" key={g[0]!.id}>
              <div className="note" style={{ marginBottom: 6 }}>
                Superset — alternate sets
              </div>
              {cards}
            </div>
          ) : (
            cards
          );
        })}
      </div>
      <div className="footer-bar">
        <div className="inner">
          {outsideWindow && <div className="warn-box">Outside the workout window — this session won’t earn XP.</div>}
          <button className="btn block strength" onClick={finish} style={{ marginTop: 0 }}>
            {existing || !today ? 'Save' : 'Finish'} · {Math.round(preview.score * 100)}% ·{' '}
            {preview.tier === 'none' ? 'no credit' : `+${Math.round(preview.xp)} XP`}
          </button>
        </div>
      </div>
    </div>
  );
}

function exerciseOptions(p: PlannedExercise, exercises: Record<string, Exercise>) {
  const plannedEx = exercises[p.exerciseId]!;
  const on = [p.exerciseId, ...(p.alternatives ?? [])];
  const swaps = Object.values(exercises).filter((e) => e.pattern === plannedEx.pattern && !on.includes(e.id));
  return { on: on.map((id) => exercises[id]!), swaps };
}

function ExerciseCard({
  planned,
  entry,
  exercise,
  rx,
  options,
  isSwap,
  prevNote,
  defaultLoads,
  onChange,
  onSwap,
}: {
  planned: PlannedExercise;
  entry: DraftEntry;
  exercise: Exercise;
  rx: Prescription;
  options: { on: Exercise[]; swaps: Exercise[] };
  isSwap: boolean;
  prevNote?: { date: string; note: string };
  /** Placeholder weight per set, by index into `entry.sets`. */
  defaultLoads: (number | undefined)[];
  onChange: (fn: (e: DraftEntry) => DraftEntry) => void;
  onSwap: (id: string) => void;
}) {
  const timed = exercise.type === 'timed_hold';
  const loaded = exercise.type === 'weighted_reps';
  let workIndex = 0;
  const [menu, setMenu] = useState<number | null>(null);
  const [noteOpen, setNoteOpen] = useState(!!entry.note);

  const setField = (i: number, patch: Partial<DraftSet>) =>
    onChange((e) => ({ ...e, sets: e.sets.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  const removeSet = (i: number) => {
    onChange((e) => ({ ...e, sets: e.sets.filter((_, j) => j !== i) }));
    setMenu(null);
  };

  return (
    <div className={`card ex-card ${entry.skipped ? 'skipped' : ''}`}>
      <h3>
        {exercise.name}
        {!isSwap && <RxTag rx={rx} />}
        {isSwap && <span className="tag tag-cal">one-day swap</span>}
      </h3>
      <div className="target">
        {isSwap
          ? `Completion: ${planned.sets} × ${planned.min}${timed ? 's' : ''} — no progression bonus`
          : rxHint(planned, exercise, rx).map((line) => <div key={line}>{line}</div>)}
      </div>
      {prevNote && (
        <div className="prev-note">
          <span>Note · {fmtDate(prevNote.date)}</span>
          {prevNote.note}
        </div>
      )}

      {!entry.skipped &&
        entry.sets.map((s, i) => {
          const target = s.warmup ? undefined : rx.targets[workIndex];
          const defaultLoad = defaultLoads[i];
          const label = s.warmup ? 'W' : String(++workIndex);
          const done = s.value.trim() !== '';
          return (
            <div key={i}>
              <div className={`set-row ${s.warmup ? 'warm' : ''} ${s.failed ? 'failed' : ''}`}>
                <button
                  className="n"
                  aria-label={`Set ${label} options`}
                  aria-expanded={menu === i}
                  onClick={() => setMenu(menu === i ? null : i)}
                >
                  {label}
                  {s.failed && <small>fail</small>}
                </button>
                <div className="field">
                  <input
                    inputMode="decimal"
                    disabled={!loaded}
                    placeholder={loaded ? (defaultLoad?.toString() ?? '') : '—'}
                    value={loaded ? s.load : ''}
                    onChange={(e) => setField(i, { load: e.target.value })}
                  />
                  <span>{loaded ? 'lb' : ''}</span>
                </div>
                <div className="field">
                  <input
                    inputMode="numeric"
                    placeholder={target?.toString() ?? ''}
                    value={s.value}
                    onChange={(e) => setField(i, { value: e.target.value })}
                  />
                  <span>{timed ? 's' : 'reps'}</span>
                </div>
                <button
                  className={`check ${done ? 'on' : ''}`}
                  aria-label="Log set as prescribed"
                  onClick={() =>
                    setField(
                      i,
                      done
                        ? { value: '' }
                        : { value: String(target ?? planned.min), load: s.load || (defaultLoad?.toString() ?? '') },
                    )
                  }
                >
                  {Icon.check()}
                </button>
              </div>
              {menu === i && (
                <div className="set-menu">
                  {!s.warmup && (
                    <button
                      className={`chip ${s.failed ? 'on fail' : ''}`}
                      onClick={() => setField(i, { failed: !s.failed })}
                    >
                      {s.failed ? '✓ Failure' : 'Mark as failure'}
                    </button>
                  )}
                  <button className="chip" onClick={() => removeSet(i)}>
                    Remove set
                  </button>
                </div>
              )}
            </div>
          );
        })}

      {noteOpen && (
        <textarea
          className="ex-note"
          rows={2}
          placeholder="Note for next time (seat height, form cue, how it felt…)"
          value={entry.note ?? ''}
          onChange={(e) => onChange((x) => ({ ...x, note: e.target.value }))}
        />
      )}

      <div className="ex-tools">
        <select value={entry.exerciseId} onChange={(e) => onSwap(e.target.value)} aria-label="Exercise">
          <optgroup label="On plan">
            {options.on.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </optgroup>
          {options.swaps.length > 0 && (
            <optgroup label="Swap for today">
              {options.swaps.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        {!timed && !entry.skipped && (
          <button
            className="btn ghost small"
            onClick={() => onChange((e) => ({ ...e, sets: [{ load: '', value: '', warmup: true }, ...e.sets] }))}
          >
            + Warm-up
          </button>
        )}
        {!entry.skipped && (
          <button
            className="btn ghost small"
            onClick={() =>
              onChange((e) => ({ ...e, sets: [...e.sets, { load: e.sets.at(-1)?.load ?? '', value: '' }] }))
            }
          >
            + Set
          </button>
        )}
        {!noteOpen && (
          <button className="btn ghost small" onClick={() => setNoteOpen(true)}>
            + Note
          </button>
        )}
        <button className="btn ghost small" onClick={() => onChange((e) => ({ ...e, skipped: !e.skipped }))}>
          {entry.skipped ? 'Unskip' : 'Skip'}
        </button>
      </div>
    </div>
  );
}
