import { useSyncExternalStore } from 'react';
import { addDays, localDate } from '../engine/dates';
import { legacyToCycle } from '../engine/legacy';
import { blockDay, endDate, scheduleOn, withCycleChange } from '../engine/schedule';
import type { Block, CardioWorkout, CycleDay, Exercise, Session } from '../engine/types';
import { cloudEnabled } from './firebase';
import { EXERCISES, phase1Block } from './phase1';

export interface Profile {
  name: string;
  windowStart: string;
  windowEnd: string;
  /** Testing only: pretend it's this local date/time. */
  clockOverride?: { date: string; time: string };
}

export interface AppData {
  version: 1;
  profile: Profile;
  exercises: Exercise[];
  blocks: Block[];
  activeBlockId: string;
  sessions: Session[];
}

/**
 * All reads and writes go through this module. Where data is saved is up to the backend: this
 * browser's localStorage (local-only mode) or Firestore (signed in; see cloud.ts).
 */
// Storage keys keep the app's original name so existing data still loads.
const KEY = 'fitness-rank:v1';

export function seed(name = 'Athlete'): AppData {
  const block = phase1Block(localDate());
  return {
    version: 1,
    profile: { name, windowStart: '04:00', windowEnd: '23:59' },
    exercises: EXERCISES,
    blocks: [block],
    activeBlockId: block.id,
    sessions: [],
  };
}

function load(): AppData {
  // Tests run in Node, which has no localStorage; they install their own backend via setData.
  if (typeof localStorage === 'undefined') return seed();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const migrated = migrate(JSON.parse(raw) as AppData);
      localStorage.setItem(KEY, JSON.stringify(migrated));
      return migrated;
    }
  } catch {
    // fall through to seed
  }
  const fresh = seed();
  localStorage.setItem(KEY, JSON.stringify(fresh));
  return fresh;
}

/**
 * Bring stored data up to date. Weekday plans become cycles (same days, legacy fields kept); older
 * sessions predate plan snapshots, so they're frozen against the plan as it is now. Plans already in
 * cycle form come back as the same objects, so loading doesn't rewrite them.
 */
export function migrate(d: AppData): AppData {
  const converted = d.blocks.map(legacyToCycle);
  const blocks = converted.every((b, i) => b === d.blocks[i]) ? d.blocks : converted;
  const sessions = d.sessions.map((s) => {
    if (s.planned || s.staminaPlan) return s;
    const block = blocks.find((b) => b.id === s.blockId);
    const day = block && blockDay(block, s.windowDate);
    if (!day) return s;
    return s.stat === 'strength' ? { ...s, planned: day.template?.exercises } : { ...s, staminaPlan: day.stamina };
  });
  // Newer builds add exercises to the starter library (used by pre-built plans).
  const have = new Set(d.exercises.map((e) => e.id));
  const exercises = [...d.exercises, ...EXERCISES.filter((e) => !have.has(e.id))];
  return { ...d, blocks, sessions, exercises };
}

/** Is the block currently running (started, not past its end, not ended early)? */
export function isRunning(block: Block, today: string): boolean {
  return block.status === 'active' && !block.endedOn && today <= endDate(block);
}

export type BlockPhase = 'planned' | 'upcoming' | 'running' | 'completed' | 'ended_early';

export function blockPhase(block: Block, today: string): BlockPhase {
  if (block.status === 'planned') return 'planned';
  if (block.endedOn || block.status === 'ended_early') return 'ended_early';
  if (today < block.startDate) return 'upcoming';
  if (today > endDate(block)) return 'completed';
  return 'running';
}

/** Saves a change. Gets the previous and next state so it can write only what changed. */
export interface Backend {
  persist(prev: AppData, next: AppData): void;
}
const localBackend: Backend = { persist: (_prev, next) => localStorage.setItem(KEY, JSON.stringify(next)) };
/** Signed out in cloud mode: nothing to save to. */
export const nullBackend: Backend = { persist: () => {} };

// In cloud mode the real data arrives after sign-in (see cloud.ts).
let backend: Backend = cloudEnabled ? nullBackend : localBackend;
let data: AppData = cloudEnabled ? seed() : load();
const listeners = new Set<() => void>();
const notify = () => {
  for (const l of listeners) l();
};

/** Change one block, in cycle form. */
function updateCycleBlock(id: string, change: (b: Block) => Block) {
  commit({ ...data, blocks: data.blocks.map((b) => (b.id === id ? change(legacyToCycle(b)) : b)) });
}

function commit(next: AppData) {
  const prev = data;
  data = next;
  backend.persist(prev, next);
  notify();
}

/** Swap in data that's already saved (e.g. a Firestore snapshot) and where future changes go. */
export function setData(next: AppData, nextBackend: Backend) {
  data = next;
  backend = nextBackend;
  notify();
}

export function useAppData(): AppData {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => data,
  );
}

