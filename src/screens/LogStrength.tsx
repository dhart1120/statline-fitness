import { useEffect, useMemo, useState } from 'react';
import type { AppCtx, ToastMsg } from '../App';
import { chronological, computeBlockState } from '../engine/block';
import { blockDay } from '../engine/schedule';
import { scoreSession } from '../engine/session';
import { lastPerformance, prescribe, type Prescription } from '../engine/strength';
import type { Entry, Exercise, PlannedExercise, Session } from '../engine/types';
import { drafts, newId, store } from '../data/store';
import { windowInfo } from '../data/useClock';
import { Icon, RxTag, rankLabel, rxHint } from '../ui/components';

interface DraftSet {
  load: string;
  value: string;
  warmup?: boolean;
}
interface DraftEntry {
  exerciseId: string;
  skipped: boolean;
  sets: DraftSet[];
}
interface Draft {
  kind: 'strength';
  blockId: string;
  windowDate: string;
  entries: Record<string, DraftEntry>;
}

const num = (s: string) => (s.trim() === '' ? undefined : Number(s));

export function LogStrength({
  data,
  block,
  exercises,
  state,
  clock,
  onClose,
  onDone,
}: AppCtx & { onClose: () => void; onDone: (t: ToastMsg) => void }) {
  const day = blockDay(block, clock.today)!;
  const template = day.template!;
  const prior = useMemo(
    () => data.sessions.filter((s) => s.blockId === block.id && s.windowDate < clock.today).sort(chronological),
    [data.sessions, block.id, clock.today],
  );

  const onPlan = (p: PlannedExercise) => [p.exerciseId, ...(p.alternatives ?? [])];
  const rxFor = (p: PlannedExercise, exerciseId: string): Prescription => {
    const ex = exercises[exerciseId]!;
    return onPlan(p).includes(exerciseId) ? prescribe(p, ex, lastPerformance(exerciseId, prior)) : prescribe(p, ex);
  };
  const freshEntry = (p: PlannedExercise, exerciseId: string): DraftEntry => {
    const rx = rxFor(p, exerciseId);
    return {
      exerciseId,
      skipped: false,
      sets: Array.from({ length: p.sets }, () => ({ load: rx.load?.toString() ?? '', value: '' })),
    };
  };

  const [draft, setDraft] = useState<Draft>(() => {
    const saved = drafts.load<Draft>();
    if (saved?.kind === 'strength' && saved.blockId === block.id && saved.windowDate === clock.today) {
      // The template may have been edited since the draft was saved.
      const entries = Object.fromEntries(
        template.exercises.map((p) => [p.id, saved.entries[p.id] ?? freshEntry(p, p.exerciseId)]),
      );
      return { ...saved, entries };
    }
    return {
      kind: 'strength',
      blockId: block.id,
      windowDate: clock.today,
      entries: Object.fromEntries(template.exercises.map((p) => [p.id, freshEntry(p, p.exerciseId)])),
    };
  });
  useEffect(() => drafts.save(draft), [draft]);

  const update = (pid: string, fn: (e: DraftEntry) => DraftEntry) =>
    setDraft((d) => ({ ...d, entries: { ...d.entries, [pid]: fn(d.entries[pid]!) } }));

  const toSession = (): Session => ({
    id: newId(),
    blockId: block.id,
    windowDate: clock.today,
    loggedAt: new Date().toISOString(),
    stat: 'strength',
    templateId: template.id,
    planned: template.exercises,
    outsideWindow: windowInfo(clock, data.profile.windowStart, data.profile.windowEnd).state !== 'open',
    entries: template.exercises.map((p): Entry => {
      const e = draft.entries[p.id]!;
      const ex = exercises[e.exerciseId]!;
      return {
        plannedExerciseId: p.id,
        exerciseId: e.exerciseId,
        swap: onPlan(p).includes(e.exerciseId) ? 'none' : 'oneDay',
        skipped: e.skipped,
        sets: e.sets
          .filter((s) => num(s.value))
          .map((s) =>
            ex.type === 'timed_hold'
              ? { seconds: num(s.value), warmup: s.warmup }
              : { reps: num(s.value), load: ex.type === 'weighted_reps' ? num(s.load) : undefined, warmup: s.warmup },
          ),
      };
    }),
  });

  const session = toSession();
  const preview = scoreSession(session, day, state.strength.base, exercises, prior);
  const win = windowInfo(clock, data.profile.windowStart, data.profile.windowEnd);

  const finish = () => {
    store.saveSession(session);
    drafts.clear();
    const next = computeBlockState(block, [...data.sessions, session], exercises, clock, data.profile.windowEnd);
    const gained = Math.round(next.strength.xp - state.strength.xp);
    const rankedUp = next.strength.rank > state.strength.rank;
    onDone({
      stat: 'strength',
      title: rankedUp ? `Rank up! Strength ${rankLabel(next.strength.rank)}` : preview.tier === 'none' ? 'Session logged' : 'Workout Complete',
      body: preview.tier === 'none' ? 'Not enough for credit — window still open.' : `Time to rest and recover · +${gained} XP`,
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
          <h2>{template.name}</h2>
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
        </div>
        <p className="note">Pre-filled with today’s targets. Tap ✓ to log a set as prescribed, or type what you did.</p>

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
              onChange={(fn) => update(p.id, fn)}
              onSwap={(id) => update(p.id, () => freshEntry(p, id))}
            />
          ));
          return g.length > 1 ? (
            <div className="superset" key={g[0]!.id}>
              <div className="note" style={{ marginBottom: 6 }}>Superset — alternate sets</div>
              {cards}
            </div>
          ) : (
            cards
          );
        })}
      </div>
      <div className="footer-bar">
        <div className="inner">
          {win.state !== 'open' && <div className="warn-box">Outside the workout window — this session won’t earn XP.</div>}
          <button className="btn block strength" onClick={finish} style={{ marginTop: 0 }}>
            Finish · {Math.round(preview.score * 100)}% · {preview.tier === 'none' ? 'no credit' : `+${Math.round(preview.xp)} XP`}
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
  onChange,
  onSwap,
}: {
  planned: PlannedExercise;
  entry: DraftEntry;
  exercise: Exercise;
  rx: Prescription;
  options: { on: Exercise[]; swaps: Exercise[] };
  isSwap: boolean;
  onChange: (fn: (e: DraftEntry) => DraftEntry) => void;
  onSwap: (id: string) => void;
}) {
  const timed = exercise.type === 'timed_hold';
  const loaded = exercise.type === 'weighted_reps';
  let workIndex = 0;

  const setField = (i: number, patch: Partial<DraftSet>) =>
    onChange((e) => ({ ...e, sets: e.sets.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));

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
          : rxHint(planned, exercise, rx)}
      </div>

      {!entry.skipped &&
        entry.sets.map((s, i) => {
          const target = s.warmup ? undefined : rx.targets[workIndex];
          const label = s.warmup ? 'W' : String(++workIndex);
          const done = s.value.trim() !== '';
          return (
            <div className={`set-row ${s.warmup ? 'warm' : ''}`} key={i}>
              <div className="n">{label}</div>
              <div className="field">
                <input
                  inputMode="decimal"
                  disabled={!loaded}
                  placeholder={loaded ? (rx.load?.toString() ?? '') : '—'}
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
                  setField(i, done ? { value: '' } : { value: String(target ?? planned.min), load: s.load || (rx.load?.toString() ?? '') })
                }
              >
                {Icon.check()}
              </button>
            </div>
          );
        })}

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
        {planned.rampUp && !entry.skipped && (
          <button
            className="btn ghost small"
            onClick={() => onChange((e) => ({ ...e, sets: [{ load: '', value: '', warmup: true }, ...e.sets] }))}
          >
            + warm-up
          </button>
        )}
        {!entry.skipped && (
          <button className="btn ghost small" onClick={() => onChange((e) => ({ ...e, sets: [...e.sets, { load: e.sets.at(-1)?.load ?? '', value: '' }] }))}>
            + set
          </button>
        )}
        <button className="btn ghost small" onClick={() => onChange((e) => ({ ...e, skipped: !e.skipped }))}>
          {entry.skipped ? 'Unskip' : 'Skip'}
        </button>
      </div>
    </div>
  );
}
