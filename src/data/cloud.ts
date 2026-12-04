import type { User } from 'firebase/auth';
import { collection, type DocumentReference, doc, onSnapshot, type WriteBatch, writeBatch } from 'firebase/firestore';
import type { Session } from '../engine/types';
import { firestore } from './firebase';
import { type Backend, migrate, nullBackend, seed, setData } from './store';
import { type Meta, metaOf, syncDiff } from './syncDiff';

/**
 * Firestore layout, one tree per user (see firestore.rules):
 *   users/{uid}                 profile, exercises, blocks, activeBlockId
 *   users/{uid}/sessions/{id}   one document per logged session
 * Firestore's offline cache makes writes apply locally right away and sync when online.
 */
export type SyncState = { status: 'loading' } | { status: 'ready' } | { status: 'error'; message: string };

const BATCH_LIMIT = 450;

function refs(uid: string) {
  const user = doc(firestore(), 'users', uid);
  return { user, sessions: collection(user, 'sessions') };
}

/** Write a set of operations in chunks under Firestore's per-batch limit. */
function run(ops: ((b: WriteBatch) => void)[]) {
  for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
    const batch = writeBatch(firestore());
    for (const op of ops.slice(i, i + BATCH_LIMIT)) op(batch);
    // Resolves only once the server has it; the local cache is already updated.
    batch.commit().catch((e) => console.error('Sync failed', e));
  }
}

function backendFor(user: DocumentReference, sessionsPath: ReturnType<typeof refs>['sessions']): Backend {
  return {
    persist(prev, next) {
      const { meta, upserts, deletes } = syncDiff(prev, next);
      const ops: ((b: WriteBatch) => void)[] = [];
      if (meta) ops.push((b) => b.set(user, meta));
      for (const s of upserts) ops.push((b) => b.set(doc(sessionsPath, s.id), s));
      for (const id of deletes) ops.push((b) => b.delete(doc(sessionsPath, id)));
      if (ops.length) run(ops);
    },
  };
}

/** Listen to a user's data; keeps the store current until the returned function is called. */
export function startSync(user: User, onState: (s: SyncState) => void): () => void {
  const r = refs(user.uid);
  const backend = backendFor(r.user, r.sessions);
  let meta: Meta | null | undefined;
  let sessions: Session[] | undefined;
  let created = false;

  const emit = () => {
    if (meta === undefined || sessions === undefined) return;
    if (meta === null) {
      // First sign-in: start fresh. The snapshot that follows the write makes us ready.
      if (!created) createAccount(user);
      created = true;
      return;
    }
    setData(migrate({ ...meta, sessions }), backend);
    onState({ status: 'ready' });
  };
  const fail = (e: Error) => onState({ status: 'error', message: e.message });

  const offUser = onSnapshot(
    r.user,
    (snap) => {
      meta = snap.exists() ? (snap.data() as Meta) : null;
      emit();
    },
    fail,
  );
  const offSessions = onSnapshot(
    r.sessions,
    (snap) => {
      sessions = snap.docs.map((d) => d.data() as Session);
      emit();
    },
    fail,
  );

  return () => {
    offUser();
    offSessions();
    setData(seed(), nullBackend);
  };
}

/** First sign-in: save fresh starting data to the account. */
function createAccount(user: User) {
  const data = seed(user.displayName?.split(' ')[0] || 'Athlete');
  run([(b) => b.set(refs(user.uid).user, metaOf(data))]);
}
