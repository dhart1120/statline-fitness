# Tasks: Cycle-based plan schedules

Spec: [docs/SPEC-cycles.md](../docs/SPEC-cycles.md) · Plan: [plan.md](plan.md)

Every task ends with `npm run typecheck`, `npm run lint` and `npm test` passing. Commits also run
`npm run build`.

## Commit 1: Engine handles days with several sessions

- [x] Task 1: Per-stat day results in the engine
  - Acceptance:
    - `BlockDay` gains `stats: Stat[]` (built from the legacy `kind`; empty on rest days) and
      keeps a temporary `kind` so screens still compile.
    - `baseXp(stat, week)` counts days whose `stats` include the stat.
    - `scoreSession` rejects a session only when `!day.stats.includes(session.stat)`.
    - `computeBlockState` scores each `(day, stat)` and returns
      `DayResult.stats[stat] = { status, xp, base, best? }`, plus a day `status` (rest, or the
      worst in the order missed → open/upcoming → partial → full) and the day's total `xp`.
    - The old top-level `best` / `base` stay as shims until Task 2.
  - Verify:
    - Existing `engine.test.ts` passes, with changes only to setup or to fields read.
    - New cases, built from a hand-made block with two stats on one date (via `blockDays` output
      or a test-only helper):
      - both sessions score separately and each counts toward its stat's base;
      - one credited and one missed gives day status `missed`;
      - credited plus still open today gives `open`.
    - Streak test: that missed mixed day breaks the streak.
  - Files: `src/engine/schedule.ts`, `src/engine/block.ts`, `src/engine/session.ts`,
    `src/engine/engine.test.ts`

- [x] Task 2: Screens read per-stat results; remove `kind`
  - Acceptance:
    - `kind` and the `DayResult` shims are gone.
    - Today:
      - `StatCard` reads `today.stats[stat]`;
      - next/last lookups use `day.stats.includes(stat)`;
      - "Today's plan" lists one block per scheduled stat, strength first;
      - the rest card shows when `stats` is empty;
      - the streak text reads "N days in a row" / "Every planned day since …".
    - History: one dot per scheduled stat, colored by its own status; the cell class uses the
      day status; the day detail lists each stat's session.
    - The loggers find the day's template or cardio by stat.
    - SPEC.md §5 gains "base XP counts sessions" and the reason weekly budgets stay; §6 and the
      streak wording are updated.
  - Verify:
    - Same check suite.
    - Dev server, local mode, iPhone width: Today, log a lift, log cardio, History calendar and
      detail all look as before for the Phase 1 plan.
  - Files: `src/screens/Today.tsx`, `src/screens/History.tsx`, `src/screens/LogStrength.tsx`,
    `src/screens/LogStamina.tsx`, `src/engine/block.ts` (removing the shims), `docs/SPEC.md`

## Checkpoint 1
- [ ] Every pre-existing XP / tier / miss / rank expectation is unchanged
- [ ] Commit: "Let a plan day hold a session per stat"
- [ ] Review with the user

## Commit 2: Cycle model and conversion

