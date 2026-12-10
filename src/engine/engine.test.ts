import { describe, expect, it } from 'vitest';
import { EXERCISES, phase1Block } from '../data/phase1';
import { PRESETS } from '../data/presets';
import {
  computeBlockState,
  currentStreak,
  type DayResult,
  exerciseHistory,
  lastCardioNote,
  lastNote,
  planStreak,
  rankFor,
  ringFor,
  ringWith,
} from './block';
import { MISS_PENALTY_FRACTION } from './constants';
import { addDays, clockIn, parseTime, weekdayOf } from './dates';
import { legacyDays, legacyToCycle } from './legacy';
import { asWeekdayPlan, PHASE1_SLOTS, weekdayPhase1 } from './legacyFixture';
import { buildReminder, dueReminder, openStatsToday, type ReminderSettings, reminderSlots } from './reminders';
import { baseXp, blockDay, blockDays, withCycleChange, workoutInUse } from './schedule';
import { tierOf, xpFor } from './session';
import { prescribe, scoreEntry } from './strength';
import type { Block, CardioWorkout, CycleDay, Entry, Exercise, PlannedExercise, Session } from './types';

const ex = Object.fromEntries(EXERCISES.map((e) => [e.id, e])) as Record<string, Exercise>;
const START = '2026-12-07'; // a Monday
const block = phase1Block(START);

const legPress: PlannedExercise = { id: 'A1', exerciseId: 'leg-press', sets: 3, min: 10, max: 12 };
const sets = (load: number, ...reps: number[]) => reps.map((r) => ({ load, reps: r }));
const entry = (exerciseId: string, s: Entry['sets'], extra: Partial<Entry> = {}): Entry => ({
  plannedExerciseId: 'A1',
  exerciseId,
  swap: 'none',
  sets: s,
  ...extra,
});

describe('schedule', () => {
  it('rotates templates A/B/A then B/A/B across Mon/Wed/Fri', () => {
    const lifts = blockDays(block)
      .filter((d) => d.stats.includes('strength'))
      .slice(0, 6);
    expect(lifts.map((d) => d.template?.id)).toEqual(['A', 'B', 'A', 'B', 'A', 'B']);
    expect(lifts.map((d) => d.weekday)).toEqual(['mon', 'wed', 'fri', 'mon', 'wed', 'fri']);
  });

  it('splits 1000 expected XP into equal weekly budgets (Phase 1: 1000/18 per session)', () => {
    expect(baseXp(block, 'strength')).toBeCloseTo(1000 / 18);
    expect(baseXp(block, 'stamina')).toBeCloseTo(1000 / 18);
  });

  it('computes weekdays from dates', () => {
    expect(weekdayOf(START)).toBe('mon');
    expect(weekdayOf(addDays(START, 6))).toBe('sun');
  });
});

describe('prescribe (double progression)', () => {
  it('calibrates with no history', () => {
    const rx = prescribe(legPress, ex['leg-press']!);
    expect(rx).toMatchObject({ kind: 'calibration', targets: [] });
  });

  it('flags a weight jump but keeps the last weight for the user to raise', () => {
    const rx = prescribe(legPress, ex['leg-press']!, entry('leg-press', sets(180, 12, 12, 12)));
    expect(rx).toMatchObject({ kind: 'jump', load: 180, loads: [180, 180, 180], targets: [12, 12, 12] });
  });

  it('keeps each set’s own weight, filling missing sets with the first set’s', () => {
    const rx = prescribe(legPress, ex['leg-press']!, entry('leg-press', [...sets(160, 12), ...sets(180, 11)]));
    expect(rx).toMatchObject({ kind: 'progress', load: 160, loads: [160, 180, 160], targets: [12, 11] });
  });

  it('asks to match last time otherwise', () => {
    const rx = prescribe(legPress, ex['leg-press']!, entry('leg-press', sets(180, 12, 11, 10)));
    expect(rx).toMatchObject({ kind: 'progress', load: 180, targets: [12, 11, 10] });
  });

  it('ignores warm-up sets', () => {
    const last = entry('leg-press', [{ load: 90, reps: 12, warmup: true }, ...sets(180, 12, 12, 12)]);
    expect(prescribe(legPress, ex['leg-press']!, last)).toMatchObject({ kind: 'jump', load: 180 });
  });

  it('switches to rep progression at equipment max', () => {
    const bench: PlannedExercise = { id: 'A2', exerciseId: 'db-bench', sets: 3, min: 8, max: 12 };
    const rx = prescribe(bench, ex['db-bench']!, entry('db-bench', sets(75, 12, 12, 12)));
    expect(rx).toMatchObject({ kind: 'progress', load: 75, atMax: true });
  });
});

