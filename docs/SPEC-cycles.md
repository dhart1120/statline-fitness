# Spec Delta: Cycle-based plan schedules

Status: implemented

## Objective

Let a plan describe its schedule as a repeating **cycle of days**, where each day names the
workouts on it, instead of "weekday → strength | stamina | rest" plus a separate lift rotation.

This makes two things possible that the current model can't express:

- **Strength and cardio on the same day** (and, later, Focus too).
- **Cycles that aren't a week long**, e.g. `A, B, C, rest` repeating every 4 days, or a 2-week
  `A/cardio/B/cardio/A/cardio/rest · B/cardio/A/cardio/B/cardio/rest`.

It also removes the separate rotation list, which is awkward to reason about: you now pick the
workout for each day directly.

User: the app's single account holder, editing plans and logging on iPhone.

## Current Behavior

- SPEC.md §3: `slots: Record<Weekday, 'strength' | 'stamina' | 'rest'>`, plus `rotation`
  (template ids that strength days cycle through; the k-th strength day across the whole plan
  uses `rotation[k % rotation.length]`), plus `staminaDays` keyed by weekday.
- `scheduleChanges: { from, slots, rotation }[]` carry mid-plan edits, effective tomorrow. The
  rotation counter runs across changes. Edits to `staminaDays` aren't dated (sessions keep
  their `staminaPlan` snapshot).
- `engine/schedule.ts` `blockDays()` gives each date a single `kind`, a `template?` and a
  `stamina?`. `computeBlockState()` returns one `DayResult` per day. `baseXp()` counts *days*
  of a kind per week. `scoreSession()` rejects a session whose stat isn't the day's `kind`.
  `currentStreak()` counts credited days.
- The Plan tab (SPEC.md §10a) has a weekday row (tap to cycle Lift → Cardio → Rest), a "Lift
  rotation" list, and cardio days edited per weekday.

## New Behavior

### 1. Schedule model

1. **Cycle.** A schedule is an ordered list of **cycle days**, length `N`:
   - 7 (1 week), 14 (2 weeks), or a custom 2–28 days.
   - Each cycle day is a map from stat to workout id:
     `type CycleDay = Partial<Record<Stat, string>>`, e.g. `{ strength: 'A', stamina: 'c20' }`.
   - An empty map is a **rest day**.
2. **At most one workout per stat per day.** This matches how scoring matches sessions to days,
   by `(windowDate, stat)`; the best session still counts (SPEC.md §6).
3. **Named cardio workouts.** Cardio targets move from `staminaDays[weekday]` to
   `cardioWorkouts: Record<id, CardioWorkout>`, where
   `CardioWorkout = { id, name } & StaminaDay`. Strength workouts stay in `templates`.
4. **Generic over stats.** Engine and UI code iterate over the stats rather than hard-coding
   two, so a future **Focus** stat (meditation) is one more `Stat` with its own workouts, XP
   budget and rank. Focus itself is out of scope.
5. **Anchoring (which date is cycle day 1).** The cycle runs continuously from a fixed anchor,
   and the cycle day for a date is `daysBetween(anchor, date) mod N`. A mid-plan edit does
   **not** restart the cycle; the editor marks which cycle day is today. See Open Question 1
   for the anchor.
6. **Calendar-fixed.** A missed day doesn't shift the cycle; the next day is whatever the
   cycle says (same as today's rotation behavior).
7. **Mid-plan edits.** `ScheduleChange` becomes `{ from, cycle }`. The rules are unchanged:
   - Before the plan starts, an edit replaces the base schedule.
   - Once it's running, an edit takes effect tomorrow.
   - Changing `N` is an ordinary schedule change.
8. **Plan length stays in weeks.** A cycle that doesn't divide evenly is cut short at the end.

### 2. Scoring (SPEC.md §5)

The formulas, tiers, misses, thresholds and constants are unchanged. What changes is how
sessions map to days.

1. **Days hold several scheduled sessions.** `BlockDay` lists the day's scheduled sessions (stat
   plus workout). `computeBlockState` scores each `(day, stat)` exactly as a single day is
   scored today: best session, Full/Partial/none, a miss when the window closes with no credit.
2. **Base XP counts sessions.** `baseXp(stat, week)` is `EXPECTED_XP / weeks /
   (sessions of that stat scheduled that week)`. For today's schedules this equals the current
   day count, so existing scores don't change.
3. **Weekly budgets stay.** SPEC.md §5 gains the reason: a whole-plan budget
   (`1000 / total sessions`) would let a schedule edit in a future week change what
   already-logged sessions earned, so past XP and ranks would move. With uneven cycles a
   session's value can differ from week to week (e.g. 5 vs 6 lifts); that is accepted.
4. **Unscheduled stat.** A session for a stat with no workout that day is logged for history:
   0 XP and no penalty, the same as working out on a rest day today.
5. **Day status.** Each day gets one summary status:
   - `rest` if nothing is scheduled.
   - Otherwise the worst of its sessions, in the order missed → open/upcoming → partial → full.
