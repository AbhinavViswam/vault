# Vault — offline money planner for Android

Private, free, offline-first money planner built around one habit: **split your salary on payday
(Needs / Wants / Savings), move savings aside first, then live on a daily budget.**

- Today screen with daily budget, quick logging (`tea 30`), streaks and nightly check-in
- Payday plan, budget cycles from payday to payday, bills, goals, weekly review
- **Total money**: what's in hand + savings pots (with interest) + investments (FD/RD/PPF/MF/gold…)
- Offline Coach, smart notifications (max 3/day), celebrations
- App lock (PIN + fingerprint), Google Drive backup/sync, JSON export
- Light & dark mode

Stack: Expo SDK 58 · Expo Router · React Native · TypeScript · SQLite · NativeWind.

## For developers / AI assistants

Start with **[docs/HANDOFF.md](docs/HANDOFF.md)** — it explains everything that's built, the
money-calculation rules, the data model, and how to build and release. Project rules: [AGENTS.md](AGENTS.md).

```bash
npm install
npm test                 # unit tests (money logic)
npx tsc --noEmit         # typecheck
npx expo lint            # lint
npm start                # dev server (needs the dev build installed on the phone)
```

Google Drive setup: [docs/google-drive-setup.md](docs/google-drive-setup.md).
