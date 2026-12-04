# Spec Delta: Notes on cardio sessions

Status: implemented

## Objective

When logging cardio, let the user leave an optional free-text note, the way strength exercises
already allow ("+ Note" → text box). Typical uses: machine settings (bike resistance, incline),
how it felt, route, heart-rate observations. The note is for the user only and never affects
scoring.

User: the app's single account holder, logging on iPhone.

## Current Behavior

- **Strength** (SPEC.md §10c "Exercise notes"): each `Entry` has an optional `note`. In
  `LogStrength.tsx` an exercise card shows a "+ Note" ghost button; tapping it opens a textarea
  (open from the start if the entry already has a note). The note is trimmed on save and dropped
  if empty. Next time the exercise comes up, the card shows the latest note read-only with its
  date (`lastNote` in `engine/block.ts`). History shows the note under the entry.
- **Cardio** (`LogStamina.tsx`): the user picks an activity chip, sets minutes and ticks the
  checklist. The session stores `cardio: { minutes, activity }`. There is no place for a note.
  The plan's own cardio-day note (`staminaPlan.note`, e.g. "Zone 2") is shown at the top as an
  instruction; that stays as it is and is not the same thing.

## New Behavior

1. **Stored shape (additive, optional).** `Session.cardio` gains an optional field:
   `cardio?: { minutes: number; activity: string; note?: string }`. Existing documents without it
   read exactly as before. No `migrate()` change, no Firestore rules change (sessions are written
   as whole documents and the rules don't validate fields).
2. **Logger.** In `LogStamina.tsx`, inside the main cardio card below the target line, a
   "+ Note" ghost button opens a textarea with the same styling as strength (`ex-note`).
   Placeholder: "Note for next time (resistance, incline, how it felt…)". When editing a session
   that already has a note, the textarea starts open with that note.
3. **Saving.** The note is trimmed; an empty or whitespace-only note is saved as no note
   (`undefined`, which Firestore drops via `ignoreUndefinedProperties`).
4. **Previous note.** Like strength, the logger shows the latest earlier cardio note read-only
   with its date ("Note · Dec 2"), above the note button. It follows the selected activity: the
   note shown is the most recent one left on a session with that activity on an earlier day,
   across all plans (same rule as strength: sessions with `windowDate` before the day being
   logged, so the session being edited never shows its own note). Switching the activity chip switches the note shown. If
   there is none, nothing is shown. Logic lives in a pure engine helper
   (`lastCardioNote(activity, sessions)` in `engine/block.ts`).
5. **History.** The day detail shows the note under the cardio activity/minutes row, styled like
   strength entry notes (`entry-note`).
6. **Scoring.** Unchanged. The note plays no part in tiers, XP, misses, ranks or streaks.

## Success Criteria

- Logging cardio with a note, then reopening that session via History → Edit, shows the note in
  an open textarea; saving without changes keeps it.
- Logging cardio without touching the note stores no `note` field (`cardio` has only `minutes`
  and `activity`).
- A note of only spaces is saved as no note.
- The next cardio log with the same activity shows the previous note and its date read-only; a
  different activity shows that activity's latest note or nothing.
- History day detail shows the note for a cardio session that has one.
- Sessions logged before this change open, display and score exactly as before.
- XP and tier preview on the Finish button are identical with and without a note.
- `engine.test.ts` covers `lastCardioNote`: picks the latest date, matches on activity, ignores
  empty/whitespace notes, ignores strength sessions, returns `undefined` when none.
- `data/store.test.ts`: `saveSession` round-trips `cardio.note`.
- `npm run typecheck` and `npm test` pass.

## Boundaries

Inherited from CLAUDE.md, plus:

- This **is** a stored-data change (one optional field on `Session.cardio`). Approving this spec
  is the go-ahead CLAUDE.md asks for; nothing beyond that field changes shape.
- Don't touch scoring code or constants.
- After it ships, update SPEC.md §10 (session shape: `cardio?: { minutes, activity, note? }`) and
  §10c (notes cover cardio too), and set this file's status to `implemented`.

## Out of Scope (Deferred)

- Notes on the cardio checklist items — no request for it.
- Searching or filtering history by note text.
- A per-activity history view for cardio (like the strength Exercises view) — larger feature.

## Decisions

1. **Previous note is per activity** (item 4), not "the last cardio note whatever the activity":
   settings like resistance are machine-specific.
2. **Field lives at `cardio.note`**, not a session-level `note`: it belongs with the cardio data,
   and only stamina sessions have `cardio`.
