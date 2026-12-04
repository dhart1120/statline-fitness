import { useState } from 'react';
import type { AppCtx } from '../../App';
import { blockPhase, newId, store } from '../../data/store';
import { addDays } from '../../engine/dates';
import { scheduleOn } from '../../engine/schedule';
import type { Block, SlotKind, Weekday } from '../../engine/types';
import { fmtDate } from '../Today';
import { ExerciseLibrary } from './ExerciseLibrary';
import { NumStepper, PageHead } from './fields';
import { BlockActions, NewPlan, PlansList, StartPlan } from './Plans';
import { StaminaEditor } from './StaminaEditor';
import { TemplateEditor } from './TemplateEditor';

export type View =
  | { kind: 'plans' }
  | { kind: 'new' }
  | { kind: 'block'; blockId: string }
  | { kind: 'start'; blockId: string }
  | { kind: 'template'; blockId: string; id: string }
  | { kind: 'stamina'; blockId: string; weekday: Weekday }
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
const NEXT_KIND: Record<SlotKind, SlotKind> = { strength: 'stamina', stamina: 'rest', rest: 'strength' };
const KIND_LABEL: Record<SlotKind, string> = { strength: 'Lift', stamina: 'Cardio', rest: 'Rest' };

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
  if (view.kind === 'stamina') return <StaminaEditor {...bctx} weekday={view.weekday} onBack={toBlock} />;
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
  const running = from !== block.startDate;
  const { slots, rotation } = scheduleOn(block, from);
  const templates = Object.values(block.templates);
  const setSchedule = (s: Block['slots'], r: string[]) => store.setSchedule(block.id, s, r, from);

  const cycle = (wd: Weekday) => {
    const next = { ...slots, [wd]: NEXT_KIND[slots[wd]] };
    // A day turned into cardio needs targets to log against.
    if (next[wd] === 'stamina' && !block.staminaDays[wd]) {
      store.updateBlock(block.id, {
        staminaDays: { ...block.staminaDays, [wd]: { targetMin: 30, activities: ['Cardio'], checklist: [] } },
      });
    }
    setSchedule(next, rotation);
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

  const liftDays = WEEK.filter((d) => slots[d] === 'strength').length;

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

      <div className="section-label">Weekly schedule</div>
      <div className="card">
        <div className="week-grid">
          {WEEK.map((wd) => (
            <button
              key={wd}
              className={`slot k-${slots[wd]}`}
              onClick={() => cycle(wd)}
              aria-label={`${WD_SHORT[wd]}: ${KIND_LABEL[slots[wd]]}`}
            >
              <span className="wd">{WD_SHORT[wd]}</span>
              <span className="kind">{KIND_LABEL[slots[wd]]}</span>
            </button>
          ))}
        </div>
        <p className="note" style={{ marginBottom: 0 }}>
          Tap a day to switch Lift → Cardio → Rest.
          {running && ` Changes start ${fmtDate(from)}; past days keep their schedule.`}
        </p>
      </div>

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

      <div className="section-label">Lift rotation</div>
      <div className="card">
        <div className="chips">
          {rotation.map((id, i) => (
            <span className="chip on rot" key={`${id}-${i}`}>
              {block.templates[id]?.name ?? id}
              {rotation.length > 1 && (
                <button
                  className="chip-x"
                  aria-label={`Remove ${block.templates[id]?.name ?? id} from rotation`}
                  onClick={() =>
                    setSchedule(
                      slots,
                      rotation.filter((_, j) => j !== i),
                    )
                  }
                >
                  ×
                </button>
              )}
            </span>
          ))}
        </div>
        <div className="ex-tools">
          <select
            value=""
            onChange={(e) => e.target.value && setSchedule(slots, [...rotation, e.target.value])}
            aria-label="Add workout to rotation"
          >
            <option value="">+ Add to rotation</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <p className="note" style={{ marginBottom: 0 }}>
          Lift days cycle through this list in order
          {liftDays > 0 && rotation.length > 0 ? ` (${rotationPreview(rotation, liftDays, block)})` : ''}.
        </p>
      </div>

      <div className="section-label">Cardio days</div>
      <div className="card">
        {WEEK.filter((wd) => slots[wd] === 'stamina').map((wd) => {
          const s = block.staminaDays[wd];
          return (
            <button
              className="nav-row"
              key={wd}
              onClick={() => go({ kind: 'stamina', blockId: block.id, weekday: wd })}
            >
              <span>{WD_SHORT[wd]}</span>
              <span className="rx">
                {s ? `${s.targetMin}${s.maxMin ? `–${s.maxMin}` : ''} min · ${s.checklist.length} to-do` : 'Not set'} ›
              </span>
            </button>
          );
        })}
        {!WEEK.some((wd) => slots[wd] === 'stamina') && <p className="note">No cardio days in the schedule.</p>}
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

function rotationPreview(rotation: string[], liftDays: number, block: Block): string {
  const n = Math.max(liftDays * 2, rotation.length);
  const seq = Array.from(
    { length: n },
    (_, i) => block.templates[rotation[i % rotation.length]!]?.name.replace(/^Day /, '') ?? '?',
  );
  const weeks: string[] = [];
  for (let i = 0; i < seq.length; i += liftDays) weeks.push(seq.slice(i, i + liftDays).join('/'));
  return `${weeks.slice(0, 2).join(', then ')}…`;
}
