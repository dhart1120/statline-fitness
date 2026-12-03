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

## Layout

- `src/engine/` — pure scoring logic (schedule, double progression, tiers, XP ledger, ranks). No React.
- `src/data/` — local persistence (localStorage for now), Phase 1 seed plan, clock/window helpers.
- `src/screens/` — Today, workout loggers, History calendar, Plan editor, Settings.

## Deploy (Firebase Hosting)

```powershell
npm install -g firebase-tools
firebase login
firebase use --add   # pick or create your project
npm run build
firebase deploy --only hosting
```

On iPhone: open the site in Safari → Share → Add to Home Screen.
