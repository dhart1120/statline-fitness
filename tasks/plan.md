# Implementation Plan: Cycle-based plan schedules

Source spec: [docs/SPEC-cycles.md](../docs/SPEC-cycles.md)

## Overview

Replace "weekday → strength | stamina | rest, plus a lift rotation" with a repeating cycle of days,
where each day maps stats to workout ids and cardio becomes named workouts. The scoring formulas
don't change. The work moves the engine from "a day has one kind" to "a day has sessions per
stat", adds the cycle model next to the legacy one, converts old plans losslessly, and replaces
the editor. It ships on one branch as three commits.

## Architecture Decisions

- **The day's shape (commit 1).**
  - `BlockDay` replaces `kind` with `stats: Stat[]` (empty = rest) and keeps `template?` /
    `stamina?`, filled when that stat is scheduled.
  - `DayResult` keeps a summary `status` and total `xp`, and adds
    `stats: Partial<Record<Stat, StatDayResult>>`, where
    `StatDayResult = { status, xp, base, best? }` holds what one-kind days hold today.
  - A temporary `kind` shim lets commit 1 land in two green steps; it's removed in Task 2.
- **The day summary decides streaks.** The summary is the worst of the day's sessions, in the
  order missed → open/upcoming → partial → full. With that, the existing `currentStreak` loop
  already implements "every session that day credited". Only its tests and the Today copy change.
- **The engine reads both models until the end.**
  - `blockDays` uses `cycle` when a block or schedule change has one, and the legacy rules
    otherwise.
  - The legacy path is removed only in the last task, once `migrate()` and the presets produce
    cycles.
  - This keeps every task shippable.
- **The converter is the frozen legacy algorithm.**
  - `engine/legacy.ts` holds the old weekday/rotation replay and `legacyToCycle()`.
  - The parity tests compare the cycle-based `blockDays` against that replay, so a new bug in
    the cycle path is caught by the old rules.
- **Anchor helper.** `cycleIndex(block, cycleLength, date)`:
  - When `N % 7 === 0`, it counts from the Monday on or before `startDate`.
  - Otherwise it counts from `startDate`.
  - Every schedule change uses the same anchor, so the phase continues across edits.
- **Change of delivery from the spec.** The spec put `migrate()` and the presets in commit 2.
  They move to commit 3: if old plans were converted while the old weekday editor still exists,
  its edits would be written to legacy fields the engine ignores. Commit 2 adds the model and
  the converter (tested, not wired up). Commit 3 wires them in with the new editor. The spec's
  Delivery section is updated to match.

## Dependency graph

```
T1 engine per-stat day results ──► T2 screens on per-stat results (commit 1)
        │
        ▼
T3 cycle types + blockDays reads cycle ──► T4 legacyToCycle + parity tests (commit 2)
        │                                        │
        ▼                                        ▼
T5 store schedule methods + schedule editor ──► T6 cardio workouts + delete guards
                                                 │
                                                 ▼
                         T7 migrate wiring + presets + drop legacy path (commit 3)
```

The tasks run in order. There's no useful parallelism: every task touches `schedule.ts` / `types.ts`
or depends on the one before it.

## Task List

Full tasks with acceptance criteria are in [todo.md](todo.md).

### Commit 1: Engine handles days with several sessions
- [x] Task 1: Per-stat day results in the engine
- [x] Task 2: Screens read per-stat results; remove `kind`; streak copy; SPEC §5

### Checkpoint 1
- [ ] Every pre-existing XP / tier / miss / rank assertion is unchanged; full check suite green
- [ ] Dev server (local mode): Today, logging, History look and behave as before
- [ ] Commit 1, then review with the user

### Commit 2: Cycle model and conversion
- [x] Task 3: Cycle types and `blockDays` reading the cycle
- [x] Task 4: `legacyToCycle` and parity tests; SPEC §3, §10

### Checkpoint 2
- [ ] Parity and XP-parity tests pass for Phase 1, every preset, and a running plan with changes
- [ ] App behavior unchanged (nothing produces cycles yet); full check suite green
- [ ] Commit 2, then review with the user

### Commit 3: Plan editor, migration, presets
- [ ] Task 5: Store schedule methods and the Schedule editor
- [ ] Task 6: Cardio workouts section and delete guards
- [ ] Task 7: Wire `migrate()`, convert presets, remove the legacy path; SPEC §10a/§10b

### Checkpoint 3 (complete)
- [ ] Every Success Criterion in SPEC-cycles.md is checked
- [ ] Dev server end-to-end: a 4-day A/B/C/rest plan and a 2-week mixed plan, edited, logged,
      shown in History
- [ ] `docs/SPEC-cycles.md` Status set to `implemented`; `tasks/` pruned before merging to `main`
- [ ] Commit 3, then review with the user

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| The rotation counter carries over across schedule changes, so the conversion gets the phase wrong | High (old plans change workouts) | Replay the legacy rules day by day in `legacyToCycle`; the parity test covers a change in mid-rotation |
| The per-stat refactor quietly changes XP | High | Task 1 may change only test *setup*, never expected numbers; an XP-parity test is added in Task 4 |
| `migrate()` returns new block objects on every load, so syncDiff writes blocks on every launch | Med | Conversion is idempotent and returns the same object once `cycle` exists; a test asserts reference equality |
| A stale cached PWA opens a plan saved with only `cycle` | Low (single user; the service worker updates on the next launch) | Accepted in the spec; old documents keep their legacy fields |
| A custom-length cycle shifts when a planned plan's start date is picked at Start | Low | Intended: custom cycles anchor at the start date; the weekly ones anchor to Monday |
| Merged cardio workouts mix up `staminaPlan` snapshots | Low | Sessions keep their own snapshots; the conversion never touches sessions |

## Open Questions

- Cycle anchor (spec Open Question 1): planned with the proposed answer, Monday on or before the
  start date for weekly multiples and the start date for custom lengths. Say so before Task 3 if
  it should change.
- Resolved: Today always lists strength, then cardio; sessions can be logged in any order.
