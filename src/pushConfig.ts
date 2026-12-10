/**
 * Public VAPID key for Web Push (docs/SPEC-reminders.md). Public by design: the private half is the
 * Firebase secret VAPID_PRIVATE_KEY. Settings hides reminders while it's empty.
 */
export const VAPID_PUBLIC_KEY =
  'BFDyDjI9OlEHKypAKY32bmHf-zhR5FfPjWJTO8JLMGYYJEE_fzR1kzy2apC95NnietgqDBBYvZCbes9aszUjTTU';

/** Where each device's push subscription is stored, under users/{uid}. */
export const PUSH_SUBSCRIPTIONS = 'pushSubscriptions';
