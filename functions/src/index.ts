import { initializeApp } from 'firebase-admin/app';
import { type DocumentReference, FieldValue, getFirestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { defineSecret } from 'firebase-functions/params';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import webpush from 'web-push';
import type { AppData } from '../../src/data/appData';
import { migrate } from '../../src/data/migrate';
import { computeBlockState, planStreak } from '../../src/engine/block';
import { clockIn } from '../../src/engine/dates';
import {
  buildReminder,
  type DueReminder,
  dueReminder,
  openStatsToday,
  type ReminderMessage,
  type SentLog,
} from '../../src/engine/reminders';
import type { Session } from '../../src/engine/types';
import { PUSH_SUBSCRIPTIONS, VAPID_PUBLIC_KEY } from '../../src/pushConfig';

/** Push reminders (docs/SPEC-reminders.md). Every half hour: who has a reminder due, and send it. */

initializeApp();
const db = getFirestore();

const VAPID_PRIVATE_KEY = defineSecret('VAPID_PRIVATE_KEY');
// Push services want a contact for the sender: the app's own URL.
const VAPID_SUBJECT = 'https://statline-fitness.web.app';

interface StoredSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt?: string;
  testRequested?: boolean;
  sent?: SentLog;
}

const TEST_MESSAGE = { title: 'Statline reminders are on', body: 'You’ll get nudges like this on workout days.' };

export const sendReminders = onSchedule(
  // Reminder times are half-hour slots, so these runs land on every slot in whole- and half-hour zones.
  { schedule: '0,30 * * * *', timeZone: 'UTC', secrets: [VAPID_PRIVATE_KEY], retryCount: 0 },
  async () => {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY.value());
    const now = new Date();
    const subs = await db.collectionGroup(PUSH_SUBSCRIPTIONS).get();
    const byUser = new Map<string, QueryDocumentSnapshot[]>();
    for (const d of subs.docs) {
      const uid = d.ref.parent.parent?.id;
      if (uid) byUser.set(uid, [...(byUser.get(uid) ?? []), d]);
    }
    for (const [uid, docs] of byUser) {
      try {
        await remindUser(uid, docs, now);
      } catch (err) {
        logger.error('Reminders failed for a user', { uid, err });
      }
    }
  },
);

async function remindUser(uid: string, subs: QueryDocumentSnapshot[], now: Date): Promise<void> {
  const userRef = db.doc(`users/${uid}`);
  const meta = (await userRef.get()).data() as Omit<AppData, 'sessions'> | undefined;
  if (!meta?.profile) return;
  const { profile } = meta;
  const settings = profile.reminders;
  const clock = clockIn(settings?.timeZone ?? 'UTC', now);

  // Decide from times alone first, so most runs don't read any sessions.
  const plans = subs
    .map((doc) => {
      const sub = doc.data() as StoredSubscription;
      const due = settings ? dueReminder(settings, profile.windowEnd, clock, sub.sent ?? {}) : undefined;
      return { doc, sub, due };
    })
    .filter((p) => p.due || p.sub.testRequested);
  if (plans.length === 0) return;

  const sessions = (await userRef.collection('sessions').get()).docs.map((d) => d.data() as Session);
  const data = migrate({ ...meta, sessions });
  const block = data.blocks.find((b) => b.id === data.activeBlockId);
  const exercises = Object.fromEntries(data.exercises.map((e) => [e.id, e]));
  const state = block && computeBlockState(block, data.sessions, exercises, clock, profile.windowEnd);
  const streak =
    block &&
    state &&
    planStreak(data.blocks, data.sessions, exercises, clock, profile.windowEnd, { blockId: block.id, state });
  const reminder = (due: DueReminder | undefined) =>
    due && state ? buildReminder(due.kind, state, streak, clock, profile) : undefined;

  for (const { doc, sub, due } of plans) {
    const message: ReminderMessage | undefined =
      reminder(due) ??
      (sub.testRequested
        ? { ...TEST_MESSAGE, badge: state ? openStatsToday(state, clock.today).length : 0 }
        : undefined);
    const update: Record<string, unknown> = {};
    // Mark due kinds sent even when nothing was open, so later runs don't reread sessions for them.
    for (const kind of due?.covers ?? []) update[`sent.${kind}`] = clock.today;
    if (sub.testRequested) update.testRequested = FieldValue.delete();

    if (message && !(await send(doc.ref, sub, message))) continue;
    if (Object.keys(update).length > 0) await doc.ref.update(update);
  }
}

/** Send one push; false if the subscription is gone (and was deleted). */
async function send(ref: DocumentReference, sub: StoredSubscription, message: ReminderMessage): Promise<boolean> {
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(message), {
      TTL: 60 * 60, // a reminder an hour late is stale
      urgency: 'normal',
    });
    return true;
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) {
      await ref.delete();
      return false;
    }
    throw err;
  }
}
