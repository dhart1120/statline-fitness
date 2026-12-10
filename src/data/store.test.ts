import { beforeEach, describe, expect, it } from 'vitest';
import { PHASE1_SLOTS, weekdayPhase1 } from '../engine/legacyFixture';
import type { Block, Exercise, Session } from '../engine/types';
import { EXERCISES, phase1Block } from './phase1';
import { type AppData, type Backend, blockPhase, isRunning, migrate, seed, setData, store } from './store';

const START = '2026-12-07'; // a Monday; Phase 1 runs 6 weeks, to 2027-01-17
const MID = '2026-12-16'; // a Wednesday in week 2

function session(id: string, windowDate: string, extra: Partial<Session> = {}): Session {
  return {
    id,
    blockId: 'phase-1',
    windowDate,
    loggedAt: `${windowDate}T07:00:00Z`,
    stat: 'strength',
    entries: [],
    ...extra,
  };
}

function fixture(extra: Partial<AppData> = {}): AppData {
  const block = phase1Block(START);
  return {
    version: 1,
    profile: { name: 'Sam', windowStart: '04:00', windowEnd: '23:59' },
    exercises: EXERCISES,
    blocks: [block],
    activeBlockId: block.id,
    sessions: [],
    ...extra,
  };
}

/** Records what the store asks the backend to save. */
let saved: { prev: AppData; next: AppData }[];
const recorder: Backend = { persist: (prev, next) => saved.push({ prev, next }) };

function load(d: AppData) {
  saved = [];
  setData(d, recorder);
}

const block = (id: string) => store.get().blocks.find((b) => b.id === id)!;
const planned = (id: string, startDate = START): Block => ({
  ...phase1Block(startDate),
  id,
  name: id,
  status: 'planned',
});

beforeEach(() => load(fixture()));

describe('seed', () => {
  it('starts with the sample plan active and no sessions', () => {
    const d = seed('Kim');
    expect(d.profile).toEqual({ name: 'Kim', windowStart: '04:00', windowEnd: '23:59' });
    expect(d.blocks).toHaveLength(1);
    expect(d.activeBlockId).toBe(d.blocks[0]!.id);
    expect(d.blocks[0]!.status).toBe('active');
    expect(d.sessions).toEqual([]);
  });
});

describe('migrate', () => {
  it('freezes a strength session without a snapshot against that day’s template', () => {
    const d = migrate(fixture({ sessions: [session('s1', START, { templateId: 'A' })] }));
    expect(d.sessions[0]!.planned).toEqual(phase1Block(START).templates.A!.exercises);
  });

  it('freezes a stamina session without a snapshot against that day’s cardio targets', () => {
    const tue = '2026-12-08';
    const d = migrate(fixture({ sessions: [session('s1', tue, { stat: 'stamina' })] }));
    expect(d.sessions[0]!.staminaPlan).toEqual(phase1Block(START).cardioWorkouts!['cardio-tue']);
  });

  it('leaves sessions that already have a snapshot, or no matching plan day, as they are', () => {
    const snap = session('s1', START, { planned: [] });
    const orphan = session('s2', START, { blockId: 'gone' });
    const outside = session('s3', '2027-03-01');
    const d = migrate(fixture({ sessions: [snap, orphan, outside] }));
    expect(d.sessions).toEqual([snap, orphan, outside]);
  });

  it('adds new starter exercises without overwriting the user’s edits', () => {
    const edited: Exercise = { ...EXERCISES[0]!, name: 'My leg press', maxLoad: 300 };
    const d = migrate(fixture({ exercises: [edited] }));
    expect(d.exercises[0]).toEqual(edited);
    expect(d.exercises.map((e) => e.id).sort()).toEqual(EXERCISES.map((e) => e.id).sort());
  });

  it('is idempotent', () => {
    const once = migrate(fixture({ blocks: [weekdayPhase1(START)], sessions: [session('s1', START)] }));
    expect(migrate(once)).toEqual(once);
    expect(migrate(once).blocks).toBe(once.blocks);
  });

  it('converts a weekday plan to the same cycle, keeping its legacy fields and sessions', () => {
    const old = weekdayPhase1(START);
    const logged = session('s1', START, { planned: [] });
    const d = migrate(fixture({ blocks: [old], sessions: [logged] }));
    const b = d.blocks[0]!;
    expect(b.cycle).toEqual(phase1Block(START).cycle);
    expect(b.cardioWorkouts).toEqual(phase1Block(START).cardioWorkouts);
    expect(b.slots).toEqual(old.slots);
    expect(b.staminaDays).toEqual(old.staminaDays);
    expect(d.sessions[0]).toBe(logged);
  });

  it('returns plans already in cycle form as the same objects', () => {
    const f = fixture();
    expect(migrate(f).blocks).toBe(f.blocks);
  });
});

