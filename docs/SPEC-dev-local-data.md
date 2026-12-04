# Spec Delta: Dev server uses local data

Status: implemented

## Objective

The real Google account holds real training records. Running `npm run dev` today signs in to the
production Firebase project (`statline-fitness`) and reads and writes that data, so any bug or
test click during development can damage real history. After this change the dev server never
touches account data unless the developer explicitly opts in.

User: the developer (also the app's only real user), working on localhost.

## Current Behavior

- `src/data/firebase.ts`: `cloudEnabled = firebaseConfig.apiKey !== ''`. The key is committed, so
  every build — dev server included — runs in cloud mode: `AuthGate` asks for Google sign-in and
  `cloud.ts` syncs with Firestore.
- Local mode already exists and works (store.ts `localBackend`, key `fitness-rank:v1`), but only
  when `apiKey` is blank. CLAUDE.md lists this under Gotchas.
- SPEC.md §12 (tech stack) and docs/DEPLOY.md describe local mode only as "no apiKey yet".

## New Behavior

1. **Dev server defaults to local mode.** When Vite runs in dev mode (`import.meta.env.DEV`), the
   app behaves as if `apiKey` were blank: no `AuthGate`, no Firebase initialization, no Firestore
   reads or writes. Data lives in localStorage under the existing key for the `localhost:5173`
   origin, which is separate from the production site's storage.
2. **Explicit opt-in for cloud on dev.** Setting `VITE_USE_CLOUD=true` (in
   `.env.development.local`) restores today's behavior on the dev server, for working on sign-in
   or sync. `.env.example` documents it with a warning that it uses the production project.
3. **Production builds unchanged.** `npm run build` / Hosting deploys stay in cloud mode whenever
   `apiKey` is set; the flag is ignored there (`import.meta.env.PROD` always means cloud).
4. **It's obvious which mode you're in.** On the dev server in local mode, Settings → Data reads
   "Local dev data — stored in this browser only. Your account isn't touched." (instead of the
   plain "local mode" text).
5. **Dev data starts from the sample plan.** (Originally this said to export JSON in production
   and import it on the dev server, but the app has Export and no Import. See Deferred.)

The decision lives in one small pure function, e.g.

```ts
/** Cloud sync runs in production builds with a key; the dev server only when opted in. */
export function isCloudEnabled(o: { apiKey: string; prod: boolean; useCloudFlag: boolean }): boolean {
  return o.apiKey !== '' && (o.prod || o.useCloudFlag);
}
```

placed where it can be tested in Node without loading the Firebase SDK (e.g. `src/flags.ts`),
with `firebase.ts` exporting `cloudEnabled` from it so call sites (`main.tsx`, `store.ts`,
`Settings.tsx`) stay as they are.

## Success Criteria

- `npm run dev` with no `.env*.local` file: app opens straight to Today with no sign-in screen;
  the Network tab shows no requests to `firestore.googleapis.com` or
  `identitytoolkit.googleapis.com`; logging a set persists across reload via localStorage.
- `npm run dev` with `VITE_USE_CLOUD=true`: sign-in screen appears, as today.
- `npm run build` output still requires sign-in and syncs (cloud mode); `VITE_USE_CLOUD` has no
  effect on it.
- A unit test covers `isCloudEnabled` for: blank key (always false), prod + key (true), dev + key
  without flag (false), dev + key + flag (true).
- Settings shows the dev-local wording only on the dev server in local mode.
- `npm run typecheck` and `npm test` pass.
- **Must not change:** the stored data shape, localStorage key names, `firestore.rules`,
  `firebase.json`, CI, scoring, or anything in production behavior.

## Boundaries (deltas only)

- Always: keep the production-build path identical; update CLAUDE.md's Gotcha ("The dev server
  talks to the production Firebase project"), docs/DEPLOY.md and `.env.example` in the same
  commit.
- Ask first: anything that touches Firebase project config, adds a dependency (e.g. emulator
  tooling), or changes `firebase.json`.
- Never: commit `.env*.local`; sign in to the production project from the dev server while
  verifying this change.

## Out of Scope (Deferred)

- **Firebase Emulator Suite** (Auth + Firestore emulators on localhost) for testing sign-in and
  sync without production — the right long-term fix for the opt-in case, but needs a Java runtime,
  `firebase.json` emulator config, and seed data.
- **Separate dev Firebase project** (`statline-fitness-dev`) — cleaner isolation for the opt-in
  case; needs console setup and a second config.
- **Import JSON** in Settings → Data, to load an export of real history into the dev server.
  The app has no import yet. (A "Reset all data" button already exists.)
- **`vite preview`** serves a production build on localhost and so stays in cloud mode; not
  changed here.

## Decisions

1. Keep the `VITE_USE_CLOUD` opt-in flag for working on sign-in and sync from the dev server.
2. The Settings → Data wording is the only mode indicator; no header badge.
