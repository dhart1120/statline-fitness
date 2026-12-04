import { useState } from 'react';
import type { AppCtx } from '../../App';
import { blockPhase, newId, store } from '../../data/store';
import { addDays } from '../../engine/dates';
import { legacyToCycle } from '../../engine/legacy';
import type { Block, Weekday } from '../../engine/types';
import { ExerciseLibrary } from './ExerciseLibrary';
import { NumStepper, PageHead } from './fields';
import { BlockActions, NewPlan, PlansList, StartPlan } from './Plans';
import { ScheduleEditor } from './ScheduleEditor';
import { StaminaEditor } from './StaminaEditor';
import { TemplateEditor } from './TemplateEditor';

export type View =
  | { kind: 'plans' }
  | { kind: 'new' }
  | { kind: 'block'; blockId: string }
  | { kind: 'start'; blockId: string }
  | { kind: 'template'; blockId: string; id: string }
  | { kind: 'stamina'; blockId: string; id: string }
  | { kind: 'library' };

export const WEEK: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const WD_SHORT: Record<Weekday, string> = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

/** Date from which schedule edits apply: day 0 before the block starts, otherwise tomorrow. */
export function scheduleEditFrom(block: Block, today: string): string {
  return block.status === 'planned' || today < block.startDate ? block.startDate : addDays(today, 1);
}

export function PlanScreen(ctx: AppCtx) {
  const [view, setView] = useState<View>({ kind: 'plans' });
  const go = (v: View) => {
    setView(v);
    window.scrollTo(0, 0);
  };
  const toPlans = () => go({ kind: 'plans' });
  const blockFor = (id: string) => ctx.data.blocks.find((b) => b.id === id);

  if (view.kind === 'new') return <NewPlan {...ctx} go={go} />;
  if (view.kind === 'library') return <ExerciseLibrary {...ctx} onBack={toPlans} />;
  if (view.kind === 'plans') return <PlansList {...ctx} go={go} />;

  const block = blockFor(view.blockId);
  if (!block) return <PlansList {...ctx} go={go} />;
  const bctx = { ...ctx, block };
  const toBlock = () => go({ kind: 'block', blockId: block.id });

  if (view.kind === 'start') return <StartPlan {...bctx} onDone={toPlans} onBack={toBlock} />;
  if (view.kind === 'template') return <TemplateEditor {...bctx} templateId={view.id} onBack={toBlock} />;
  if (view.kind === 'stamina') return <StaminaEditor {...bctx} id={view.id} onBack={toBlock} />;
  return <BlockEditor {...bctx} go={go} onBack={toPlans} />;
}

function BlockEditor({ block, clock, go, onBack, ...rest }: AppCtx & { go: (v: View) => void; onBack: () => void }) {
  const phase = blockPhase(block, clock.today);
  const past = phase === 'completed' || phase === 'ended_early';
  if (past) {
    return (
      <>
        <PageHead title={block.name} onBack={onBack} />
        <BlockActions {...rest} block={block} clock={clock} go={go} />
      </>
    );
  }
  return <Overview {...rest} block={block} clock={clock} go={go} onBack={onBack} />;
}

function Overview({ block, clock, go, onBack, ...rest }: AppCtx & { go: (v: View) => void; onBack: () => void }) {
  const from = scheduleEditFrom(block, clock.today);
  const templates = Object.values(block.templates);
  const cardio = Object.values(legacyToCycle(block).cardioWorkouts ?? {});

  const addCardio = () => {
    const id = newId();
    store.saveCardioWorkout(block.id, { id, name: 'New cardio', targetMin: 30, activities: ['Cardio'], checklist: [] });
    go({ kind: 'stamina', blockId: block.id, id });
  };

  const addTemplate = () => {
    const used = new Set(Object.keys(block.templates));
    const letter = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((l) => !used.has(l)) ?? newId().slice(0, 4);
    store.updateBlock(block.id, {
      templates: { ...block.templates, [letter]: { id: letter, name: `Day ${letter}`, exercises: [] } },
    });
    go({ kind: 'template', blockId: block.id, id: letter });
  };

  const weeks = block.weeks;
  const setWeeks = (n: number) => {
    const effort = Array.from({ length: n }, (_, i) => block.weeklyEffort[i] ?? block.weeklyEffort.at(-1) ?? 2);
    store.updateBlock(block.id, { weeks: n, weeklyEffort: effort });
  };

  return (
    <>
      <PageHead
        title={
          <input
            className="title-input"
            value={block.name}
            aria-label="Plan name"
            onChange={(e) => store.updateBlock(block.id, { name: e.target.value })}
          />
        }
        onBack={onBack}
      />
      <BlockActions {...rest} block={block} clock={clock} go={go} />

      <div className="section-label">Schedule</div>
      <ScheduleEditor block={block} today={clock.today} from={from} />

      <div className="section-label">Workouts</div>
      <div className="card">
        {templates.map((t) => (
          <button className="nav-row" key={t.id} onClick={() => go({ kind: 'template', blockId: block.id, id: t.id })}>
            <span>{t.name}</span>
            <span className="rx">{t.exercises.length} exercises ›</span>
          </button>
        ))}
        <button className="btn ghost small" style={{ marginTop: 10 }} onClick={addTemplate}>
          + New workout
        </button>
      </div>

      <div className="section-label">Cardio workouts</div>
      <div className="card">
        {cardio.map((c) => (
          <button className="nav-row" key={c.id} onClick={() => go({ kind: 'stamina', blockId: block.id, id: c.id })}>
            <span>{c.name}</span>
            <span className="rx">
              {c.targetMin}
              {c.maxMin ? `–${c.maxMin}` : ''} min · {c.checklist.length} to-do ›
            </span>
          </button>
        ))}
        <button className="btn ghost small" style={{ marginTop: 10 }} onClick={addCardio}>
          + New cardio workout
        </button>
      </div>

      <div className="section-label">Length &amp; effort</div>
      <div className="card">
        <div className="form-row">
          <label htmlFor="planweeks">Length</label>
          <NumStepper id="planweeks" label="Weeks" value={weeks} min={1} max={16} onChange={setWeeks} suffix="wk" />
        </div>
        <div className="form-row stacked">
          <span id="rirlabel" className="label">
            Reps in reserve
            <small className="note" style={{ display: 'block' }}>
              Target effort by week
            </small>
          </span>
          <fieldset className="rir-grid" aria-labelledby="rirlabel">
            {block.weeklyEffort.slice(0, weeks).map((r, i) => (
              <label key={i} className="rir">
                <span>W{i + 1}</span>
                <input
                  inputMode="numeric"
                  value={r}
                  aria-label={`Week ${i + 1} reps in reserve`}
                  onChange={(e) => {
                    const v = Number(e.target.value.replace(/\D/g, '') || 0);
                    store.updateBlock(block.id, { weeklyEffort: block.weeklyEffort.map((x, j) => (j === i ? v : x)) });
                  }}
                />
              </label>
            ))}
          </fieldset>
        </div>
      </div>
    </>
  );
}
