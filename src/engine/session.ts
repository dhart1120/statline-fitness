import { BONUS_RATE, PARTIAL_XP_FRACTION, TIER_FULL_AT, TIER_NO_CREDIT_BELOW } from './constants';
import type { BlockDay } from './schedule';
import { type EntryScore, type Prescription, performances, prescribe, prescribeFrom, scoreEntry } from './strength';
import type { Exercise, PlannedExercise, Session, Tier } from './types';

export interface SessionResult {
  score: number;
  bonus: number;
  tier: Tier;
  xp: number;
  entries?: { planned: PlannedExercise; rx: Prescription; result: EntryScore }[];
}

export function tierOf(score: number): Tier {
  if (score < TIER_NO_CREDIT_BELOW) return 'none';
  if (score < TIER_FULL_AT) return 'partial';
  return 'full';
}

export function xpFor(tier: Tier, base: number, bonus: number): number {
  if (tier === 'full') return base + base * BONUS_RATE * bonus;
  if (tier === 'partial') return base * PARTIAL_XP_FRACTION;
  return 0;
}

const mean = (xs: number[]) => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);

/** Today's targets for every planned exercise, given earlier sessions (chronological). */
export function prescriptionsFor(
  day: BlockDay,
  exercises: Record<string, Exercise>,
  prior: Session[],
  chosen: Record<string, string> = {},
): Record<string, Prescription> {
  const out: Record<string, Prescription> = {};
  for (const planned of day.template?.exercises ?? []) {
    const exerciseId = chosen[planned.id] ?? planned.exerciseId;
    const exercise = exercises[exerciseId];
    if (!exercise) continue;
    out[planned.id] = prescribeFrom(planned, exercise, performances(exerciseId, prior));
  }
  return out;
}

/**
 * Score one session against its scheduled day.
 * `prior` = all sessions of the block logged before this one, in chronological order.
 */
export function scoreSession(
  session: Session,
  day: BlockDay,
  base: number,
  exercises: Record<string, Exercise>,
  prior: Session[],
): SessionResult {
  if (session.outsideWindow || !day.stats.includes(session.stat)) {
    return { score: 0, bonus: 0, tier: 'none', xp: 0 };
  }

  if (session.stat === 'stamina') {
    const plan = session.staminaPlan ?? day.stamina;
    const target = plan?.targetMin ?? 30;
    const minutes = session.cardio?.minutes ?? 0;
    const score = Math.min(1, minutes / target);
    const max = plan?.maxMin;
    const bonus = max && max > target ? Math.max(0, Math.min(1, (minutes - target) / (max - target))) : 0;
    const checklist = plan?.checklist ?? [];
    const allChecked = checklist.every((item) => session.checklist?.[item]);
    let tier = tierOf(score);
    if (tier === 'full' && !allChecked) tier = 'partial';
    return { score, bonus, tier, xp: xpFor(tier, base, bonus) };
  }

  if (session.offPlan) {
    const did = session.entries.some((e) => !e.skipped && e.sets.length > 0);
    const tier: Tier = did ? 'full' : 'none';
    return { score: did ? 1 : 0, bonus: 0, tier, xp: xpFor(tier, base, 0) };
  }

  const planned = session.planned ?? day.template?.exercises ?? [];
  const entries = planned.map((p) => {
    const entry = session.entries.find((e) => e.plannedExerciseId === p.id);
    const exerciseId = entry?.exerciseId ?? p.exerciseId;
    const exercise = exercises[exerciseId];
    const rx = exercise
      ? entry?.swap === 'oneDay'
        ? prescribe(p, exercise)
        : prescribeFrom(p, exercise, performances(exerciseId, prior))
      : { kind: 'calibration' as const, targets: [], atMax: false };
    const result = exercise ? scoreEntry(p, exercise, entry, rx) : { score: 0, bonus: 0 };
    return { planned: p, rx, result };
  });
  const score = mean(entries.map((e) => e.result.score));
  const bonus = mean(entries.map((e) => e.result.bonus));
  const tier = tierOf(score);
  return { score, bonus, tier, xp: xpFor(tier, base, bonus), entries };
}
