import { type ReactNode, useEffect, useState } from 'react';
import {
  currentSubscription,
  type PushAvailability,
  pushAvailability,
  requestTest,
  saveSubscription,
  subscribe,
  unsubscribe,
} from '../data/push';
import { type Profile, store } from '../data/store';
import {
  DEFAULT_REMINDER_TIMES,
  REMINDER_KINDS,
  type ReminderKind,
  type ReminderSettings,
  reminderMinutes,
  reminderSlots,
} from '../engine/reminders';
import { Toggle } from './plan/fields';

const LABELS: Record<ReminderKind, { name: string; hint: string }> = {
  morning: { name: 'Morning plan', hint: 'Today’s workout' },
  afternoon: { name: 'Afternoon nudge', hint: 'If it’s still open' },
  lastCall: { name: 'Last call', hint: 'Before the window closes' },
};

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Settings → Reminders: push subscription for this device, reminder times for the account. */
export function RemindersSettings({ profile }: { profile: Profile }) {
  const [availability, setAvailability] = useState<PushAvailability>(pushAvailability);
  const [sub, setSub] = useState<PushSubscription | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (availability !== 'ready') return;
    let live = true;
    currentSubscription()
      .then((s) => {
        if (!live) return;
        setSub(s);
        if (s) saveSubscription(s).catch(() => {}); // the endpoint can rotate; keep the stored one current
      })
      .catch(() => live && setSub(null));
    return () => {
      live = false;
    };
  }, [availability]);

  const settings = profile.reminders;
  const save = (patch: Partial<ReminderSettings>) =>
    store.updateProfile({ reminders: { ...settings, ...patch, timeZone: timeZone() } });

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try {
      await work();
    } catch {
      setMessage('That didn’t work. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const turnOn = () =>
    run(async () => {
      const s = await subscribe();
      setAvailability(pushAvailability());
      setSub(s);
      if (s && !settings) save(DEFAULT_REMINDER_TIMES);
    });
  const turnOff = () =>
    run(async () => {
      if (sub) await unsubscribe(sub);
      setSub(null);
    });
  const test = () =>
    run(async () => {
      if (sub) await requestTest(sub);
      setMessage('Test requested. It arrives with the next half-hour check.');
    });

  let body: ReactNode;
  if (availability === 'local') {
    body = <p className="note">Reminders need the signed-in app.</p>;
  } else if (availability === 'not-installed') {
    body = <p className="note">Add Statline to your Home Screen to get reminders.</p>;
  } else if (availability === 'unconfigured') {
    body = <p className="note">Reminders aren’t set up on the server yet.</p>;
  } else if (availability === 'denied') {
    body = (
      <p className="note">
        Notifications are off for Statline. Turn them on in iOS Settings → Notifications → Statline.
      </p>
    );
  } else if (sub === undefined) {
    body = null;
  } else if (!sub) {
    body = (
      <>
        <p className="note" style={{ marginTop: 0 }}>
          A nudge on workout days, only while a session is still open.
        </p>
        <button className="btn small" disabled={busy} onClick={turnOn}>
          Turn on reminders
        </button>
      </>
    );
  } else {
    body = (
      <>
        {REMINDER_KINDS.map((kind) => {
          const on = !!settings && reminderMinutes(settings, kind, profile.windowEnd) !== undefined;
          const slots = reminderSlots(kind === 'lastCall' ? profile.windowEnd : undefined);
          const fallback = slots.some((s) => s.value === DEFAULT_REMINDER_TIMES[kind])
            ? DEFAULT_REMINDER_TIMES[kind]
            : slots.at(-1)?.value;
          return (
            <div className="form-row" key={kind}>
              <span className="label">
                {LABELS[kind].name}
                <br />
                <span className="note">{LABELS[kind].hint}</span>
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {on && (
                  <select
                    aria-label={`${LABELS[kind].name} time`}
                    value={settings?.[kind]}
                    onChange={(e) => save({ [kind]: e.target.value })}
                  >
                    {slots.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                )}
                <Toggle
                  on={on}
                  label={LABELS[kind].name}
                  onChange={(v) => save({ [kind]: v ? fallback : undefined })}
                />
              </span>
            </div>
          );
        })}
        <div className="ex-tools">
          <button className="btn ghost small" disabled={busy} onClick={test}>
            Send test
          </button>
          <button className="btn ghost small" disabled={busy} onClick={turnOff}>
            Turn off on this device
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="section-label">Reminders</div>
      <div className="card">
        {body}
        {message && <p className="note">{message}</p>}
      </div>
    </>
  );
}
