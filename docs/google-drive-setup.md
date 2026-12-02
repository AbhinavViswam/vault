# Android builds & Google Drive sync — setup (all free)

Vault is Android-only. Package name: `com.vault.moneymanager` (in `app.json`).

Costs: Google Cloud OAuth + Drive API are free. Building on this PC is free. EAS cloud builds
have a limited free monthly quota (optional). Publishing on Google Play needs a one-time
developer fee — not needed to install the APK on your own phone.

## 1. Run the app on your phone (local build, free)

Needs Android Studio's SDK + JDK 17+ (already on this machine) and a phone with
**USB debugging** on (Settings → About → tap Build number 7× → Developer options).

```sh
npm run android        # = npx expo run:android  — builds + installs the dev build over USB
npm start              # later: just start the dev server; JS changes hot-reload
```

`expo run:android` generates the `android/` folder (git-ignored — never edit it by hand;
configure in `app.json`). Rebuild with `npm run android` after adding native packages or
changing `.env.local`.

Standalone APK (no dev server needed), signed with the debug key — fine for your own phone:

```sh
npx expo run:android --variant release
# APK: android/app/build/outputs/apk/release/app-release.apk
```

## 2. Google Cloud (do this when ready for Drive sync)

Vault stores one JSON backup in Drive's hidden **app data folder** (`drive.appdata` scope —
only Vault can read it; non-sensitive, so no Google verification is needed).

1. https://console.cloud.google.com → create a project (e.g. "Vault").
2. **APIs & Services → Library** → enable **Google Drive API**.
3. **Google Auth Platform → Branding**: app name, support email. **Audience**: External,
   leave in *Testing* and add your Google account under **Test users**.
4. **Data Access → Add or remove scopes** → `.../auth/drive.appdata`.
5. **Clients → Create client**, twice:
   - **Web application** (name only) → copy its client ID into `.env.local` as
     `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (template: `.env.example`).
   - **Android**: package `com.vault.moneymanager` + the **SHA‑1** of the key that signs
     your build. Nothing to copy back — Google matches it automatically.

### Getting the SHA‑1

After the first `npm run android` (debug and local release builds both use this key):

```sh
keytool -list -v -keystore android/app/debug.keystore -alias androiddebugkey -storepass android -keypass android
```

Other keys need their own Android client: EAS builds → `npx eas-cli@latest credentials -p android`;
Google Play → Play Console → App integrity → App signing key.

`DEVELOPER_ERROR` on sign-in = SHA‑1 or package name doesn't match a registered Android client.

Then rebuild: `npm run android`.

## How sync behaves

- **Connect** (Settings → Google Drive sync): if Drive is empty, uploads this phone's data.
  If Drive already has a backup, you choose: use Drive data or overwrite Drive.
- **Auto sync**: uploads ~15 s after changes and when the app goes to background; skipped
  when nothing changed.
- **Safety**: a phone only auto-uploads after it has connected/restored once, so a fresh
  install can't wipe your Drive backup. If another phone changed Drive since this one last
  synced, auto-sync stops and Settings asks which copy to keep.
- Whole-snapshot sync, not a per-row merge: right for one phone. Two phones used at the
  same time would need a merge — a later phase.
- Google Sign-In is native code, so Drive sync doesn't work in Expo Go (the rest does).
