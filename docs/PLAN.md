# Vault — Product & Implementation Plan

## The idea

> Two people earn the same ₹30,000. One is broke by the 20th; the other still has ₹9,840 left.
> The difference isn't income — it's **the first 5 minutes after salary lands**.

Vault is an **offline-first, private money planner for Android** built around that habit:

1. **On payday, split the salary first** — Needs / Wants / Savings (50/30/20 by default) and
   move savings aside before spending anything.
2. **Live on a daily budget** — log each spend in seconds; check in every night.
3. **Review weekly, never miss a bill, watch goals grow, keep the streak alive.**
4. **Ask the coach** — answers come from your own data, on the phone, no internet.

No bank linking, no SMS permissions, no servers. Data lives in SQLite on the phone and is
backed up to the user's own Google Drive.

## Constraints

| | |
|---|---|
| Platform | **Android only** · package `com.vault.moneymanager` |
| Cost | **Free** — local builds, sideloaded APK, free Google Cloud tier, no backend |
| Data | On-device **SQLite**, works fully offline |
| Cloud | **Google Drive** (hidden app-data folder) + manual `.json` backup |
| UI | **`@expo/ui`** (Jetpack Compose) controls + **NativeWind** for layout/styling |
| Stack | Expo SDK 58, Expo Router, React 19, TypeScript, React Compiler |
| Currency | INR default (₹), changeable |

Status: ✅ done · 🔧 code done, waiting on setup/testing · ⬜ not started

---

## Feature set

### F1. Payday Mode — 50/30/20 split 🔧
- "Salary arrived" button (and a payday reminder notification).
- Enter amount → shows **Needs 50% / Wants 30% / Savings 20%** with live ₹ amounts;
  percentages adjustable (sliders, must total 100%) and remembered for next month.
- **Apply** does three things in one transaction:
  1. records the salary as an Income transaction,
  2. creates this cycle's **budget plan** (income + split),
  3. records the Savings portion as a Savings transaction (optionally into a goal) — "moved aside".
- Suggests a **daily budget**: (Needs + Wants − unpaid bills this cycle) ÷ days until next payday.
- Budget cycle runs **payday → day before next payday** (not just calendar month), since that's
  how salaried users actually live. Payday day-of-month is a setting.

### F2. Daily budget & quick log 🔧
- Daily cap (e.g. ₹300) — suggested by Payday Mode, editable.
- **Today** screen: big "₹X left today" ring, today's spends, **Quick log** button.
- Quick log in one sheet: amount keypad + recent/frequent category chips + optional note.
  Typing `tea 30` fills note "Tea" + ₹30 + guesses category from keyword history.
- Overspend today carries into a softer "left this week" figure so one bad day isn't fatal.

### F3. Nightly budget check-in 🔧
- Local notification at a chosen time (default 9 pm): "Did you stick to your budget today?"
- One tap: **Yes** / **Not quite** (+ optional "what happened?" note). Also shown as a card on
  Today after the reminder time.
- Check-ins feed the streak and the weekly review.

### F4. Weekly review 🔧
- This week: income, spent, net saved, daily-budget hit rate (from check-ins), top category,
  vs last week.
- Sunday-evening notification: "Your week in 30 seconds".

### F5. Bills due tracker 🔧
- Recurring bills: name, amount, category, due day (monthly) — e.g. Rent ₹9,000 on 5th,
  Phone EMI ₹2,400 on 10th, Recharge ₹299 on 18th.
- Checklist for the current cycle: due soon / overdue / paid. **Mark paid** creates the expense
  transaction automatically.
- Reminder notification 2 days before and on the due date.
- Unpaid bills are reserved out of the daily-budget calculation.

### F6. Savings goals 🔧
- Goal cards: name, target, optional target date, emoji/colour
  (e.g. Goa Trip — ₹18,600 / ₹30,000 · 62% · ₹11,400 to go).
- **+ Add savings** creates a Savings transaction linked to the goal.
- If a target date is set: "Save ₹X/month to make it".
- Payday Mode can route the Savings portion into a goal.

### F7. Logging streak 🔧
- A day counts if the user logged a transaction **or** checked in ("no spend today" is valid).
- Current streak, best streak, and a month calendar grid of logged days.
- Gentle evening nudge if today isn't logged yet.

