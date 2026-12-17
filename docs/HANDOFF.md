# Vault — Handoff Guide (read this first)

> For any developer or AI assistant (Claude, Antigravity/Gemini, Cursor, Copilot…) picking up this
> project. It describes **what is built, how it works, the rules that keep the money maths
> correct, how to build/run, and what's next**. Last updated: 2026-12-02 (app version 1.0.0,
> database schema v9).

---

## 1. What Vault is

An **offline-first, private money planner for Android** (India-first, ₹ default), free, no
servers, no bank linking, no SMS reading. Core idea: *the first 5 minutes after salary lands
decide your month* — on payday split salary into **Needs / Wants / Savings** (50/30/20
default), move savings aside first, then live on a **daily budget**.

- Platform: **Android only**. Package `com.vault.moneymanager`. No Apple/iOS work.
- Data: SQLite on the phone. Backup: user's own **Google Drive** hidden app-data folder + manual JSON file.
- Owner's preferences: keep it **free**; **ask the owner (with options) before big changes**;
  **tell the owner before installing/testing on their phone** — don't install without a go-ahead.

## 2. Stack

| | |
|---|---|
| Framework | Expo SDK 58, React Native 0.88, React 19.3, TypeScript 6, **React Compiler on** |
| Routing | Expo Router (file-based, `src/app/`, typed routes) — JS `Tabs` with a custom floating tab bar (`components/floating-tab-bar.tsx`) — 4 tabs: Today · Plan · Savings · Activity |
| Styling | **NativeWind v5 (rc) + Tailwind v4** (`src/global.css` `@theme`), plus `@expo/ui` native controls |
| DB | `expo-sqlite` (WAL), migrations via `PRAGMA user_version` in `src/db/schema.ts` |
| Charts | `react-native-svg` (hand-written in `src/components/charts.tsx`) |
| Animation | `react-native-reanimated` 4 |
| Icons | `expo-symbols` → Material Symbols on Android (`src/components/icon.tsx`) |
| Auth/Sync | `@react-native-google-signin/google-signin` + Drive REST (`drive.appdata` scope) |
| Notifications | `expo-notifications` (local only) + `expo-background-task`/`expo-task-manager` |
| Security | `expo-local-authentication`, `expo-secure-store`, `expo-crypto` |
| Tests | Jest (`jest-expo`), pure logic in `src/domain/*.test.ts` + SQLite tests in `src/db/*.test.ts` — `npm test` |

Gotcha: `package.json` has `"overrides": { "lightningcss": "1.30.1" }` — required by NativeWind v5. Keep it.

## 3. Features (all built)