describe('plan phase', () => {
  const b = phase1Block(START);
  it('is running between start and end while active', () => {
    expect(isRunning(b, START)).toBe(true);
    expect(isRunning(b, '2027-01-17')).toBe(true);
    expect(isRunning(b, '2027-01-18')).toBe(false);
    expect(blockPhase(b, '2026-12-01')).toBe('upcoming');
    expect(blockPhase(b, MID)).toBe('running');
    expect(blockPhase(b, '2027-01-18')).toBe('completed');
  });

  it('reports planned and ended-early plans', () => {
    expect(blockPhase({ ...b, status: 'planned' }, MID)).toBe('planned');
    expect(blockPhase({ ...b, endedOn: MID }, MID)).toBe('ended_early');
    expect(isRunning({ ...b, endedOn: MID }, MID)).toBe(false);
  });
});

describe('sessions', () => {
  it('adds a session, replaces it by id, and deletes it', () => {
    store.saveSession(session('s1', START));
    store.saveSession(session('s1', START, { offPlan: true }));
    expect(store.get().sessions).toEqual([session('s1', START, { offPlan: true })]);
    store.deleteSession('s1');
    expect(store.get().sessions).toEqual([]);
  });

  it('keeps a cardio note on a saved session', () => {
    const cardio = session('c1', START, {
      stat: 'stamina',
      cardio: { minutes: 25, activity: 'Bike', note: 'resistance 6' },
    });
    store.saveSession(cardio);
    expect(store.get().sessions[0]!.cardio).toEqual({ minutes: 25, activity: 'Bike', note: 'resistance 6' });
  });

  it('hands the backend the previous and next state, keeping untouched parts by reference', () => {
    const before = store.get();
    store.saveSession(session('s1', START));
    expect(saved).toHaveLength(1);
    expect(saved[0]!.prev).toBe(before);
    expect(saved[0]!.next).toBe(store.get());
    // The Firestore backend relies on this to skip unchanged data.
    expect(saved[0]!.next.blocks).toBe(before.blocks);
    expect(saved[0]!.next.profile).toBe(before.profile);
  });

  it('never mutates the previous state', () => {
    const before = store.get();
    const snapshot = structuredClone(before);
    store.saveSession(session('s1', START));
    store.updateProfile({ name: 'Alex' });
    store.updateBlock('phase-1', { name: 'Renamed' });
    expect(before).toEqual(snapshot);
  });
});

describe('profile and exercises', () => {
  it('patches the profile', () => {
    store.updateProfile({ windowStart: '05:00' });
    expect(store.get().profile).toMatchObject({ name: 'Sam', windowStart: '05:00', windowEnd: '23:59' });
  });

  it('saves reminder settings and turns them off by clearing them', () => {
    const reminders = { timeZone: 'America/Chicago', morning: '08:00', lastCall: '21:30' };
    store.updateProfile({ reminders });
    expect(store.get().profile.reminders).toEqual(reminders);
    store.updateProfile({ reminders: undefined });
    expect(store.get().profile.reminders).toBeUndefined();
  });

  it('adds a new exercise and updates an existing one in place', () => {
    const mine: Exercise = {
      id: 'mine',
      name: 'Mine',
      type: 'bodyweight_reps',
      equipment: 'bodyweight',
      pattern: 'core',
      increment: 1,
    };
    store.saveExercise(mine);
    expect(store.get().exercises.at(-1)).toEqual(mine);
    store.saveExercise({ ...mine, name: 'Renamed' });
    expect(store.get().exercises.filter((e) => e.id === 'mine')).toEqual([{ ...mine, name: 'Renamed' }]);
    store.deleteExercise('mine');
    expect(store.get().exercises.some((e) => e.id === 'mine')).toBe(false);
  });

  it('resets to fresh data but keeps the name', () => {
    store.saveSession(session('s1', START));
    store.reset();
    expect(store.get().sessions).toEqual([]);
    expect(store.get().profile.name).toBe('Sam');
  });
});