describe('scoreEntry', () => {
  const lp = ex['leg-press']!;

  it('gives full bonus when every set goes heavier, by any amount the user chose', () => {
    const rx = prescribe(legPress, lp, entry('leg-press', sets(180, 12, 12, 12)));
    expect(scoreEntry(legPress, lp, entry('leg-press', sets(190, 10, 10, 10)), rx)).toEqual({ score: 1, bonus: 1 });
    expect(scoreEntry(legPress, lp, entry('leg-press', sets(185, 10, 10, 10)), rx)).toEqual({ score: 1, bonus: 1 });
  });

  it('gives partial jump bonus for the share of sets that went heavier', () => {
    const rx = prescribe(legPress, lp, entry('leg-press', sets(180, 12, 12, 12)));
    const r = scoreEntry(legPress, lp, entry('leg-press', [{ load: 190, reps: 10 }, ...sets(180, 12, 12)]), rx);
    expect(r).toEqual({ score: 1, bonus: 1 / 3 });
  });

  it('gives no jump bonus for staying at the same weight', () => {
    const rx = prescribe(legPress, lp, entry('leg-press', sets(180, 12, 12, 12)));
    expect(scoreEntry(legPress, lp, entry('leg-press', sets(180, 12, 12, 12)), rx)).toEqual({ score: 1, bonus: 0 });
  });

  describe('sets at different weights', () => {
    const pyramid = entry('leg-press', [...sets(160, 12), ...sets(180, 12), ...sets(200, 12)]);

    it('gives no jump bonus for repeating each set’s weight from last time', () => {
      const rx = prescribe(legPress, lp, pyramid);
      const r = scoreEntry(
        legPress,
        lp,
        entry('leg-press', [...sets(160, 10), ...sets(180, 10), ...sets(200, 10)]),
        rx,
      );
      expect(r).toEqual({ score: 1, bonus: 0 });
    });

    it('counts a set as heavier only against the same set last time', () => {
      const rx = prescribe(legPress, lp, pyramid);
      const r = scoreEntry(
        legPress,
        lp,
        entry('leg-press', [...sets(170, 10), ...sets(180, 10), ...sets(200, 10)]),
        rx,
      );
      expect(r).toEqual({ score: 1, bonus: 1 / 3 });
    });

    it('scores a drop set repeated exactly as full, with rep bonus still possible', () => {
      const drop = entry('leg-press', [...sets(200, 11), ...sets(180, 11), ...sets(160, 11)]);
      const rx = prescribe(legPress, lp, drop);
      expect(scoreEntry(legPress, lp, drop, rx)).toEqual({ score: 1, bonus: 0 });
      const more = entry('leg-press', [...sets(200, 12), ...sets(180, 11), ...sets(160, 11)]);
      expect(scoreEntry(legPress, lp, more, rx)).toEqual({ score: 1, bonus: 0.25 });
    });
  });

  it('gives no jump bonus if the heavier weight drops below the rep range', () => {
    const rx = prescribe(legPress, lp, entry('leg-press', sets(180, 12, 12, 12)));
    expect(scoreEntry(legPress, lp, entry('leg-press', sets(200, 9, 8, 8)), rx).bonus).toBe(0);
  });

  it('gives a quarter bonus per extra rep, capped at 1', () => {
    const rx = prescribe(legPress, lp, entry('leg-press', sets(180, 10, 10, 10)));
    expect(scoreEntry(legPress, lp, entry('leg-press', sets(180, 11, 10, 10)), rx).bonus).toBe(0.25);
    expect(scoreEntry(legPress, lp, entry('leg-press', sets(180, 12, 12, 12)), rx).bonus).toBe(1);
  });

  it('does not count reps above the range toward work or bonus', () => {
    const rx = prescribe(legPress, lp, entry('leg-press', sets(180, 12, 12, 11)));
    const r = scoreEntry(legPress, lp, entry('leg-press', sets(180, 20, 20, 12)), rx);
    expect(r.bonus).toBe(0.25);
  });

  it('scores half a workout as half', () => {
    const rx = prescribe(legPress, lp, entry('leg-press', sets(180, 10, 10, 10)));
    expect(scoreEntry(legPress, lp, entry('leg-press', sets(180, 10, 5)), rx).score).toBeCloseTo(0.5);
  });

  it('scores a skipped exercise as zero', () => {
    const rx = prescribe(legPress, lp);
    expect(scoreEntry(legPress, lp, entry('leg-press', [], { skipped: true }), rx)).toEqual({ score: 0, bonus: 0 });
  });

  it('scores a one-day swap as completion with no bonus', () => {
    const rx = prescribe(legPress, ex['smith-squat']!);
    const r = scoreEntry(
      legPress,
      ex['smith-squat']!,
      entry('smith-squat', sets(95, 12, 12, 12), { swap: 'oneDay' }),
      rx,
    );
    expect(r).toEqual({ score: 1, bonus: 0 });
  });

  it('lets timed holds progress by seconds (5 s = one unit)', () => {
    const plank: PlannedExercise = { id: 'A6', exerciseId: 'plank', sets: 2, min: 30, max: 45 };
    const p = ex.plank!;
    const rx = prescribe(plank, p, entry('plank', [{ seconds: 30 }, { seconds: 30 }]));
    expect(scoreEntry(plank, p, entry('plank', [{ seconds: 40 }, { seconds: 30 }]), rx)).toEqual({
      score: 1,
      bonus: 0.5,
    });
  });
});

describe('full credit at the bottom of the range, bonus for beating your best', () => {
  const curl: PlannedExercise = { id: 'A1', exerciseId: 'db-curl', sets: 3, min: 8, max: 12 };
  const dc = ex['db-curl']!;
  const did = (load: number, ...reps: number[]) => entry('db-curl', sets(load, ...reps));
  /** Score `today` with `history` as earlier performances, newest first. */
  const score = (today: Entry, ...history: Entry[]) =>
    scoreEntry(curl, dc, today, prescribe(curl, dc, history[0], history.slice(1)));

  it('gives full credit for the bottom of the range, whatever last time was', () => {
    expect(score(did(30, 8, 8, 8), did(30, 9, 9, 9))).toEqual({ score: 1, bonus: 0 });
    expect(score(did(30, 8, 8, 8), did(30, 12, 12, 11))).toEqual({ score: 1, bonus: 0 });
  });

  it('scores a standard curl progression as full every time', () => {
    const s1 = did(30, 10, 10, 10);
    const s2 = did(30, 12, 12, 12);
    const s3 = did(35, 8, 8, 8);
    expect(score(s2, s1)).toEqual({ score: 1, bonus: 1 }); // +6 reps
    expect(score(s3, s2, s1)).toEqual({ score: 1, bonus: 1 }); // heavier on every set
    expect(score(did(35, 8, 8, 8), s3, s2, s1)).toEqual({ score: 1, bonus: 0 }); // best at 35 resets
  });

  it('credits a missed weight increase, then expects the new weight next time', () => {
    const tryOne = did(35, 8, 7, 6);
    const before = did(30, 12, 12, 12);
    expect(score(tryOne, before)).toEqual({ score: 1, bonus: 0 });
    expect(score(did(35, 8, 8, 8), tryOne, before)).toEqual({ score: 1, bonus: 0.75 });
    expect(score(did(35, 8, 7, 6), tryOne, before).score).toBeCloseTo(0.875);
    expect(score(did(30, 8, 8, 8), tryOne, before).score).toBeCloseTo(720 / 840);
  });

  it('gives no bonus for recovering after holding back', () => {
    const best = did(30, 10, 10, 10);
    const dip = did(30, 10, 10, 8);
    expect(score(dip, best)).toEqual({ score: 1, bonus: 0 });
    expect(score(did(30, 10, 10, 10), dip, best)).toEqual({ score: 1, bonus: 0 });
    expect(score(did(30, 11, 10, 10), dip, best)).toEqual({ score: 1, bonus: 0.25 });
  });

  it('only looks back to the last weight change for the best', () => {
    const older = did(25, 12, 12, 12);
    expect(score(did(30, 9, 9, 9), did(30, 8, 8, 8), older)).toEqual({ score: 1, bonus: 0.75 });
  });

  it('shows last time as logged, and keeps the best at this weight for the bonus', () => {
    const rx = prescribe(curl, dc, did(30, 10, 10, 8), [did(30, 10, 10, 10)]);
    expect(rx).toMatchObject({ targets: [10, 10, 8], toBeat: 30 });
  });

  it('shows reps above the range as logged, but does not count them toward the bonus mark', () => {
    expect(prescribe(curl, dc, did(30, 14, 12, 11))).toMatchObject({ targets: [14, 12, 11], toBeat: 35 });
  });

  it('does not let extra reps make up for a lighter weight', () => {
    expect(score(did(25, 12, 12, 12), did(30, 10, 10, 10)).score).toBeCloseTo(600 / 720);
  });

  it('measures the best against the weight it was done at, not an older stint at that weight', () => {
    const recent = did(30, 8, 8, 8);
    expect(score(did(30, 9, 9, 9), recent, did(25, 8, 8, 8), did(30, 12, 12, 11)).bonus).toBe(0.75);
  });

  it('gives no bonus for repeating bodyweight reps above the range', () => {
    const pushUp: PlannedExercise = { id: 'A1', exerciseId: 'push-up', sets: 3, min: 8, max: 12 };
    const pu = ex['push-up']!;
    const last = entry('push-up', [{ reps: 20 }, { reps: 20 }, { reps: 20 }]);
    const rx = prescribe(pushUp, pu, last);
    expect(rx.toBeat).toBe(60);
    expect(scoreEntry(pushUp, pu, last, rx)).toEqual({ score: 1, bonus: 0 });
    expect(scoreEntry(pushUp, pu, entry('push-up', [{ reps: 21 }, { reps: 20 }, { reps: 20 }]), rx).bonus).toBe(0.25);
  });

  it('compares the bonus by total reps, not set by set', () => {
    expect(score(did(30, 12, 10, 8), did(30, 10, 10, 10)).bonus).toBe(0);
    expect(score(did(30, 12, 10, 9), did(30, 10, 10, 10)).bonus).toBe(0.25);
  });
});

