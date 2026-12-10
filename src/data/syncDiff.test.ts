import { beforeEach, describe, expect, it } from 'vitest';
import type { Session } from '../engine/types';
import { phase1Block } from './phase1';
import { type AppData, seed, setData, store } from './store';
import { type SyncDiff, syncDiff } from './syncDiff';

const START = '2026-12-07';
const session = (id: string, extra: Partial<Session> = {}): Session => ({
  id,
  blockId: 'phase-1',
  windowDate: START,
  loggedAt: `${START}T07:00:00Z`,
  stat: 'strength',
  entries: [],
  ...extra,
});

/** Run real store changes and collect what each one would write to Firestore. */
let diffs: SyncDiff[];
beforeEach(() => {
  diffs = [];
  const d: AppData = { ...seed('Sam'), blocks: [phase1Block(START)], sessions: [session('a'), session('b')] };
  setData(d, { persist: (prev, next) => diffs.push(syncDiff(prev, next)) });
});
const last = () => diffs.at(-1)!;

describe('syncDiff', () => {
  it('writes only the new session when one is logged', () => {
    store.saveSession(session('c'));
    expect(last()).toEqual({ meta: undefined, upserts: [session('c')], deletes: [] });
  });

  it('rewrites only the edited session', () => {
    store.saveSession(session('a', { offPlan: true }));
    expect(last()).toEqual({ meta: undefined, upserts: [session('a', { offPlan: true })], deletes: [] });
  });

  it('deletes a removed session', () => {
    store.deleteSession('b');
    expect(last()).toEqual({ meta: undefined, upserts: [], deletes: ['b'] });
  });

  it('writes the user document, without sessions, when the profile or plans change', () => {
    store.updateProfile({ name: 'Alex' });
    expect(last().meta?.profile.name).toBe('Alex');
    expect(last().meta).not.toHaveProperty('sessions');
    expect(last().upserts).toEqual([]);

    store.updateBlock('phase-1', { name: 'Renamed' });
    expect(last().meta?.blocks[0]?.name).toBe('Renamed');
  });

  it('writes only the user document when reminder settings change', () => {
    store.updateProfile({ reminders: { timeZone: 'UTC', afternoon: '17:00' } });
    expect(last().meta?.profile.reminders).toEqual({ timeZone: 'UTC', afternoon: '17:00' });
    expect(last().upserts).toEqual([]);
    expect(last().deletes).toEqual([]);
  });

  it('writes both the plans and the deleted sessions when a plan is deleted', () => {
    store.createBlock({ ...phase1Block(START), id: 'p2' });
    store.saveSession(session('c', { blockId: 'p2' }));
    store.deleteBlock('p2');
    expect(last().meta?.blocks.map((b) => b.id)).toEqual(['phase-1']);
    expect(last().deletes).toEqual(['c']);
  });

  it('writes only the user document for a schedule or cardio edit', () => {
    store.setSchedule('phase-1', [{ strength: 'A' }], '2026-12-16');
    expect(last().meta?.blocks[0]?.scheduleChanges).toEqual([{ from: '2026-12-16', cycle: [{ strength: 'A' }] }]);
    expect(last().upserts).toEqual([]);
    store.saveCardioWorkout('phase-1', { id: 'c', name: 'C', targetMin: 20, activities: [], checklist: [] });
    expect(last().meta?.blocks[0]?.cardioWorkouts?.c).toBeDefined();
    expect(last().upserts).toEqual([]);
  });

  it('writes nothing for a no-op', () => {
    const d = store.get();
    expect(syncDiff(d, d)).toEqual({ meta: undefined, upserts: [], deletes: [] });
  });
});
