# Vault — Issues found (audit 2026-12-05)

Code read-through of the whole app (money logic, screens, security, notifications, config).
Nothing was changed. Line numbers are approximate — search for the code nearby if they've shifted.

Severity: 🔴 High · 🟠 Medium · 🟡 Low

---

## 🔴 High — fix before the next release

| # | Issue | Where | What goes wrong | Fix |
|---|---|---|---|---|
| H1 ✅ | **Release APK signed with the public debug key** *(fixed 2026-12-05: private key + `plugins/with-release-signing.js`; needs OAuth SHA-1 + one reinstall)* | `android/app/build.gradle:115` | Every Expo/RN project ships the same `debug.keystore`. Anyone can build an APK that installs *over* Vault as an "update" and reads all data. | Make a private release keystore; register its SHA-1 as a new Google OAuth Android client. Add `*.keystore` and `.env` to `.gitignore`. |
| H2 ✅ | **Account stays attached when type changes Saving → Spend** *(fixed 2026-12-05: cleared on type switch + in `updateTransaction`; test 10)* | `src/app/transaction.tsx:107`, `src/db/repo.ts:80` | Pick Saving + "SBI", switch to Spend, save → spend is silently taken from SBI (picker is hidden). Editing a saving into a spend swings the account by 2× the amount. Easy to hit from Savings tab → "Put money into savings". | Clear `potId` (and `goalId`) when the type changes; on update, null `pot_id` if the type changed. |
| H3 ✅ | **Double-tap saves twice** *(fixed 2026-12-05: `src/hooks/use-save-guard.ts` on all 9 + transaction/payday)* | `quick-log.tsx`, `pot-move.tsx`, `goal-add.tsx`, `investment-add.tsx`, `onboarding.tsx` (add account), new items in `bill.tsx`, `goal.tsx`, `investment-edit.tsx`, `pot-edit.tsx` | Fast double tap (or keyboard Enter + button) creates duplicate entries/accounts. Only `transaction.tsx` and `payday.tsx` are guarded. | `useRef` busy guard + `busy={saving}` on the button, same as transaction.tsx. |
| H4 ✅ | **Double-tap on a bill's "paid" tick records it twice** *(fixed 2026-12-05: tap lock + atomic claim in `markBillPaid`; test 11)* | `src/components/bill-row.tsx` (`markBillPaid`) | Two expenses are created; the first is orphaned — counted as spending and "Mark unpaid" can't remove it. | Busy guard in BillRow, and make `markBillPaid` return early if a payment already exists. |
| H5 ✅ | **RD / SIP instalments never leave Spending money** *(fixed 2026-12-05: option A — `instalmentsFromHand`, counted from the day added)* | `src/domain/net-worth.ts:45-54`, `src/domain/investments.ts:125-133` | A ₹5,000/month RD adds ₹5,000 to Investments every month but nothing leaves Spending money → Total money inflated by ₹60k after a year. If the user also logs it as a saving, it's counted twice. | Treat each instalment up to today as an outflow (or auto-record a saving per instalment). |

## 🟠 Medium

### Money / data
| # | Issue | Where | Scenario | Fix |
|---|---|---|---|---|
| M1 ✅ | **Deleting an account corrupts other balances** *(fixed 2026-12-05: Delete → Close account (archive), leftover → spending money / another account; test 12)* | `src/db/pots-repo.ts:137-143` | Deletes all moves touching the account but keeps deposits. Move ₹3k A→B, delete B → A goes back up ₹3k. Withdrawals vanish → Savings overstated. An FD funded from it loses its funding. | Archive instead of delete, or convert its moves into unassigned entries first. |
| M2 ✅ | **Closing an investment ignores losses / uses today's value** *(fixed 2026-12-05: "How much did you get back?" screen, `investments.received` (schema v9); test 13)* | `src/db/investments-repo.ts:225-239` | MF of ₹1L worth ₹80k closed → Total money ₹20k too high. Back-dated close uses today's value. | Compute value at close date; record negative gains. |
| M3 ✅ | **Deleting an investment's linked savings entry leaves a dangling link** *(fixed 2026-12-05: blocked: entry screen points to the investment; repo guard; test 14)* | `src/db/repo.ts:97-101` | Delete the "FD" savings row in Activity → Savings drops another ₹1L, Spending money rises ₹1L. | Block delete or null `saving_tx_id` / top-up links. |
| M4 ✅ | **Restore / Drive pull accepts newer-schema backups and drops data** *(fixed 2026-12-05: newer backups refused (restore + forced upload); test 14)* | `src/backup/backup.ts:110-130`, `src/sync/sync.ts:207-218` | Newer phone syncs; older phone restores, loses new fields, then auto-uploads over the good backup. | Refuse restore and auto-upload when `schemaVersion > SCHEMA_VERSION`. |
| M5 ✅ | **Changing payday hides the current salary plan** *(fixed 2026-12-05: `setPaydayDay` moves plans to the overlapping pay month; test 14)* | `src/db/plan-repo.ts:82-88` | Plan saved for cycle starting 1st; payday changed to 5th → plan not found, budget disappears. | Use latest plan with `cycle_start ≤ period start`, or move plans on payday change. |
| M6 ✅ | **Spending money form can reset a negative balance to 0** *(fixed 2026-12-05: empty box + "₹X short" hint; empty Save no longer sets 0; test 14)* | `src/app/balance.tsx:28` | Balance is −₹500, field shows 0, Save → history silently shifted. | Prefill the real value (allow negatives) or leave empty. |
| M7 ✅ | **Investment from an account doesn't check the balance** *(fixed 2026-12-05: `accountTooLow` check on both investment screens; test 14)* | `investment-add.tsx:39`, `investment-edit.tsx:136` | Account can go negative (pot-move blocks this, investments don't). | Check `amount ≤ balance`. |
| M8 ✅ | **Investment start date can be in the future** *(fixed 2026-12-05: start date capped at today + save check)* | `investment-edit.tsx:237` | Creates a future-dated savings entry. | `maximumDate={new Date()}`. |

