import { useState } from 'react';
import type { AppCtx } from '../App';
import { computeBlockState, exerciseHistory, type DayResult, type StatState } from '../engine/block';
import { EXPECTED_XP, RANK_THRESHOLDS } from '../engine/constants';
import { store } from '../data/store';
import { Icon, rankLabel } from '../ui/components';
import { PATTERN_LABEL } from './plan/TemplateEditor';
import type { Exercise, LoggedSet, MovementPattern } from '../engine/types';
import { fmtDate } from './Today';

const STATUS_LABEL: Record<DayResult['status'], string> = {
  full: 'Complete',
  partial: 'Partial credit',
  missed: 'Missed',
  open: 'Window open',
  upcoming: 'Upcoming',
  rest: 'Rest day',
};

const WD = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WD_INDEX: Record<string, number> = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };

export function HistoryScreen(ctx: AppCtx) {
  const { data, clock, exercises } = ctx;
  const [mode, setMode] = useState<'calendar' | 'exercises'>('calendar');
  const [blockId, setBlockId] = useState(ctx.block.id);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [exerciseId, setExerciseId] = useState<string | null>(null);
  const scrollTop = () => window.scrollTo(0, 0);

  const started = data.blocks.filter((b) => b.status !== 'planned').sort((a, b) => b.startDate.localeCompare(a.startDate));
  const block = started.find((b) => b.id === blockId) ?? ctx.block;
  const state = block.id === ctx.block.id ? ctx.state : computeBlockState(block, data.sessions, exercises, clock, data.profile.windowEnd);
  const selected = selectedDate ? state.days.find((d) => d.day.date === selectedDate) : undefined;

  if (selected) return <DayDetail d={selected} exercises={exercises} onClose={() => { setSelectedDate(null); scrollTop(); }} />;
  if (exerciseId && exercises[exerciseId]) {
    return <ExerciseHistory ctx={ctx} exercise={exercises[exerciseId]!} onBack={() => { setExerciseId(null); scrollTop(); }} />;
  }

  const header = (
    <>
      <header className="header">
        <h1>History</h1>
      </header>
      <div className="segmented">
        <button className={mode === 'calendar' ? 'on' : ''} onClick={() => setMode('calendar')}>Calendar</button>
        <button className={mode === 'exercises' ? 'on' : ''} onClick={() => setMode('exercises')}>Exercises</button>
      </div>
    </>
  );

  if (mode === 'exercises') {
    return (
      <>
        {header}
        <ExerciseList ctx={ctx} onOpen={(id) => { setExerciseId(id); scrollTop(); }} />
      </>
    );
  }

  // Align the grid to Monday-start weeks.
  const lead = state.days[0] ? WD_INDEX[state.days[0].day.weekday]! : 0;
  const cells: (DayResult | null)[] = [...Array(lead).fill(null), ...state.days];

  return (
    <>
      {header}
      <div className="card">
        {started.length > 1 ? (
          <select value={block.id} onChange={(e) => setBlockId(e.target.value)} aria-label="Plan" style={{ width: '100%' }}>
            {started.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} · {fmtDate(b.startDate)}
              </option>
            ))}
          </select>
        ) : (
          <b>{block.name}</b>
        )}
        <p className="note" style={{ marginBottom: 0 }}>
          {fmtDate(block.startDate)} · {block.weeks} weeks{block.endedOn ? ` · ended early ${fmtDate(block.endedOn)}` : ''}
        </p>
      </div>

      <div className="card">
        <XpTrack label="Strength" color="var(--strength)" s={state.strength} />
        <XpTrack label="Cardio" color="var(--stamina)" s={state.stamina} />
        <p className="note" style={{ margin: 0 }}>Hit 900 XP (90% of the plan) to finish the block at 4/4.</p>
      </div>

      <div className="card">
        <div className="cal" style={{ marginBottom: 6 }}>
          {WD.map((d, i) => (
            <div className="wd" key={i}>
              {d}
            </div>
          ))}
        </div>
        <div className="cal">
          {cells.map((c, i) =>
            c ? (
              <button
                key={c.day.date}
                className={`day k-${c.day.kind} s-${c.status} ${c.day.date === clock.today ? 'today' : ''}`}
                onClick={() => { setSelectedDate(c.day.date); scrollTop(); }}
              >
                {Number(c.day.date.slice(8))}
                {c.day.kind !== 'rest' && <span className="dot" />}
              </button>
            ) : (
              <div key={`pad${i}`} className="day out" />
            ),
          )}
        </div>
        <div className="legend">
          <span><i style={{ background: 'var(--strength)' }} />Strength</span>
          <span><i style={{ background: 'var(--stamina)' }} />Cardio</span>
          <span><i style={{ boxShadow: 'inset 0 0 0 2px var(--warn)' }} />Partial</span>
          <span><i style={{ background: '#3a1f22' }} />Missed</span>
        </div>
      </div>
    </>
  );
}

