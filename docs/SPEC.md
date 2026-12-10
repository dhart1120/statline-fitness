# Statline — Design Spec (v0.1)

> Working title. A real-life workout tracker with game-style ranks, inspired by the
> "workout window + ranked stats + XP ring" loop from open-world game fitness apps.

Status: **draft for review** · Last updated: 2026-12-02

---

## 1. Concept

You follow a **plan** with a fixed length (e.g. 6 weeks). Every scheduled day has a
**workout window**. Training inside the window earns XP for one of two stats:

- **Strength** ← lifting sessions
- **Stamina** ← cardio sessions (scored on time)

Each stat has a **rank from 1/4 to 4/4** shown as a ring. Every plan starts at 1/4.
Reaching **4/4 means you executed the plan well** (≥ 90% of the plan's expected XP).
Missing a window costs XP and can drop a rank. Beating your previous numbers
(progressive overload) earns bonus XP, which is also how you recover from a miss.

Long-term progress lives in **plan history** (final ranks per plan), **real lift
progress** (e.g. DB bench 35 → 55 lb), and **unlocks/achievements**.

### Design principles
1. **Compete with last week's you.** Targets come from your own previous performance.
2. **Slack, not loopholes.** ~90% of target = full credit; half a workout = nothing.
3. **Reward progression, not junk volume.** Bonuses come from the plan's progression
   rule (more reps in range, earned weight jumps), not raw extra sets.
4. **Plans are firm, life is not.** Swaps are allowed and isolated to the exercise
   they touch.
5. **Pacing is plan-independent.** Rank thresholds are a % of each plan's expected
   XP, so a 3-day and a 6-day plan rank at the same pace.
6. **Edits never rewrite history.** Logged sessions keep a snapshot of the plan they were
   done against; schedule changes apply from tomorrow; XP budgets are per week.

---

## 2. Glossary

| Term | Meaning |
|---|---|
| **Plan** | A fixed length (weeks), a repeating cycle of days, workouts (templates), and progression rules. Ranks reset per plan. Called a "block" in code. |
| **Template** | A named workout (Day A, Day B) — an ordered list of planned exercises. |
| **Cycle** | The plan's schedule: a list of days (1 week, 2 weeks, or 2–28 days) that repeats for the plan's length. |
| **Cycle day** | One day of the cycle: a workout per stat (e.g. Day A + Cardio 20 min), or nothing (rest). |
| **Cardio workout** | Named cardio targets (minutes, cap, activities, checklist) that cycle days refer to. |
| **Window** | The time range on a scheduled day in which a session must be logged. |
| **Session** | One logged workout inside a window. |
| **Entry** | One exercise within a session (with its sets). |
| **Expected XP** | XP for full credit on every scheduled session of a stat, excluding bonuses. Fixed at **1000 per stat per plan**. |
| **Base XP** | That week's share of expected XP (1000 ÷ weeks) ÷ that week's scheduled sessions for the stat (§5.9). |

---

## 3. Plans & schedule

A plan defines:

- `name`, `startDate`, `weeks`
- `cycle`: the repeating list of days, each mapping a stat to a workout id (`{ strength: 'A', stamina:
  'cardio-tue' }`); an empty day is a rest day
- `templates`: strength workouts — exercises with sets, rep range (or time range), progression rule
- `cardioWorkouts`: named cardio targets — minutes, optional max minutes, activities, checklist
- `weeklyEffort`: target reps-in-reserve (RIR) by week (informational in v1)
- `unlocks`: milestone rules (see §9)

**Cycle days.** A date's cycle day is `daysBetween(anchor, date) mod cycleLength`. Whole-week cycles
(7, 14, …) anchor to the Monday on or before the start date, so their days mean weekdays whichever
day the plan starts; other lengths anchor to the start date. The cycle is fixed to the calendar: a
missed day doesn't shift it, and a mid-plan edit keeps the same anchor instead of restarting.
Alternating A/B on Mon/Wed/Fri is a 14-day cycle (A/B/A, then B/A/B). At most one workout per stat
per day.

**Older plans** were stored as weekday `slots` (`strength` | `stamina` | `rest`), a lift
`rotation` (the *k*-th lift day used `rotation[k % rotation.length]`, counting across schedule
changes) and `staminaDays` per weekday. `migrate()` converts them to cycles that schedule exactly
the same days (`engine/legacy.ts`).

**Windows.** Each day with a workout has a window, default **04:00–23:59 local time**,
configurable per user (and optionally per weekday). Rest days have no window and
no penalty.

**Plan lifecycle.** `planned` → `active` → `completed` | `ended_early`.
Only one active plan at a time. The next plan can be queued (e.g. Phase 2).

---

## 4. Exercise model

Exercises live in a user library and are referenced by templates.

| Field | Notes |
|---|---|
| `name` | "DB bench press" |
| `type` | `weighted_reps` · `bodyweight_reps` · `timed_hold` · `cardio_time` |
| `equipment` | `dumbbell` · `barbell` · `machine` · `cable` · `kettlebell` · `bodyweight` · `cardio_machine` |
| `movementPattern` | `squat` · `hinge` · `lunge` · `h_push` · `h_pull` · `v_push` · `v_pull` · `core` · `arms` · `carry` · `cardio` · `mobility` — used to suggest swaps |
| `perHand` | true for dumbbells: logged load is per hand |
| `increment` | progression unit for holds (seconds, default 5 s) and bodyweight moves (reps). Not used to pick weights: on a weight-up day the user chooses the new load. |
| `maxLoad` | optional equipment cap (e.g. DBs 75 lb, fixed barbells 110 lb) |

**Planned exercise** (inside a template): `exerciseId`, `sets`, `repMin`, `repMax`
(or `secMin`/`secMax`), `alternatives` (e.g. "Dead bug **or** cable crunch"),
`supersetGroup` (entries sharing a group are logged together), `rampUpSets`
(prompt for warm-ups on the first lift).

**Set** (logged): `reps` | `seconds`, `load` (lb), `rir` (optional), `warmup` (bool).
Warm-up sets never count toward scoring.

---

## 5. Scoring

All scoring is a **pure, deterministic function** of the plan definition and the
logged sessions, so it can be unit-tested and recomputed at any time.

### 5.1 Strength — per exercise

Uses **double progression**. For a planned exercise with `sets = n`,
range `[repMin, repMax]`, and the **last non-swap performance of that exercise in this
plan**:

**Prescription (today's target)**
- **No history** (calibration): target = `n × repMin` reps at the weight you choose. The logger's
  rep boxes start empty.
- **Last time every working set hit `repMax`** → *weight jump earned* ("▲ weight up"):
  the app suggests **last time's load for each set** — the user decides how much to add (the
  app can't know the gym's plate/dumbbell options). Full credit needs `repMin` per set.
- **Otherwise**: same load per set. Full credit needs `repMin` on every set; the reps to beat for
  bonus are your **best at this weight**: the most reps (in total) of any performance since the
  load last changed, last time included.

The logger's grey numbers are always last time's weights and reps **as logged**, so you adjust from
what you really did; sets you didn't do last time are empty. The hint names the bonus mark as a
total ("beat 30 reps total"), since the bonus compares totals, not set by set.

Loads are **per set**: set *i*'s target load is set *i*'s load last time (working sets in order),
so pyramids and drop sets compare like with like. Sets beyond last time's count use the first
set's load.

**Exercise score** `e = actualWork / targetWork`, capped at 1.0, where
`actualWork = Σ (min(reps, repMin) × load)` over working sets and
`targetWork = Σ (repMin × target load)`: the bottom of the range on every set at the same set's
load last time (load = 1 for bodyweight; seconds instead of reps for holds). Hitting `repMin` at
last time's weight is always full credit, whatever reps you did last time. Reps past `repMin` only
feed the bonus, so going lighter costs credit in proportion and extra reps can't make it up
(25 lb × 12 after 30 lb scores 0.83). On a weight-up day the target load is still last time's, so
a heavier attempt that misses a few reps can still score 1.0; next time the new weight is the
target.

**Exercise bonus** `b ∈ [0, 1]` (only when not calibrating and not a swap):
- Weight-up day: every set ≥ `repMin`, none lighter than the same set last time → **b = share of sets that went heavier than the same set last time** (all heavier = 1.0, by any amount)
- Otherwise, extra reps vs your best at this weight with no set lighter than last time →
  **b = 0.25 per extra rep**, max 1.0. Measuring against the best, not just last time, means
  holding back one session and recovering the next earns nothing: only new reps or more weight do.
- Reps above `repMax` don't count toward the bonus, except at `maxLoad` (progression by reps), for
  bodyweight and for holds

**Skipped exercise** → `e = 0`, `b = 0`.

### 5.2 Strength — per session

- **Session score** `s = mean(e)` over the template's planned exercises (equal weight).
- **Session bonus** `B = mean(b)`.

### 5.3 Stamina — per session

- `s = minutes / targetMin` (capped at 1.0)
- If the day has a `maxMin`: `B = clamp((minutes − targetMin) / (maxMin − targetMin), 0, 1)`.
  Otherwise `B = 0` (easy days are not meant to be pushed).
- **Checklist** items (mobility, easy circuit) are required for full credit: if any are
  unchecked, the tier is capped at **Partial**. They earn no XP themselves.

### 5.4 Tiers

| Session score `s` | Tier | XP |
|---|---|---|
| < 0.70 | **No credit** — treated as a missed window | miss penalty (§5.5) |
| 0.70 – 0.899 | **Partial** — window saved | `0.25 × base` |
| ≥ 0.90 | **Full** | `base + base × BONUS_RATE × B` |

Bonus only applies at the Full tier. With `BONUS_RATE = 0.5`, a session is worth at most
`1.5 × base` — this is the per-window XP cap.

### 5.5 Misses

A scheduled window that ends with no credited session (none logged, or No credit):
**`−0.5 × base` XP** to that day's stat. Combined with the forfeited session, a miss is
effectively a swing of 1.5 sessions: a done day plus a missed day nets half a session, not zero.
XP floors at 0.

Missed windows are evaluated **lazily on app open**: every scheduled day between the
last evaluation and yesterday (window closed) with no credited session gets a miss
entry. No server needed.

### 5.6 XP → rank

Per stat, per plan, XP is the sum of session XP and miss penalties.

| Rank | XP threshold | % of expected |
|---|---|---|
| 1/4 | 0 | — |
| 2/4 | 300 | 30% |
| 3/4 | 600 | 60% |
| 4/4 | 900 | 90% |

Rank is derived from current XP, so it can go **down** after misses. The ring shows
progress toward the next threshold; at 4/4 it shows XP above 900 as "overflow". While today's
window for a stat is open, a muted, slowly pulsing arc shows where the ring would be after a
full-credit session (today's base XP), stopping at a full ring.

### 5.7 Pacing check — Phase 1 (6 weeks)

- 18 strength sessions → base ≈ **55.6 XP**; 18 stamina sessions → base ≈ **55.6 XP**
- Perfect attendance, no bonuses → 1000 XP → 4/4 (with 100 XP of slack)
- One missed lift → −83 → 917 → still 4/4, with little slack left
- Two misses → 833 → under 4/4; needs 67 XP of bonus. A session's bonus is worth at most
  `0.5 × base` ≈ 28 XP, so that's ~2–3 sessions of full bonus, or steady small gains
- Three misses → 750 → needs 150 XP of bonus (~5–6 sessions of full bonus): strong, consistent
  progression

### 5.8 Tunable constants

| Constant | Default |
|---|---|
| `EXPECTED_XP` | 1000 |
| `RANK_THRESHOLDS` | 0 / 300 / 600 / 900 |
| `TIER_NO_CREDIT_BELOW` | 0.70 |
| `TIER_FULL_AT` | 0.90 |
| `PARTIAL_XP_FRACTION` | 0.25 |
| `BONUS_RATE` | 0.5 |
| `BONUS_PER_EXTRA_REP` | 0.25 |
| `MISS_PENALTY_FRACTION` | 0.5 (× base) |
| `DEFAULT_WINDOW` | 04:00–23:59 local |

### 5.9 Days, sessions and weekly budgets

- **A day can schedule one session per stat** (e.g. a lift and a cardio session). Each is scored on
  its own, exactly as above: its own window credit, tier, bonus and miss.
- **Base XP counts sessions.** Each week gets `EXPECTED_XP / weeks` per stat, split across that
  week's scheduled sessions of the stat. Session values can differ between weeks (e.g. a week with
  5 lifts vs one with 6); perfect attendance still totals 1000.
- **Why weekly, not one budget for the whole plan:** with `1000 / total sessions`, a schedule edit
  to a future week would change what already-logged sessions earned, so past XP and ranks would
  move. A weekly budget confines an edit's effect to the week it lands in (principle 6).
- **Day status** is `rest` when nothing is scheduled, otherwise the worst of the day's sessions:
  missed → open/upcoming → partial → full.
- **Streak** counts planned days on which every session got credit (Full or Partial). A day with any
  miss breaks it; today, while its window is open, neither counts nor breaks it; rest days are
  skipped.

---

## 6. Changes & swaps

| Situation | Behavior |
|---|---|
| **One-day swap** (machine broken, DB instead of barbell) | Pick a replacement — suggested from the same `movementPattern`. Scored as completion (`n × repMin` at chosen load), `b = 0`. The original exercise's history is untouched; the replacement builds its own history. |
| **Permanent swap** mid-plan | Replace the planned exercise for the rest of the plan. The new exercise gets one calibration session. |
| **Alternatives** in template ("dead bug or cable crunch") | Either counts as on-plan; each keeps separate history. |
| **Skip an exercise** | Scores 0 in the session average. |
| **Off-plan workout** in a scheduled window | Counts as the session: Full tier with base XP only (`B = 0`) if completed, so the window is saved but staying on plan pays more. |
| **Workout on a rest day** | Logged for history, 0 XP, no penalty. |
| **Multiple sessions of one stat in one window** | Only the best-scoring one counts. |
| **End plan early** | Ranks are recorded as-is in history; next plan starts at 1/4. |
| **Edit a past session** | Allowed; XP/ranks are recomputed from the ledger. |

---

## 7. Effort (RIR)

The plan sets a target RIR per week (Phase 1: 3 for weeks 1–3, 2 for weeks 4–6).
Each set can optionally log RIR. In v1 this is **display only** (show target, show
logged). Later: a weight jump only counts toward bonus if logged at ≥ target RIR −1,
to discourage grinding to failure.

---

## 8. Equipment limits

When a weight jump is earned but the last load is already `maxLoad`, the app shows **"Max load reached"**
and switches that exercise to rep progression (reps above `repMax` count as extra reps).
Later: suggest a harder variation (e.g. goblet squat → Smith squat).

---

## 9. Unlocks & achievements

Rules attached to exercises, evaluated after each session, persisting across plans.

- **Exercise unlock** — e.g. *Lat pulldown: 12 clean reps at ≥ bodyweight* →
  unlock **Negative pull-ups** (requires `bodyweightLb` in profile).
- **Plan achievements** — "Perfect attendance", "4/4 Strength", "First weight jump".
- **Lifetime** — "10 plans completed", "Bench +20 lb".

Unlocked exercises become available in the plan editor; the app can suggest adding
them to the current or next plan.

---

## 10. Data model (Firestore)

All data lives under the signed-in user, with Firestore's offline cache enabled. Stored field
names still say "block" (`blockId`, `activeBlockId`, `Block` in code); they mean a plan.

```
users/{uid}
  profile: { name, windowStart ('04:00'), windowEnd ('23:59'), clockOverride?,
             reminders?: { timeZone, morning?, afternoon?, lastCall? } },   // SPEC-reminders.md
  exercises: [Exercise],             // name, type, equipment, pattern, perHand?, increment, maxLoad?
  blocks: [Plan],                    // every plan, past and future
  activeBlockId

Plan
  id, name, status ('planned'|'active'|'completed'|'ended_early'), startDate, weeks, endedOn?,
  cycle: [{ strength: 'A' }, { stamina: 'cardio-tue' }, ..., {}],   // repeating days
  templates: { A: { name, exercises: [PlannedExercise] }, B: {...} },
  cardioWorkouts: { 'cardio-tue': { id, name, targetMin, maxMin?, activities[], note?, checklist[] } },
  weeklyEffort: [3,3,3,2,2,2],
  notes?, scheduleChanges?          // [{ from, cycle }]: schedule edits that apply from a date on
  slots?, rotation?, staminaDays?   // legacy weekday schedule; kept on old documents, read by migrate()

users/{uid}/pushSubscriptions/{sha256(endpoint)}   // one per device; see SPEC-reminders.md
  endpoint, keys: { p256dh, auth }, createdAt, testRequested?, sent?: { morning?, afternoon?, lastCall? }

users/{uid}/sessions/{sessionId}
  blockId, windowDate ('2026-12-07'), loggedAt, stat ('strength'|'stamina'),
  templateId?, offPlan?, outsideWindow?,
  planned / staminaPlan             // snapshot of what was prescribed that day
  entries: [{ plannedExerciseId, exerciseId, skipped, note?,
              sets: [{ reps?, seconds?, load?, warmup?, failed? }] }],
  cardio?: { minutes, activity, note? }, checklist?: { [item]: bool }
```

Nothing derived is stored. XP, misses, ranks, streaks and prescriptions are recomputed from the
plans and sessions on every render (`computeBlockState`), so editing a past session or adding a
forgotten one reflows everything after it.

---

## 10a. Plan editing

The **Plan** tab edits the active plan:

- **Schedule** — "Repeats every" 1 week, 2 weeks, or Custom (2–28 days), then one row per cycle day
  with a Lift and a Cardio picker (both None = rest). Whole-week cycles label rows by weekday (and
  week), others "Day n"; today's row is marked. Lengthening adds rest days; shortening asks first
  when it drops days with workouts. 2-week cycles offer "Copy week 1 → week 2". Before the plan
  starts an edit replaces the base cycle; once running it is stored as a `ScheduleChange` effective
  **tomorrow**, so today and past days keep their meaning.
- **Workouts (templates)** — rename; add, remove, reorder exercises; sets, rep/seconds range,
  ramp-up prompt, superset-with-next, and alternatives (same movement pattern).
- **Cardio workouts** — named; target minutes, optional bonus cap, note, activities, required
  checklist.
- Workouts and cardio workouts used anywhere in the schedule (including past schedule changes)
  can't be deleted.
- **Length & effort** — length in weeks and target reps in reserve per week.
- **Exercise library** — add/edit exercises (logging type, equipment, movement pattern,
  per-hand, heaviest available, hold step). Exercises used in a workout or a logged session
  can't be deleted.

**History safety.** Each session stores `planned` (strength) or `staminaPlan` (cardio): the plan
as it was when logged. Scoring uses the snapshot, so editing a workout never changes past scores.
Sessions saved before snapshots existed are back-filled on load.

**Weekly XP budgets.** Base XP is `EXPECTED_XP / weeks / sessionsThatWeek`, so adding or
removing sessions in later weeks can't change what earlier sessions earned, and perfect
attendance still totals 1000. Known edge: a mid-week edit can shift base XP for earlier days in
that same plan week, and changing plan length rescales every week's budget.

## 10b. Plan management

- **One active plan, plus a list.** The Plan tab shows the current plan and every other plan: plans not yet started first, then past plans, newest first.
- **New plans** come from a preset (True Beginner, Starter Plan, Push/Pull/Legs, defined in `src/data/presets.ts` as cycles), a copy of the current plan, or a blank plan. A copy bakes in the cycle in effect at the original's end, so dated schedule changes don't carry across. Presets are whole-week cycles anchored to Monday, so a plan started mid-week begins with that weekday's workout (e.g. Push/Pull/Legs started on a Wednesday opens with Legs).
- **Lifecycle:** `planned` → (Start, user picks the first day, earliest today) → upcoming → running → completed. A plan never starts on its own. Starting a plan while another is running ends the running one early.
- **End early** sets `endedOn` to today if there's a session today, otherwise yesterday. Days after `endedOn` drop out, but weekly XP budgets still come from the full planned schedule, so ending early never inflates past XP. Ranks earned so far are kept.
- **Delete** is allowed only for plans that haven't started. A plan whose start date hasn't come yet and has no sessions can change its start date.
- **Carry-over:** prescriptions read the last performance across all plans. A new plan starts each known exercise from its last weight; only exercises never logged show "calibrate". XP for a plan comes only from that plan's own sessions.
- **History tab:** a picker switches between plans that have started. The Exercises view lists every logged exercise grouped by movement. Tapping one opens its full history across plans, newest first: date, plan, working sets, best set and load progress.

## 10c. Logging details & editing past days

- **Set options:** tap a set number to mark the set as a failure or remove it. Failure is recorded for the user and shown in history; it does not affect scoring.
- **Warm-ups** can be added to any exercise except timed holds. They never count toward scoring.
- **Exercise notes:** an optional note per exercise per day. The next time that exercise comes up, the logger shows the latest note read-only with its date.
- **Cardio notes:** an optional note per cardio session (`cardio.note`). The next time that activity comes up, the cardio logger shows its latest note read-only with its date; switching the activity switches the note shown. Notes never affect scoring.
- **Editing and back-filling:** a History day lists its sessions, each with Edit and Delete. A past workout day with no session has "Log workout". Nothing derived is stored: XP, misses, ranks and targets are all recomputed from the session list. Each session keeps only its own plan snapshot (`planned` / `staminaPlan`), so editing or adding a past session reflows everything after it. A back-filled session counts as on time (`outsideWindow: false`); an edited session keeps its original window flag.

## 11. Screens (v1)

1. **Today** — both rings (rank + progress + expected arc), today's window status and
   countdown, today's plan as sets × rep range with a tag per exercise ("Leg press ▲ weight up
   3 × 10–12"; no weights), Start button.
2. **Log session** — exercise-by-exercise set entry. Under each name: "Target 3 × 10–12" and
   guidance (on weight-up days, "You topped the range…" on its own line). Each set's weight and
   reps start empty, with last time's weight for that set and the target reps as grey
   placeholders; a set logged with an empty weight takes its placeholder weight (sets loaded from
   a saved workout have none). Swap / skip per exercise; superset grouping; warm-up toggle;
   finish → score + XP summary.
3. **History** — calendar of all plans: each day credited / partial / missed / upcoming, today
   outlined in white (not in the legend); XP curve vs. the 90% target line. Sets read
   "12 @ 190 lb".
4. **Plan** — schedule, rotation, workouts, cardio days, plan length/effort, exercise library (§10a).
5. **Progress** — per-exercise load/rep history, plan history with final ranks,
   achievements.
6. **Settings** — profile, window times, sign-out.

---

## 12. Tech stack

- **React + TypeScript + Vite**
- **vite-plugin-pwa** — installable, offline app shell
- **Firebase**: Hosting, Auth (Google sign-in), Firestore (offline persistence). The dev
  server runs in local mode (localStorage, no sign-in) unless `VITE_USE_CLOUD=true`, so
  development never touches real account data
- **Scoring engine**: framework-free TS module (`src/engine/`), unit tested with Vitest
- **Push reminders**: a scheduled Cloud Function (Blaze plan) sends Web Push to the installed app
  (iOS 16.4+) every half hour when a reminder is due; see [SPEC-reminders.md](SPEC-reminders.md)

---

## 13. Scope

### v1 (MVP)
- Google sign-in, Firestore sync, installable PWA, offline logging
- Plan + workout editor; Phase 1 seeded as a sample
- Strength logging with double-progression prescriptions
- Stamina logging (minutes + checklist)
- Scoring, tiers, misses (lazy evaluation), XP ledger, rings and ranks
- One-day swaps, skips, off-plan sessions
- Plan history

### Later
- Unlocks & achievements
- RIR-gated bonuses
- Equipment-max variation suggestions
- Starter plan library
- Health data import (heart rate zones for stamina)
- Rest timer between sets

---

## 14. Sample plan — Phase 1

```yaml
name: Phase 1
weeks: 6
slots: { mon: strength, tue: stamina, wed: strength, thu: stamina,
         fri: strength, sat: stamina, sun: rest }
rotation: [A, B]            # Mon/Wed/Fri → A/B/A, then B/A/B
weeklyEffort: [3, 3, 3, 2, 2, 2]   # target reps in reserve
restBetweenSetsSec: [90, 180]

templates:
  A:
    name: Day A
    exercises:
      - { exercise: Leg press,          sets: 3, reps: [10, 12], rampUpSets: [1, 2] }
      - { exercise: DB bench press,     sets: 3, reps: [8, 12] }
      - { exercise: Seated cable row,   sets: 3, reps: [10, 12] }
      - { exercise: DB Romanian deadlift, sets: 3, reps: [10, 12] }
      - { exercise: Cable face pull,    sets: 2, reps: [12, 15] }
      - { exercise: Plank,              sets: 2, seconds: [30, 45] }
  B:
    name: Day B
    exercises:
      - { exercise: Goblet squat,       sets: 3, reps: [8, 12], rampUpSets: [1, 2] }
      - { exercise: Multipress shoulder press, sets: 3, reps: [8, 12] }
      - { exercise: Lat pulldown,       sets: 3, reps: [10, 12] }
      - { exercise: Seated leg curl,    sets: 3, reps: [10, 12] }
      - { exercise: DB curl,            sets: 2, reps: [12, 12], supersetGroup: 1 }
      - { exercise: Cable triceps pushdown, sets: 2, reps: [12, 12], supersetGroup: 1 }
      - { exercise: Dead bug, alternatives: [Cable crunch], sets: 2, reps: [10, 12] }

staminaDays:
  tue: { targetMin: 30, maxMin: 40, activities: [Bike, Incline treadmill],
         note: "Zone 2 — able to talk in full sentences",
         checklist: [10 min mobility] }
  thu: { targetMin: 20, activities: [Bike, Elliptical],
         checklist: [TRX rows 2 easy sets, Push-ups 2 easy sets, Planks 2 easy sets] }
  sat: { targetMin: 30, activities: [Rower, Walk],
         checklist: [Hip mobility, Shoulder mobility] }

exerciseLibrary:
  - { name: Leg press,        type: weighted_reps, equipment: machine,  pattern: squat,  increment: 10 }
  - { name: DB bench press,   type: weighted_reps, equipment: dumbbell, pattern: h_push, increment: 5, perHand: true, maxLoad: 75 }
  - { name: Seated cable row, type: weighted_reps, equipment: cable,    pattern: h_pull, increment: 5 }
  - { name: DB Romanian deadlift, type: weighted_reps, equipment: dumbbell, pattern: hinge, increment: 5, perHand: true, maxLoad: 75 }
  - { name: Cable face pull,  type: weighted_reps, equipment: cable,    pattern: h_pull, increment: 5 }
  - { name: Plank,            type: timed_hold,    equipment: bodyweight, pattern: core, increment: 5 }
  - { name: Goblet squat,     type: weighted_reps, equipment: dumbbell, pattern: squat,  increment: 5, maxLoad: 75 }
  - { name: Multipress shoulder press, type: weighted_reps, equipment: machine, pattern: v_push, increment: 5 }
  - { name: Lat pulldown,     type: weighted_reps, equipment: cable,    pattern: v_pull, increment: 5 }
  - { name: Seated leg curl,  type: weighted_reps, equipment: machine,  pattern: hinge,  increment: 5 }
  - { name: DB curl,          type: weighted_reps, equipment: dumbbell, pattern: arms,   increment: 5, perHand: true, maxLoad: 75 }
  - { name: Cable triceps pushdown, type: weighted_reps, equipment: cable, pattern: arms, increment: 5 }
  - { name: Dead bug,         type: bodyweight_reps, equipment: bodyweight, pattern: core }
  - { name: Cable crunch,     type: weighted_reps, equipment: cable,    pattern: core,   increment: 5 }

unlocks:
  - when: { exercise: Lat pulldown, reps: 12, loadAtLeast: bodyweight }
    unlock: Negative pull-ups
  - when: { plan: Phase 2, note: "if shoulders feel fine" }
    unlock: Dips            # manual unlock

notes:
  - "Fixed barbells top out at 110 lb; leg press, goblet squat, and DB RDL are the leg loaders. Smith squat later."
  - "Ignore tire flip, battle ropes, slam balls for now — occasional finishers later."

next: Phase 2 — Push/Pull/Legs ×2 (to be defined)
```

> Increments for machines and cables are guesses — confirm during the week-1
> calibration sessions and adjust in the exercise library.

---

## 15. Open questions

1. **Moving a day.** Allow swapping two days within the same week (e.g. lift Tuesday,
   cardio Monday) without a miss? Proposed: yes, up to 1–2 swaps per week.
2. **Session weighting.** Equal weight per exercise, or weight compounds (leg press,
   bench) higher than accessories (curls, face pulls)?
3. **Superset scoring.** Score superset members as separate exercises (current
   proposal) or as one combined entry?
4. **Partial tier on stamina.** 15 of 20 minutes = 75% → Partial. OK, or should easy
   days be all-or-nothing?
5. **Window defaults.** Whole day (04:00–23:59) or a tighter personal window
   (e.g. 05:00–09:00) for more game-like pressure?
6. ~~**App name.**~~ Resolved: Statline.
