# Statline

Workout tracker PWA with game-style ranks: daily workout windows, Strength and Stamina ranks
(1/4 → 4/4 per plan), and XP from progressive overload. Single user per account, iPhone-first
(installed to the Home Screen).

- Design and scoring rules: [docs/SPEC.md](docs/SPEC.md) — read the relevant section before
  changing behavior. §5 is the scoring contract; §10 is the stored data shape.
- Firebase setup and deploy: [docs/DEPLOY.md](docs/DEPLOY.md)

## Stack

React 19, TypeScript 7 (strict, `noUncheckedIndexedAccess`), Vite 8, vite-plugin-pwa, Vitest 5,
Firebase 13 (Auth with Google, Firestore with offline cache, Hosting). Plain CSS in
`src/styles.css`. Biome for lint + format, Lefthook for the pre-commit hook. No router, no state
library, no CSS framework.

## Commands

- Dev server: `npm run dev` (http://localhost:5173; `.claude/launch.json` has it as `dev`)
- Tests: `npm test`
- Typecheck: `npm run typecheck`
- Lint + format check: `npm run lint`; `npm run format` applies formatting, import sorting and
  safe lint fixes
- Build: `npm run build` (typecheck + production build to `dist/`)
- Deploy: pushing to `main` deploys automatically once CI passes (Hosting + Firestore rules).
  `npm run deploy` deploys the same targets from a local machine; only run it when the user asks.
- Functions (push reminders, `functions/`, own `package.json`): `npm --prefix functions run build`
  typechecks and bundles; `npm run deploy:functions` deploys. CI doesn't deploy functions; only run
  it when the user asks.

Before calling a change done: `npm run typecheck`, `npm run lint` and `npm test` all pass. CI
(`.github/workflows/ci.yml`) runs `npm ci`, `npm run lint`, `npm test` and `npm run build` on
pushes to `main` and on pull requests, then deploys from `main`. So a push to `main` is a
production release.

## Layout

- `src/engine/` — pure, deterministic scoring: schedule, double progression, tiers, misses,
  XP, ranks, streak. No React, no I/O, no `Date.now()`: the caller passes `today`/clock.
  `computeBlockState` (block.ts) is the entry point; constants live in `constants.ts`.
- `src/data/store.ts` — the only place app state changes. `store.*` methods build a new
  `AppData` immutably and `commit()` it; the active `Backend` persists it.
- `src/data/cloud.ts` — Firestore backend: listens to the user's data and writes changes in
  batches. What to write comes from `syncDiff.ts` (pure): it compares prev/next by reference,
  so it depends on the store keeping untouched parts as the same objects.
- `src/data/phase1.ts`, `presets.ts` — seed library and sample plans.
- `src/screens/` — one file per screen; `screens/plan/` is the plan editor.
- `src/ui/components.tsx` — shared `Icon`, `Ring`, `Toast`, etc.
- `functions/src/index.ts` — scheduled Cloud Function that sends push reminders, bundling the
  engine (`engine/reminders.ts`) and `data/migrate.ts`; it can't import React or the Firebase client
  SDK. `data/push.ts` and `screens/RemindersSettings.tsx` are the app side
  ([docs/SPEC-reminders.md](docs/SPEC-reminders.md)).

## Conventions

- Formatting is Biome's (`biome.jsonc`: 2 spaces, single quotes, 120 columns); don't hand-format.
  Silence a lint rule at one site with `// biome-ignore lint/<group>/<rule>: <reason>`.
- Named exports for everything except `App`. Function components with hooks.
- Read state with `useAppData()`; change it only through `store.*`. Never mutate `AppData`.
- Keep derived values derived: XP, misses, ranks, streaks and prescriptions are recomputed
  from plans + sessions on every render. Don't store them.
- Logic that can be pure goes in `src/engine/` with a test in `engine.test.ts`.
- Tests sit next to the code as `*.test.ts` (Vitest, Node environment, no DOM).
  `engine.test.ts` covers scoring; `data/store.test.ts` covers every `store.*` operation and
  `migrate()`; `data/syncDiff.test.ts` checks what each store change writes to Firestore.
  A new `store.*` method gets a test there. Screens have no tests yet.
- Dates are local ISO strings (`'YYYY-MM-DD'`); use helpers in `engine/dates.ts`.
- Comments explain *why* and are short; JSDoc on exported functions and non-obvious fields.
- Commit messages: short imperative subject, no prefix (e.g. "Allow deleting any plan except
  the active one"). One logical change per commit.
- Working files under `tasks/` (`plan.md`, `todo.md`) never reach `main`. They may be committed
  on a WIP feature branch, but prune them before merging. Delta specs (`docs/SPEC-*.md`) are
  kept and do get committed.

## Naming: plan vs block

The UI and docs say **plan**; code and stored data say **block** (`Block`, `blockId`,
`activeBlockId`). Keep code names as they are (renaming breaks stored data); use "plan" in any
user-facing text.

## Gotchas

- **The dev server runs in local mode** (localStorage, no sign-in) even though
  `src/firebaseConfig.ts` has a real `apiKey`; `isCloudEnabled` in `flags.ts` decides. Production
  builds — including `npm run preview` — use the production Firebase project.
  `VITE_USE_CLOUD=true` in `.env.development.local` makes the dev server sign in to production
  too, reading and writing real user data: don't set it unless the work is sign-in or sync, and
  never sign in to production while verifying other changes.
- **Stored data has no schema migration beyond `migrate()` in store.ts.** Any change to
  `AppData`, `Block`, `Session` or their nested types must stay readable from existing
  documents (add optional fields; don't rename or remove). Run it past the user first.
- **History must not be rewritten** (SPEC §1 principle 6): sessions carry `planned` /
  `staminaPlan` snapshots, schedule edits on a running plan apply from tomorrow via
  `scheduleChanges`, XP budgets are per week. Tests in "plan edits do not rewrite history"
  guard this.
- **Pre-commit hook**: `npm install` installs it (the `prepare` script runs `lefthook install`). It
  runs `biome check --write` on staged files and re-stages them; an unfixable lint error blocks the
  commit. Biome's *unsafe* fixes (`--unsafe`) aren't type-aware: `useMathMinMax` once turned an ISO
  date comparison into `Math.max`. Review them; the hook never applies them.
- localStorage keys still use the old name (`fitness-rank:v1`, `fitness-rank:draft`). Keep them.
- Firestore is initialized with `ignoreUndefinedProperties`, so `undefined` fields are dropped.
- Testing tools (Settings → Testing, pretend date/time) appear only with
  `VITE_TESTING_TOOLS=true` (see `.env.example`).
- `store.ts` loads localStorage at import time; under Vitest (Node, no localStorage) it falls back
  to seed data, and tests install their own backend with `setData`.
- iOS Home Screen mode uses redirect sign-in, not popups; the service worker must not handle
  `/__/` paths (vite.config.ts).

## Boundaries

- Ask before: pushing to `main` (it deploys), changing the stored data shape, `firestore.rules`, `firebase.json`, `.github/workflows/`, scoring
  constants or scoring rules, adding a dependency, or deploying.
- When scoring behavior changes, update SPEC.md §5 in the same commit.
- Never commit `.env*.local` files.