describe('plans', () => {
  it('always creates new plans as planned', () => {
    store.createBlock({ ...planned('p2'), status: 'active' });
    expect(block('p2').status).toBe('planned');
    expect(store.get().activeBlockId).toBe('phase-1');
  });

  describe('setSchedule', () => {
    const cycle = [{ strength: 'A' }, {}, { strength: 'B', stamina: 'cardio-tue' }, {}];

    it('records an edit on a running plan from the given date, converting a weekday plan first', () => {
      load(fixture({ blocks: [weekdayPhase1(START)] }));
      store.setSchedule('phase-1', cycle, MID);
      const b = block('phase-1');
      expect(b.scheduleChanges).toEqual([{ from: MID, cycle }]);
      expect(b.cycle).toEqual(phase1Block(START).cycle);
      expect(b.cardioWorkouts?.['cardio-tue']?.targetMin).toBe(30);
      expect(b.slots).toEqual(PHASE1_SLOTS); // legacy fields stay
    });

    it('replaces the base schedule before the plan starts', () => {
      store.createBlock(planned('p2', '2027-02-01'));
      store.setSchedule('p2', cycle, '2027-02-01');
      expect(block('p2').cycle).toEqual(cycle);
      expect(block('p2').scheduleChanges).toEqual([]);
    });
  });

  describe('cardio workouts', () => {
    const easy = { id: 'easy', name: 'Easy 20', targetMin: 20, activities: ['Walk'], checklist: [] };

    it('adds and updates one, converting a weekday plan first', () => {
      load(fixture({ blocks: [weekdayPhase1(START)] }));
      store.saveCardioWorkout('phase-1', easy);
      store.saveCardioWorkout('phase-1', { ...easy, targetMin: 25 });
      const b = block('phase-1');
      expect(b.cardioWorkouts?.easy?.targetMin).toBe(25);
      expect(b.cardioWorkouts?.['cardio-tue']).toBeDefined();
      expect(b.cycle).toBeDefined();
    });

    it('deletes one', () => {
      store.saveCardioWorkout('phase-1', easy);
      store.deleteCardioWorkout('phase-1', 'easy');
      expect(block('phase-1').cardioWorkouts?.easy).toBeUndefined();
    });
  });

  describe('startBlock', () => {
    beforeEach(() => store.createBlock(planned('p2', '2027-01-01')));

    it('makes the plan active and clears leftover schedule edits and early end', () => {
      store.updateBlock('p2', {
        scheduleChanges: [{ from: '2027-01-05', cycle: [{ strength: 'A' }] }],
        endedOn: MID,
      });
      store.startBlock('p2', MID, MID);
      expect(store.get().activeBlockId).toBe('p2');
      expect(block('p2')).toMatchObject({ status: 'active', startDate: MID, scheduleChanges: [], endedOn: undefined });
    });

    it('ends the running plan yesterday when nothing was logged today', () => {
      store.startBlock('p2', MID, MID);
      expect(block('phase-1')).toMatchObject({ status: 'ended_early', endedOn: '2026-12-15' });
    });

    it('ends the running plan today when today already has a workout', () => {
      store.saveSession(session('s1', MID));
      store.startBlock('p2', MID, MID);
      expect(block('phase-1')).toMatchObject({ status: 'ended_early', endedOn: MID });
    });

    it('leaves a finished plan alone', () => {
      store.startBlock('p2', '2027-02-01', '2027-02-01');
      expect(block('phase-1').status).toBe('active');
      expect(block('phase-1').endedOn).toBeUndefined();
    });
  });

  it('ends a plan early on its first day as having no days', () => {
    store.endBlockEarly('phase-1', START);
    expect(block('phase-1')).toMatchObject({ status: 'ended_early', endedOn: '2026-12-06' });
  });

  it('deletes a plan with its sessions but never the active plan', () => {
    store.createBlock(planned('p2'));
    store.saveSession(session('s1', START));
    store.saveSession(session('s2', START, { blockId: 'p2' }));
    store.deleteBlock('phase-1');
    expect(store.get().blocks).toHaveLength(2);
    store.deleteBlock('p2');
    expect(store.get().blocks.map((b) => b.id)).toEqual(['phase-1']);
    expect(store.get().sessions.map((s) => s.id)).toEqual(['s1']);
  });

  describe('duplicateBlock', () => {
    it('copies a plan as a new planned plan starting today', () => {
      const copy = store.duplicateBlock('phase-1', 'p2', MID)!;
      expect(copy).toMatchObject({
        id: 'p2',
        name: 'Phase 1 (copy)',
        status: 'planned',
        startDate: MID,
        scheduleChanges: [],
      });
      expect(block('p2')).toEqual(copy);
    });

    it('bakes the schedule in effect at the end of the plan into the copy', () => {
      const cycle = [{ strength: 'B' }, {}, { strength: 'A' }];
      store.setSchedule('phase-1', cycle, MID);
      const copy = store.duplicateBlock('phase-1', 'p2', MID)!;
      expect(copy.cycle).toEqual(cycle);
      expect(copy.cardioWorkouts?.['cardio-tue']).toBeDefined();
    });

    it('uses the full schedule even when the source ended before its last edit', () => {
      const cycle = [{ strength: 'A' }, {}];
      store.setSchedule('phase-1', cycle, '2027-01-10');
      store.endBlockEarly('phase-1', MID);
      expect(store.duplicateBlock('phase-1', 'p2', MID)!.cycle).toEqual(cycle);
    });

    it('does not share nested objects with the source', () => {
      const copy = store.duplicateBlock('phase-1', 'p2', MID)!;
      copy.templates.A!.exercises[0]!.sets = 99;
      expect(block('phase-1').templates.A!.exercises[0]!.sets).toBe(3);
    });

    it('drops the weekday fields of a converted plan', () => {
      load(fixture({ blocks: [weekdayPhase1(START)] }));
      const copy = store.duplicateBlock('phase-1', 'p2', MID)!;
      expect(copy.cycle).toHaveLength(14);
      expect(copy.slots).toBeUndefined();
      expect(copy.rotation).toBeUndefined();
      expect(copy.staminaDays).toBeUndefined();
    });

    it('returns undefined for an unknown plan and saves nothing', () => {
      expect(store.duplicateBlock('nope', 'p2', MID)).toBeUndefined();
      expect(saved).toHaveLength(0);
    });
  });
});
