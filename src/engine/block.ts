import { MAX_RANK, MISS_PENALTY_FRACTION, RANK_THRESHOLDS } from './constants';
import { parseTime } from './dates';
import { type BlockDay, baseXp, blockDays } from './schedule';
import { type SessionResult, scoreSession } from './session';
import type { Block, Exercise, Session, Stat } from './types';

export type DayStatus = 'rest' | 'upcoming' | 'open' | 'full' | 'partial' | 'missed';

/** How one scheduled session on a day went. */
export interface StatDayResult {
  status: Exclude<DayStatus, 'rest'>;
  /** XP change from this session (negative for a miss). */
  xp: number;
  /** Base XP for this session. */
  base: number;
  best?: { session: Session; result: SessionResult };
}

export interface DayResult {
  day: BlockDay;
  /** `rest`, or the worst of the day's sessions: a day with any miss is a missed day. */
  status: DayStatus;
  /** Total XP change from this day's sessions. */
  xp: number;
  stats: Partial<Record<Stat, StatDayResult>>;
}

// Worst first: one miss makes the day missed; an unfinished session keeps it open.
const SEVERITY: Record<StatDayResult['status'], number> = { missed: 0, open: 1, upcoming: 1, partial: 2, full: 3 };

export interface StatState {
  xp: number;
  rank: number;
  /** 0–1 progress toward the next rank (1 at max rank). */
  ring: number;
  /** `ring` after a full-credit session today (adds `base`), capped at 1. */
  ringExpected: number;
  /** Base XP for a session today. */
  base: number;
}

export interface BlockState {
  days: DayResult[];
  strength: StatState;
  stamina: StatState;
}

export function rankFor(xp: number): number {
  let rank = 1;
  for (let r = 1; r < RANK_THRESHOLDS.length; r++) if (xp >= RANK_THRESHOLDS[r]!) rank = r + 1;
  return rank;
}

export function ringFor(xp: number): number {
  return ringWith(xp, 0);
}

/**
 * Ring progress toward the next rank after gaining `gain` XP, measured within the current rank
 * and capped at 1 (a full ring) rather than wrapping into the next one.
 */
export function ringWith(xp: number, gain: number): number {
  const rank = rankFor(xp);
  if (rank >= MAX_RANK) return 1;
  const lo = RANK_THRESHOLDS[rank - 1]!;
  const hi = RANK_THRESHOLDS[rank]!;
  return Math.min(1, (xp + gain - lo) / (hi - lo));
}

export const chronological = (a: Session, b: Session) =>
  a.windowDate === b.windowDate ? a.loggedAt.localeCompare(b.loggedAt) : a.windowDate.localeCompare(b.windowDate);

export interface Clock {
  /** Local date 'YYYY-MM-DD'. */
  today: string;
  /** Minutes since local midnight. */
  minutes: number;
}

/**
 * Derive the whole XP ledger for a block from its sessions. Days whose window has closed with no
 * credited session count as misses. XP floors at 0 as it accumulates.
 */
export function computeBlockState(
  block: Block,
  sessions: Session[],
  exercises: Record<string, Exercise>,
  clock: Clock,
  windowEnd = '23:59',
): BlockState {
  const allDays = blockDays(block);
  // All sessions (any block) in order: earlier blocks count as history for prescriptions.
  const sorted = [...sessions].sort(chronological);
  // Weekly budgets come from the full planned schedule, so ending early doesn't inflate them.
  const plannedDays = block.endedOn ? blockDays({ ...block, endedOn: undefined }) : allDays;
  const baseFor = (stat: Stat, week: number) => baseXp(block, stat, week, plannedDays);
  const xp: Record<Stat, number> = { strength: 0, stamina: 0 };
  const endMin = parseTime(windowEnd);

  const scoreStat = (day: BlockDay, stat: Stat): StatDayResult => {
    const base = baseFor(stat, day.week);
    const closed = day.date < clock.today || (day.date === clock.today && clock.minutes > endMin);

    let best: StatDayResult['best'];
    sorted.forEach((session, i) => {
      if (session.blockId !== block.id || session.windowDate !== day.date || session.stat !== stat) return;
      const result = scoreSession(session, day, base, exercises, sorted.slice(0, i));
      if (!best || result.xp > best.result.xp) best = { session, result };
    });

    if (best && best.result.tier !== 'none') {
      const before = xp[stat];
      xp[stat] = before + best.result.xp;
      return { status: best.result.tier, xp: xp[stat] - before, base, best };
    }
    if (closed) {
      const before = xp[stat];
      xp[stat] = Math.max(0, before - base * MISS_PENALTY_FRACTION);
      return { status: 'missed', xp: xp[stat] - before, base, best };
    }
    return { status: day.date === clock.today ? 'open' : 'upcoming', xp: 0, base, best };
  };

  const days = allDays.map((day): DayResult => {
    if (day.stats.length === 0) return { day, status: 'rest', xp: 0, stats: {} };
    const stats: DayResult['stats'] = {};
    for (const stat of day.stats) stats[stat] = scoreStat(day, stat);
    const results = day.stats.map((s) => stats[s]!);
    const worst = results.reduce((a, b) => (SEVERITY[b.status] < SEVERITY[a.status] ? b : a));
    const xpSum = results.reduce((sum, r) => sum + r.xp, 0);
    return { day, status: worst.status, xp: xpSum, stats };
  });

  // Base for sessions logged today (used by the loggers' live preview).
  const todayWeek = allDays.find((d) => d.date === clock.today)?.week ?? 0;
  const stat = (s: Stat): StatState => ({
    xp: xp[s],
    rank: rankFor(xp[s]),
    ring: ringFor(xp[s]),
    ringExpected: ringWith(xp[s], baseFor(s, todayWeek)),
    base: baseFor(s, todayWeek),
  });
  return { days, strength: stat('strength'), stamina: stat('stamina') };
}