describe('tiers and ranks', () => {
  it('maps scores to tiers at 70% and 90%', () => {
    expect(tierOf(0.69)).toBe('none');
    expect(tierOf(0.7)).toBe('partial');
    expect(tierOf(0.9)).toBe('full');
  });

  it('caps session XP at 1.5x base', () => {
    expect(xpFor('full', 100, 1)).toBe(150);
    expect(xpFor('partial', 100, 1)).toBe(25);
    expect(xpFor('none', 100, 1)).toBe(0);
  });

  it('ranks at 300 / 600 / 900', () => {
    expect([0, 299, 300, 600, 899, 900, 1200].map(rankFor)).toEqual([1, 1, 2, 3, 3, 4, 4]);
    expect(ringFor(450)).toBeCloseTo(0.5);
    expect(ringFor(950)).toBe(1);
  });

  it('fills the expected ring within the current rank, capped at full', () => {
    expect(ringWith(300, 150)).toBeCloseTo(0.5);
    expect(ringWith(250, 100)).toBe(1); // would cross into rank 2: stops at a full ring
    expect(ringWith(950, 50)).toBe(1);
  });
});

describe('computeBlockState', () => {
  let n = 0;
  const staminaSession = (date: string, minutes: number, checklist: Record<string, boolean>): Session => ({
    id: `s${n++}`,
    blockId: block.id,
    windowDate: date,
    loggedAt: `${date}T08:00:00`,
    stat: 'stamina',
    entries: [],
    cardio: { minutes, activity: 'Bike' },
    checklist,
  });
  const tue = addDays(START, 1);
  const allMobility = { '10 min mobility': true };

  it('starts everyone at rank 1 with nothing logged', () => {
    const state = computeBlockState(block, [], ex, { today: START, minutes: 600 });
    expect(state.strength).toMatchObject({ xp: 0, rank: 1 });
    expect(state.days[0]!.status).toBe('open');
  });

  it('credits a full stamina session with a time bonus', () => {
    const state = computeBlockState(block, [staminaSession(tue, 40, allMobility)], ex, { today: tue, minutes: 600 });
    expect(state.stamina.xp).toBeCloseTo(baseXp(block, 'stamina') * 1.5);
    expect(state.days[1]!.status).toBe('full');
  });

  it('caps stamina at partial when the checklist is incomplete', () => {
    const state = computeBlockState(block, [staminaSession(tue, 30, {})], ex, { today: tue, minutes: 600 });
    expect(state.days[1]!.status).toBe('partial');
  });

  it('charges a miss once the window closes, flooring XP at 0', () => {
    const state = computeBlockState(block, [], ex, { today: addDays(START, 2), minutes: 600 });
    expect(state.days[0]!.status).toBe('missed');
    expect(state.days[1]!.status).toBe('missed');
    expect(state.strength.xp).toBe(0);
  });

  it('subtracts half a base for a miss after earning XP', () => {
    const sat = addDays(START, 5);
    const nextTue = addDays(START, 8);
    const sessions = [
      staminaSession(tue, 30, allMobility),
      staminaSession(addDays(START, 3), 20, {
        'TRX rows — 2 easy sets': true,
        'Push-ups — 2 easy sets': true,
        'Planks — 2 easy sets': true,
      }),
    ];
    const state = computeBlockState(block, sessions, ex, { today: nextTue, minutes: 600 });
    const base = baseXp(block, 'stamina');
    expect(state.days.find((d) => d.day.date === sat)!.status).toBe('missed');
    expect(state.stamina.xp).toBeCloseTo(1.5 * base); // 2 × base − 0.5 × base
  });

  it('ignores sessions logged outside the window', () => {
    const s = { ...staminaSession(tue, 40, allMobility), outsideWindow: true };
    const state = computeBlockState(block, [s], ex, { today: tue, minutes: 600 });
    expect(state.stamina.xp).toBe(0);
  });

  it('uses earlier sessions as strength history for progression bonuses', () => {
    const mon = START;
    const fri = addDays(START, 4); // Day A again
    const dayA = block.templates.A!;
    const full = (date: string, bump: number): Session => ({
      id: `str-${date}`,
      blockId: block.id,
      windowDate: date,
      loggedAt: `${date}T07:00:00`,
      stat: 'strength',
      templateId: 'A',
      entries: dayA.exercises.map((p) => ({
        plannedExerciseId: p.id,
        exerciseId: p.exerciseId,
        swap: 'none',
        sets: Array.from({ length: p.sets }, () =>
          ex[p.exerciseId]!.type === 'timed_hold' ? { seconds: p.min } : { load: 50, reps: p.min + bump },
        ),
      })),
    });
    const state = computeBlockState(block, [full(mon, 0), full(fri, 1)], ex, { today: fri, minutes: 600 });
    const monDay = state.days[0]!;
    const friDay = state.days[4]!;
    expect(monDay.stats.strength!.best!.result.bonus).toBe(0); // calibration
    expect(friDay.stats.strength!.best!.result.bonus).toBeGreaterThan(0); // +1 rep per set on loaded lifts
    expect(friDay.xp).toBeGreaterThan(monDay.xp);
  });
});

