import { Fragment, useState } from 'react';
import { store } from '../../data/store';
import { legacyToCycle } from '../../engine/legacy';
import { cycleIndex, endDate, scheduleOn } from '../../engine/schedule';
import type { Block, CycleDay, Stat } from '../../engine/types';
import { fmtDate } from '../Today';
import { NumStepper } from './fields';
import { WD_SHORT, WEEK } from './PlanScreen';

/**
 * The plan's repeating cycle: its length, and a lift and a cardio workout per day. Edits apply from
 * `from` (tomorrow on a running plan).
 */
export function ScheduleEditor({ block, today, from }: { block: Block; today: string; from: string }) {
  const view = legacyToCycle(block);
  const cycle = scheduleOn(view, from).cycle ?? [];
  const len = cycle.length;
  const templates = Object.values(view.templates);
  const cardio = Object.values(view.cardioWorkouts ?? {});
  const [custom, setCustom] = useState(len !== 7 && len !== 14);
  const running = from !== block.startDate;
  const weekly = len % 7 === 0;
  const todayIdx =
    block.status === 'active' && today >= block.startDate && today <= endDate(block)
      ? cycleIndex(view, len, today)
      : undefined;

  const save = (next: CycleDay[]) => store.setSchedule(block.id, next, from);

  /** Change the cycle length; returns false if the user kept the days that would be dropped. */
  const setLength = (n: number): boolean => {
    if (n === len) return true;
    const dropped = cycle.slice(n).filter((d) => Object.keys(d).length > 0).length;
    if (dropped > 0 && !confirm(`Shorten the cycle to ${n} days? ${dropped} day(s) with workouts will be removed.`))
      return false;
    save(n > len ? [...cycle, ...Array.from({ length: n - len }, () => ({}))] : cycle.slice(0, n));
    return true;
  };

  const setDay = (i: number, stat: Stat, id: string) =>
    save(
      cycle.map((d, j) => {
        if (j !== i) return d;
        const { [stat]: _old, ...rest } = d;
        return id ? { ...rest, [stat]: id } : rest;
      }),
    );

  const copyWeek = () => {
    const week2 = cycle.slice(7);
    if (week2.some((d) => Object.keys(d).length > 0) && !confirm('Replace week 2 with a copy of week 1?')) return;
    save([...cycle.slice(0, 7), ...cycle.slice(0, 7).map((d) => ({ ...d }))]);
  };

  const label = (i: number) => (weekly ? WD_SHORT[WEEK[i % 7]!] : `Day ${i + 1}`);
  /** Accessible name for one of a row's pickers, e.g. "Fri week 1 lift, today". */
  const pickerName = (i: number, what: string) =>
    `${label(i)}${weekly && len > 7 ? ` week ${Math.floor(i / 7) + 1}` : ''} ${what}${i === todayIdx ? ', today' : ''}`;

  return (
    <div className="card">
      <fieldset className="segmented" aria-label="Repeats every">
        <button
          className={!custom && len === 7 ? 'on' : ''}
          aria-pressed={!custom && len === 7}
          onClick={() => {
            if (setLength(7)) setCustom(false);
          }}
        >
          1 week
        </button>
        <button
          className={!custom && len === 14 ? 'on' : ''}
          aria-pressed={!custom && len === 14}
          onClick={() => {
            if (setLength(14)) setCustom(false);
          }}
        >
          2 weeks
        </button>
        <button className={custom ? 'on' : ''} aria-pressed={custom} onClick={() => setCustom(true)}>
          Custom
        </button>
      </fieldset>
      {custom && (
        <div className="form-row">
          <label htmlFor="cyclelen">Repeats every</label>
          <NumStepper
            id="cyclelen"
            label="Cycle length"
            value={len}
            min={2}
            max={28}
            suffix="days"
            onChange={setLength}
          />
        </div>
      )}

      <div className="cycle">
        {cycle.map((d, i) => {
          const rest = d.strength === undefined && d.stamina === undefined;
          return (
            <Fragment key={i}>
              {weekly && len > 7 && i % 7 === 0 && <div className="cycle-week">Week {i / 7 + 1}</div>}
              <div className={`cycle-row ${i === todayIdx ? 'today' : ''}`}>
                <span className="cycle-label">
                  {label(i)}
                  <small>{i === todayIdx ? 'Today' : rest ? 'Rest' : ''}</small>
                </span>
                <select
                  value={d.strength ?? ''}
                  aria-label={pickerName(i, 'lift')}
                  onChange={(e) => setDay(i, 'strength', e.target.value)}
                >
                  <option value="">-</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <select
                  value={d.stamina ?? ''}
                  aria-label={pickerName(i, 'cardio')}
                  onChange={(e) => setDay(i, 'stamina', e.target.value)}
                >
                  <option value="">-</option>
                  {cardio.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </Fragment>
          );
        })}
      </div>

      {len === 14 && !custom && (
        <button className="btn ghost small" style={{ marginTop: 10 }} onClick={copyWeek}>
          Copy week 1 → week 2
        </button>
      )}
      <p className="note" style={{ marginBottom: 0 }}>
        The cycle repeats for the whole plan.
        {running && ` Changes start ${fmtDate(from)}; past days keep their schedule.`}
      </p>
    </div>
  );
}
