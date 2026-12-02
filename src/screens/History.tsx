import { useState } from 'react';
import type { AppCtx } from '../App';
import type { DayResult, StatState } from '../engine/block';
import { EXPECTED_XP, RANK_THRESHOLDS } from '../engine/constants';
import { store } from '../data/store';
import { Icon, rankLabel } from '../ui/components';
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

export function HistoryScreen({ block, state, clock, exercises }: AppCtx) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const selected = selectedDate ? state.days.find((d) => d.day.date === selectedDate) : undefined;
  const open = (date: string | null) => {
    setSelectedDate(date);
    window.scrollTo(0, 0);
  };

  if (selected) return <DayDetail d={selected} exercises={exercises} onClose={() => open(null)} />;

  // Align the grid to Monday-start weeks.
  const lead = WD_INDEX[state.days[0]!.day.weekday]!;
  const cells: (DayResult | null)[] = [...Array(lead).fill(null), ...state.days];

  return (
    <>
      <header className="header">
        <div>
          <h1>History</h1>
          <div className="sub" style={{ color: 'var(--muted)', fontWeight: 500 }}>
            {block.name} · {fmtDate(block.startDate)} · {block.weeks} weeks
          </div>
        </div>
      </header>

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
                onClick={() => open(c.day.date)}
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