6. **Streaks count days.** A day counts only when **every** session scheduled that day was
   credited (Full or Partial).
   - Any miss breaks the streak.
   - Today, while its window is still open, neither counts nor breaks it (unchanged).
   - Rest days are skipped (unchanged).

### 3. Stored data and migration (SPEC.md §10)

1. **Additive fields only.**
   - `Block` gains optional `cycle?: CycleDay[]` and `cardioWorkouts?`.
   - `ScheduleChange` gains optional `cycle?`.
   - `slots`, `rotation` and `staminaDays` become optional in the types, but stay readable and
     are never deleted from existing documents.
   - `Session` is unchanged; past sessions keep scoring from their `planned` / `staminaPlan`
     snapshots.
2. **The engine reads the cycle only.**
   - `migrate()` converts any block without `cycle`, and any schedule change without `cycle`,
     into the cycle form.
   - Conversion is idempotent: a block that already has `cycle` is left as it is.
   - Conversion runs on load, the same as the existing snapshot back-fill. It reaches storage
     the next time the plan is written.
3. **Lossless rotation conversion.** For each schedule segment (the base schedule and each
   change):
   - Let `p` be the number of lift days per week and `R` the rotation length. The cycle length
     is `N = 7 · R / gcd(p, R)` (e.g. 14 for Mon/Wed/Fri with A/B); if `p = 0` or `R = 0`,
     `N = 7`.
   - Replay the legacy rules from the segment's start for `N` days, with the rotation counter
     already advanced by the lifts in earlier segments.
   - Place each replayed day at its anchor-relative cycle index.
   - Each legacy cardio day points to its converted cardio workout.
4. **Cardio conversion.**
   - Each distinct `staminaDays` entry becomes one `CardioWorkout`. Entries with identical
     targets, cap, activities, checklist and note merge into one.
   - Names describe the target: "Cardio 20 min", or "Cardio 20–30 min" when there's a cap. A
     repeated name gets a suffix ("Cardio 20 min (2)").
5. **New and edited plans stop writing legacy fields.**
   - Presets, new plans and copies write `cycle` and `cardioWorkouts` only.
   - `duplicateBlock` bakes in the cycle in effect at the source plan's end.
6. **Delete guards.**
   - A strength or cardio workout used by the base cycle or any schedule change can't be
     deleted. This replaces the current "in any rotation" rule.
   - Exercise deletion rules are unchanged.

### 4. UI

1. **Plan tab → Schedule section** (replaces the weekday row and "Lift rotation"):
   - **"Repeats every"**: 1 week · 2 weeks · Custom (2–28 days).
   - **A list of the cycle's days.** Each row has a **Lift** picker (None / each strength
     workout) and a **Cardio** picker (None / each cardio workout). A row with both set to None
     shows "Rest".
   - **Labels.**
     - When `N` is a multiple of 7, rows are labelled by weekday and week ("Week 1 · Mon").
     - Otherwise they're labelled "Day 1…N".
     - Today's row is marked while the plan is running.
   - **Changing the length.** Making the cycle longer adds empty (rest) days at the end. Making
     it shorter drops days from the end, after a confirmation when any of them had workouts.
   - **"Copy week 1 → week 2"** appears for 2-week cycles.
   - On a running plan, edits save as a schedule change effective tomorrow (existing note text
     stays).
2. **Cardio workouts section.** Lists named cardio workouts the same way Workouts lists strength
   ones: add, rename, edit targets (the current StaminaEditor fields), and delete (subject to the
   guard).
3. **Today.**
   - One card per scheduled session today, in a fixed stat order (strength, then cardio).
   - "Next up" and per-stat "next/last" lookups work per stat, not per day kind.
4. **History.**
   - Each calendar cell shows one dot per scheduled session, colored by that session's status.
   - The cell's overall state is the day status (§2.5).
   - The day detail lists each session.
5. **Presets.** True Beginner, Starter Plan and Push/Pull/Legs are rewritten in cycle form.
   - The schedules they produce must stay the same. Push/Pull/Legs, for example, may need a
     longer cycle to match its old rotation.
   - The plans can be reworked separately later.

## Success Criteria

**Must not change:**

- [ ] Every existing `engine.test.ts`, `store.test.ts` and `syncDiff.test.ts` case passes. Only
      setup code that builds blocks or reads `day.kind` may change, never expected XP, tiers,
      misses or ranks.
- [ ] **Parity test.** For the sample plan, every preset, and a running plan with schedule
      changes mid-rotation, converting with `migrate()` gives the same workout and stat on every
      date as the legacy `blockDays()`. The test keeps a frozen copy of the legacy function.
- [ ] **XP parity.** `computeBlockState` on a converted plan with logged sessions gives the same
      per-day XP, ranks and totals as before conversion.
- [ ] Sessions and their snapshots are never rewritten by the conversion.

**New behavior:**

- [ ] A day with a lift and a cardio workout scores both independently. Each counts toward its
      own stat's weekly base, and each can be missed separately.
- [ ] A 4-day `A, B, C, rest` cycle over 2 weeks gives lifts on days
      1,2,3,5,6,7,9,10,11,13,14. Week 1's lift base is 1000/weeks/6 and week 2's is
      1000/weeks/5.