describe('plan edits do not rewrite history', () => {
  const tue = addDays(START, 1);
  const mobility = { '10 min mobility': true };

  // Phase 1's cycle with each day changed (index i is weekday i of the week, Monday first).
  const mapCycle = (f: (d: CycleDay, i: number) => CycleDay) => block.cycle!.map(f);

  it('applies a schedule change only from its date onward', () => {
    const noTue = mapCycle((d, i) => (i % 7 === 1 ? {} : d));
    const edited = withCycleChange(block, noTue, addDays(START, 7));
    const days = blockDays(edited);
    expect(days[1]!.stats).toEqual(['stamina']); // week 1 Tuesday unchanged
    expect(days[8]!.stats).toEqual([]); // week 2 Tuesday changed
  });

  it('replaces the base schedule when the change starts on or before day 0', () => {
    const swapped = mapCycle((d) => (d.strength ? { strength: d.strength === 'A' ? 'B' : 'A' } : d));
    const edited = withCycleChange(block, swapped, START);
    expect(edited.scheduleChanges).toEqual([]);
    expect(blockDays(edited)[0]!.template?.id).toBe('B');
  });

  it('switches workouts only from the change onward', () => {
    const allB = mapCycle((d) => (d.strength ? { strength: 'B' } : d));
    const edited = withCycleChange(block, allB, addDays(START, 7));
    const lifts = blockDays(edited)
      .filter((d) => d.stats.includes('strength'))
      .slice(0, 6);
    expect(lifts.map((d) => d.template?.id)).toEqual(['A', 'B', 'A', 'B', 'B', 'B']);
  });

  it('scores a stamina session against its snapshot, not the edited plan', () => {
    const session: Session = {
      id: 'snap',
      blockId: block.id,
      windowDate: tue,
      loggedAt: `${tue}T08:00:00`,
      stat: 'stamina',
      entries: [],
      cardio: { minutes: 30, activity: 'Bike' },
      checklist: mobility,
      staminaPlan: block.cardioWorkouts!['cardio-tue'],
    };
    const tueCardio = block.cardioWorkouts!['cardio-tue']!;
    const harder = {
      ...block,
      cardioWorkouts: { ...block.cardioWorkouts, 'cardio-tue': { ...tueCardio, targetMin: 60 } },
    };
    const state = computeBlockState(harder, [session], ex, { today: tue, minutes: 600 });
    expect(state.days[1]!.status).toBe('full');
  });

  it('scores a strength session against its planned snapshot', () => {
    const dayA = block.templates.A!;
    const session: Session = {
      id: 'snapA',
      blockId: block.id,
      windowDate: START,
      loggedAt: `${START}T07:00:00`,
      stat: 'strength',
      templateId: 'A',
      planned: dayA.exercises,
      entries: dayA.exercises.map((p) => ({
        plannedExerciseId: p.id,
        exerciseId: p.exerciseId,
        swap: 'none',
        sets: Array.from({ length: p.sets }, () =>
          ex[p.exerciseId]!.type === 'timed_hold' ? { seconds: p.min } : { load: 50, reps: p.min },
        ),
      })),
    };
    // Add a new exercise to Day A after the fact.
    const extra: PlannedExercise = { id: 'A7', exerciseId: 'db-curl', sets: 2, min: 10, max: 12 };
    const edited = {
      ...block,
      templates: { ...block.templates, A: { ...dayA, exercises: [...dayA.exercises, extra] } },
    };
    const state = computeBlockState(edited, [session], ex, { today: START, minutes: 600 });
    expect(state.days[0]!.stats.strength!.best!.result.score).toBe(1);
  });
});

describe('weekly XP budgets', () => {
  const sundayLifts = () =>
    withCycleChange(
      block,
      block.cycle!.map((d, i) => (i % 7 === 6 ? { strength: 'A' } : d)),
      addDays(START, 7),
    );

  it('does not change past session values when later weeks gain sessions', () => {
    const edited = sundayLifts();
    expect(baseXp(edited, 'strength', 0)).toBeCloseTo(1000 / 18);
    expect(baseXp(edited, 'strength', 1)).toBeCloseTo(1000 / 6 / 4);
  });

  it('still totals 1000 XP for perfect attendance after a schedule change', () => {
    const edited = sundayLifts();
    const days = blockDays(edited);
    const total = days
      .filter((d) => d.stats.includes('strength'))
      .reduce((sum, d) => sum + baseXp(edited, 'strength', d.week, days), 0);
    expect(total).toBeCloseTo(1000);
  });
});