### F8. Monthly (cycle) overview 🔧
- Income, spent, net saved, **savings rate %**.
- Progress bars: actual **Needs / Wants / Savings** vs the plan from Payday Mode.
- Category breakdown, cycle-vs-cycle comparison.
- Needs/Wants come from each category's **bucket** (e.g. Rent/Bills/Groceries = Needs,
  Food out/Shopping/Entertainment = Wants) — editable per category.

### F9. Offline money coach 🔧 (v1 built, v2 not started)
Built in two layers so it works on **every** phone and is always correct with numbers:

1. **Coach v1 — insight engine (no model, instant):**
   quick-prompt chips → SQL-backed answers in friendly sentences.
   - *How am I doing?* → cycle spend vs plan, days left, daily budget status, streak.
   - *Can I buy this?* → enter price → impact on Wants budget, daily budget, nearest goal.
   - *My savings* → total saved, savings rate, goal progress and ETA.
   - *Where's my money going?* → biggest category, biggest change vs last cycle.
   - Auto insight cards on Today/Overview ("Biggest spend: Food — 32% of Wants").
2. **Coach v2 — free-form chat with an on-device LLM (optional download):**
   - `llama.rn` (llama.cpp for React Native) + a small quantized GGUF model
     (~1B parameters, ~0.7–1 GB, downloaded once on Wi-Fi, stored on the phone).
   - The app computes all figures with SQL and passes them to the model as context; the model
     only explains and advises — it never does the arithmetic.
   - Fully offline after the download; skipped gracefully on low-RAM phones (falls back to v1).

### F10. Backup & Google Drive sync ✅/🔧
- ✅ Export/restore `.json` backup via share sheet / file picker.
- 🔧 Google Drive sync (`drive.appdata`): connect, auto-sync ~15 s after edits and on background,
  conflict protection, restore on reinstall. Needs Google Cloud setup (do last — see
  `docs/google-drive-setup.md`).

### Already built (Phase 1) ✅
Home summary, Activity list with filters, add/edit/delete transaction, categories, currency,
dark mode. These get reshaped into the screens below.

---

## Screens (target)

Bottom tabs (Android, max 5):

| Tab | Contents |
|---|---|
| **Today** | ₹ left today · Quick log · today's spends · check-in card · streak chip · next bill due · insight card · ⚙ Settings |
| **Plan** | Cycle overview (F8) · Needs/Wants/Savings bars · Bills checklist (F5) · Weekly review (F4) · "Salary arrived" (F1) |
| **Goals** | Goal cards (F6) · streak calendar (F7) |
| **Coach** | Chips + chat (F9) |
| **Activity** | Full transaction history, search & filters |

Modals/sheets: Quick log, Add/Edit transaction, Payday Mode, Add bill, Add goal, Check-in,
Settings (currency, payday day, daily budget, reminder times, categories & buckets, Drive, backup).

**First-launch onboarding (the "5-minute payday rule"):** currency → monthly salary + payday
day → split (50/30/20 default) → bills you know about → first goal (optional) → reminders →
optional Drive connect. Ends on Today with a daily budget ready.

---

## Data model

Existing (v1): `categories`, `transactions`, `settings`.

Migration **v2** adds:

| Table / change | Columns | Used by |
|---|---|---|
| `categories` + `bucket` | `needs` / `wants` (spend), `savings` (saving), null (income) | F8, F1 |
| `budget_plans` | `id`, `start_date`, `income`, `needs_pct`, `wants_pct`, `savings_pct`, `daily_budget`, `created_at` | F1, F2, F8 |
| `bills` | `id`, `name`, `amount`, `category_id`, `due_day`, `active`, `created_at` | F5 |
| `bill_payments` | `bill_id`, `period` (`YYYY-MM`), `transaction_id`, `paid_at` | F5 |
| `goals` | `id`, `name`, `target`, `target_date`, `emoji`, `archived`, `created_at` | F6 |
| `transactions` + `goal_id` | nullable FK → goals | F6 |
| `checkins` | `date` (PK), `on_budget` (0/1), `note` | F3, F7 |
| settings keys | `paydayDay`, `dailyBudget`, `checkinTime`, `reminders.*`, `onboarded` | all |

Rules: amounts as integer paise; every schema change is a new migration step; backup format
bumps to `format: 2` and includes all new tables (restore still accepts format 1).

## Architecture

