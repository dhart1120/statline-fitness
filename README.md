# Statline

A workout tracker with game-style ranks: daily workout windows, separate Strength and Cardio
ranks (1/4 → 4/4 per plan), and XP rings that fill from progressive overload.

Design: [docs/SPEC.md](docs/SPEC.md)

## Develop

```powershell
npm install
npm run dev        # http://localhost:5173
npm test           # scoring engine unit tests
npm run build      # typecheck + production build to dist/
```

Settings → Testing → "Pretend date/time" lets you jump the clock to try misses and progression.
It only shows with `VITE_TESTING_TOOLS=true` (copy `.env.example` to `.env.development.local`).

## Layout

- `src/engine/` — pure scoring logic (schedule, double progression, tiers, XP ledger, ranks). No React.
- `src/data/` — the app store, Firestore sync (localStorage in local-only mode), seed plans, clock/window helpers.
- `src/screens/` — Today, workout loggers, History calendar, Plan editor, Settings.

## Deploy

Pushing to `main` deploys to Firebase once the checks pass. Setup and manual deploys: see
[docs/DEPLOY.md](docs/DEPLOY.md).

On iPhone: open the site in Safari → Share → Add to Home Screen.
