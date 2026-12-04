import { BONUS_PER_EXTRA_UNIT } from './constants';
import type { Entry, Exercise, LoggedSet, PlannedExercise, Session } from './types';

export type PrescriptionKind = 'calibration' | 'progress' | 'jump';

export interface Prescription {
  kind: PrescriptionKind;
  /** Last time's first-set load; undefined = choose your own (calibration / unloaded). */
  load?: number;
  /**
   * Target load per set: the same working set's load last time, else `load`. Set whenever `load`
   * is, so sets with different weights (pyramids, drop sets) are each compared with their own.
   */
  loads?: number[];
  /** Target reps (or seconds) per set. */
  targets: number[];
  /** Weight jump was earned but the last load is already the equipment max: progress by reps. */
  atMax: boolean;
}

export const value = (exercise: Exercise, set: LoggedSet): number =>
  (exercise.type === 'timed_hold' ? set.seconds : set.reps) ?? 0;

export const workingSets = (entry: Entry): LoggedSet[] =>
  entry.sets.filter((s) => !s.warmup && ((s.reps ?? 0) > 0 || (s.seconds ?? 0) > 0));

const isLoaded = (exercise: Exercise) => exercise.type === 'weighted_reps';

/**
 * Most recent on-plan performance of an exercise in `sessions` (chronological, all earlier than
 * the session being scored). One-day swaps never count as history.
 */
export function lastPerformance(exerciseId: string, sessions: Session[]): Entry | undefined {
  for (let i = sessions.length - 1; i >= 0; i--) {
    const entry = sessions[i]!.entries.find(
      (e) => e.exerciseId === exerciseId && e.swap === 'none' && !e.skipped && workingSets(e).length > 0,
    );
    if (entry) return entry;
  }
  return undefined;
}

/** Double progression: today's target from the last performance. */
export function prescribe(planned: PlannedExercise, exercise: Exercise, last?: Entry): Prescription {
  const n = planned.sets;
  if (!last) {
    return { kind: 'calibration', targets: Array(n).fill(planned.min), atMax: false };
  }
  const sets = workingSets(last).slice(0, n);
  const lastValues = sets.map((s) => value(exercise, s));
  const lastLoad = isLoaded(exercise) ? sets[0]?.load : undefined;
  const loads = lastLoad === undefined ? undefined : Array.from({ length: n }, (_, i) => sets[i]?.load ?? lastLoad);
  const allTop = sets.length >= n && lastValues.every((v) => v >= planned.max);

  if (allTop && isLoaded(exercise) && lastLoad !== undefined) {
    // The user picks the new weight — the app only knows a jump was earned.
    if (exercise.maxLoad === undefined || lastLoad < exercise.maxLoad) {
      return { kind: 'jump', load: lastLoad, loads, targets: Array(n).fill(planned.min), atMax: false };
    }
    return { kind: 'progress', load: lastLoad, loads, targets: pad(lastValues, n, planned.min), atMax: true };
  }
  return { kind: 'progress', load: lastLoad, loads, targets: pad(lastValues, n, planned.min), atMax: false };
}

function pad(values: number[], n: number, fill: number): number[] {
  const out = values.slice(0, n);
  while (out.length < n) out.push(fill);
  return out;
}

export interface EntryScore {
  score: number;
  bonus: number;
}

/** Reps above the range only count when you can't add load (bodyweight, holds, or at max). */
function canExceedRange(exercise: Exercise, rx: Prescription) {
  return !isLoaded(exercise) || rx.atMax;
}

export function scoreEntry(
  planned: PlannedExercise,
  exercise: Exercise,
  entry: Entry | undefined,
  rx: Prescription,
): EntryScore {
  if (!entry || entry.skipped) return { score: 0, bonus: 0 };
  const sets = workingSets(entry).slice(0, planned.sets);
  if (sets.length === 0) return { score: 0, bonus: 0 };

  // Calibration and one-day swaps: completion of sets × min at whatever load.
  if (rx.kind === 'calibration' || entry.swap === 'oneDay') {
    const done = sets.reduce((sum, s) => sum + Math.min(value(exercise, s), planned.min), 0);
    return { score: Math.min(1, done / (planned.sets * planned.min)), bonus: 0 };
  }

  const uncapped = canExceedRange(exercise, rx);
  const counted = (s: LoggedSet) => (uncapped ? value(exercise, s) : Math.min(value(exercise, s), planned.max));
  const weighted = isLoaded(exercise) && rx.load !== undefined;
  const loadOf = (s: LoggedSet) => (weighted ? (s.load ?? 0) : 1);
  // Each set is measured against the same set last time, so a pyramid repeated exactly matches.
  const targetLoad = (i: number) => (weighted ? (rx.loads?.[i] ?? rx.load ?? 1) : 1);

  const targetWork = rx.targets.reduce((sum, t, i) => sum + t * targetLoad(i), 0);
  const actualWork = sets.reduce((sum, s) => sum + counted(s) * loadOf(s), 0);
  const score = targetWork === 0 ? 1 : Math.min(1, actualWork / targetWork);

  const atTargetLoad = sets.every((s, i) => loadOf(s) >= targetLoad(i));
  let bonus = 0;
  if (rx.kind === 'jump') {
    // Full bonus when every set is heavier than the same set last time and still hits the bottom
    // of the range; partial bonus for the share of sets that went heavier.
    const complete = sets.length >= planned.sets && sets.every((s) => value(exercise, s) >= planned.min);
    const heavier = sets.filter((s, i) => loadOf(s) > targetLoad(i)).length;
    bonus = complete && atTargetLoad ? heavier / planned.sets : 0;
  } else if (atTargetLoad) {
    const extra = sets.reduce((sum, s) => sum + counted(s), 0) - rx.targets.reduce((a, b) => a + b, 0);
    const unit = exercise.type === 'timed_hold' ? exercise.increment : 1;
    bonus = Math.max(0, Math.min(1, (extra / unit) * BONUS_PER_EXTRA_UNIT));
  }
  return { score, bonus };
}
