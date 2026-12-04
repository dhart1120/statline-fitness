import { useState } from 'react';
import type { AppCtx } from '../../App';
import { newId, store } from '../../data/store';
import type { Equipment, Exercise, ExerciseType, MovementPattern } from '../../engine/types';
import { NumStepper, PageHead, Toggle } from './fields';
import { PATTERN_LABEL } from './TemplateEditor';

const TYPE_LABEL: Record<ExerciseType, string> = {
  weighted_reps: 'Weight × reps',
  bodyweight_reps: 'Bodyweight reps',
  timed_hold: 'Timed hold',
};
const EQUIPMENT: Equipment[] = ['dumbbell', 'barbell', 'machine', 'cable', 'kettlebell', 'bodyweight'];

export function ExerciseLibrary({ data, block, onBack }: AppCtx & { onBack: () => void }) {
  const [editing, setEditing] = useState<Exercise | null>(null);

  if (editing) {
    return (
      <ExerciseForm
        initial={editing}
        isNew={!data.exercises.some((e) => e.id === editing.id)}
        usedBy={usage(editing.id, data, block)}
        onDone={() => {
          setEditing(null);
          window.scrollTo(0, 0);
        }}
      />
    );
  }

  const patterns = Object.keys(PATTERN_LABEL) as MovementPattern[];
  return (
    <>
      <PageHead
        title="Exercise library"
        onBack={onBack}
        right={
          <button
            className="btn small strength"
            onClick={() =>
              setEditing({
                id: newId(),
                name: '',
                type: 'weighted_reps',
                equipment: 'dumbbell',
                pattern: 'h_push',
                increment: 5,
              })
            }
          >
            + New
          </button>
        }
      />
      {patterns.map((g) => {
        const list = data.exercises.filter((e) => e.pattern === g).sort((a, b) => a.name.localeCompare(b.name));
        if (list.length === 0) return null;
        return (
          <div key={g}>
            <div className="section-label">{PATTERN_LABEL[g]}</div>
            <div className="card">
              {list.map((e) => (
                <button className="nav-row" key={e.id} onClick={() => setEditing(e)}>
                  <span>{e.name}</span>
                  <span className="rx">
                    {e.equipment}
                    {e.maxLoad ? ` · max ${e.maxLoad}` : ''} ›
                  </span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** Where an exercise is referenced — used to block deleting it. */
function usage(id: string, data: AppCtx['data'], block: AppCtx['block']): string | null {
  const inTemplate = Object.values(block.templates).find((t) =>
    t.exercises.some((p) => p.exerciseId === id || p.alternatives?.includes(id)),
  );
  if (inTemplate) return `Used in ${inTemplate.name}`;
  if (data.sessions.some((s) => s.entries.some((e) => e.exerciseId === id))) return 'Used in logged workouts';
  return null;
}

function ExerciseForm({
  initial,
  isNew,
  usedBy,
  onDone,
}: {
  initial: Exercise;
  isNew: boolean;
  usedBy: string | null;
  onDone: () => void;
}) {
  const [ex, setEx] = useState<Exercise>(initial);
  const set = (p: Partial<Exercise>) => setEx((e) => ({ ...e, ...p }));
  const valid = ex.name.trim().length > 0;

  const save = () => {
    store.saveExercise({ ...ex, name: ex.name.trim(), perHand: ex.equipment === 'dumbbell' ? ex.perHand : undefined });
    onDone();
  };

  return (
    <>
      <PageHead title={isNew ? 'New exercise' : 'Edit exercise'} onBack={onDone} />
      <div className="card">
        <div className="form-row">
          <label htmlFor="exname">Name</label>
          <input
            id="exname"
            value={ex.name}
            placeholder="e.g. Incline DB press"
            style={{ width: 200 }}
            onChange={(e) => set({ name: e.target.value })}
          />
        </div>
        <div className="form-row">
          <label htmlFor="extype">Logged as</label>
          <select
            id="extype"
            value={ex.type}
            onChange={(e) => {
              const type = e.target.value as ExerciseType;
              set({
                type,
                increment: type === 'timed_hold' ? 5 : type === 'bodyweight_reps' ? 1 : ex.increment,
                maxLoad: type === 'weighted_reps' ? ex.maxLoad : undefined,
              });
            }}
          >
            {(Object.keys(TYPE_LABEL) as ExerciseType[]).map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label htmlFor="exeq">Equipment</label>
          <select id="exeq" value={ex.equipment} onChange={(e) => set({ equipment: e.target.value as Equipment })}>
            {EQUIPMENT.map((q) => (
              <option key={q} value={q}>
                {q[0]!.toUpperCase() + q.slice(1)}
              </option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label htmlFor="expat">
            Movement
            <small className="note" style={{ display: 'block' }}>
              Used to suggest swaps
            </small>
          </label>
          <select id="expat" value={ex.pattern} onChange={(e) => set({ pattern: e.target.value as MovementPattern })}>
            {(Object.keys(PATTERN_LABEL) as MovementPattern[]).map((g) => (
              <option key={g} value={g}>
                {PATTERN_LABEL[g]}
              </option>
            ))}
          </select>
        </div>
        {ex.type === 'weighted_reps' && ex.equipment === 'dumbbell' && (
          <div className="form-row">
            <label htmlFor="experhand">Weight is per hand</label>
            <Toggle
              id="experhand"
              label="Per hand"
              on={!!ex.perHand}
              onChange={(v) => set({ perHand: v || undefined })}
            />
          </div>
        )}
        {ex.type === 'weighted_reps' && (
          <div className="form-row">
            <label htmlFor="exmax">
              Heaviest available (lb)
              <small className="note" style={{ display: 'block' }}>
                Optional — switches to rep progression at max
              </small>
            </label>
            <input
              id="exmax"
              inputMode="numeric"
              value={ex.maxLoad ?? ''}
              placeholder="none"
              onChange={(e) => set({ maxLoad: e.target.value ? Number(e.target.value.replace(/\D/g, '')) : undefined })}
            />
          </div>
        )}
        {ex.type === 'timed_hold' && (
          <div className="form-row">
            <label htmlFor="exstep">Progress step</label>
            <NumStepper
              id="exstep"
              label="Seconds per step"
              value={ex.increment}
              min={1}
              max={60}
              suffix="s"
              onChange={(v) => set({ increment: v })}
            />
          </div>
        )}
      </div>

      <button className="btn block strength" disabled={!valid} onClick={save}>
        {isNew ? 'Add exercise' : 'Save'}
      </button>

      {!isNew && (
        <div className="card" style={{ marginTop: 16 }}>
          {usedBy ? (
            <p className="note" style={{ margin: 0 }}>
              {usedBy}, so it can’t be deleted.
            </p>
          ) : (
            <button
              className="link danger"
              onClick={() => {
                if (!confirm(`Delete ${initial.name}?`)) return;
                store.deleteExercise(initial.id);
                onDone();
              }}
            >
              Delete exercise
            </button>
          )}
        </div>
      )}
    </>
  );
}
