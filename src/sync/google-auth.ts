import type * as GoogleSigninModule from '@react-native-google-signin/google-signin';

/** Hidden per-app folder in the user's Drive. Non-sensitive scope: no Google verification needed. */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

export type GoogleUser = { email: string; name: string | null };

type Mod = typeof GoogleSigninModule;
let mod: Mod | null | undefined;
let configured = false;

/**
 * The Google Sign-In native module only exists in a development/production build,
 * not in Expo Go. Load it lazily so the rest of the app keeps working in Expo Go.
 */
function load(): Mod | null {
  if (mod === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      mod = require('@react-native-google-signin/google-signin') as Mod;
    } catch {
      mod = null;
    }
  }
  if (mod && !configured) {
    mod.GoogleSignin.configure({
      scopes: [DRIVE_SCOPE],
      webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    });
    configured = true;
  }
  return mod;
}

export function isGoogleSignInAvailable() {
  return load() !== null;
}

function requireModule() {
  const m = load();
  if (!m) throw new Error('Google Drive needs a development build — it is not available in Expo Go.');
  return m;
}

function toUser(data: GoogleSigninModule.User): GoogleUser {
  return { email: data.user.email, name: data.user.name };
}

/** Restores a previous session without UI. Returns `null` if the user never signed in. */
export async function restoreGoogleSession(): Promise<GoogleUser | null> {
  const m = load();
  if (!m || !m.GoogleSignin.hasPreviousSignIn()) return null;
  try {
    const res = await m.GoogleSignin.signInSilently();
    return res.type === 'success' ? toUser(res.data) : null;
  } catch {
    return null;
  }
}

/** Interactive sign-in. Returns `null` if the user cancels. */
export async function signInWithGoogle(): Promise<GoogleUser | null> {
  const m = requireModule();
  try {
    await m.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const res = await m.GoogleSignin.signIn();
    if (!m.isSuccessResponse(res)) return null;

    // Make sure the Drive scope was granted (users can untick it on the consent screen).
    if (!res.data.scopes.includes(DRIVE_SCOPE)) {
      const added = await m.GoogleSignin.addScopes({ scopes: [DRIVE_SCOPE] });
      if (!added || !m.isSuccessResponse(added)) {
        throw new Error('Vault needs permission to store its backup in your Google Drive.');
      }
    }
    return toUser(res.data);
  } catch (e) {
    if (m.isErrorWithCode(e) && e.code === m.statusCodes.SIGN_IN_CANCELLED) return null;
    throw e;
  }
}

export async function signOutOfGoogle() {
  await requireModule().GoogleSignin.signOut();
}

export async function getAccessToken() {
  const { accessToken } = await requireModule().GoogleSignin.getTokens();
  return accessToken;
}

export async function invalidateAccessToken(token: string) {
  await requireModule().GoogleSignin.clearCachedAccessToken(token);
}