export const store = {
  get: () => data,
  saveSession(session: Session) {
    commit({ ...data, sessions: [...data.sessions.filter((s) => s.id !== session.id), session] });
  },
  deleteSession(id: string) {
    commit({ ...data, sessions: data.sessions.filter((s) => s.id !== id) });
  },
  updateProfile(patch: Partial<Profile>) {
    commit({ ...data, profile: { ...data.profile, ...patch } });
  },
  updateBlock(id: string, patch: Partial<Block>) {
    commit({ ...data, blocks: data.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  },
  /**
   * Set the plan's cycle. Edits on a running block take effect `from` (tomorrow) so today and history
   * keep their meaning. A weekday plan is converted to cycle form first.
   */
  setSchedule(id: string, cycle: CycleDay[], from: string) {
    updateCycleBlock(id, (b) => withCycleChange(b, cycle, from));
  },
  /** Add or replace a cardio workout (converting a weekday plan to cycle form first). */
  saveCardioWorkout(blockId: string, workout: CardioWorkout) {
    updateCycleBlock(blockId, (b) => ({ ...b, cardioWorkouts: { ...b.cardioWorkouts, [workout.id]: workout } }));
  },
  /** Remove a cardio workout. Callers check `workoutInUse` first. */
  deleteCardioWorkout(blockId: string, id: string) {
    updateCycleBlock(blockId, (b) => {
      const { [id]: _gone, ...rest } = b.cardioWorkouts ?? {};
      return { ...b, cardioWorkouts: rest };
    });
  },
  saveExercise(exercise: Exercise) {
    const exists = data.exercises.some((e) => e.id === exercise.id);
    commit({
      ...data,
      exercises: exists
        ? data.exercises.map((e) => (e.id === exercise.id ? exercise : e))
        : [...data.exercises, exercise],
    });
  },
  deleteExercise(id: string) {
    commit({ ...data, exercises: data.exercises.filter((e) => e.id !== id) });
  },
  /** Add a new, not-yet-started block. */
  createBlock(block: Block) {
    commit({ ...data, blocks: [...data.blocks, { ...block, status: 'planned' }] });
  },
  duplicateBlock(id: string, newBlockId: string, today: string): Block | undefined {
    const found = data.blocks.find((b) => b.id === id);
    if (!found) return undefined;
    const src = legacyToCycle(found);
    // Bake the schedule in effect at the end of the source block into the copy's base schedule.
    const { cycle } = scheduleOn(src, endDate({ ...src, endedOn: undefined }));
    const copy: Block = {
      ...structuredClone(src),
      id: newBlockId,
      name: `${src.name} (copy)`,
      status: 'planned',
      startDate: today,
      cycle,
      scheduleChanges: [],
      endedOn: undefined,
      // The copy is a new plan: it starts in cycle form only.
      slots: undefined,
      rotation: undefined,
      staminaDays: undefined,
    };
    commit({ ...data, blocks: [...data.blocks, copy] });
    return copy;
  },
  /**
   * Start a block on `startDate`. A block still running is ended early first: it keeps today if
   * you already logged something today, otherwise it ends yesterday (so today isn't a miss).
   */
  startBlock(id: string, startDate: string, today: string) {
    const blocks = data.blocks.map((b) => {
      if (b.id === id) return { ...b, status: 'active' as const, startDate, scheduleChanges: [], endedOn: undefined };
      if (b.id === data.activeBlockId && isRunning(b, today)) return endEarly(b, today);
      return b;
    });
    commit({ ...data, blocks, activeBlockId: id });
  },
  endBlockEarly(id: string, today: string) {
    commit({ ...data, blocks: data.blocks.map((b) => (b.id === id ? endEarly(b, today) : b)) });
  },
  deleteBlock(id: string) {
    if (id === data.activeBlockId) return;
    // Its logged workouts go with it: nothing else shows sessions without their plan.
    commit({
      ...data,
      blocks: data.blocks.filter((b) => b.id !== id),
      sessions: data.sessions.filter((s) => s.blockId !== id),
    });
  },
  reset() {
    commit(seed(data.profile.name));
  },
  exportJson: () => JSON.stringify(data, null, 2),
};

function endEarly(b: Block, today: string): Block {
  const loggedToday = data.sessions.some((s) => s.blockId === b.id && s.windowDate === today);
  const last = loggedToday ? today : addDays(today, -1);
  return { ...b, status: 'ended_early', endedOn: last < b.startDate ? addDays(b.startDate, -1) : last };
}

/** In-progress workout survives reloads mid-gym. */
const DRAFT_KEY = 'fitness-rank:draft';
export const drafts = {
  load<T>(): T | undefined {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      return raw ? (JSON.parse(raw) as T) : undefined;
    } catch {
      return undefined;
    }
  },
  save: (draft: unknown) => localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)),
  clear: () => localStorage.removeItem(DRAFT_KEY),
};

export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
