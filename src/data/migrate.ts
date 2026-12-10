import { legacyToCycle } from '../engine/legacy';
import { blockDay } from '../engine/schedule';
import type { AppData } from './appData';
import { EXERCISES } from './phase1';

// Kept apart from store.ts (React, Firebase) so the reminders function can bundle it.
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
