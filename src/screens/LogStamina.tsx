import { useMemo, useState } from 'react';
import type { AppCtx, ToastMsg } from '../App';
import { computeBlockState } from '../engine/block';
import { blockDay } from '../engine/schedule';
import { scoreSession } from '../engine/session';
import type { Session } from '../engine/types';
import { newId, store } from '../data/store';
import { windowInfo } from '../data/useClock';
import { Icon, rankLabel } from '../ui/components';

export function LogStamina({
  data,
  block,
  exercises,
  state,
  clock,
  onClose,
  onDone,
}: AppCtx & { onClose: () => void; onDone: (t: ToastMsg) => void }) {
  const day = blockDay(block, clock.today)!;
  const plan = day.stamina ?? { targetMin: 30, activities: ['Cardio'], checklist: [] };
  const [minutes, setMinutes] = useState(plan.targetMin);
  const [activity, setActivity] = useState(plan.activities[0] ?? 'Cardio');
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const win = windowInfo(clock, data.profile.windowStart, data.profile.windowEnd);

  const session: Session = useMemo(
    () => ({
      id: newId(),
      blockId: block.id,
      windowDate: clock.today,
      loggedAt: new Date().toISOString(),
      stat: 'stamina',
      outsideWindow: win.state !== 'open',
      entries: [],
      cardio: { minutes, activity },
      checklist: checks,
      staminaPlan: day.stamina,
    }),
    [minutes, activity, checks, block.id, clock.today, win.state, day.stamina],
  );
  const preview = scoreSession(session, day, state.stamina.base, exercises, []);

  const finish = () => {
    store.saveSession(session);
    const next = computeBlockState(block, [...data.sessions, session], exercises, clock, data.profile.windowEnd);
    const gained = Math.round(next.stamina.xp - state.stamina.xp);
    const rankedUp = next.stamina.rank > state.stamina.rank;
    onDone({
      stat: 'stamina',
      title: rankedUp ? `Rank up! Cardio ${rankLabel(next.stamina.rank)}` : preview.tier === 'none' ? 'Session logged' : 'Workout Complete',
      body: preview.tier === 'none' ? 'Not enough for credit — window still open.' : `Time to rest and recover · +${gained} XP`,
    });
    onClose();
  };

  const step = (d: number) => setMinutes((m) => Math.max(0, m + d));

  return (
    <div className="sheet">
      <div className="app">
        <div className="sheet-head">
          <button className="btn ghost small" onClick={onClose} aria-label="Back">
            {Icon.back(18)}
          </button>
          <h2>Cardio</h2>
        </div>
        {plan.note && <p className="note">{plan.note}</p>}

        <div className="card">
          <div className="chips">
            {plan.activities.map((a) => (
              <button key={a} className={`chip ${a === activity ? 'on' : ''}`} onClick={() => setActivity(a)}>
                {a}
              </button>
            ))}
          </div>
          <div className="stepper">
            <button onClick={() => step(-5)} aria-label="Minus 5 minutes">−</button>
            <div className="val">
              <input
                inputMode="numeric"
                value={minutes}
                onChange={(e) => setMinutes(Number(e.target.value.replace(/\D/g, '')) || 0)}
                style={{ width: 100, background: 'none', border: 0, textAlign: 'center', fontSize: 44, fontWeight: 700 }}
                aria-label="Minutes"
              />
              <small>minutes</small>
            </div>
            <button onClick={() => step(5)} aria-label="Plus 5 minutes">+</button>
          </div>
          <p className="note" style={{ textAlign: 'center', margin: 0 }}>
            Target {plan.targetMin} min{plan.maxMin ? ` · bonus up to ${plan.maxMin} min` : ''}
          </p>
        </div>

        {plan.checklist.length > 0 && (
          <>
            <div className="section-label">Also today — required for full credit</div>
            <div className="card">
              {plan.checklist.map((c) => (
                <div
                  key={c}
                  className={`check-item ${checks[c] ? 'on' : ''}`}
                  role="checkbox"
                  aria-checked={!!checks[c]}
                  onClick={() => setChecks((x) => ({ ...x, [c]: !x[c] }))}
                >
                  <div className="box">{checks[c] && Icon.check(16)}</div>
                  {c}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="footer-bar">
        <div className="inner">
          {win.state !== 'open' && <div className="warn-box">Outside the workout window — this session won’t earn XP.</div>}
          <button className="btn block stamina" onClick={finish} style={{ marginTop: 0 }}>
            Finish · {preview.tier === 'none' ? 'no credit' : `${preview.tier === 'partial' ? 'partial · ' : ''}+${Math.round(preview.xp)} XP`}
          </button>
        </div>
      </div>
    </div>
  );
}
