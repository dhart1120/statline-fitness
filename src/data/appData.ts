import type { ReminderSettings } from '../engine/reminders';
import type { Block, Exercise, Session } from '../engine/types';

// Types only, so the reminders function can use them without React or the Firebase client SDK.

export interface Profile {
  name: string;
  windowStart: string;
  windowEnd: string;
  /** Testing only: pretend it's this local date/time. */
  clockOverride?: { date: string; time: string };
  /** Push reminder times; absent = reminders off (docs/SPEC-reminders.md). */
  reminders?: ReminderSettings;
}

export interface AppData {
  version: 1;
  profile: Profile;
  exercises: Exercise[];
  blocks: Block[];
  activeBlockId: string;
  sessions: Session[];
}
