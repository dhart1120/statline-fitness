import { useState } from 'react';
import type { AppCtx } from '../../App';
import { newId, store } from '../../data/store';
import type { Exercise, MovementPattern, PlannedExercise, Template } from '../../engine/types';
import { NumStepper, PageHead, Toggle } from './fields';

export const PATTERN_LABEL: Record<MovementPattern, string> = {
  squat: 'Squat',
  hinge: 'Hinge',
  lunge: 'Lunge',
  h_push: 'Horizontal push',
  h_pull: 'Horizontal pull',
  v_push: 'Vertical push',
  v_pull: 'Vertical pull',
  core: 'Core',
  arms: 'Arms',
};

/** <optgroup>s of exercises grouped by movement pattern. */
export function ExerciseOptions({ exercises }: { exercises: Exercise[] }) {
  const groups = Object.keys(PATTERN_LABEL) as MovementPattern[];
  return (
    <>
      {groups.map((g) => {
        const list = exercises.filter((e) => e.pattern === g).sort((a, b) => a.name.localeCompare(b.name));
        return list.length === 0 ? null : (
          <optgroup key={g} label={PATTERN_LABEL[g]}>
            {list.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </optgroup>
        );
      })}
    </>
  );
}

/**
 * Join or split the superset link between exercise i and i+1. Groups stay contiguous, and a
 * group left with a single member is dissolved.
 */
export function setSuperset(list: PlannedExercise[], i: number, on: boolean): PlannedExercise[] {
  const out = list.map((x) => ({ ...x }));
  const a = out[i]!;
  const b = out[i + 1]!;
  if (on) {
    const g = a.supersetGroup ?? b.supersetGroup ?? Math.max(0, ...out.map((x) => x.supersetGroup ?? 0)) + 1;
    const old = b.supersetGroup;
    a.supersetGroup = g;
    // Pull b (and anything already grouped with it after i) into a's group.
    for (let j = i + 1; j < out.length && (j === i + 1 || (old !== undefined && out[j]!.supersetGroup === old)); j++) {
      out[j]!.supersetGroup = g;
    }
  } else if (a.supersetGroup !== undefined && a.supersetGroup === b.supersetGroup) {
    const g = a.supersetGroup;
    const fresh = Math.max(0, ...out.map((x) => x.supersetGroup ?? 0)) + 1;
    for (let j = i + 1; j < out.length && out[j]!.supersetGroup === g; j++) out[j]!.supersetGroup = fresh;
  }
  // Dissolve singleton groups.
  const counts = new Map<number, number>();
  for (const x of out) {
    if (x.supersetGroup !== undefined) counts.set(x.supersetGroup, (counts.get(x.supersetGroup) ?? 0) + 1);
  }
  return out.map((x) =>
    x.supersetGroup !== undefined && counts.get(x.supersetGroup) === 1 ? { ...x, supersetGroup: undefined } : x,
  );
}

function defaultsFor(ex: Exercise): Pick<PlannedExercise, 'sets' | 'min' | 'max'> {
  if (ex.type === 'timed_hold') return { sets: 2, min: 30, max: 45 };
  if (ex.type === 'bodyweight_reps') return { sets: 2, min: 10, max: 15 };
  return { sets: 3, min: 8, max: 12 };
}

export function TemplateEditor({
  block,
  data,
  templateId,
  onBack,
}: AppCtx & { templateId: string; onBack: () => void }) {
  const template = block.templates[templateId];
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) =>
    setOpen((o) => {
      const next = new Set(o);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  if (!template) {
    return (
      <>
        <PageHead title="Workout" onBack={onBack} />
        <p className="note">This workout no longer exists.</p>
      </>
    );
  }
  const library = data.exercises;
  const byId = Object.fromEntries(library.map((e) => [e.id, e]));

  const save = (t: Template) => store.updateBlock(block.id, { templates: { ...block.templates, [t.id]: t } });
  const setExercises = (exercises: PlannedExercise[]) => save({ ...template, exercises });
  const patch = (id: string, p: Partial<PlannedExercise>) =>
    setExercises(template.exercises.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const move = (i: number, d: number) => {
    const list = [...template.exercises];
    const [item] = list.splice(i, 1);
    list.splice(i + d, 0, item!);
    setExercises(list);
  };
  const add = (exerciseId: string) => {
    const ex = byId[exerciseId];
    if (!ex) return;
    const id = newId();
    setExercises([...template.exercises, { id, exerciseId, ...defaultsFor(ex) }]);
    setOpen((o) => new Set(o).add(id));
  };

  // Is this template referenced by any schedule (past or future)? Then it can't be deleted.
  const inUse =
    block.rotation.includes(templateId) || (block.scheduleChanges ?? []).some((c) => c.rotation?.includes(templateId));

  return (
    <>
      <PageHead
        title={
          <input
            className="title-input"
            value={template.name}
            aria-label="Workout name"
            onChange={(e) => save({ ...template, name: e.target.value })}
          />
        }
        onBack={onBack}
      />
      <p className="note">Changes apply to future sessions. Logged workouts keep the plan they were done with.</p>

      {template.exercises.map((p, i) => {
        const ex = byId[p.exerciseId];
        const timed = ex?.type === 'timed_hold';
        const samePattern = library.filter((e) => ex && e.pattern === ex.pattern && e.id !== ex.id);
        const nextInGroup = template.exercises[i + 1];
        const supersetWithNext = p.supersetGroup !== undefined && nextInGroup?.supersetGroup === p.supersetGroup;
        const inSuperset =
          supersetWithNext ||
          (i > 0 && p.supersetGroup !== undefined && template.exercises[i - 1]?.supersetGroup === p.supersetGroup);
        const isOpen = open.has(p.id);
        const range = `${p.min}${p.max !== p.min ? `–${p.max}` : ''}${timed ? 's' : ''}`;
        return (
          <div className={`card edit-card ${isOpen ? 'open' : ''}`} key={p.id}>
            <div className="edit-head">
              <span className="order">{i + 1}</span>
              <button className="edit-title" onClick={() => toggle(p.id)} aria-expanded={isOpen}>
                <span className="name">{ex?.name ?? 'Unknown exercise'}</span>
                <span className="summary">
                  {p.sets} × {range}
                  {inSuperset && ' · superset'}
                  {p.alternatives?.length ? ` · ${p.alternatives.length} alt` : ''}
                </span>
              </button>
              <div className="move">
                <button className="btn ghost small" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                  ↑
                </button>
                <button
                  className="btn ghost small"
                  disabled={i === template.exercises.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label="Move down"
                >
                  ↓
                </button>
                <button
                  className="btn ghost small chevron"
                  onClick={() => toggle(p.id)}
                  aria-label={isOpen ? 'Collapse' : 'Expand'}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ transform: isOpen ? 'rotate(180deg)' : undefined, transition: 'transform .15s' }}
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
              </div>
            </div>

            {isOpen && (
              <>
                <div className="form-row">
                  <label htmlFor={`${p.id}-exercise`}>Exercise</label>
                  <select
                    id={`${p.id}-exercise`}
                    value={p.exerciseId}
                    onChange={(e) => patch(p.id, { exerciseId: e.target.value, alternatives: [] })}
                  >
                    <ExerciseOptions exercises={library} />
                  </select>
                </div>

                <div className="form-row">
                  <label htmlFor={`${p.id}-sets`}>Sets</label>
                  <NumStepper
                    id={`${p.id}-sets`}
                    label="Sets"
                    value={p.sets}
                    min={1}
                    max={10}
                    onChange={(v) => patch(p.id, { sets: v })}
                  />
                </div>
                <div className="form-row">
                  <label htmlFor={`${p.id}-min`}>{timed ? 'Seconds' : 'Reps'} — low</label>
                  <NumStepper
                    id={`${p.id}-min`}
                    label="Range low"
                    value={p.min}
                    min={1}
                    max={timed ? 600 : 100}
                    step={timed ? 5 : 1}
                    onChange={(v) => patch(p.id, { min: v, max: Math.max(v, p.max) })}
                  />
                </div>
                <div className="form-row">
                  <label htmlFor={`${p.id}-max`}>{timed ? 'Seconds' : 'Reps'} — high</label>
                  <NumStepper
                    id={`${p.id}-max`}
                    label="Range high"
                    value={p.max}
                    min={1}
                    max={timed ? 600 : 100}
                    step={timed ? 5 : 1}
                    onChange={(v) => patch(p.id, { max: v, min: Math.min(v, p.min) })}
                  />
                </div>
                <div className="form-row">
                  <label htmlFor={`${p.id}-rampup`}>Ramp-up sets prompt</label>
                  <Toggle
                    id={`${p.id}-rampup`}
                    label="Ramp-up"
                    on={!!p.rampUp}
                    onChange={(v) => patch(p.id, { rampUp: v || undefined })}
                  />
                </div>
                {nextInGroup && (
                  <div className="form-row">
                    <label htmlFor={`${p.id}-superset`}>Superset with next</label>
                    <Toggle
                      id={`${p.id}-superset`}
                      label="Superset with next"
                      on={supersetWithNext}
                      onChange={(v) => setExercises(setSuperset(template.exercises, i, v))}
                    />
                  </div>
                )}
                {samePattern.length > 0 && (
                  <div className="alt-block">
                    <div className="note">Also counts as on-plan (alternatives)</div>
                    <div className="chips">
                      {samePattern.map((e) => {
                        const on = p.alternatives?.includes(e.id) ?? false;
                        return (
                          <button
                            key={e.id}
                            className={`chip ${on ? 'on alt' : ''}`}
                            onClick={() =>
                              patch(p.id, {
                                alternatives: on
                                  ? p.alternatives!.filter((a) => a !== e.id)
                                  : [...(p.alternatives ?? []), e.id],
                              })
                            }
                          >
                            {e.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <button
                  className="link danger"
                  onClick={() => setExercises(template.exercises.filter((x) => x.id !== p.id))}
                >
                  Remove from workout
                </button>
              </>
            )}
          </div>
        );
      })}

      <div className="card">
        <select value="" onChange={(e) => add(e.target.value)} aria-label="Add exercise" style={{ width: '100%' }}>
          <option value="">+ Add exercise</option>
          <ExerciseOptions exercises={library} />
        </select>
      </div>

      <div className="card">
        {inUse ? (
          <p className="note" style={{ margin: 0 }}>
            This workout is part of the block’s rotation, so it can’t be deleted. Remove it from the rotation before the
            block starts to delete it.
          </p>
        ) : (
          <button
            className="link danger"
            onClick={() => {
              if (!confirm(`Delete ${template.name}?`)) return;
              const { [templateId]: _gone, ...rest } = block.templates;
              store.updateBlock(block.id, { templates: rest });
              onBack();
            }}
          >
            Delete workout
          </button>
        )}
      </div>
    </>
  );
}
