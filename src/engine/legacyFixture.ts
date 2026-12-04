import { phase1Block } from '../data/phase1';
import type { Block, SlotKind, StaminaDay, Weekday } from './types';

/*
 * Test fixtures: plans as older builds stored them (weekday slots, a lift rotation, cardio per
 * weekday), for testing the conversion to cycles. Not used by the app.
 */

const WEEK: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** A cycle-form plan rewritten in weekday form; cardio targets come from the cycle's first week. */
export function asWeekdayPlan(block: Block, slots: Record<Weekday, SlotKind>, rotation: string[]): Block {
  const { cycle = [], cardioWorkouts = {}, ...rest } = block;
  const staminaDays: Partial<Record<Weekday, StaminaDay>> = {};
  WEEK.forEach((wd, i) => {
    const workout = cardioWorkouts[cycle[i]?.stamina ?? ''];
    if (!workout) return;
    const { id: _id, name: _name, ...targets } = workout;
    staminaDays[wd] = targets;
  });
  return { ...rest, slots, rotation, staminaDays };
}

export const PHASE1_SLOTS: Record<Weekday, SlotKind> = {
  mon: 'strength',
  tue: 'stamina',
  wed: 'strength',
  thu: 'stamina',
  fri: 'strength',
  sat: 'stamina',
  sun: 'rest',
};

/** Phase 1 as it was stored before cycles: Mon/Wed/Fri lifts rotating A/B, cardio Tue/Thu/Sat. */
export const weekdayPhase1 = (startDate: string): Block =>
  asWeekdayPlan(phase1Block(startDate), PHASE1_SLOTS, ['A', 'B']);