function XpTrack({ label, color, s }: { label: string; color: string; s: StatState }) {
  const max = EXPECTED_XP * 1.1;
  return (
    <div>
      <div className="detail-row" style={{ padding: 0 }}>
        <span style={{ color, fontWeight: 600 }}>
          {label} · {rankLabel(s.rank)}
        </span>
        <span>{Math.round(s.xp)} XP</span>
      </div>
      <div className="xp-track">
        <div className="fill" style={{ width: `${Math.min(100, (s.xp / max) * 100)}%`, background: color }} />
        {RANK_THRESHOLDS.slice(1).map((t, i) => (
          <div className="tick" key={t} style={{ left: `${(t / max) * 100}%` }}>
            <span>{i + 2}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function DayDetail({ d, exercises, onClose }: { d: DayResult; exercises: AppCtx['exercises']; onClose: () => void }) {
  const best = d.best;
  return (
    <>
      <div className="sheet-head">
        <button className="btn ghost small" onClick={onClose} aria-label="Back to history">
          {Icon.back(18)}
        </button>
        <h2>
          {fmtDate(d.day.date)} · {d.day.kind === 'rest' ? 'Rest' : d.day.template?.name ?? 'Cardio'}
        </h2>
      </div>
      <div className="card">
        <div className="detail-row">
          <span>Status</span>
          <span>{STATUS_LABEL[d.status]}</span>
        </div>
        {d.xp !== 0 && (
          <div className="detail-row">
            <span>XP</span>
            <span>
              {d.xp > 0 ? '+' : ''}
              {Math.round(d.xp)}
            </span>
          </div>
        )}
        {best && (
          <>
            <div className="detail-row">
              <span>Score</span>
              <span>
                {Math.round(best.result.score * 100)}% · bonus {Math.round(best.result.bonus * 100)}%
              </span>
            </div>
            {best.session.cardio && (
              <div className="detail-row">
                <span>{best.session.cardio.activity}</span>
                <span>{best.session.cardio.minutes} min</span>
              </div>
            )}
            {best.session.entries.map((e) => (
              <div className="detail-row" key={e.plannedExerciseId}>
                <span>
                  {exercises[e.exerciseId]?.name}
                  {e.swap === 'oneDay' && ' (swap)'}
                </span>
                <span>
                  {e.skipped
                    ? 'skipped'
                    : e.sets
                        .filter((s) => !s.warmup)
                        .map((s) => (s.seconds ? `${s.seconds}s` : `${s.reps}${s.load ? `@${s.load}` : ''}`))
                        .join(', ')}
                </span>
              </div>
            ))}
            <button
              className="btn ghost small"
              style={{ marginTop: 8 }}
              onClick={() => {
                if (confirm('Delete this session? XP will be recalculated.')) {
                  store.deleteSession(best.session.id);
                  onClose();
                }
              }}
            >
              Delete session
            </button>
          </>
        )}
      </div>
    </>
  );
}

/** Exercises you've logged, grouped by movement pattern. */
function ExerciseList({ ctx, onOpen }: { ctx: AppCtx; onOpen: (id: string) => void }) {
  const counts = new Map<string, { n: number; last: string }>();
  for (const s of ctx.data.sessions) {
    for (const e of s.entries) {
      if (e.skipped || !e.sets.some((x) => !x.warmup)) continue;
      const c = counts.get(e.exerciseId) ?? { n: 0, last: '' };
      counts.set(e.exerciseId, { n: c.n + 1, last: s.windowDate > c.last ? s.windowDate : c.last });
    }
  }
  const logged = ctx.data.exercises.filter((e) => counts.has(e.id));
  if (logged.length === 0) return <p className="note">No exercises logged yet.</p>;
  return (
    <>
      {(Object.keys(PATTERN_LABEL) as MovementPattern[]).map((g) => {
        const list = logged.filter((e) => e.pattern === g).sort((a, b) => a.name.localeCompare(b.name));
        if (list.length === 0) return null;
        return (
          <div key={g}>
            <div className="section-label">{PATTERN_LABEL[g]}</div>
            <div className="card">
              {list.map((e) => (
                <button className="nav-row" key={e.id} onClick={() => onOpen(e.id)}>
                  <span>{e.name}</span>
                  <span className="rx">
                    {counts.get(e.id)!.n}× · last {fmtDate(counts.get(e.id)!.last)} ›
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

function setText(ex: Exercise, s: LoggedSet) {
  if (ex.type === 'timed_hold') return `${s.seconds ?? 0}s`;
  return `${s.reps ?? 0}${s.load ? ` @ ${s.load}` : ''}`;
}

/** Every logged performance of one exercise, newest first, with a best-set summary. */
function ExerciseHistory({ ctx, exercise, onBack }: { ctx: AppCtx; exercise: Exercise; onBack: () => void }) {
  const history = exerciseHistory(exercise.id, ctx.data.sessions);
  const blockName = (id: string) => ctx.data.blocks.find((b) => b.id === id)?.name ?? '';
  const working = (sets: LoggedSet[]) => sets.filter((s) => !s.warmup);

  // Best = heaviest load, then most reps (or longest hold).
  let best: { load: number; value: number; date: string } | undefined;
  for (const { session, entry } of history) {
    for (const s of working(entry.sets)) {
      const load = s.load ?? 0;
      const value = (exercise.type === 'timed_hold' ? s.seconds : s.reps) ?? 0;
      if (!best || load > best.load || (load === best.load && value > best.value)) best = { load, value, date: session.windowDate };
    }
  }
  const first = history.at(-1);
  const firstTop = first ? Math.max(...working(first.entry.sets).map((s) => s.load ?? 0)) : 0;

  return (
    <>
      <div className="sheet-head">
        <button className="btn ghost small" onClick={onBack} aria-label="Back">
          {Icon.back(18)}
        </button>
        <h2>{exercise.name}</h2>
      </div>
      {best && (
        <div className="card">
          <div className="detail-row" style={{ paddingTop: 0 }}>
            <span>Best set</span>
            <span>
              {exercise.type === 'timed_hold' ? `${best.value}s` : `${best.value} reps${best.load ? ` @ ${best.load} lb` : ''}`} ·{' '}
              {fmtDate(best.date)}
            </span>
          </div>
          {exercise.type === 'weighted_reps' && firstTop > 0 && best.load > firstTop && (
            <div className="detail-row">
              <span>Progress</span>
              <span style={{ color: 'var(--good)' }}>
                {firstTop} → {best.load} lb (+{best.load - firstTop})
              </span>
            </div>
          )}
          <div className="detail-row" style={{ paddingBottom: 0 }}>
            <span>Sessions</span>
            <span>{history.length}</span>
          </div>
        </div>
      )}
      <div className="card">
        {history.map(({ session, entry }) => (
          <div className="history-row" key={`${session.id}-${entry.plannedExerciseId}`}>
            <div>
              <b>{fmtDate(session.windowDate)}</b>
              <small className="note"> {blockName(session.blockId)}{entry.swap === 'oneDay' ? ' · swap' : ''}</small>
            </div>
            <div className="sets">{working(entry.sets).map((s) => setText(exercise, s)).join(', ')}</div>
          </div>
        ))}
      </div>
    </>
  );
}
