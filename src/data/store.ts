import { useSyncExternalStore } from 'react';
import { localDate } from '../engine/dates';
import { blockDay, withScheduleChange } from '../engine/schedule';
import type { Block, Exercise, Session } from '../engine/types';
import { EXERCISES, phase1Block } from './phase1';

export interface Profile {
  name: string;
  bodyweightLb?: number;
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
 * v1 persists to localStorage. All access goes through this module so it can be swapped
 * for Firestore (with offline persistence) without touching screens.
 */
const KEY = 'fitness-rank:v1';

function seed(): AppData {
  const block = phase1Block(localDate());
  return {
    version: 1,
    profile: { name: 'Athlete', windowStart: '04:00', windowEnd: '23:59' },
    exercises: EXERCISES,
    blocks: [block],
    activeBlockId: block.id,
    sessions: [],
  };
}

function load(): AppData {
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

/** Older sessions predate plan snapshots: freeze them against the plan as it is now. */
function migrate(d: AppData): AppData {
  const sessions = d.sessions.map((s) => {
    if (s.planned || s.staminaPlan) return s;
    const block = d.blocks.find((b) => b.id === s.blockId);
    const day = block && blockDay(block, s.windowDate);
    if (!day) return s;
    return s.stat === 'strength' ? { ...s, planned: day.template?.exercises } : { ...s, staminaPlan: day.stamina };
  });
  return { ...d, sessions };
}

let data: AppData = load();
const listeners = new Set<() => void>();

function commit(next: AppData) {
  data = next;
  localStorage.setItem(KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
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
  /** Schedule edits on a running block take effect tomorrow so today and history keep their meaning. */
  setSchedule(id: string, slots: Block['slots'], rotation: string[], from: string) {
    commit({ ...data, blocks: data.blocks.map((b) => (b.id === id ? withScheduleChange(b, slots, rotation, from) : b)) });
  },
  saveExercise(exercise: Exercise) {
    const exists = data.exercises.some((e) => e.id === exercise.id);
    commit({
      ...data,
      exercises: exists ? data.exercises.map((e) => (e.id === exercise.id ? exercise : e)) : [...data.exercises, exercise],
    });
  },
  deleteExercise(id: string) {
    commit({ ...data, exercises: data.exercises.filter((e) => e.id !== id) });
  },
  reset() {
    commit(seed());
  },
  exportJson: () => JSON.stringify(data, null, 2),
};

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