export interface ExerciseLogEntry {
  session: Session;
  entry: import('./types').Entry;
}

/** Every logged (non-skipped) performance of an exercise, newest first, across all blocks. */
export function exerciseHistory(exerciseId: string, sessions: Session[]): ExerciseLogEntry[] {
  return [...sessions]
    .sort(chronological)
    .reverse()
    .flatMap((session) =>
      session.entries
        .filter((e) => e.exerciseId === exerciseId && !e.skipped && e.sets.some((s) => !s.warmup))
        .map((entry) => ({ session, entry })),
    );
}

/** The most recent note left on an exercise, across blocks. */
export function lastNote(exerciseId: string, sessions: Session[]): { date: string; note: string } | undefined {
  let found: { date: string; note: string } | undefined;
  for (const s of sessions) {
    for (const e of s.entries) {
      const note = e.note?.trim();
      if (e.exerciseId === exerciseId && note && (!found || s.windowDate >= found.date))
        found = { date: s.windowDate, note };
    }
  }
  return found;
}

/** The most recent note left on a cardio session with this activity, across blocks. */
export function lastCardioNote(activity: string, sessions: Session[]): { date: string; note: string } | undefined {
  let found: { date: string; note: string } | undefined;
  for (const s of sessions) {
    const note = s.cardio?.note?.trim();
    if (s.cardio?.activity === activity && note && (!found || s.windowDate >= found.date))
      found = { date: s.windowDate, note };
  }
  return found;
}

export interface Streak {
  /** Planned days in a row on which every session got credit (full or partial). */
  count: number;
  /** Date of the first workout in the streak. */
  since: string;
}

/**
 * Consecutive planned days on which every session got credit, counting back from today. Rest
 * days and days outside any plan don't break it; neither does today while its window is still open.
 * Pass the days of every plan (later plans win a shared date).
 */
export function currentStreak(days: DayResult[], today: string): Streak | undefined {
  const sorted = days
    .filter((d) => d.status !== 'rest' && d.day.date <= today)
    .sort((a, b) => b.day.date.localeCompare(a.day.date));
  let count = 0;
  let since = '';
  for (const d of sorted) {
    if (d.status === 'full' || d.status === 'partial') {
      count++;
      since = d.day.date;
    } else if (d.status !== 'open' && d.status !== 'upcoming') {
      break; // open/upcoming is today, not done yet: it neither counts nor breaks the streak
    }
  }
  return count > 0 ? { count, since } : undefined;
}

/**
 * The streak across every started plan's scheduled days (later plans win a shared date). Pass the
 * active plan's already-computed state to reuse it.
 */
export function planStreak(
  blocks: Block[],
  sessions: Session[],
  exercises: Record<string, Exercise>,
  clock: Clock,
  windowEnd: string,
  known?: { blockId: string; state: BlockState },
): Streak | undefined {
  const allDays = new Map<string, DayResult>();
  for (const b of blocks.filter((x) => x.status !== 'planned').sort((a, c) => a.startDate.localeCompare(c.startDate))) {
    const days =
      b.id === known?.blockId ? known.state.days : computeBlockState(b, sessions, exercises, clock, windowEnd).days;
    for (const d of days) allDays.set(d.day.date, d);
  }
  return currentStreak([...allDays.values()], clock.today);
}
