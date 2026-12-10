import type { BlockState, Clock, Streak } from './block';
import { MISS_PENALTY_FRACTION } from './constants';
import { parseTime } from './dates';
import type { Stat } from './types';

/** Push reminders (docs/SPEC-reminders.md). Pure: the caller passes the clock and derived state. */
export type ReminderKind = 'morning' | 'afternoon' | 'lastCall';

/** In send order through the day. */
export const REMINDER_KINDS: ReminderKind[] = ['morning', 'afternoon', 'lastCall'];

/** Stored on the profile. Each time is 'HH:MM' on the hour or half hour; absent = that kind is off. */
export interface ReminderSettings {
  /** IANA time zone the times are in, e.g. 'America/Chicago'. */
  timeZone: string;
  morning?: string;
  afternoon?: string;
  lastCall?: string;
}

export const DEFAULT_REMINDER_TIMES: Record<ReminderKind, string> = {
  morning: '08:00',
  afternoon: '17:00',
  lastCall: '21:30',
};

/** Reminders run every half hour, so times are half-hour slots. */
export const SLOT_MINUTES = 30;

/** Which day it is for a sent log: kind → local date it was last sent. */
export type SentLog = Partial<Record<ReminderKind, string>>;

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** '18:30' → '6:30 PM'. */
export function formatTime12(time: string): string {
  const m = parseTime(time);
  const h = Math.floor(m / 60);
  return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

/** Every half-hour slot of the day ('00:00' … '23:30'), or only those before `before`. */
export function reminderSlots(before?: string): { value: string; label: string }[] {
  const limit = before === undefined ? 24 * 60 : parseTime(before);
  const slots: { value: string; label: string }[] = [];
  for (let m = 0; m < 24 * 60 && m < limit; m += SLOT_MINUTES)
    slots.push({ value: hhmm(m), label: formatTime12(hhmm(m)) });
  return slots;
}

/**
 * When a kind is sent, in minutes since midnight; undefined if it's off, not on a half-hour slot,
 * or not before the window closes (a window change can leave last call after the close).
 */
export function reminderMinutes(settings: ReminderSettings, kind: ReminderKind, windowEnd: string): number | undefined {
  const time = settings[kind];
  if (!time || !/^\d{2}:\d{2}$/.test(time)) return undefined;
  const m = parseTime(time);
  if (m % SLOT_MINUTES !== 0 || m >= parseTime(windowEnd)) return undefined;
  return m;
}

export interface DueReminder {
  kind: ReminderKind;
  /** Kinds to record as sent today: the one sent plus any earlier kind it replaces. */
  covers: ReminderKind[];
}

/**
 * Which reminder to send now, from times and the sent log alone (no session data needed).
 * A kind is due in its slot's run, or the next one if that run failed; later than that it's dropped.
 * If several are due, only the latest is sent and it covers the rest.
 */
export function dueReminder(
  settings: ReminderSettings,
  windowEnd: string,
  clock: Clock,
  sent: SentLog,
): DueReminder | undefined {
  if (clock.minutes > parseTime(windowEnd)) return undefined;
  const now = clock.minutes - (clock.minutes % SLOT_MINUTES);
  const due = REMINDER_KINDS.filter((kind) => {
    const m = reminderMinutes(settings, kind, windowEnd);
    return m !== undefined && sent[kind] !== clock.today && m <= now && now - m <= SLOT_MINUTES;
  });
  if (due.length === 0) return undefined;
  const latest = due.reduce((a, b) =>
    reminderMinutes(settings, b, windowEnd)! >= reminderMinutes(settings, a, windowEnd)! ? b : a,
  );
  return { kind: latest, covers: due };
}

export interface ReminderMessage {
  title: string;
  body: string;
  /** Sessions still open today, for the Home Screen badge. */
  badge: number;
}

const STAT_LABEL: Record<Stat, string> = { strength: 'Strength', stamina: 'Stamina' };

/** Today's sessions that are still open (scheduled, not credited, window not closed). */
export function openStatsToday(state: BlockState, today: string): Stat[] {
  const day = state.days.find((d) => d.day.date === today);
  if (!day) return [];
  return day.day.stats.filter((s) => day.stats[s]?.status === 'open');
}

/**
 * The notification for a due kind, or undefined when nothing is open today (rest day, everything
 * logged, or the window closed).
 */
export function buildReminder(
  kind: ReminderKind,
  state: BlockState,
  streak: Streak | undefined,
  clock: Clock,
  window: { windowStart: string; windowEnd: string },
): ReminderMessage | undefined {
  const open = openStatsToday(state, clock.today);
  if (open.length === 0) return undefined;
  const day = state.days.find((d) => d.day.date === clock.today)!;
  const names = open.map((s) => {
    if (s === 'strength') return day.day.template?.name ?? 'Strength';
    const cardio = day.day.stamina as { name?: string; targetMin?: number } | undefined;
    return cardio?.name ?? (cardio?.targetMin ? `Cardio ${cardio.targetMin} min` : 'Stamina');
  });
  const what = names.join(' + ');
  const closes = formatTime12(window.windowEnd);

  if (kind === 'morning') {
    const opens = clock.minutes < parseTime(window.windowStart);
    const when = opens ? `Window opens at ${formatTime12(window.windowStart)}` : `Window open until ${closes}`;
    const tail = streak ? ` · ${streak.count}-day streak` : '';
    return { title: `Today: ${what}`, body: `${when}${tail}`, badge: open.length };
  }
  if (kind === 'afternoon') {
    return { title: `Still open: ${what}`, body: `Window closes at ${closes}.`, badge: open.length };
  }
  let stake: string;
  if (streak && streak.count >= 2) {
    stake = `Your ${streak.count}-day streak ends tonight.`;
  } else {
    const worst = open
      .map((s) => ({ s, xp: Math.round((day.stats[s]?.base ?? 0) * MISS_PENALTY_FRACTION) }))
      .reduce((a, b) => (b.xp > a.xp ? b : a));
    stake = `Skipping costs ${worst.xp} ${STAT_LABEL[worst.s]} XP.`;
  }
  return { title: `Last call: ${what}`, body: `Closes at ${closes}. ${stake}`, badge: open.length };
}