- [ ] A mid-plan schedule change keeps the cycle phase: the change takes effect tomorrow, and
      tomorrow's cycle day is computed from the anchor, not reset to day 1.
- [ ] Streak: a day with a credited lift and a missed cardio session breaks the streak. A day
      with both credited counts once. Today with one session done and the other still open
      neither counts nor breaks.
- [ ] A session logged for an unscheduled stat earns 0 XP and causes no miss.
- [ ] `migrate()` is idempotent (running it twice gives the same result), and blocks already in
      cycle form come out as the same object.
- [ ] Cardio conversion merges identical `staminaDays` entries and names them by target.
- [ ] A new `store.*` method (e.g. a cycle-based `setSchedule`, plus cardio workout CRUD) has a
      `store.test.ts` case and a `syncDiff.test.ts` check.
- [ ] Plan editor (checked on the dev server in local mode at iPhone width):
  - Switching between 1 week, 2 weeks and custom works.
  - Rows are labelled correctly.
  - Copy week works.
  - Shortening the cycle asks for confirmation.
  - A running-plan edit applies from tomorrow.
  - The rotation UI is gone.
- [ ] Today and History show both sessions on a mixed day, with correct per-session and
      per-day status.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass after each
      commit.
- [ ] SPEC.md §2, §3, §5, §10, §10a and §10b are updated in the commits that change that
      behavior, and this file's status changes to `implemented` at the end.

## Delivery

As shipped (branch `plan-cycles`), one commit per step:

1. Score each stat separately on a plan day (engine).
2. Show each scheduled session of a day on Today and History; SPEC §5.9.
3. Let a plan schedule a repeating cycle of days.
4. Convert weekday plans to cycles without changing any day (`engine/legacy.ts`); SPEC §2, §3, §10.
5. Edit a plan's schedule as a cycle with named cardio workouts (store methods, Schedule and Cardio
   workouts sections, delete guards, `duplicateBlock`).
6. Convert stored plans on load and write presets as cycles; drop the weekday fallback; SPEC
   §10a, §10b.

**Differences from this spec:** the XP-parity check compares a converted stored Phase 1 with the
cycle-form Phase 1 (day-by-day parity covers the rest), and presets started on a weekday other than
Monday begin at that weekday's workout rather than the first in the old rotation (whole-week cycles
anchor to Monday, per Open Question 1).

The original plan:

One branch, three commits, each green on its own:

1. **Engine: days with several sessions.**
   - Covers `BlockDay`, `DayResult`, `baseXp`, `scoreSession`'s stat check, `currentStreak`
     and the minimal Today/History changes.
   - Schedules still come from the legacy model, so all scores stay identical.
   - Updates SPEC §5.
2. **Cycle model and conversion.**
   - New types, the cycle-based `blockDays` (which still falls back to the legacy rules), and
     `legacyToCycle`.
   - Includes the parity tests.
   - Not wired into `migrate()` yet, so the old editor keeps working.
   - Updates SPEC §3 and §10.
3. **Plan editor, migration, presets.**
   - The Schedule and Cardio workouts sections, with the rotation UI removed.
   - Store methods, `migrate()` wiring, and presets in cycle form.
   - The legacy fallback is removed.
   - Updates SPEC §10a and §10b.

## Boundaries (deltas from CLAUDE.md)

- **Approved by this spec:**
  - The stored-data change described in §3 (additive optional fields; legacy fields left in
    place).
  - The scoring wording changes in §2.
  - No scoring constant changes.
- **Ask first:**
  - Any change to past-session XP that the parity tests catch.
  - Any `firestore.rules` change (none expected: blocks are written whole and the rules don't
    validate fields).
- **Never:**
  - Remove or rename `slots`, `rotation` or `staminaDays` on stored documents.
  - Rewrite stored sessions.
  - Sign in to production while verifying.

## Out of Scope (Deferred)

- **Focus / meditation stat**: the model is ready for it, but the stat, its logger and its rank
  ring are a separate change.
- **Two sessions of the same stat in one day** (AM/PM lifts): this would mean redefining a
  window.
- **Moving or swapping a day within a week** (SPEC.md §15 Q1): unchanged.
- **Reworking preset content to use same-day cardio**: presets are converted as they are.
- **Dated cardio-workout edits** (like `scheduleChanges` for targets): snapshots already
  protect history.

## Open Questions

1. **Cycle anchor.** Plans in `planned` status pick their start date only at Start, and today's
   weekday schedules don't depend on which day that is. If day 1 is always the start date, a
   "Mon = lift" weekly plan started on a Wednesday would shift every day by two. Proposed:
   - **When N is a multiple of 7**, anchor to the **Monday on or before the plan's start
     date**, so weekday labels always mean those weekdays. For a 2-week cycle, the week
     containing the start date is "Week 1".
   - **For custom N**, day 1 = the plan's start date.

   This refines the earlier "day 1 = plan start" decision.
2. ~~**Stat order on Today.**~~ Resolved: Today always lists strength, then cardio. The sessions
   can be **done and logged in any order**: they share the day's window and are scored
   independently, so nothing enforces a sequence.

Question 1 was implemented with the proposed answer.