describe('multiple blocks', () => {
  const dayA = block.templates.A!;
  const liftSession = (blockId: string, date: string, reps: number): Session => ({
    id: `${blockId}-${date}`,
    blockId,
    windowDate: date,
    loggedAt: `${date}T07:00:00`,
    stat: 'strength',
    templateId: 'A',
    planned: dayA.exercises,
    entries: dayA.exercises.map((p) => ({
      plannedExerciseId: p.id,
      exerciseId: p.exerciseId,
      swap: 'none',
      sets: Array.from({ length: p.sets }, () =>
        ex[p.exerciseId]!.type === 'timed_hold' ? { seconds: p.min } : { load: 50, reps },
      ),
    })),
  });

  it('stops counting days (and misses) after an early end', () => {
    const ended = { ...block, endedOn: addDays(START, 2) };
    const state = computeBlockState(ended, [], ex, { today: addDays(START, 20), minutes: 600 });
    expect(state.days).toHaveLength(3);
    expect(state.days.filter((d) => d.status === 'missed')).toHaveLength(3);
  });

  it('keeps full weekly budgets when ended early', () => {
    const ended = { ...block, endedOn: START };
    const state = computeBlockState(ended, [liftSession(block.id, START, 10)], ex, { today: START, minutes: 600 });
    expect(state.strength.xp).toBeCloseTo(1000 / 18);
  });

  it('carries last performance from an earlier block into a new one', () => {
    const next = { ...phase1Block('2027-01-18'), id: 'phase-2' }; // a Monday, Day A
    const old = liftSession(block.id, START, 12);
    const state = computeBlockState(next, [old, liftSession('phase-2', '2027-01-18', 12)], ex, {
      today: '2027-01-18',
      minutes: 600,
    });
    const entries = state.days[0]!.stats.strength!.best!.result.entries!;
    expect(entries[0]!.rx).toMatchObject({ kind: 'jump', load: 50 }); // not calibration
  });

  it('only scores sessions that belong to the block', () => {
    const state = computeBlockState(block, [liftSession('other', START, 10)], ex, { today: START, minutes: 600 });
    expect(state.strength.xp).toBe(0);
  });

  it('lists exercise history newest first across blocks', () => {
    const h = exerciseHistory('leg-press', [
      liftSession(block.id, START, 10),
      liftSession('phase-2', '2027-01-18', 12),
    ]);
    expect(h.map((x) => x.session.windowDate)).toEqual(['2027-01-18', START]);
  });

  it('back-filling a missed day turns the miss into credit and feeds later targets', () => {
    const today = addDays(START, 7); // next Monday
    const later = liftSession(block.id, addDays(START, 2), 10); // Wed, Day B
    const missed = computeBlockState(block, [later], ex, { today, minutes: 600 });
    expect(missed.days[0]!.status).toBe('missed');

    const backfill = liftSession(block.id, START, 12); // Mon, Day A, logged after the fact
    const fixed = computeBlockState(block, [later, backfill], ex, { today, minutes: 600 });
    expect(fixed.days[0]!.status).toBe('full');
    expect(fixed.strength.xp).toBeGreaterThan(missed.strength.xp);
  });

  it('editing a past session rescores it in place', () => {
    const first = liftSession(block.id, START, 10);
    const edited = { ...first, entries: first.entries.map((e) => ({ ...e, sets: e.sets.slice(0, 1) })) };
    const before = computeBlockState(block, [first], ex, { today: addDays(START, 1), minutes: 600 });
    const after = computeBlockState(block, [edited], ex, { today: addDays(START, 1), minutes: 600 });
    expect(before.days[0]!.status).toBe('full');
    expect(after.days[0]!.status).not.toBe('full');
  });

  it('finds the latest note for an exercise', () => {
    const a = liftSession(block.id, START, 10);
    const b = liftSession(block.id, addDays(START, 7), 10);
    a.entries[0]!.note = 'seat 4';
    b.entries[0]!.note = 'seat 5, felt easy';
    b.entries[1]!.note = '   ';
    expect(lastNote('leg-press', [b, a])).toEqual({ date: addDays(START, 7), note: 'seat 5, felt easy' });
    expect(lastNote(a.entries[1]!.exerciseId, [a, b])).toBeUndefined();
  });

  it('finds the latest cardio note for an activity', () => {
    const cardio = (date: string, activity: string, note?: string): Session => ({
      id: `c-${date}-${activity}`,
      blockId: block.id,
      windowDate: date,
      loggedAt: `${date}T07:00:00Z`,
      stat: 'stamina',
      entries: [],
      cardio: { minutes: 30, activity, note },
    });
    const lift = liftSession(block.id, addDays(START, 14), 10);
    lift.entries[0]!.note = 'not cardio';
    const sessions = [
      cardio(addDays(START, 8), 'Bike', 'resistance 6'),
      cardio(START, 'Bike', 'resistance 4'),
      cardio(addDays(START, 9), 'Bike', '  '),
      cardio(addDays(START, 10), 'Walk', 'hilly route'),
      cardio(addDays(START, 11), 'Bike'),
      lift,
    ];
    expect(lastCardioNote('Bike', sessions)).toEqual({ date: addDays(START, 8), note: 'resistance 6' });
    expect(lastCardioNote('Walk', sessions)).toEqual({ date: addDays(START, 10), note: 'hilly route' });
    expect(lastCardioNote('Rower', sessions)).toBeUndefined();
    expect(lastCardioNote('Bike', [])).toBeUndefined();
  });
});

describe('cycle schedules', () => {
  const two = { ...block, weeks: 2, templates: { ...block.templates, C: { ...block.templates.A!, id: 'C' } } };
  const lifts = (b: Block) =>
    blockDays(b)
      .filter((d) => d.stats.includes('strength'))
      .map((d) => d.index + 1);

  it('repeats a 4-day A/B/C/rest cycle across weeks', () => {
    const b: Block = { ...two, cycle: [{ strength: 'A' }, { strength: 'B' }, { strength: 'C' }, {}] };
    expect(lifts(b)).toEqual([1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14]);
    expect(blockDays(b)[4]!.template?.id).toBe('A');
    expect(baseXp(b, 'strength', 0)).toBeCloseTo(1000 / 2 / 6);
    expect(baseXp(b, 'strength', 1)).toBeCloseTo(1000 / 2 / 5);
    expect(baseXp(b, 'stamina', 0)).toBe(0);
  });

  it('gives a mixed day both its workout and its cardio', () => {
    const b: Block = {
      ...two,
      cardioWorkouts: { c: { id: 'c', name: 'Cardio 20 min', targetMin: 20, activities: ['Bike'], checklist: [] } },
      cycle: [{ strength: 'A', stamina: 'c' }],
    };
    const d = blockDays(b)[0]!;
    expect(d.stats).toEqual(['strength', 'stamina']);
    expect(d.template?.id).toBe('A');
    expect(d.stamina?.targetMin).toBe(20);
  });

  it('anchors whole-week cycles to Monday, so weekdays keep their meaning', () => {
    const wed = addDays(START, 2);
    const b: Block = { ...two, startDate: wed, cycle: [{ strength: 'A' }, {}, {}, {}, {}, {}, {}] };
    const days = blockDays(b);
    expect(days[0]!.stats).toEqual([]); // Wednesday
    expect(days[5]!.weekday).toBe('mon');
    expect(days[5]!.stats).toEqual(['strength']);
  });

  it('starts other cycle lengths on the plan start date', () => {
    const wed = addDays(START, 2);
    const b: Block = { ...two, startDate: wed, cycle: [{ strength: 'A' }, {}, {}] };
    expect(lifts(b)).toEqual([1, 4, 7, 10, 13]);
  });

  it('keeps the cycle phase across a mid-plan change', () => {
    const b: Block = { ...two, cycle: [{ strength: 'A' }, { strength: 'B' }, { strength: 'C' }, {}] };
    const next = [{ strength: 'A' }, {}, { strength: 'C' }, {}];
    const edited = withCycleChange(b, next, addDays(START, 6));
    const days = blockDays(edited);
    expect(days[5]!.template?.id).toBe('B'); // before the change: old cycle
    expect(days[6]!.template?.id).toBe('C'); // day 7 is cycle index 2, not a restart at index 0
    expect(days[7]!.stats).toEqual([]);
    expect(days[8]!.template?.id).toBe('A');
  });

  it('replaces the base cycle when edited before the plan starts', () => {
    const b: Block = { ...two, cycle: [{ strength: 'A' }] };
    const edited = withCycleChange(b, [{ stamina: 'c' }], START);
    expect(edited.cycle).toEqual([{ stamina: 'c' }]);
    expect(edited.scheduleChanges).toEqual([]);
  });
});

