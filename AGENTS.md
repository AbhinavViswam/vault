# Vault — instructions for AI assistants

**Start by reading [`docs/HANDOFF.md`](docs/HANDOFF.md)** — what's built, the money-calculation
rules, data model, build/run/release steps, and what's next. Product intent: [`docs/PLAN.md`](docs/PLAN.md).

Project rules (in addition to the Expo rules below):
- Android-only, free, offline-first money app (Expo SDK 58). Package `com.vault.moneymanager`.
- Money = integer paise; rates = basis points. Money logic lives in `src/domain/` as pure,
  unit-tested functions. **Never count money twice** — keep the invariants in HANDOFF §4 and their tests green.
- Every DB change = new migration in `src/db/schema.ts` + update `src/backup/backup.ts` (HANDOFF §5).
- Before saying "done": `npx tsc --noEmit`, `npx expo lint`, `npm test` all pass.
- Ask the owner (give options) before adding features or changing behaviour, and tell them before
  installing/testing on their phone.
- Keep `docs/HANDOFF.md` up to date when you change something.
- Never commit `.env.local` or any secret; the Google OAuth client **secret** is never used or stored.

---

This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
