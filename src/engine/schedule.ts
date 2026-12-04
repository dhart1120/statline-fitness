import { EXPECTED_XP } from './constants';
import { addDays, daysBetween, weekdayOf } from './dates';
import type { Block, CycleDay, StaminaDay, Stat, Template, Weekday } from './types';

export interface BlockDay {
  date: string;
  /** 0-based day offset within the block. */
  index: number;
  /** 0-based week within the block. */
  week: number;
  weekday: Weekday;
  /** Stats with a session scheduled this day, in display order (empty on a rest day). */
  stats: Stat[];
  /** The strength workout, when strength is scheduled. */
  template?: Template;
  /** The cardio targets, when stamina is scheduled. */
  stamina?: StaminaDay;
}

/** Every stat, in display order. */
export const STATS: Stat[] = ['strength', 'stamina'];

/** Every calendar day of the block, with the stats scheduled on it and their workouts. */
export function blockDays(block: Block): BlockDay[] {
  const days: BlockDay[] = [];
  let strengthCount = 0; // legacy rotation counter; runs across schedule changes
  for (let i = 0; i < totalDays(block); i++) {
    const date = addDays(block.startDate, i);
    const weekday = weekdayOf(date);
    const day: BlockDay = { date, index: i, week: Math.floor(i / 7), weekday, stats: [] };
    const { slots, rotation, cycle } = scheduleOn(block, date);
    if (cycle && cycle.length > 0) {
      const entry = cycle[cycleIndex(block, cycle.length, date)] ?? {};
      day.stats = STATS.filter((s) => entry[s] !== undefined);
      if (entry.strength !== undefined) day.template = block.templates[entry.strength];
      if (entry.stamina !== undefined) day.stamina = block.cardioWorkouts?.[entry.stamina];
    } else {
      const kind = slots[weekday];
      if (kind !== 'rest') day.stats = [kind];
      if (kind === 'strength' && rotation.length > 0) {
        day.template = block.templates[rotation[strengthCount % rotation.length]!];
        strengthCount++;
      } else if (kind === 'stamina') {
        day.stamina = block.staminaDays[weekday];
      }
    }
    days.push(day);
  }
  return days;
}

/**
 * Which day of an `length`-day cycle a date falls on. Whole-week cycles count from the Monday on or
 * before the start date, so their days mean weekdays whatever day the plan starts; other lengths
 * count from the start date. Every schedule change shares the anchor, so edits never restart it.
 */
export function cycleIndex(block: Block, length: number, date: string): number {
  const anchor = length % 7 === 0 ? mondayOnOrBefore(block.startDate) : block.startDate;
  const n = daysBetween(anchor, date) % length;
  return n < 0 ? n + length : n;
}

function mondayOnOrBefore(date: string): string {
  return addDays(date, -((MON_FIRST.indexOf(weekdayOf(date)) + 7) % 7));
}
const MON_FIRST: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/**
 * The schedule in effect on a date (latest schedule change on or before it): a `cycle`, or the
 * legacy weekday `slots` and `rotation`.
 */
export function scheduleOn(
  block: Block,
  date: string,
): { slots: Block['slots']; rotation: string[]; cycle?: CycleDay[] } {
  let current: ReturnType<typeof scheduleOn> = { slots: block.slots, rotation: block.rotation, cycle: block.cycle };
  for (const change of block.scheduleChanges ?? []) {
    if (change.from <= date)
      current = {
        slots: change.slots ?? current.slots,
        rotation: change.rotation ?? current.rotation,
        cycle: change.cycle,
      };
  }
  return current;
}

/**
 * Record a schedule edit. Before the block starts it replaces the base schedule; once running it
 * takes effect from `from` (normally tomorrow) so past days keep their original meaning.
 */
export function withScheduleChange(block: Block, slots: Block['slots'], rotation: string[], from: string): Block {
  if (from <= block.startDate) return { ...block, slots, rotation, scheduleChanges: [] };
  const kept = (block.scheduleChanges ?? []).filter((c) => c.from < from);
  return { ...block, scheduleChanges: [...kept, { from, slots, rotation }] };
}

/** `withScheduleChange` for a cycle schedule. */
export function withCycleChange(block: Block, cycle: CycleDay[], from: string): Block {
  if (from <= block.startDate) return { ...block, cycle, scheduleChanges: [] };
  const kept = (block.scheduleChanges ?? []).filter((c) => c.from < from);
  return { ...block, scheduleChanges: [...kept, { from, cycle }] };
}

/**
 * Is a workout scheduled anywhere in the plan — base cycle, any schedule change, or (for a weekday
 * plan) a lift rotation? Such workouts can't be deleted.
 */
export function workoutInUse(block: Block, stat: Stat, id: string): boolean {
  const cycles = [block.cycle, ...(block.scheduleChanges ?? []).map((c) => c.cycle)];
  if (cycles.some((c) => c?.some((d) => d[stat] === id))) return true;
  if (stat !== 'strength') return false;
  return [block.rotation, ...(block.scheduleChanges ?? []).map((c) => c.rotation)].some((r) => r?.includes(id));
}

/** Days the block runs for: its full length, or up to `endedOn` if ended early. */
export function totalDays(block: Block): number {
  const full = block.weeks * 7;
  if (!block.endedOn) return full;
  return Math.max(0, Math.min(full, daysBetween(block.startDate, block.endedOn) + 1));
}

export function blockDay(block: Block, date: string): BlockDay | undefined {
  const index = daysBetween(block.startDate, date);
  if (index < 0 || index >= totalDays(block)) return undefined;
  return blockDays(block)[index];
}

/** Last day of the block (the early-end day if it was ended early). */
export function endDate(block: Block): string {
  return addDays(block.startDate, totalDays(block) - 1);
}

/**
 * Base XP for one full-credit session of a stat in a given week. Each week gets an equal share
 * of the block's expected XP, split across that week's sessions of the stat — so schedule edits
 * from next week on never change what past sessions were worth.
 */
export function baseXp(block: Block, stat: Stat, week = 0, days: BlockDay[] = blockDays(block)): number {
  const count = days.filter((d) => d.week === week && d.stats.includes(stat)).length;
  return count === 0 ? 0 : EXPECTED_XP / block.weeks / count;
}

export function effortForWeek(block: Block, week: number): number | undefined {
  return block.weeklyEffort[week];
}
