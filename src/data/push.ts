import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import { PUSH_SUBSCRIPTIONS, VAPID_PUBLIC_KEY } from '../pushConfig';
import { cloudEnabled, currentUser, firestore } from './firebase';

/**
 * This device's push subscription. Not app state: it lives in users/{uid}/pushSubscriptions, which
 * the reminders function reads (docs/SPEC-reminders.md); cloud.ts doesn't listen to it.
 */
export type PushAvailability = 'local' | 'not-installed' | 'unconfigured' | 'denied' | 'ready';

export function isStandalone(): boolean {
  return (
    matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  );
}

export function pushAvailability(): PushAvailability {
  if (!cloudEnabled) return 'local';
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!supported || !isStandalone()) return 'not-installed';
  if (!VAPID_PUBLIC_KEY) return 'unconfigured';
  if (Notification.permission === 'denied') return 'denied';
  return 'ready';
}

/** This device's subscription, if it has one and permission is still granted. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (Notification.permission !== 'granted') return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

/** Ask for permission (must run from a tap) and save this device's subscription. */
export async function subscribe(): Promise<PushSubscription | null> {
  if ((await Notification.requestPermission()) !== 'granted') return null;
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToBytes(VAPID_PUBLIC_KEY),
    }));
  await saveSubscription(sub, true);
  return sub;
}

/**
 * Store the subscription under the signed-in user. iOS can rotate the endpoint, so Settings
 * re-saves it on open; `merge` keeps the function's sent log.
 */
export async function saveSubscription(sub: PushSubscription, isNew = false): Promise<void> {
  const json = sub.toJSON();
  const ref = await subscriptionRef(sub);
  await setDoc(
    ref,
    {
      endpoint: sub.endpoint,
      keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' },
      ...(isNew ? { createdAt: new Date().toISOString() } : {}),
    },
    { merge: true },
  );
}

/** Stop reminders on this device only. */
export async function unsubscribe(sub: PushSubscription): Promise<void> {
  const ref = await subscriptionRef(sub);
  await sub.unsubscribe();
  await deleteDoc(ref);
}

/** Ask the function to send this device a test notification on its next run. */
export async function requestTest(sub: PushSubscription): Promise<void> {
  await setDoc(await subscriptionRef(sub), { testRequested: true }, { merge: true });
}

async function subscriptionRef(sub: PushSubscription) {
  const uid = currentUser()?.uid;
  if (!uid) throw new Error('Not signed in');
  return doc(firestore(), 'users', uid, PUSH_SUBSCRIPTIONS, await sha256Hex(sub.endpoint));
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = (s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/** Set the Home Screen badge to `n` (clear at 0). A no-op where the Badging API is missing or refused. */
export function setBadge(n: number): void {
  const nav = navigator as Navigator & {
    setAppBadge?: (n?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  const p = n > 0 ? nav.setAppBadge?.(n) : nav.clearAppBadge?.();
  p?.catch(() => {});
}
