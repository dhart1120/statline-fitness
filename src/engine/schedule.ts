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
  kind: SlotKind;
  template?: Template;
  stamina?: StaminaDay;
}

/** Every calendar day of the block, with its slot kind and assigned template. */
export function blockDays(block: Block): BlockDay[] {
  const days: BlockDay[] = [];
  let strengthCount = 0;
  for (let i = 0; i < block.weeks * 7; i++) {
    const date = addDays(block.startDate, i);
    const weekday = weekdayOf(date);
    const kind = block.slots[weekday];
    const day: BlockDay = { date, index: i, week: Math.floor(i / 7), weekday, kind };
    if (kind === 'strength' && block.rotation.length > 0) {
      const templateId = block.rotation[strengthCount % block.rotation.length]!;
      day.template = block.templates[templateId];
      strengthCount++;
    } else if (kind === 'stamina') {
      day.stamina = block.staminaDays[weekday];
    }
    days.push(day);
  }
  return days;
}

export function blockDay(block: Block, date: string): BlockDay | undefined {
  const index = daysBetween(block.startDate, date);
  if (index < 0 || index >= block.weeks * 7) return undefined;
  return blockDays(block)[index];
}

export function endDate(block: Block): string {
  return addDays(block.startDate, block.weeks * 7 - 1);
}

/** Base XP for one full-credit session of a stat: expected XP spread across the block's sessions. */
export function baseXp(block: Block, stat: Stat): number {
  const count = blockDays(block).filter((d) => d.kind === stat).length;
  return count === 0 ? 0 : EXPECTED_XP / count;
}

export function effortForWeek(block: Block, week: number): number | undefined {
  return block.weeklyEffort[week];
}
