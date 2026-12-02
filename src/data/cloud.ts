import type { User } from 'firebase/auth';
import { collection, doc, onSnapshot, writeBatch, type DocumentReference, type WriteBatch } from 'firebase/firestore';
import type { Session } from '../engine/types';
import { firestore } from './firebase';
import { migrate, nullBackend, seed, setData, type AppData, type Backend } from './store';

/**
 * Firestore layout, one tree per user (see firestore.rules):
 *   users/{uid}                 profile, exercises, blocks, activeBlockId
 *   users/{uid}/sessions/{id}   one document per logged session
 * Firestore's offline cache makes writes apply locally right away and sync when online.
 */
type Meta = Omit<AppData, 'sessions'>;

export type SyncState =
  | { status: 'loading' }
  | { status: 'ready' }
  | { status: 'error'; message: string };

const metaOf = ({ sessions: _s, ...meta }: AppData): Meta => meta;
const BATCH_LIMIT = 450;

function refs(uid: string) {
  const user = doc(firestore(), 'users', uid);
  return { user, sessions: collection(user, 'sessions') };
}

/** Write a set of operations in chunks under Firestore's per-batch limit. */
function run(ops: ((b: WriteBatch) => void)[]) {
  for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
    const batch = writeBatch(firestore());
    ops.slice(i, i + BATCH_LIMIT).forEach((op) => op(batch));
    // Resolves only once the server has it; the local cache is already updated.
    batch.commit().catch((e) => console.error('Sync failed', e));
  }
}

function backendFor(user: DocumentReference, sessionsPath: ReturnType<typeof refs>['sessions']): Backend {
  return {
    persist(prev, next) {
      const ops: ((b: WriteBatch) => void)[] = [];
      const metaChanged =
        prev.profile !== next.profile ||
        prev.exercises !== next.exercises ||
        prev.blocks !== next.blocks ||
        prev.activeBlockId !== next.activeBlockId;
      if (metaChanged) ops.push((b) => b.set(user, metaOf(next)));
      const before = new Map(prev.sessions.map((s) => [s.id, s]));
      for (const s of next.sessions) {
        if (before.get(s.id) !== s) ops.push((b) => b.set(doc(sessionsPath, s.id), s));
        before.delete(s.id);
      }
      for (const id of before.keys()) ops.push((b) => b.delete(doc(sessionsPath, id)));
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

  const offUser = onSnapshot(r.user, (snap) => {
    meta = snap.exists() ? (snap.data() as Meta) : null;
    emit();
  }, fail);
  const offSessions = onSnapshot(r.sessions, (snap) => {
    sessions = snap.docs.map((d) => d.data() as Session);
    emit();
  }, fail);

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