| Area | What it does | Main files |
|---|---|---|
| **Onboarding (6 steps)** | Welcome (+ *Restore from Google Drive*) → currency & how you get paid (daily/weekly/monthly/irregular + payday) → money you have now (bank+wallet) → existing savings pots & FDs → reminders + PIN/fingerprint → plan this month's salary (or set the savings split for other pay types) | `app/onboarding.tsx` |
| **Payday plan** | Salary in → Needs/Wants/Savings split (sliders, presets), records salary income + moves savings aside (optionally into a goal) | `app/payday.tsx`, `db/plan-repo.ts`, `domain/budget.ts` |
| **Budget cycle** | Runs payday → day before next payday (`paydayDay` setting), not calendar month | `domain/budget.ts`, `hooks/use-cycle.ts` |
| **Pay types** | "How do you get paid?" — **Daily wages / Weekly / Monthly salary / Irregular** (onboarding, Settings, top of the Pay screen). Monthly = payday plan above. Others are **earned mode**: budget only from income actually logged in the period × the user's split (`paySplit`); periods are weeks (weekly, from `payWeekday`) or calendar months (daily/irregular); daily wages budget 1 day at a time (today = leftover of everything earned), irregular spreads over the rest of the month. After logging income in earned mode Vault offers "Save ₹X of this?" (Skip / Change amount / Save). Interest payouts from investments never count as earnings. No "payday"/"salary" wording or payday notifications for daily/irregular. | `domain/pay.ts` (+tests), `db/plan-repo.ts` (`getPaySchedule`, `getPeriodPlan`, `getEarnedIncome`), `pay/after-income.ts`, `app/payday.tsx` |
| **Today** | Greeting (streak badge only after 3 logged days), **Getting started** checklist (6 steps with a one-line "why", ✕ to hide, re-show from Settings → More), "left to spend today" (ⓘ), Needs/Wants/Saved tiles (only with a plan), daily spend chart (only after 7 days of data), **Ask Vault** card → coach, nightly check-in, bills due, today's activity, floating **+** | `app/(tabs)/index.tsx`, `hooks/use-today.ts`, `components/getting-started.tsx`, `domain/checklist.ts`, `db/checklist-repo.ts` |
| **Friendliness rules** (owner, 2026-12-03) | Plain words: savings pots are shown as **"accounts"** (code/DB still say `pot`), "In hand" is shown as **"Spending money"**, "cycle" is shown as **"month"/"week"**. Small **ⓘ** (`components/info-button.tsx`, `SectionTitle info=`) opens a 1–2 sentence popup. Empty sections are one line ("Add your first …"). Keep all help text **short but clear**. One way to add money: + → Income; for a monthly salary with no plan yet Vault asks "Is this your salary? Plan it" and the plan **replaces** that income entry (`fromTx` param, no double count). | `pay/after-income.ts`, `app/payday.tsx` |
| **Quick log** | Form sheet (the + button): **Spend / Income only** (owner decision 2026-12-03 — saving is done from the Savings tab: "Put money into savings", pot → Add, goal → + Add savings). Type `tea 30`, category chips. Button reads **Spend ₹120** / **Add ₹5,000** (owner, 2026-12-17) | `app/quick-log.tsx`, `domain/quick-parse.ts` |
| **Plan tab** | Cycle switcher (‹ › arrows; **tap the bar → month list** grouped by year with spent/saved per month, from the first entry — `components/period-sheet.tsx`, `periodsSince`, `getPeriodTotals`), Needs/Wants/Savings donut, totals, bills, weekly review, spending by category | `app/(tabs)/plan.tsx` |
| **Savings tab** | **Total money** card (Spending money / Savings / Invested, ⓘ; tapping a box opens the **Where your money is** sheet with exact amounts per account / investment — `components/money-sheet.tsx`) + **Put money into savings** button, **Where it's kept** (savings accounts), savings-over-time chart (after 7 days of data), goals, investments | `app/(tabs)/goals.tsx` |
| **Total money** | In hand + Savings + Investments; "Money in hand" screen sets the opening balance from a real bank balance | `domain/net-worth.ts`, `db/net-worth-repo.ts`, `app/balance.tsx` |
| **Savings pots** (shown as "accounts") | Where saved money sits (SBI savings, cash at home, Slice…): balance, optional interest, Add / Withdraw (back to spending money, not income) / **Spend** (pay straight from the account) / Move between accounts / Correct balance, history | `domain/pots.ts`, `db/pots-repo.ts`, `app/pot*.tsx` |
| **Goals** | Target, optional date, "₹X/month to make it", add savings to goal | `app/goal*.tsx`, `db/goals-repo.ts` |
| **Investments** | FD/RD/PPF/savings a/c/MF/SIP/gold/other; compound interest (daily…yearly/simple), maturity value, top-ups, manual market value, renew/close, delete with optional undo; "Where did the money come from?" (already invested / this month's money / a pot) | `domain/investments.ts`, `db/investments-repo.ts`, `app/investment*.tsx` |
| **Bills** | Monthly bills, due-day checklist, mark paid → expense; reserved out of daily budget | `app/bill*.tsx`, `db/bills-repo.ts` |
| **Streak & check-in** | Day counts if anything logged or checked in ("no spend today" is valid); calendar | `domain/streak.ts`, `app/streak.tsx` |
| **Weekly review** | Week income/spent/net, days on budget | `app/week.tsx` |
| **Activity** | One timeline of everything that moved money: transactions **plus** account withdrawals, moves between accounts, balance corrections (with the +/− difference) and investment events (opened — with where the money came from, top-ups, closed/renewed). Filters: All · Spend · Income · Savings (incl. moves) · **Moves**. An investment's funding withdrawal is shown on its "Opened" entry, not twice | `app/(tabs)/activity.tsx`, `db/activity-repo.ts`, `components/move-row.tsx` |
| **Settings** | Grouped: **Money** (how I get paid, payday, plan/log pay, daily budget, bills, categories, currency) · **Reminders** · **Security** · **Backup** (Google Drive, file) · **More** (show Getting started again, version) | `app/settings.tsx` |
| **Ask Vault (coach)** | Offline insight engine — chips + typed questions answered from SQL (no LLM). Opened from the Ask Vault card on Today (not a tab) | `domain/insights.ts`, `coach/snapshot.ts`, `app/coach.tsx` |
| **Celebrations** | Confetti card once per milestone (goal reached, FD matured, 7/30/100/365-day streak) | `domain/milestones.ts`, `components/celebration.tsx` |
| **Smart notifications** | 5 groups — Daily habits, Spending alerts, Good news, Payday & money (incl. weekly Sunday Google Drive backup reminder), **Friendly nudges** (one a day at noon: how's your day / money check-in / water / tips, rotating — `domain/friendly.ts`, outside the limit); **max 3/day** (the 9 pm evening log reminder — sent every day, logged or not — and bills/maturities due today always come); Settings → Reminders → *Send a test notification* checks permission/blocked channels; fun & cheeky tone, no quiet hours; re-planned on open/data change + background refresh every ~3 h | `domain/notify-plan.ts`, `notifications/reminders.ts`, `notifications/background.ts` |
| **App lock** | 4-digit PIN (hashed in SecureStore), fingerprint, lock delay; Forgot PIN → phone screen lock → new PIN, or erase (backs up to Drive first) | `security/*`, `components/lock-screen.tsx`, `components/pin-pad.tsx`, `app/app-lock.tsx` |
| **Google Drive sync** | Connect, auto-upload, conflict protection, restore. **Sync how often** (Settings → Backup, setting `sync.frequency`, 2026-12-17): *After every change* (default — ~15 s after edits, on background/open) / *Every hour* / *Once a day* (uploads only when that long since last sync; checked every 10 min while open, on open/background). The ~3 h background task also uploads while the app is closed (silent Google sign-in). Busy → one retry after 30 s | `sync/*`, `notifications/background.ts`, settings |
| **Backup file** | Export/restore `.json` | `backup/backup.ts` |
| **Look & feel** | Clean minimal, violet accent, light + dark (auto), white cards, custom themed alert dialogs, Material icons, splash with wordmark | see §7 |

## 4. Money model — RULES THAT MUST STAY TRUE

All money is **integer minor units (paise)**. Rates are **basis points** (7.25% = 725).

**Budget periods:** never call `cycleFor(date, paydayDay)` directly for budgets — get the period from
`periodFor(date, schedule)` / `useCycle()` and its plan from `getPeriodPlan()` so daily/weekly/irregular
pay keeps working (see *Pay types* in §3). Days to spread over: `budgetDays()`.
Transaction `type` ∈ `income | expense | saving`; amounts always positive.

**Total money** (`domain/net-worth.ts` — unit-tested, see `net-worth.test.ts`):

```
In hand     = opening balance + income − expense − saving
              + pot withdrawals
              + principal of closed investments not paid from savings
Savings     = saving − (savings locked inside active/renewed investments)
              − pot withdrawals + pot extra (interest + "correct balance" differences)
Investments = today's value of active investments
Total       = In hand + Savings + Investments
```

Invariants (each has a test — keep them green):
1. **Nothing is counted twice.** Moving money between places must never change Total.
2. Pot **withdraw** = money back to In hand; it is **not income**.
2b. **Spend from an account** (pot screen → Spend, owner decision 2026-12-04) = an `expense` transaction with
   `pot_id` set (no pot_move). It counts like any spend (today's budget, Needs/Wants) **and** as a pot
   withdrawal (`potTotals.withdrawals` includes it, pot flows treat it as `withdraw`), so Spending money is
   unchanged and only Savings drops. Edit/delete the spend in Activity → the account follows automatically.
2c. Accounts are never deleted (owner decision 2026-12-05): **Close account** sets `pots.archived = 1` and keeps
   all history. Money still in it must first go to spending money (a `withdraw`, note "Account closed") or
   another account (`pot-move?mode=transfer&close=1`, whole balance). `listPots()` hides closed ones;
   `getPot`/Activity/`potTotals` still include them.
3. Pot **transfer** changes nothing in totals. Assigning savings to a pot changes nothing.
4. Pot **correct balance** (`set`) only changes Savings, by the difference.
5. Investment funding: *already invested* → nothing else changes; *this month's money* → a
   `saving` transaction locked in the investment; *from a pot* → a pot `withdraw` **plus** a locked
   `saving` (linked via `investments.funding_move_id` / `investment_topups.funding_move_id`, kept in
   sync on edit, removed with the top-up or when deleting with "Undo everything").
5b. **RD/SIP instalments** (owner decision 2026-12-05): no funding picker; each instalment leaves In hand
   automatically on its date, counted from the day the investment was added to Vault (`created_at`) until
   it closes — earlier ones count as already paid. No transaction rows; not part of the cycle's savings plan.
   `instalmentsFromHand()` in `domain/investments.ts` → `fromHand` in `netWorth`.
6. Renewing an FD rolls its whole value into the new one (`renewed = 1`, no interest income).
   RD/SIP renewals pay out and start fresh.
7. Closing an investment records the gain as `Interest` income; its principal returns to In hand
   (or Savings if it was paid from savings).
7b. Closing asks **"How much did you get back?"** (`/investment-close`, pre-filled with the estimate; owner
   decision 2026-12-05). Stored in `investments.received` (schema v9). More than put in → the difference is
   `Interest` income; less → `loss` in `netWorth` lowers what returns to In hand (never an expense row).
   Renew skips this (no cash comes out).
7c. Savings entries created by an investment (`saving_tx_id`, top-up `transaction_id`) can't be edited/deleted
   on their own (`linkedInvestment` guard in `repo.ts`; the entry screen links to the investment).
7d. Changing payday moves saved salary plans to the new pay month containing each plan's middle day.
7e. Backups with a newer `schemaVersion` are refused (restore, Drive pull, forced upload over them).
8. **Setup balance:** the bank balance typed in onboarding already contains this cycle's salary.
   When that cycle's salary plan is saved, `reapplySetupBalance()` subtracts `income` from `opening_balance`.
9. Pot balance: latest `set` anchors; later flows add; same-day order = entry order (`created_at`);
   optional interest compounds per flow from its date (`domain/pots.ts`).
10. Daily budget counts all expenses (even if paid with withdrawn pot money). Goals track what was
    saved *for* something; pots track *where* money is — independent.

## 5. Data model (SQLite, schema **v8**) — `src/db/schema.ts`, types in `src/db/types.ts`

| Table | Notes |
|---|---|
| `categories` | name, type, `bucket` (needs/wants/savings/null), archived |
| `transactions` | type, category_id, amount, note, date `YYYY-MM-DD`, `goal_id`, `pot_id` |
| `settings` | key/value. Prefixes **`sync.`** and **`device.`** are per-phone and are **never** backed up/restored |
| `budget_plans` | cycle_start/end, income, needs/wants/savings %, income_tx_id, savings_tx_id |
| `checkins` | date, on_budget |
| `bills`, `bill_payments` | monthly bills and paid occurrences (payment = expense tx) |
| `goals` | name, emoji, target, target_date |
| `investments` | kind, amount, rate_bp, compounding, start/maturity, current_value/value_date, status, saving_tx_id, payout_tx_id, closed_at, `renewed`, `funding_move_id` |
| `investment_topups` | investment_id, date, amount, transaction_id, `funding_move_id` |
| `pots` | name, emoji, rate_bp, compounding, archived |
| `pot_moves` | kind `withdraw|transfer|set`, pot_id, to_pot_id, amount, date, note |

**Adding a table/column:** add `if (version === N)` migration + bump `SCHEMA_VERSION`; update
`types.ts`; update **`backup/backup.ts`** (create, assert, restore INSERT column lists, delete
order, fingerprint); add tests. Never edit an old migration.

Important settings keys: `currency`, `paydayDay`, `payFrequency` (monthly|weekly|daily|irregular, default monthly),
`payWeekday` (0 = Sun), `paySplit` ("50/30/20", earned mode), `onboarded`, `opening_balance`,
`reminder.checkin|checkinTime|bills|weekly|spending` (= habits/time/money/good/spending groups),
`celebrated`, `dailyBudget` (fixed daily budget, 0 = automatic). Device-only: `device.notify.*`, `device.setupBalance`, `sync.*`.
App-lock config lives in SecureStore key `vault.applock` (not in the DB).

## 6. Code layout

```
index.ts                 entry: defines the background task, then expo-router/entry
src/app/                 screens (Expo Router). (tabs)/ = Today·Plan·Savings·Activity; coach.tsx = Ask Vault
src/domain/              PURE logic + tests (alert, budget, net-worth, pots, investments, notify-plan,
                         insights, milestones, streak, pin, charts, quick-parse, planning)
src/db/                  repos per feature, schema/migrations, store.ts (change bus + useQuery)
src/components/          UI kit: alert (AlertHost/showAlert), card, button (AppButton), list
                         (ListSection/NavRow/ToggleRow/ChoiceSheet), chip, icon, charts, fab,
                         celebration, lock-screen, pin-pad, pot-picker, funding-picker,
                         brand-splash, security-section…
src/notifications/       reminders.ts (planner → scheduler, instant alerts), background.ts
src/security/            app-lock.ts, erase.ts
src/sync/                Google sign-in, Drive file API, sync manager
src/backup/              JSON backup create/validate/restore
src/coach/snapshot.ts    loads everything the coach & notifications need
src/lib/                 money formatting (formatMoney/formatCompact/parseMoney), dates, palette
docs/                    HANDOFF.md (this), PLAN.md (roadmap), google-drive-setup.md
```

Data flow: write via a repo → call `notifyDataChanged()` → every `useQuery(key, fn)` re-runs.
`SyncManager` (root layout) also listens: auto-uploads to Drive, sends instant alerts, re-plans notifications.

## 7. Design system

- Style: clean & minimal. Canvas `#f6f6f9` (dark `#0c0b11`), white cards (`Card`, dark `#17161e`
  + thin border), soft shadow in light mode only.
- Accent **violet** `#7c3aed` (dark text/links `#8b5cf6`/`#a78bfa`; filled buttons always `#7c3aed`).
- Semantic: income green, expense rose, saving blue, Needs amber `#d97706`, Wants pink `#db2777`, streak orange.
- Tokens adapt automatically in dark mode via `@media (prefers-color-scheme: dark)` in `global.css`;
  raw values for non-className places in `src/lib/palette.ts` (keep both in sync).
- Icons: Material Symbols for UI/categories; **emoji only for user-chosen things** (goals, pots, investments).
- Numbers: compact (₹1.2L, ₹25.8K) on cards/charts, full on detail screens.
- Add flow: floating **+** → quick-log sheet. Charts: daily bars, N/W/S donut, savings line, category bars.
- Alerts: custom centered rounded card (`AlertHost` / `showAlert`) with tone-matched icon badge & buttons (never raw Android `Alert.alert`).
- App icon: white **V-shaped shield with a keyhole** on violet gradient. Regenerate all icon/splash
  PNGs with `scripts/icon/` (see its README); then rebuild the native app.

## 8. Build, run & release

> **Owner's rules apply** — see [AGENTS.md](../AGENTS.md): test with debug builds on the phone, release
> builds only when asked, no git commits/pushes, new packages installed by the owner.

Owner's phone: Xiaomi (MIUI, Redmi Note 10, arm64). PC: Windows.

```bash
npm install          # the owner runs installs (AGENTS.md §1)
npx tsc --noEmit && npx expo lint && npm test     # must all pass before calling anything done

# Dev (fast iteration): install the dev build once, then use Metro
cd android && ./gradlew installDebug -PreactNativeArchitectures=arm64-v8a   # after native changes
npx expo start --dev-client --port 8082
adb reverse tcp:8082 tcp:8082
adb shell am start -a android.intent.action.VIEW -d "exp+vault://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8082"

# Release APK (standalone, ~28 MB, all real phones)
npx expo prebuild --platform android --no-install
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=armeabi-v7a,arm64-v8a
# → android/app/build/outputs/apk/release/app-release.apk  (copy to ../release/Vault-<version>.apk)
```

- Bump `version` + `android.versionCode` in `app.json` for each release.
- R8 minify + resource shrinking + compressed native libs are on (`expo-build-properties` in `app.json`).
- `android/` is generated (CNG) — never hand-edit; configure via `app.json`/config plugins.
- **Signing (since 2026-12-05, after 1.1.0):** release builds use Vault's **private key**, debug/dev
  builds still use `android/app/debug.keystore`.
  - Key file: `C:\Users\dilsh\.vault-keys\vault-release.jks` (alias `vault`, PKCS12, RSA 4096) —
    **outside the repo; never copy it into the project or commit it.**
  - Passwords: user-level `C:\Users\dilsh\.gradle\gradle.properties`, keys `vault.storeFile`,
    `vault.storePassword`, `vault.keyAlias`, `vault.keyPassword`. **Never print, log or copy the passwords.**
    The owner keeps a backup of the `.jks` + password; losing either = Vault can never be updated again.
  - Wired by config plugin `plugins/with-release-signing.js` (registered in `app.json`), so it survives
    prebuild. If the `vault.*` properties are missing the release build fails (no silent debug-key fallback).
  - Check: `cd android && ./gradlew :app:signingReport` → Variant `release` must show `vault-release.jks`.
  - SHA-1 release: `4D:74:C1:B8:53:AB:52:E8:71:62:2D:D7:85:16:35:85:93:DA:89:26`
    SHA-1 debug: `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` — both need an Android OAuth client.
  - Apps installed from ≤1.1.0 APKs (debug-signed) can't update to the new key: one-time Drive backup →
    uninstall → install → restore.
- Gotchas on this machine/phone:
  - MIUI blocks `adb input` taps — verify with `adb exec-out screencap -p > shot.png` + deep links (`vault://settings`, `vault://pot?id=1` …).
  - MIUI asks to allow each USB install ("Install canceled by user" = not tapped in time).
  - Metro's file watcher on Windows misses edits → restart Metro with `--clear`.
  - After `expo run:android`/reinstall, re-run `adb reverse tcp:8082 tcp:8082`.
  - An old Metro on 8081 serves stale/unstyled bundles — use 8082.
  - Xiaomi needs **Autostart** allowed for background notification refresh (Settings shows a hint row).

- **Local native module** `modules/vault-native` (autolinked from `modules/`, JS wrapper `src/lib/native.ts`,
  optional → safe no-op in builds without it; any change needs a new native build):
  - `setHiddenInRecents()` — Android 13+ `setRecentsScreenshotEnabled(false)` (screenshots still allowed),
    older → `FLAG_SECURE`. Called from `security/app-lock.ts` whenever app lock is turned on/off.
  - `canScheduleExactAlarms()` / `openExactAlarmSettings()` — Settings → Reminders → "On-time reminders".
    `SCHEDULE_EXACT_ALARM` is in `app.json` `android.permissions` (owner chose this over `USE_EXACT_ALARM`,
    which Play only allows for alarm/calendar apps). With it allowed, expo-notifications uses exact alarms.
- Startup safety: DB open/migration failure → `DbRescue` screen (Try again / Save a backup, which reads the
  data without migrating; asks phone lock if app lock is on). Root `ErrorBoundary` in `_layout.tsx`.
- Notification channels are **private** (`habits-p`, `spending-p`, `good-news-p`, `money-p`, `friendly-p`):
  text hidden on a secure lock screen. Old public ids are deleted in `ensureChannels()`. Channel settings
  can't be changed after creation — use new ids if a channel property must change.

## 9. Google Cloud / Drive

Project with Drive API, OAuth consent screen in **Testing** (owner is a test user), scope
`drive.appdata`. OAuth clients: **Android** ×2 (package + release SHA-1 and debug SHA-1 above) and **Web** (its client ID
is `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` in `.env.local`, git-ignored; template `.env.example`).
Client IDs are public identifiers; **never** commit/print the client secret. Details:
`docs/google-drive-setup.md`.

## 10. Status & next steps

Done and verified on device: everything in §3 up to app lock, icon/splash, release APK 1.0.0, Drive sync. 1.0.1 fixes a crash after deleting a savings pot (not R8-related; R8 stays on).
Release **1.3.0** (versionCode 9, 2026-12-17, `release/Vault-1.3.0.apk`, Vault key): Drive "Sync how often" + background Drive sync, quick-log buttons Spend/Add.
Built in code, **needs on-phone verification**: smart notifications (incl. weekly Drive backup reminder),
savings pots, 6-step onboarding, funding picker, pay types (daily/weekly/irregular earned budget, 2026-12-03), delete-investment undo option, custom themed alert dialogs
(`AlertHost`/`showAlert`), bug fixes from 2026-12-02 (tests cover the maths, alert model & SQLite repos).

Ideas not started (ask the owner before building):
- Coach v2: optional on-device LLM (llama.rn) for free-form chat — numbers still from SQL.
- CSV export; Play Store listing.

Open issues from the 2026-12-05 audit: **`docs/ISSUES.md`** (being fixed one by one, ✅ = done).
- Payday "move aside" choosing a pot directly; pot withdrawals reducing goal progress (owner decision).
- Multi-device merge (UUIDs + per-row merge) — only if two phones are used together.

## 11. How to work on this project

1. Read this file, then `docs/PLAN.md` for product intent.
2. Put money logic in `src/domain/` as pure functions **with tests**; screens stay thin.
3. Every schema change = new migration + backup update (§5).
4. Run `npx tsc --noEmit`, `npx expo lint`, `npm test` before saying "done".
5. Ask the owner (with options) before adding features or changing behaviour; tell them before
   installing on their phone.
6. Update **this file** (and the status table in `docs/PLAN.md`) when you add or change something.