describe('legacy conversion', () => {
  /** The converted plan schedules the same stats, workouts and cardio targets on every date. */
  const expectSameDays = (legacy: Block) => {
    const converted = legacyToCycle(legacy);
    expect(converted.cycle).toBeDefined();
    const want = legacyDays(legacy);
    const got = blockDays(converted);
    expect(got.map((d) => d.date)).toEqual(want.map((d) => d.date));
    got.forEach((d, i) => {
      const w = want[i]!;
      const { id: _id, name: _name, ...targets } = (d.stamina ?? {}) as Partial<CardioWorkout>;
      expect({ date: d.date, stats: d.stats, template: d.template?.id, stamina: d.stamina && targets }).toEqual({
        date: w.date,
        stats: w.stats,
        template: w.templateId === undefined ? undefined : legacy.templates[w.templateId]?.id,
        stamina: w.stamina,
      });
    });
    return converted;
  };
  const wed = addDays(START, 2);
  const legacy = weekdayPhase1(START);
  // Phase 1 with two mid-plan edits: Sunday lifts from week 2's Wednesday, then an A/B/A rotation
  // with Tuesday lifts from week 3's Thursday (mid-rotation both times).
  const edited = (b: Block = legacy): Block => ({
    ...b,
    scheduleChanges: [
      { from: addDays(START, 9), slots: { ...PHASE1_SLOTS, sun: 'strength' }, rotation: ['A', 'B'] },
      {
        from: addDays(START, 17),
        slots: { ...PHASE1_SLOTS, tue: 'strength', sun: 'strength' },
        rotation: ['A', 'B', 'A'],
      },
    ],
  });
  // How each preset was scheduled before cycles.
  const PRESET_WEEKDAYS: Record<string, { slots: Block['slots'] & object; rotation: string[] }> = {
    'true-beginner': { slots: PHASE1_SLOTS, rotation: ['A'] },
    starter: { slots: PHASE1_SLOTS, rotation: ['A', 'B'] },
    ppl: {
      slots: {
        mon: 'strength',
        tue: 'strength',
        wed: 'strength',
        thu: 'stamina',
        fri: 'strength',
        sat: 'strength',
        sun: 'stamina',
      },
      rotation: ['P', 'L', 'G'],
    },
  };

  it('keeps every day of Phase 1 (Mon/Wed/Fri A/B becomes a 14-day cycle)', () => {
    expect(expectSameDays(legacy).cycle).toHaveLength(14);
  });

  it('keeps every day of each preset as it was scheduled before, whatever weekday it starts on', () => {
    for (const preset of PRESETS) {
      const was = PRESET_WEEKDAYS[preset.id]!;
      expectSameDays(asWeekdayPlan(preset.build('p', START), was.slots, was.rotation));
      expectSameDays(asWeekdayPlan(preset.build('p', wed), was.slots, was.rotation));
    }
  });

  it('writes each preset as the cycle its weekday schedule converts to (from a Monday start)', () => {
    for (const preset of PRESETS) {
      const was = PRESET_WEEKDAYS[preset.id]!;
      const now = preset.build('p', START);
      const days = blockDays(now);
      const want = legacyDays(asWeekdayPlan(now, was.slots, was.rotation));
      expect(days.map((d) => [d.stats, d.template?.id, d.stamina?.targetMin])).toEqual(
        want.map((w) => [w.stats, w.templateId, w.stamina?.targetMin]),
      );
    }
    expect(PRESETS.find((p) => p.id === 'ppl')!.build('p', START).cycle).toHaveLength(21);
  });

  it('keeps every day of a running plan with schedule changes mid-rotation', () => {
    const converted = expectSameDays(edited());
    expect(converted.scheduleChanges!.map((c) => c.cycle?.length)).toEqual([7, 21]);
    expectSameDays(edited({ ...legacy, startDate: addDays(START, 3) }));
  });

  it('scores a converted stored plan exactly like the cycle-form Phase 1', () => {
    const converted = legacyToCycle(legacy);
    // Log every other scheduled session for three weeks, so there are credits and misses.
    const sessions: Session[] = blockDays(block)
      .slice(0, 21)
      .filter((d, i) => d.stats.length > 0 && i % 2 === 0)
      .map((d) =>
        d.stats[0] === 'strength'
          ? {
              id: `s-${d.date}`,
              blockId: block.id,
              windowDate: d.date,
              loggedAt: `${d.date}T07:00:00`,
              stat: 'strength',
              templateId: d.template!.id,
              entries: d.template!.exercises.map((p) => ({
                plannedExerciseId: p.id,
                exerciseId: p.exerciseId,
                swap: 'none',
                sets: Array.from({ length: p.sets }, () =>
                  ex[p.exerciseId]!.type === 'timed_hold' ? { seconds: p.min } : { load: 50, reps: p.min },
                ),
              })),
            }
          : {
              id: `s-${d.date}`,
              blockId: block.id,
              windowDate: d.date,
              loggedAt: `${d.date}T18:00:00`,
              stat: 'stamina',
              entries: [],
              cardio: { minutes: d.stamina!.targetMin + 5, activity: 'Bike' },
              checklist: Object.fromEntries(d.stamina!.checklist.map((c) => [c, true])),
            },
      );
    const clock = { today: addDays(START, 21), minutes: 600 };
    const before = computeBlockState(block, sessions, ex, clock);
    const after = computeBlockState(converted, sessions, ex, clock);
    expect(after.days.map((d) => d.xp)).toEqual(before.days.map((d) => d.xp));
    expect(after.strength).toEqual(before.strength);
    expect(after.stamina).toEqual(before.stamina);
    expect(before.strength.xp).toBeGreaterThan(0);
    expect(before.days.some((d) => d.status === 'missed')).toBe(true);
  });

  it('merges identical cardio days and names cardio workouts by their target', () => {
    const tue = { targetMin: 20, activities: ['Bike'], checklist: [] };
    const cardioDays: Block = {
      ...legacy,
      slots: { ...PHASE1_SLOTS, sun: 'stamina' },
      staminaDays: {
        tue,
        thu: { ...tue },
        sat: { ...tue, maxMin: 30 },
        sun: { ...tue, activities: ['Walk'] },
        mon: { targetMin: 99, activities: [], checklist: [] }, // not a cardio day: dropped
      },
    };
    const converted = expectSameDays(cardioDays);
    expect(Object.values(converted.cardioWorkouts!).map((c) => c.name)).toEqual([
      'Cardio 20 min',
      'Cardio 20–30 min',
      'Cardio 20 min (2)',
    ]);
  });

  it('uses a 7-day cycle when there is nothing to rotate', () => {
    const noLifts: Block = { ...legacy, slots: { ...PHASE1_SLOTS, mon: 'rest', wed: 'rest', fri: 'rest' } };
    expect(expectSameDays(noLifts).cycle).toHaveLength(7);
    expectSameDays({ ...legacy, rotation: [] });
  });

  it('leaves a plan already in cycle form untouched', () => {
    expect(legacyToCycle(block)).toBe(block);
  });
});

