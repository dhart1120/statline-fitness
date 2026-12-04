import type { Session } from '../engine/types';
import type { AppData } from './store';

/** Everything but sessions: stored together in the `users/{uid}` document. */
export type Meta = Omit<AppData, 'sessions'>;

export const metaOf = ({ sessions: _s, ...meta }: AppData): Meta => meta;

/** What one change to AppData needs written to Firestore. */
export interface SyncDiff {
  /** The new `users/{uid}` document, if any of its parts changed. */
  meta?: Meta;
  /** Sessions to write: new, or changed since `prev`. */
  upserts: Session[];
  /** Ids of sessions that were removed. */
  deletes: string[];
}

/**
 * Compare two states by reference. The store never mutates and keeps untouched parts as the same
 * objects, so `!==` means "changed" and nothing needs a deep compare.
 */
export function syncDiff(prev: AppData, next: AppData): SyncDiff {
  const metaChanged =
    prev.profile !== next.profile ||
    prev.exercises !== next.exercises ||
    prev.blocks !== next.blocks ||
    prev.activeBlockId !== next.activeBlockId;
  const before = new Map(prev.sessions.map((s) => [s.id, s]));
  const upserts: Session[] = [];
  for (const s of next.sessions) {
    if (before.get(s.id) !== s) upserts.push(s);
    before.delete(s.id);
  }
  return { meta: metaChanged ? metaOf(next) : undefined, upserts, deletes: [...before.keys()] };
}
