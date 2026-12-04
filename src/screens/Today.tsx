import { type ReactNode, useState } from 'react';
import type { AppCtx } from '../App';
import { APP_NAME } from '../appName';
import { type WindowInfo, windowInfo } from '../data/useClock';
import { chronological, computeBlockState, currentStreak, type DayResult, type StatState } from '../engine/block';
import { weekdayOf } from '../engine/dates';
import { blockDay, effortForWeek, endDate } from '../engine/schedule';
import { prescriptionsFor } from '../engine/session';
import type { PlannedExercise, Stat } from '../engine/types';
import { Icon, Ring, RxTag, rangeText, rankLabel } from '../ui/components';

const WD_LONG: Record<string, string> = {
  sun: 'Sun',
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
};

export function fmtDate(date: string) {
  const [, m, d] = date.split('-').map(Number) as [number, number, number];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${WD_LONG[weekdayOf(date)]} ${months[m - 1]} ${d}`;
}

export function TodayScreen({
  data,
  block,
  exercises,
  state,
  clock,
  onLog,
  onPlans,
  onSettings,
}: AppCtx & { onLog: (s: Stat, sessionId?: string) => void; onPlans: () => void; onSettings: () => void }) {
  const today = blockDay(block, clock.today);
  const todayResult = state.days.find((d) => d.day.date === clock.today);
  const win = windowInfo(clock, data.profile.windowStart, data.profile.windowEnd);
  const beforeStart = clock.today < block.startDate;
  const afterEnd = clock.today > endDate(block);

  // Streak runs across every started plan's scheduled days.
  const allDays = new Map<string, DayResult>();
  for (const b of data.blocks
    .filter((x) => x.status !== 'planned')
    .sort((a, c) => a.startDate.localeCompare(c.startDate))) {
    const days =
      b.id === block.id
        ? state.days
        : computeBlockState(b, data.sessions, exercises, clock, data.profile.windowEnd).days;
    for (const d of days) allDays.set(d.day.date, d);
  }
  const streak = currentStreak([...allDays.values()], clock.today);

  const nextFor = (stat: Stat) => state.days.find((d) => d.day.date > clock.today && d.day.stats.includes(stat))?.day;
  const nextAny = state.days.find((d) => d.day.date > clock.today && d.day.stats.length > 0)?.day;

  const headline = beforeStart
    ? `Starts ${fmtDate(block.startDate)}`
    : afterEnd
      ? 'Plan complete'
      : `${block.name} · Week ${(today?.week ?? 0) + 1} of ${block.weeks}`;
  return (
    <>
      <header className="header">
        <h1 className="app-title">{APP_NAME}</h1>
        <button className="avatar" onClick={onSettings} aria-label="Settings">
          {data.profile.name.slice(0, 1).toUpperCase()}
        </button>
      </header>

      <div className="section-label">
        {headline} · {fmtDate(clock.today)}
      </div>

      {streak && streak.count >= 2 && (
        <div className="streak">
          {Icon.flame(22)}
          <div>
            {streak.count} days in a row
            <small>Every planned workout done since {fmtDate(streak.since)}. Keep it going!</small>
          </div>
        </div>
      )}

      {(['strength', 'stamina'] as const).map((stat) => (
        <StatCard
          key={stat}
          stat={stat}
          s={state[stat]}
          today={todayResult}
          win={win}
          next={nextFor(stat)}
          last={[...state.days].reverse().find((d) => d.day.date < clock.today && d.day.stats.includes(stat))}
          active={!beforeStart && !afterEnd}
          onLog={(sessionId) => onLog(stat, sessionId)}
        />
      ))}

      {(today?.stats.length === 0 || beforeStart || afterEnd) && (
        <>
          <div className="section-label">Today’s plan</div>
          <div className="card rest-card">
            {Icon.clock(28)}
            <div>
              <b>
                {afterEnd
                  ? `${block.name} ${block.endedOn ? 'ended' : 'complete'}`
                  : beforeStart
                    ? `${block.name} starts ${fmtDate(block.startDate)}`
                    : 'Rest day'}
              </b>
              <p className="note" style={{ margin: '4px 0 0' }}>
                {afterEnd
                  ? `Final ranks: Strength ${state.strength.rank}/4 · Cardio ${state.stamina.rank}/4. No workout windows until you start your next plan.`
                  : beforeStart
                    ? 'No workout windows until then.'
                    : `Nothing scheduled today — rest and recover.${nextAny ? ` Next up: ${fmtDate(nextAny.date)} · ${nextAny.template?.name ?? 'Cardio'}.` : ''}`}
              </p>
              {afterEnd && (
                <button className="btn small strength" style={{ marginTop: 10 }} onClick={onPlans}>
                  Choose next plan
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {today && today.stats.length > 0 && !beforeStart && (
        <>
          <div className="section-label">
            Today’s plan
            {today.stats.includes('strength') &&
              effortForWeek(block, today.week) !== undefined &&
              ` · leave ${effortForWeek(block, today.week)} reps in the tank`}
          </div>
          {today.stats.map((stat) => (
            <div className="card" key={stat}>
              {stat === 'strength' && today.template && <StrengthPlan ctx={{ data, block, exercises, state, clock }} />}
              {stat === 'stamina' && today.stamina && (
                <>
                  {today.stats.length > 1 && (
                    <div className="note" style={{ marginBottom: 6 }}>
                      Cardio
                    </div>
                  )}
                  <div className="plan-item">
                    <span>{today.stamina.activities.join(' / ')}</span>
                    <span className="rx">
                      {today.stamina.targetMin}
                      {today.stamina.maxMin ? `–${today.stamina.maxMin}` : ''} min
                    </span>
                  </div>
                  {today.stamina.checklist.map((c) => (
                    <div className="plan-item" key={c}>
                      <span>{c}</span>
                      <span className="rx">required</span>
                    </div>
                  ))}
                  {today.stamina.note && <p className="note">{today.stamina.note}</p>}
                </>
              )}
            </div>
          ))}
        </>
      )}
    </>
  );
}

/** Consecutive exercises sharing a superset group, in order. */
function groupSupersets(list: PlannedExercise[]): PlannedExercise[][] {
  const groups: PlannedExercise[][] = [];
  for (const p of list) {
    const last = groups.at(-1);
    if (p.supersetGroup !== undefined && last?.[0]?.supersetGroup === p.supersetGroup) last.push(p);
    else groups.push([p]);
  }
  return groups;
}

function StrengthPlan({ ctx }: { ctx: AppCtx }) {
  const { block, exercises, data, clock } = ctx;
  const day = blockDay(block, clock.today)!;
  const prior = data.sessions.filter((s) => s.windowDate < clock.today).sort(chronological);
  const rxs = prescriptionsFor(day, exercises, prior);
  return (
    <>
      <div className="note" style={{ marginBottom: 6 }}>
        {day.template!.name}
      </div>
      {groupSupersets(day.template!.exercises).map((g) => {
        const items = g.map((p) => {
          const ex = exercises[p.exerciseId]!;
          return (
            <div className="plan-item" key={p.id}>
              <span>
                {ex.name}
                <RxTag rx={rxs[p.id]} />
              </span>
              <span className="rx">{rangeText(p, ex)}</span>
            </div>
          );
        });
        return g.length > 1 ? (
          <div className="plan-superset" key={g[0]!.id}>
            <span className="ss-label">Superset</span>
            {items}
          </div>
        ) : (
          items
        );
      })}
    </>
  );
}

function StatCard({
  stat,
  s,
  today,
  win,
  next,
  last,
  active,
  onLog,
}: {
  stat: Stat;
  s: StatState;
  today: DayResult | undefined;
  win: WindowInfo;
  next: DayResult['day'] | undefined;
  /** Most recent past scheduled day for this stat. */
  last: DayResult | undefined;
  active: boolean;
  /** Opens the logger; with a session id it edits that session. */
  onLog: (sessionId?: string) => void;
}) {
  const color = stat === 'strength' ? 'var(--strength)' : 'var(--stamina)';
  // This stat's session today, when one is scheduled.
  const mine = active ? today?.stats[stat] : undefined;
  const isToday = mine !== undefined;
  const done = mine?.status === 'full' || mine?.status === 'partial';
  const logged = mine?.best?.session;
  const lastMine = last?.stats[stat];
  const [showEdit, setShowEdit] = useState(false);

  let status: ReactNode;
  if (done) {
    status = (
      <>
        <button className="status status-btn" onClick={() => setShowEdit((v) => !v)} aria-expanded={showEdit}>
          <div>
            {mine.status === 'full' ? 'Workout complete.' : 'Partial credit — window saved.'}
            <small>Rest and recover. +{Math.round(mine.xp)} XP</small>
          </div>
          <span className={`done-badge ${mine.status}`} aria-hidden="true">
            {Icon.check(16)}
          </span>
        </button>
        {showEdit && logged && (
          <button className="btn ghost block" onClick={() => onLog(logged.id)}>
            Edit {stat === 'strength' ? 'workout' : 'cardio'}
          </button>
        )}
      </>
    );
  } else if (mine?.status === 'missed') {
    status = (
      <div className="status" style={{ color: 'var(--bad)' }}>
        <div>
          Window missed.
          <small>{Math.round(mine.xp)} XP</small>
        </div>
      </div>
    );
  } else if (isToday && win.state !== 'closed') {
    status = (
      <>
        <div className="status window">
          <div className="row">
            <span>Workout window</span>
            {Icon.hourglass()}
          </div>
          <div className="bar">
            <div style={{ width: `${win.remaining * 100}%` }} />
          </div>
          <small style={{ marginTop: 8 }}>{win.label}</small>
        </div>
        <button
          className={`btn block ${stat}`}
          onClick={() => onLog(logged?.id)}
          disabled={win.state !== 'open' && !logged}
        >
          {logged
            ? `Continue ${stat === 'strength' ? (today?.day.template?.name ?? 'workout') : 'cardio'}`
            : stat === 'strength'
              ? `Start ${today?.day.template?.name ?? 'workout'}`
              : 'Log cardio'}
        </button>
      </>
    );
  } else {
    status = (
      <>
        {last && lastMine && (lastMine.status === 'missed' || lastMine.status === 'partial') && (
          <div className={`status recent ${lastMine.status}`}>
            <div>
              {lastMine.status === 'missed' ? 'Missed' : 'Partial credit'} · {fmtDate(last.day.date)}
              <small>
                {lastMine.status === 'missed'
                  ? `Window closed with no workout. ${Math.round(lastMine.xp) === 0 ? 'No XP left to lose.' : `${Math.round(lastMine.xp)} XP`}`
                  : `Under 90% of the plan. +${Math.round(lastMine.xp)} XP`}
              </small>
            </div>
          </div>
        )}
        <div className="status">
          <div>
            {next ? `Next: ${fmtDate(next.date)}` : 'No more sessions this block.'}
            <small>{next ? (stat === 'strength' ? (next.template?.name ?? 'Workout') : 'Cardio') : ''}</small>
          </div>
          {Icon.clock()}
        </div>
      </>
    );
  }

  return (
    <div className={`card ${stat} ${isToday && !done ? 'focus' : ''}`}>
      <div className="stat-top">
        <div>
          <div className="stat-title">{stat === 'strength' ? 'Strength Workout' : 'Cardio Workout'}</div>
          <div className="stat-level">{rankLabel(s.rank)}</div>
          <div className="stat-xp">{Math.round(s.xp)} / 1000 XP</div>
        </div>
        <Ring progress={s.ring} expected={mine?.status === 'open' ? s.ringExpected : undefined} color={color}>
          {stat === 'strength' ? Icon.dumbbell(22) : Icon.bolt(20)}
        </Ring>
      </div>
      {status}
    </div>
  );
}