### Screens
| # | Issue | Where | Scenario | Fix |
|---|---|---|---|---|
| M9 ✅ | **Edit screens turn into "new" when the item is gone** *(fixed 2026-12-05: `RemovedNotice` on entry/bill/goal/investment/account edit screens)* | `transaction.tsx:45-57`, `bill.tsx:30`, `goal.tsx:28`, `investment-edit.tsx:43` | Opening a deleted item shows a blank form titled "Edit…"; Save creates a duplicate. | `if (id && data === null) return null` (like pot-edit). |
| M10 ✅ | **Old numbers flash when switching month/filter** *(fixed 2026-12-05: `useQuery().stale` → Plan & Activity dim old numbers)* | `src/db/store.ts:56` (`useQuery`) | Plan ‹ › changes the title instantly but totals/donut show the previous month for a moment. Same on Activity chips and Week. | Store the key with the data; return empty when it doesn't match. |
| M11 ✅ | **Pay type saves on tap, before Save** *(fixed 2026-12-05: pay type + weekday saved only on Save / Apply plan)* | `src/app/payday.tsx:145-149` | Accidental tap + back → whole app budgets differently. | Save frequency inside Save. |
| M12 ✅ | **Android back exits onboarding** *(fixed 2026-12-05: BackHandler → previous step)* | `src/app/onboarding.tsx:37-41` | Back button closes the app instead of going to the previous step. | `BackHandler` → previous step. |
| M13 ✅ | **"+ New account" from a form leaves the form** *(fixed 2026-12-05: picker → pot-edit?pick=1 → back with it selected)* | `pot-picker.tsx:39`, `pot-edit.tsx:48` | Mid-transaction, create an account → land on the account page, new account not selected. | `returnTo` param + `router.back()`. |
| M14 ✅ | **Account name suggestion chips may not fill the field** *(fixed 2026-12-05: input remounts with the chosen name)* | `src/app/pot-edit.tsx:99-104` | Uncontrolled input: chip sets state but the field stays empty. *(Check on phone.)* | Use a ref / remount with `key`. |

### Security / notifications
| # | Issue | Where | Scenario | Fix |
|---|---|---|---|---|
| M15 ✅ | **Re-plan cancels reminders before it knows it can rebuild them** *(fixed 2026-12-05: plan built before old reminders are replaced; background task migrates DB)* | `src/notifications/reminders.ts:326-342`, `background.ts:16` | Background task opens the DB without migrations; after an update it throws → all reminders gone until app opened. | Build plan first, then cancel + schedule. Run migrations in background task. |
| M16 ✅ | **Amounts visible on the lock screen** *(fixed 2026-12-05: private channels (`*-p`), old ones deleted)* | `reminders.ts` channel setup | Even with Vault's PIN on, "₹X to play with today" shows on the phone's lock screen. | `lockscreenVisibility: PRIVATE`, or hide amounts when app lock is on. |
| M17 ✅ | **No screenshot / recent-apps protection** *(fixed 2026-12-05: local module `modules/vault-privacy` — recents preview hidden while app lock is on (needs new build))* | (none in repo) | Recent-apps preview shows balances even with lock on. | `expo-screen-capture` `preventScreenCaptureAsync()` when lock is on. |
| M18 ✅ | **No crash screen if the DB fails to start** *(fixed 2026-12-05: `DbRescue` + root `ErrorBoundary`)* | `src/app/_layout.tsx:31` | Migration error → app crashes every launch, no way to export data. | `ErrorBoundary` export + `SQLiteProvider` `onError` with retry/export. |
| M19 ✅ | **Reminders can be late (no exact alarms)** *(fixed 2026-12-05: `SCHEDULE_EXACT_ALARM` + Settings "On-time reminders" row (needs new build))* | `AndroidManifest.xml` | In Doze, 9 am / 9 pm reminders drift. On MIUI, swiping the app away kills alarms. | Declare `SCHEDULE_EXACT_ALARM` and request it. |

