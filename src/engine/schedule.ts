import { EXPECTED_XP } from './constants';
import { addDays, daysBetween, weekdayOf } from './dates';
import type { Block, SlotKind, StaminaDay, Stat, Template, Weekday } from './types';

export interface BlockDay {
  date: string;
  /** 0-based day offset within the block. */
  index: number;
  /** 0-based week within the block. */
  week: number;
  weekday: Weekday;
  /** Legacy single kind; being replaced by `stats`. */
  kind: SlotKind;
  /** Stats with a session scheduled this day, in display order (empty on a rest day). */
  stats: Stat[];
  /** The strength workout, when strength is scheduled. */
  template?: Template;
  /** The cardio targets, when stamina is scheduled. */
  stamina?: StaminaDay;
}

/** Every calendar day of the block, with its slot kind and assigned template. */
export function blockDays(block: Block): BlockDay[] {
  const days: BlockDay[] = [];
  let strengthCount = 0;
  for (let i = 0; i < totalDays(block); i++) {
    const date = addDays(block.startDate, i);
    const weekday = weekdayOf(date);
    const { slots, rotation } = scheduleOn(block, date);
    const kind = slots[weekday];
    const day: BlockDay = {
      date,
      index: i,
      week: Math.floor(i / 7),
      weekday,
      kind,
      stats: kind === 'rest' ? [] : [kind],
    };
    if (kind === 'strength' && rotation.length > 0) {
      const templateId = rotation[strengthCount % rotation.length]!;
      day.template = block.templates[templateId];
      strengthCount++;
    } else if (kind === 'stamina') {
      day.stamina = block.staminaDays[weekday];
    }
    days.push(day);
  }
  return days;
}

/** The slots and rotation in effect on a date (latest schedule change on or before it). */
export function scheduleOn(block: Block, date: string): { slots: Block['slots']; rotation: string[] } {
  let current = { slots: block.slots, rotation: block.rotation };
  for (const change of block.scheduleChanges ?? []) {
    if (change.from <= date) current = { slots: change.slots, rotation: change.rotation };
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
