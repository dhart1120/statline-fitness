import { addDays, weekdayOf } from './dates';
import { cycleIndex } from './schedule';
import type { Block, CardioWorkout, CycleDay, ScheduleChange, SlotKind, StaminaDay, Stat, Weekday } from './types';

/*
 * Plans used to schedule by weekday (`slots`), cycle lift days through `rotation`, and define cardio
 * per weekday (`staminaDays`). This module keeps those rules frozen, to convert old plans into
 * cycles and to prove the conversion changes nothing.
 */

const WEEK: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** One day as the weekday rules schedule it. */
export interface LegacyDay {
  date: string;
  stats: Stat[];
  /** Rotation entry for a lift day (absent when the rotation is empty). */
  templateId?: string;
  stamina?: StaminaDay;
}

interface Segment {
  from: string;
  slots: Record<Weekday, SlotKind>;
  rotation: string[];
}

function segments(block: Block): Segment[] {
  if (!block.slots) return [];
  const segs: Segment[] = [{ from: block.startDate, slots: block.slots, rotation: block.rotation ?? [] }];
  for (const c of block.scheduleChanges ?? []) {
    if (c.slots && c.rotation) segs.push({ from: c.from, slots: c.slots, rotation: c.rotation });
  }
  return segs;
}

function segmentOn(segs: Segment[], date: string): Segment | undefined {
  let current = segs[0];
  for (const s of segs.slice(1)) if (s.from <= date) current = s;
  return current;
}

/**
 * Every day of the plan's full length under the weekday rules. The k-th lift day of the plan uses
 * `rotation[k % rotation.length]` of the schedule in effect, counting across schedule changes.
 */
export function legacyDays(block: Block): LegacyDay[] {
  const segs = segments(block);
  const days: LegacyDay[] = [];
  let lifts = 0;
  for (let i = 0; i < block.weeks * 7; i++) {
    const date = addDays(block.startDate, i);
    const weekday = weekdayOf(date);
    const seg = segmentOn(segs, date);
    const kind = seg?.slots[weekday] ?? 'rest';
    const day: LegacyDay = { date, stats: kind === 'rest' ? [] : [kind] };
    if (kind === 'strength' && seg && seg.rotation.length > 0) {
      day.templateId = seg.rotation[lifts % seg.rotation.length];
      lifts++;
    } else if (kind === 'stamina') {
      day.stamina = block.staminaDays?.[weekday];
    }
    days.push(day);
  }
  return days;
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * Convert a weekday plan to cycle form without changing any day. Each schedule segment becomes a
 * cycle long enough for its rotation to line up with the week again (Mon/Wed/Fri with A/B → 14
 * days), filled by replaying the weekday rules from the segment's start. Cardio days become named
 * cardio workouts, identical ones merged. Legacy fields stay in place; a plan that already has a
 * cycle is returned as is.
 */
export function legacyToCycle(block: Block): Block {
  if (block.cycle) return block;
  const segs = segments(block);
  if (segs.length === 0) return { ...block, cycle: Array.from({ length: 7 }, () => ({})), cardioWorkouts: {} };
  const { workouts, byWeekday } = cardioWorkouts(block, segs);
  const liftDays = legacyDays(block).filter((d) => d.templateId !== undefined);

  const toCycle = (seg: Segment): CycleDay[] => {
    const lifts = WEEK.filter((wd) => seg.slots[wd] === 'strength').length;
    const r = seg.rotation.length;
    const length = lifts > 0 && r > 0 ? (7 * r) / gcd(lifts, r) : 7;
    const cycle: CycleDay[] = Array.from({ length }, () => ({}));
    let k = liftDays.filter((d) => d.date < seg.from).length;
    for (let j = 0; j < length; j++) {
      const date = addDays(seg.from, j);
      const weekday = weekdayOf(date);
      const kind = seg.slots[weekday];
      const day: CycleDay = {};
      // '' keeps a scheduled session that has no workout behind it, as the weekday rules did.
      if (kind === 'strength') day.strength = r > 0 ? seg.rotation[k++ % r] : '';
      if (kind === 'stamina') day.stamina = byWeekday[weekday] ?? '';
      cycle[cycleIndex(block, length, date)] = day;
    }
    return cycle;
  };

  const changes = block.scheduleChanges?.map(
    (c): ScheduleChange =>
      c.cycle || !c.slots || !c.rotation ? c : { ...c, cycle: toCycle({ ...c, slots: c.slots, rotation: c.rotation }) },
  );
  return {
    ...block,
    cycle: toCycle(segs[0]!),
    cardioWorkouts: workouts,
    ...(changes && { scheduleChanges: changes }),
  };
}

/** One named workout per distinct cardio day that some schedule uses. */
function cardioWorkouts(
  block: Block,
  segs: Segment[],
): { workouts: Record<string, CardioWorkout>; byWeekday: Partial<Record<Weekday, string>> } {
  const workouts: Record<string, CardioWorkout> = {};
  const byWeekday: Partial<Record<Weekday, string>> = {};
  const byKey = new Map<string, string>();
  const names = new Set<string>();
  for (const wd of WEEK) {
    const day = block.staminaDays?.[wd];
    if (!day || !segs.some((s) => s.slots[wd] === 'stamina')) continue;
    const key = JSON.stringify([day.targetMin, day.maxMin, day.activities, day.note, day.checklist]);
    const known = byKey.get(key);
    if (known) {
      byWeekday[wd] = known;
      continue;
    }
    const base = day.maxMin ? `Cardio ${day.targetMin}–${day.maxMin} min` : `Cardio ${day.targetMin} min`;
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} (${n})`;
    names.add(name);
    const id = `cardio-${wd}`;
    workouts[id] = { id, name, ...day };
    byKey.set(key, id);
    byWeekday[wd] = id;
  }
  return { workouts, byWeekday };
}