```
src/
  app/                      routes
    _layout.tsx             SQLiteProvider · SyncManager · NotificationManager · Stack
    onboarding/             first-launch flow
    (tabs)/                 today, plan, goals, coach, activity
    transaction.tsx, quick-log.tsx, payday.tsx, bill.tsx, goal.tsx, checkin.tsx, settings.tsx
  db/                       schema + migrations, repos per feature, change bus, useQuery
  domain/                   pure logic, unit-tested:
    budget.ts               split, cycle dates, daily budget, carry-over
    streak.ts               streak + calendar
    bills.ts                due/overdue status per cycle
    insights.ts             coach v1 answers & insight cards
    quick-parse.ts          "tea 30" → note/amount/category
  coach/                    v1 engine adapter · v2 llama.rn model manager (download, load, prompt)
  notifications/            local schedules: check-in, bills, payday, weekly review, streak nudge
  backup/  sync/            (existing) JSON backup · Google Drive sync
  components/ lib/          shared UI, formatting, palette
```

New packages (all free): `expo-notifications` (local only, no push server),
`llama.rn` (Coach v2 only), a test runner (`jest-expo`) for `domain/`.

---

## Roadmap

| # | Milestone | Features | Status |
|---|---|---|---|
| 0 | Foundation | Phase 1 screens, SQLite, backup, Drive sync code, Android dev build | ✅ |
| 1 | **Payday plan** | v2 migration · category buckets · cycles · Payday Mode (F1) · cycle overview (F8) · onboarding | ✅ |
| 2 | **Daily habit** | Today tab · daily budget + quick log (F2) · check-in (F3) · streak (F7) · notifications | ✅ |
| 3 | **Bills & goals** | Bills tracker (F5) · goals (F6) · weekly review (F4) | ✅ |
| 4 | **Coach v1** | Insight engine + chips + insight cards (F9.1) | ✅ |
| 4b | **Investments** | FD/RD/PPF/savings/MF/SIP/gold with interest, maturity, top-ups, renew/close, maturity reminders (schema v5) | ✅ |
| 4c | **UI redesign** | Clean violet design, light + dark mode, charts, floating +, celebrations, greeting | ✅ |
| 4d | **Total money** | In hand + Savings + Investments, opening balance, renew/close fixes (schema v6) | ✅ |
| 5 | **Cloud on** | Google Cloud set up · Drive sync tested on device | ✅ |
| 7 | **Release polish** | App icon (V-shield + keyhole) & splash wordmark · app lock (PIN/fingerprint, forgot-PIN) · R8 + ARM release APK (~28 MB) | ✅ (own Play keystore ⬜, CSV export ⬜) |
| 8 | **Smart notifications** | 4 groups, max 3/day, cheeky tone, instant alerts, background refresh | 🔧 built, on-phone check pending |
| 9 | **Savings pots** | Where saved money is kept: interest, withdraw/move/correct, funding investments from pots (schema v7–v8) | 🔧 built, on-phone check pending |
| 10 | **6-step onboarding** | Restore from Drive · basics · money you have · existing savings/FDs · reminders & lock · plan salary | 🔧 built, on-phone check pending |
| 6 | **Coach v2** | On-device LLM download + chat (F9.2) | ⬜ |
| later | Multi-device merge | UUID ids + per-row merge (only if two phones are used together) | ⬜ |

**Current state in detail: see [`HANDOFF.md`](HANDOFF.md).**

Each milestone ends with: typecheck + lint + expo-doctor clean, `domain/` unit tests passing,
and a manual run-through on the phone.

## Build & run (free)

| | |
|---|---|
| Dev build on USB phone | `npm run android` (Android SDK + JDK already on this PC) |
| Daily dev | `npm start` → hot reload |
| Standalone APK | see HANDOFF §8 (`gradlew assembleRelease -PreactNativeArchitectures=armeabi-v7a,arm64-v8a`) |
| Google Drive setup | `docs/google-drive-setup.md` (debug SHA‑1 `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`) |

## Technical notes

- NativeWind v5 (RC) needs `"overrides": { "lightningcss": "1.30.1" }` in `package.json`.
- `android/` is generated and git-ignored — configure via `app.json` / config plugins.
- Google Sign-In, notifications and llama.rn are native → use the dev build, not Expo Go.
- Coach numbers always come from SQL; the LLM never calculates money.