describe('workoutInUse', () => {
  const b: Block = { ...block, rotation: ['A', 'B'], cycle: [{ strength: 'A', stamina: 'c1' }], scheduleChanges: [] };

  it('finds a workout in the base cycle or a schedule change', () => {
    expect(workoutInUse(b, 'strength', 'A')).toBe(true);
    expect(workoutInUse(b, 'stamina', 'c1')).toBe(true);
    expect(workoutInUse(b, 'stamina', 'A')).toBe(false); // ids are per stat
    const later = withCycleChange(b, [{ stamina: 'c2' }], addDays(START, 3));
    expect(workoutInUse(later, 'stamina', 'c2')).toBe(true);
  });

  it('ignores the old rotation of a converted plan, but not of an unconverted one', () => {
    expect(workoutInUse(b, 'strength', 'B')).toBe(false);
    expect(workoutInUse({ ...b, cycle: undefined }, 'strength', 'B')).toBe(true);
  });
});

describe('days with several sessions', () => {
  // Phase 1's week as a cycle, with Day A added on Tuesday on top of its cardio.
  const mixed: Block = {
    ...block,
    cardioWorkouts: { c: { ...block.cardioWorkouts!['cardio-tue']!, id: 'c', name: 'Cardio' } },
    cycle: [
      { strength: 'A' },
      { strength: 'A', stamina: 'c' },
      { strength: 'B' },
      { stamina: 'c' },
      { strength: 'A' },
      { stamina: 'c' },
      {},
    ],
  };
  const tue = addDays(START, 1);
  const lift = (date: string): Session => ({
    id: `lift-${date}`,
    blockId: block.id,
    windowDate: date,
    loggedAt: `${date}T07:00:00`,
    stat: 'strength',
    templateId: 'A',
    entries: block.templates.A!.exercises.map((p) => ({
      plannedExerciseId: p.id,
      exerciseId: p.exerciseId,
      swap: 'none',
      sets: Array.from({ length: p.sets }, () =>
        ex[p.exerciseId]!.type === 'timed_hold' ? { seconds: p.min } : { load: 50, reps: p.min },
      ),
    })),
  });
  const cardio = (date: string): Session => ({
    id: `cardio-${date}`,
    blockId: block.id,
    windowDate: date,
    loggedAt: `${date}T18:00:00`,
    stat: 'stamina',
    entries: [],
    cardio: { minutes: 30, activity: 'Bike' },
    checklist: { '10 min mobility': true },
  });

  it('counts sessions, not days, toward the weekly base', () => {
    expect(baseXp(mixed, 'strength', 0)).toBeCloseTo(1000 / 6 / 4);
    expect(baseXp(mixed, 'stamina', 0)).toBeCloseTo(1000 / 6 / 3);
  });

  it('scores each session on its own', () => {
    const state = computeBlockState(mixed, [lift(tue), cardio(tue)], ex, { today: tue, minutes: 1200 });
    const d = state.days[1]!;
    expect(d.stats.strength).toMatchObject({ status: 'full', base: 1000 / 6 / 4 });
    expect(d.stats.stamina).toMatchObject({ status: 'full', base: 1000 / 6 / 3 });
    expect(d.status).toBe('full');
    expect(d.xp).toBeCloseTo(d.stats.strength!.xp + d.stats.stamina!.xp);
  });

  it('marks the day partial when one session is full and the other partial', () => {
    const skipped = { ...cardio(tue), checklist: {} }; // checklist not done: partial
    const state = computeBlockState(mixed, [lift(tue), skipped], ex, { today: tue, minutes: 1200 });
    const d = state.days[1]!;
    expect(d.stats.strength!.status).toBe('full');
    expect(d.stats.stamina!.status).toBe('partial');
    expect(d.status).toBe('partial');
  });

  it('gives no XP for a session of a stat the day does not schedule', () => {
    const state = computeBlockState(mixed, [lift(START), cardio(START)], ex, { today: START, minutes: 1200 });
    const d = state.days[0]!;
    expect(d.stats.stamina).toBeUndefined();
    expect(d.status).toBe('full');
    expect(d.xp).toBeCloseTo(d.stats.strength!.xp);
  });

  it('marks the day missed when any session is missed', () => {
    const state = computeBlockState(mixed, [lift(tue)], ex, { today: addDays(START, 2), minutes: 600 });
    const d = state.days[1]!;
    expect(d.stats.strength!.status).toBe('full');
    expect(d.stats.stamina!.status).toBe('missed');
    expect(d.status).toBe('missed');
  });

  it('keeps today open while one session is still to do', () => {
    const state = computeBlockState(mixed, [lift(tue)], ex, { today: tue, minutes: 600 });
    expect(state.days[1]!.status).toBe('open');
  });

  it('counts a day toward the streak only when every session got credit', () => {
    const wed = { today: addDays(START, 2), minutes: 600 };
    const both = computeBlockState(mixed, [lift(START), lift(tue), cardio(tue)], ex, wed);
    expect(currentStreak(both.days, wed.today)).toEqual({ count: 2, since: START });
    const cardioOnly = computeBlockState(mixed, [lift(START), cardio(tue)], ex, wed);
    expect(currentStreak(cardioOnly.days, wed.today)).toBeUndefined();
  });
});

describe('streak', () => {
  const day = (
    date: string,
    status: DayResult['status'],
    kind: 'strength' | 'stamina' | 'rest' = 'strength',
  ): DayResult =>
    ({ day: { date, stats: kind === 'rest' ? [] : [kind] }, status, xp: 0, stats: {} }) as unknown as DayResult;

  it('counts credited workouts back from today, skipping rest days and an open today', () => {
    const days = [
      day('2026-12-01', 'missed'),
      day('2026-12-02', 'full'),
      day('2026-12-03', 'rest', 'rest'),
      day('2026-12-04', 'partial', 'stamina'),
      day('2026-12-05', 'full'),
      day('2026-12-06', 'open'),
    ];
    expect(currentStreak(days, '2026-12-06')).toEqual({ count: 3, since: '2026-12-02' });
  });

  it('is undefined right after a miss', () => {
    expect(currentStreak([day('2026-12-01', 'full'), day('2026-12-02', 'missed')], '2026-12-03')).toBeUndefined();
  });

  it('ignores future days', () => {
    expect(currentStreak([day('2026-12-01', 'full'), day('2026-12-09', 'upcoming')], '2026-12-02')).toEqual({
      count: 1,
      since: '2026-12-01',
    });
  });
});