- [x] Task 3: Cycle types and `blockDays` reading the cycle
  - Done note: `slots` / `rotation` / `staminaDays` stay required on `Block` until Task 7 (their
    last readers go then); `ScheduleChange.slots` / `rotation` became optional now.
  - Acceptance:
    - `types.ts` adds `CycleDay = Partial<Record<Stat, string>>` and
      `CardioWorkout = { id; name } & StaminaDay`, plus optional `Block.cycle`,
      `Block.cardioWorkouts` and `ScheduleChange.cycle`.
    - `slots`, `rotation` and `staminaDays` become optional (with JSDoc "legacy; read by
      migrate only").
    - `cycleIndex()` anchors to the Monday on or before `startDate` when `N % 7 === 0`, and to
      `startDate` otherwise.
    - `blockDays` uses the cycle in effect on each date (base or latest change) and falls back
      to the legacy rules when there is none.
    - `withScheduleChange` accepts a cycle.
  - Verify (new `engine.test.ts` cases):
    - A 4-day A/B/C/rest cycle over 2 weeks puts lifts on days 1–3, 5–7, 9–11, 13–14; the
      week-1 base is 1000/2/6 and the week-2 base is 1000/2/5.
    - A mixed day gets both `template` and `stamina`.
    - A weekly cycle on a plan started on a Wednesday keeps its weekday meaning.
    - A custom cycle starts at `startDate`.
    - A mid-plan change keeps the phase (tomorrow isn't day 1).
  - Files: `src/engine/types.ts`, `src/engine/schedule.ts`, `src/engine/engine.test.ts`

- [x] Task 4: `legacyToCycle` and parity tests
  - Acceptance:
    - A new `src/engine/legacy.ts` holds the frozen legacy day replay (moved out of
      `schedule.ts`; the fallback calls it) and `legacyToCycle(block)`, which returns
      `{ cycle, scheduleChanges, cardioWorkouts }`:
      - per segment, `N = 7·R/gcd(p, R)` (or 7 when there are no lifts or no rotation),
        replayed with the rotation counter at the segment start and placed at anchor-relative
        indices;
      - identical `staminaDays` merged and named "Cardio 20 min" / "Cardio 20–30 min", with
        " (2)" on a clash.
    - Pure: no sessions touched.
    - SPEC.md §3 and §10 describe the cycle model; the glossary (§2) replaces Slot/Rotation
      with Cycle day.
  - Verify (new `engine.test.ts` `describe('legacy conversion')`):
    - The converted `blockDays` matches the legacy replay on every date (stats plus workout id)
      for `phase1Block`, each preset, and a running plan with two schedule changes, one of them
      in mid-rotation.
    - `computeBlockState` XP, ranks and per-day XP are identical before and after conversion
      with logged sessions.
    - Mon/Wed/Fri A/B gives `N = 14`.
    - Cardio merge and naming.
  - Files: `src/engine/legacy.ts`, `src/engine/schedule.ts`, `src/engine/engine.test.ts`,
    `docs/SPEC.md`

## Checkpoint 2
- [ ] Parity and XP-parity green; app behavior unchanged (nothing produces cycles yet)
- [ ] Commit: "Add cycle schedules and lossless conversion from weekday plans"
- [ ] Review with the user

## Commit 3: Plan editor, migration, presets

- [x] Task 5: Store schedule methods and the Schedule editor
  - Done note: committed together with Task 6. Converting a plan makes the old per-weekday cardio
    editor write fields the engine ignores, so the two only work as a pair. `duplicateBlock` moved
    here from Task 7 because its tests needed the new `setSchedule`.
  - Acceptance:
    - `store.setSchedule(id, cycle, from)` writes a cycle through `withScheduleChange`. On a
      block still in legacy form it first sets `cycle` / `cardioWorkouts` from `legacyToCycle`.
    - The Plan tab's weekday row and "Lift rotation" are replaced by:
      - "Repeats every" (1 week · 2 weeks · Custom 2–28);
      - one row per cycle day with Lift and Cardio `<select>`s (labelled), "Rest" when both
        are None;
      - weekday/week labels when `N % 7 === 0`, "Day n" otherwise, and today's row marked;
      - shortening confirms when dropped days had workouts;
      - "Copy week 1 → week 2" when `N === 14`.
    - The running-plan "from tomorrow" note stays.
  - Verify:
    - `store.test.ts`: setSchedule before start replaces the base; while running it adds a
      change from tomorrow; a legacy block gets converted.
    - `syncDiff.test.ts`: a schedule edit writes only the blocks document.
    - Dev server: build a 4-day A/B/C/rest plan and a 2-week mixed plan; Today and History
      follow them.
  - Files: `src/data/store.ts`, `src/data/store.test.ts`, `src/data/syncDiff.test.ts`,
    `src/screens/plan/PlanScreen.tsx`, `src/styles.css`

- [x] Task 6: Cardio workouts section and delete guards
  - Acceptance:
    - Store methods `saveCardioWorkout(blockId, workout)` and
      `deleteCardioWorkout(blockId, id)`.
    - `StaminaEditor` edits a cardio workout by id (name plus the existing fields).
    - The Plan tab lists cardio workouts with Add.
    - `workoutInUse(block, id)` (engine) checks the base cycle and every schedule change, and
      replaces the rotation check in `TemplateEditor`. Cardio delete uses the same check, with
      the message "used in the schedule".
  - Verify:
    - `store.test.ts` cases for save and delete.
    - Engine test for `workoutInUse`, covering a reference only inside a schedule change.
    - Dev server: create, rename and assign a cardio workout; deleting one in use is blocked.
  - Files: `src/data/store.ts`, `src/data/store.test.ts`, `src/screens/plan/StaminaEditor.tsx`,
    `src/screens/plan/PlanScreen.tsx`, `src/screens/plan/TemplateEditor.tsx`, `src/engine/schedule.ts`

- [x] Task 7: Wire `migrate()`, convert presets, remove the legacy path
  - Acceptance:
    - `migrate()` applies `legacyToCycle` to blocks without `cycle`. It is idempotent and
      returns blocks already in cycle form as the same object.
    - Presets, `phase1Block` and the blank plan are written in cycle form; their schedules are
      unchanged (Push/Pull/Legs becomes 21 days if that's what its rotation needs).
    - `duplicateBlock` bakes in the cycle in effect at the end.
    - The `blockDays` fallback is removed, so the engine reads only the cycle. `legacy.ts`
      stays for `migrate` and the tests.
    - SPEC.md §10a/§10b describe the new editor and cardio workouts.
    - The SPEC-cycles.md Delivery section matches what shipped, and its Status is
      `implemented`.
  - Verify:
    - `store.test.ts` `migrate`: converts legacy, idempotent, same reference, keeps legacy
      fields, never touches sessions.
    - The preset parity tests now go through the converted presets.
    - `duplicateBlock` test updated.
    - Full suite plus `npm run build`.
    - Dev server with existing local data (Phase 1 in localStorage): the schedule shows as a
      14-day cycle, and Today and History are unchanged.
  - Files: `src/data/store.ts`, `src/data/store.test.ts`, `src/data/presets.ts`,
    `src/data/phase1.ts`, `src/engine/schedule.ts`, `docs/SPEC.md`, `docs/SPEC-cycles.md`

## Checkpoint 3 (complete)
- [ ] Every Success Criterion in `docs/SPEC-cycles.md` is checked
- [ ] Commit: "Edit plans as repeating cycles of days"
- [ ] Prune `tasks/` before merging; review with the user
