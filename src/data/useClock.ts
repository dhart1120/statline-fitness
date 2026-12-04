import { useEffect, useState } from 'react';
import type { Clock } from '../engine/block';
import { localDate, minutesOfDay, parseTime } from '../engine/dates';
import { testingTools } from '../flags';
import type { Profile } from './store';

/** Current local date/time, re-rendering every 30 s. Honors the testing override. */
export function useClock(profile: Profile): Clock {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  const o = testingTools ? profile.clockOverride : undefined;
  if (o) return { today: o.date, minutes: parseTime(o.time) };
  return { today: localDate(now), minutes: minutesOfDay(now) };
}

export interface WindowInfo {
  state: 'before' | 'open' | 'closed';
  /** 0–1 fraction of the window remaining. */
  remaining: number;
  label: string;
}

export function windowInfo(clock: Clock, start: string, end: string): WindowInfo {
  const s = parseTime(start);
  const e = parseTime(end);
  const m = clock.minutes;
  if (m < s) return { state: 'before', remaining: 1, label: `Opens at ${fmtTime(start)}` };
  if (m > e) return { state: 'closed', remaining: 0, label: 'Window closed' };
  const left = e - m;
  const h = Math.floor(left / 60);
  const min = left % 60;
  return { state: 'open', remaining: left / (e - s), label: h > 0 ? `${h}h ${min}m left` : `${min}m left` };
}

export function fmtTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  const suffix = h >= 12 ? 'pm' : 'am';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`;
}