describe('reminders', () => {
  const settings: ReminderSettings = {
    timeZone: 'America/Chicago',
    morning: '08:00',
    afternoon: '17:00',
    lastCall: '21:30',
  };
  const at = (time: string, today = START) => ({ today, minutes: parseTime(time) });

  describe('reminderSlots', () => {
    it('lists every half hour with 12-hour labels', () => {
      const slots = reminderSlots();
      expect(slots).toHaveLength(48);
      expect(slots[0]).toEqual({ value: '00:00', label: '12:00 AM' });
      expect(slots[37]).toEqual({ value: '18:30', label: '6:30 PM' });
    });

    it('limits last call to slots before the window closes', () => {
      expect(reminderSlots('21:00').at(-1)?.value).toBe('20:30');
      expect(reminderSlots('23:59').at(-1)?.value).toBe('23:30');
    });
  });

  describe('dueReminder', () => {
    it('is quiet before the first time', () => {
      expect(dueReminder(settings, '23:59', at('07:30'), {})).toBeUndefined();
    });

    it('is due in its slot, rounding a run that starts late in the slot', () => {
      expect(dueReminder(settings, '23:59', at('17:00'), {})).toEqual({ kind: 'afternoon', covers: ['afternoon'] });
      expect(dueReminder(settings, '23:59', { today: START, minutes: parseTime('17:00') + 1 }, {})?.kind).toBe(
        'afternoon',
      );
    });

    it('catches up one slot late, but drops a reminder two slots late', () => {
      expect(dueReminder(settings, '23:59', at('08:30'), {})?.kind).toBe('morning');
      expect(dueReminder(settings, '23:59', at('09:00'), {})).toBeUndefined();
    });

    it('sends each kind once a day', () => {
      expect(dueReminder(settings, '23:59', at('17:30'), { afternoon: START })).toBeUndefined();
      expect(dueReminder(settings, '23:59', at('17:00', addDays(START, 1)), { afternoon: START })?.kind).toBe(
        'afternoon',
      );
    });

    it('sends only the later of two due kinds, covering both', () => {
      const close = { ...settings, afternoon: '21:00' };
      expect(dueReminder(close, '23:59', at('21:30'), {})).toEqual({
        kind: 'lastCall',
        covers: ['afternoon', 'lastCall'],
      });
    });

    it('drops times at or after the window close, and times off the half hour', () => {
      expect(dueReminder(settings, '21:30', at('21:30'), {})).toBeUndefined();
      expect(dueReminder({ ...settings, afternoon: '17:15' }, '23:59', at('17:30'), {})).toBeUndefined();
    });

    it('sends nothing for kinds that are off', () => {
      expect(dueReminder({ timeZone: 'UTC' }, '23:59', at('17:00'), {})).toBeUndefined();
    });
  });

  describe('buildReminder', () => {
    const win = { windowStart: '04:00', windowEnd: '23:59' };
    const stateAt = (b: Block, sessions: Session[], time: string, today = START) =>
      computeBlockState(b, sessions, ex, at(time, today));

    it('names the open workout and counts it on the badge', () => {
      const m = buildReminder('afternoon', stateAt(block, [], '17:00'), undefined, at('17:00'), win);
      expect(m).toEqual({ title: 'Still open: Day A', body: 'Window closes at 11:59 PM.', badge: 1 });
    });

    it('sends nothing on a rest day', () => {
      const sunday = addDays(START, 6);
      expect(buildReminder('afternoon', stateAt(block, [], '17:00', sunday), undefined, at('17:00', sunday), win)).toBe(
        undefined,
      );
    });

    it('sends nothing once today is credited', () => {
      const done = computeBlockState(block, [fullLift(START)], ex, at('17:00'));
      expect(openStatsToday(done, START)).toEqual([]);
      expect(buildReminder('lastCall', done, undefined, at('21:30'), win)).toBeUndefined();
    });

    it('lists only the session still open on a two-session day', () => {
      const both: Block = { ...block, cycle: [{ strength: 'A', stamina: 'cardio-tue' }] };
      const open = buildReminder('morning', stateAt(both, [], '08:00'), undefined, at('08:00'), win);
      expect(open?.title).toBe('Today: Day A + Cardio 30–40 min');
      expect(open?.badge).toBe(2);
      const cardio: Session = {
        id: 'c1',
        blockId: both.id,
        windowDate: START,
        loggedAt: `${START}T07:00:00`,
        stat: 'stamina',
        entries: [],
        cardio: { minutes: 40, activity: 'Bike' },
        checklist: { '10 min mobility': true },
      };
      const half = buildReminder('afternoon', stateAt(both, [cardio], '17:00'), undefined, at('17:00'), win);
      expect(half).toMatchObject({ title: 'Still open: Day A', badge: 1 });
    });

    it('puts the streak on the line at last call, or the XP a miss costs', () => {
      const state = stateAt(block, [], '21:30');
      expect(buildReminder('lastCall', state, { count: 6, since: START }, at('21:30'), win)?.body).toBe(
        'Closes at 11:59 PM. Your 6-day streak ends tonight.',
      );
      const penalty = Math.round(baseXp(block, 'strength') * MISS_PENALTY_FRACTION);
      expect(buildReminder('lastCall', state, { count: 1, since: START }, at('21:30'), win)?.body).toBe(
        `Closes at 11:59 PM. Skipping costs ${penalty} Strength XP.`,
      );
    });

    it('says when the window opens if the morning reminder comes first', () => {
      const late = { windowStart: '09:00', windowEnd: '23:59' };
      const m = buildReminder('morning', stateAt(block, [], '08:00'), { count: 3, since: START }, at('08:00'), late);
      expect(m?.body).toBe('Window opens at 9:00 AM · 3-day streak');
    });
  });
});

describe('clockIn', () => {
  it('reads the local date and time in a time zone', () => {
    const at = new Date('2026-12-10T03:30:00Z');
    expect(clockIn('America/Chicago', at)).toEqual({ today: '2026-12-09', minutes: 21 * 60 + 30 });
    expect(clockIn('Asia/Kolkata', at)).toEqual({ today: '2026-12-10', minutes: 9 * 60 });
  });

  it('falls back to UTC for an unknown zone', () => {
    expect(clockIn('Nowhere/Else', new Date('2026-12-10T00:00:00Z'))).toEqual({ today: '2026-12-10', minutes: 0 });
  });
});

describe('planStreak', () => {
  it('counts credited days across plans and skips planned ones', () => {
    // A queued plan over the same dates would turn Monday into a miss if it counted.
    const next: Block = { ...phase1Block(START), id: 'next', status: 'planned' };
    const sessions = [fullLift(START)];
    const clock = { today: addDays(START, 1), minutes: 600 };
    expect(planStreak([block, next], sessions, ex, clock, '23:59')).toEqual({ count: 1, since: START });
  });
});

/** A lift that gets full credit on a Phase 1 day: the bottom of every rep range. */
function fullLift(date: string): Session {
  const template = blockDay(block, date)!.template!;
  return {
    id: `full-${date}`,
    blockId: block.id,
    windowDate: date,
    loggedAt: `${date}T07:00:00`,
    stat: 'strength',
    entries: template.exercises.map((p) => ({
      plannedExerciseId: p.id,
      exerciseId: p.exerciseId,
      swap: 'none',
      sets: Array.from({ length: p.sets }, () =>
        ex[p.exerciseId]!.type === 'timed_hold' ? { seconds: p.min } : { load: 50, reps: p.min },
      ),
    })),
  };
}