## 🟡 Low

**Money / sync**
- **L1** Paid bill later "stopped tracking" drops out of Today's budget (`bills-repo.ts:18-22`) → budget jumps; coach disagrees. — *✅ paid occurrences of stopped bills still listed (test 15)*
- **L2** "Tomorrow's budget" notification number doesn't match Today (rounding) — `notify-plan.ts:390-393`. — *✅ notification uses Today's own tomorrow figure*
- **L3** A Drive backup deleted on purpose from another phone gets re-uploaded by auto-sync — `sync.ts:195-200`. — *✅ "Drive backup was deleted" → pause + Upload / Disconnect*
- **L4** Two phones syncing at the same moment can overwrite each other (no etag check) — `sync.ts:193-200`. — *⏸ not fixable cleanly — Drive v3 has no If-Match on file updates; the existing modified-time check stays*
- **L5** Unhandled promise rejections in auto-sync — `sync-manager.tsx`, `sync.ts:223`. — *✅ auto-sync errors caught*
- **L6** Duplicate instant alerts possible (UI + background both send) — `reminders.ts:369-420`. — *✅ instant alerts share the re-plan queue*

**Security**
- **L7** Wrong-PIN wait can be skipped by moving the phone clock forward; PIN hash is a single SHA-256 — `app-lock.ts:70,124`. — *✅ wait timed on the since-boot clock (native). PIN hash stretching skipped: the DB itself is unencrypted, so it adds little*
- **L8** Lock can be turned off without entering the PIN — `security-section.tsx:28-33`. — *✅ PIN asked before turning lock/fingerprint off or changing auto-lock*
- **L9** Backups are plain JSON (Drive + leftover copies in cache after export/import) — `backup.ts:96`, `drive.ts`. — *✅ leftover shared/picked backup copies removed (backups stay plain JSON — owner choice)*
- **L10** `allowBackup="true"` → Android's own backup restores data to a new phone without the PIN. — *✅ `android.allowBackup: false`*
- **L11** Unneeded permissions: `SYSTEM_ALERT_WINDOW`, legacy storage → add to `android.blockedPermissions`. — *✅ `android.blockedPermissions`*

**Wording**
- **L12** Old "pot" text: `pot.tsx:33`, `pot-move.tsx:93` → "account". — *✅*
- **L13** "this month" shown to weekly earners: `pot-move.tsx:90`, `funding-picker.tsx:11,32`, `goal-add.tsx:81` → use `payWords(freq).period`. — *✅ "this week" for weekly pay*
- **L14** Hardcoded ₹ examples for non-INR users: `payday.tsx:470`, `daily-budget.tsx:63`, `index.tsx:291`. — *✅ examples use your currency*
- **L15** "bank account(s)… not your savings" is confusing now that "account" means savings place: `balance.tsx:57`, `onboarding.tsx:299` → "bank balance". — *✅ "bank balance"*

**Inputs / UI**
- **L16** No upper limit on amounts (`lib/money.ts:38`); "0.00" rejected in Correct balance but "0" accepted (`pot-move.tsx:57`). — *✅ cap ₹1,000 crore; "0.00" accepted*
- **L17** Keyboard can cover inputs: `pot-edit.tsx` (interest field), onboarding add-account, `pot-move.tsx` → `automaticallyAdjustKeyboardInsets`. — *✅*
- **L18** Salary form keeps the first period's numbers when switching "This salary is for" — `payday.tsx:414-421` → `key={cycle.start}`. — *✅*
- **L19** Accessibility: ‹ › buttons in `streak.tsx`/`week.tsx` have no labels; chips don't announce "selected"; top-up removal is long-press only; disabled Plan › arrow nearly invisible in dark mode. — *✅*

## Design questions (not bugs — your call)
- Spending **from a savings account** lowers Today's salary budget (`daily-repo.ts:19-28`). Buying a ₹50k laptop from savings wipes the daily budget. Intended? — *owner chose "count it like any spend" (2026-12-04); kept.*
- Account withdrawals / investment funding aren't checked against balance, and Total money clamps savings at 0 — this hides mistakes instead of showing them. — *investments now checked (M7); clamp kept.*
- Some multi-step writes use `withTransactionAsync` (not exclusive) and investment *renew* is two separate transactions — a failure midway can leave half a change. — *open: needs passing the transaction handle through the investment/pot helpers; rare in practice.*

## Checked and fine ✅
Paise math, salary split rounding, payday 29–31 / leap years, quick-parse ("1.2k"), PIN stored salted in SecureStore (not in backup), notification taps stay behind the lock, re-plan queue, no past-time notifications, Drive scope limited to app data, migrations run per-step in transactions, every `x!` is behind a guard, transaction date can't be in the future.

---

### Suggested order
1. H2, H3, H4 (quick, prevent wrong data) → 2. H1 (before sharing the APK with anyone) → 3. M1, M3, M4, M9 (data safety) → 4. H5, M2 (investment math) → 5. M15–M18 → 6. the rest.
