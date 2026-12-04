import { useMemo, useState } from 'react';
import type { LogProps } from '../App';
import { newId, store } from '../data/store';
import { windowInfo } from '../data/useClock';
import { chronological, computeBlockState, lastCardioNote } from '../engine/block';
import { blockDay } from '../engine/schedule';
import { scoreSession } from '../engine/session';
import type { Session } from '../engine/types';
import { Icon, rankLabel } from '../ui/components';
import { fmtDate } from './Today';

export function LogStamina({ data, block, exercises, state, clock, date, existing, onClose, onDone }: LogProps) {
  const day = blockDay(block, date)!;
  const plan = existing?.staminaPlan ?? day.stamina ?? { targetMin: 30, activities: ['Cardio'], checklist: [] };
  const today = date === clock.today;
  const past = !today || !!existing;
  const [minutes, setMinutes] = useState(existing?.cardio?.minutes ?? plan.targetMin);
  const [activity, setActivity] = useState(existing?.cardio?.activity ?? plan.activities[0] ?? 'Cardio');
  const [checks, setChecks] = useState<Record<string, boolean>>(existing?.checklist ?? {});
  const [note, setNote] = useState(existing?.cardio?.note ?? '');
  const [noteOpen, setNoteOpen] = useState(!!existing?.cardio?.note);
  // Earlier days only, as for strength notes: an edited session never shows its own note back.
  const prior = useMemo(
    () => data.sessions.filter((s) => s.windowDate < date).sort(chronological),
    [data.sessions, date],
  );
  const prevNote = lastCardioNote(activity, prior);
  const win = windowInfo(clock, data.profile.windowStart, data.profile.windowEnd);
  // Only a new session for today is held to the window; back-filled days count as logged on time.
  const outsideWindow = existing ? !!existing.outsideWindow : today && win.state !== 'open';
  const base = state.days.find((d) => d.day.date === date)?.stats.stamina?.base ?? state.stamina.base;

  const session: Session = useMemo(
    () => ({
      id: existing?.id ?? newId(),
      blockId: block.id,
      windowDate: date,
      loggedAt: existing?.loggedAt ?? new Date().toISOString(),
      stat: 'stamina',
      outsideWindow,
      entries: [],
      cardio: { minutes, activity, note: note.trim() || undefined },
      checklist: checks,
      staminaPlan: plan,
    }),
    [minutes, activity, note, checks, block.id, date, outsideWindow, plan, existing],
  );
  const preview = scoreSession(session, day, base, exercises, []);

  const finish = () => {
    store.saveSession(session);
    const others = data.sessions.filter((s) => s.id !== session.id);
    const next = computeBlockState(block, [...others, session], exercises, clock, data.profile.windowEnd);
    const gained = Math.round(next.stamina.xp - state.stamina.xp);
    const rankedUp = next.stamina.rank > state.stamina.rank;
    onDone({
      stat: 'stamina',
      title: rankedUp
        ? `Rank up! Cardio ${rankLabel(next.stamina.rank)}`
        : past
          ? `Saved ${fmtDate(date)}`
          : preview.tier === 'none'
            ? 'Session logged'
            : 'Workout Complete',
      body: past
        ? `Cardio XP ${gained >= 0 ? '+' : ''}${gained} after recalculating`
        : preview.tier === 'none'
          ? 'Not enough for credit — window still open.'
          : `Time to rest and recover · +${gained} XP`,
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
          <h2>
            Cardio
            {!today && <small className="note"> · {fmtDate(date)}</small>}
          </h2>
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
            <button onClick={() => step(-5)} aria-label="Minus 5 minutes">
              −
            </button>
            <div className="val">
              <input
                inputMode="numeric"
                value={minutes}
                onChange={(e) => setMinutes(Number(e.target.value.replace(/\D/g, '')) || 0)}
                style={{
                  width: 100,
                  background: 'none',
                  border: 0,
                  textAlign: 'center',
                  fontSize: 44,
                  fontWeight: 700,
                }}
                aria-label="Minutes"
              />
              <small>minutes</small>
            </div>
            <button onClick={() => step(5)} aria-label="Plus 5 minutes">
              +
            </button>
          </div>
          <p className="note" style={{ textAlign: 'center', margin: 0 }}>
            Target {plan.targetMin} min{plan.maxMin ? ` · bonus up to ${plan.maxMin} min` : ''}
          </p>
          {prevNote && (
            <div className="prev-note">
              <span>Note · {fmtDate(prevNote.date)}</span>
              {prevNote.note}
            </div>
          )}
          {noteOpen ? (
            <textarea
              className="ex-note"
              rows={2}
              placeholder="Note for next time (resistance, incline, how it felt…)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-label="Cardio note"
            />
          ) : (
            <button className="btn ghost small" onClick={() => setNoteOpen(true)} style={{ marginTop: 8 }}>
              + Note
            </button>
          )}
        </div>

        {plan.checklist.length > 0 && (
          <>
            <div className="section-label">Also today — required for full credit</div>
            <div className="card">
              {plan.checklist.map((c) => (
                <button
                  type="button"
                  key={c}
                  className={`check-item ${checks[c] ? 'on' : ''}`}
                  aria-pressed={!!checks[c]}
                  onClick={() => setChecks((x) => ({ ...x, [c]: !x[c] }))}
                >
                  <span className="box" aria-hidden="true">
                    {checks[c] && Icon.check(16)}
                  </span>
                  {c}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="footer-bar">
        <div className="inner">
          {outsideWindow && <div className="warn-box">Outside the workout window — this session won’t earn XP.</div>}
          <button className="btn block stamina" onClick={finish} style={{ marginTop: 0 }}>
            {past ? 'Save' : 'Finish'} ·{' '}
            {preview.tier === 'none'
              ? 'no credit'
              : `${preview.tier === 'partial' ? 'partial · ' : ''}+${Math.round(preview.xp)} XP`}
          </button>
        </div>
      </div>
    </div>
  );
}
