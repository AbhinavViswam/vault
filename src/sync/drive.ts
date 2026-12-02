import { getAccessToken, invalidateAccessToken } from './google-auth';

/** Minimal Google Drive v3 REST client scoped to the app's hidden `appDataFolder`. */

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const FILE_NAME = 'vault-backup.json';
const FIELDS = 'id,modifiedTime,size';

export type RemoteFile = { id: string; modifiedTime: string; size?: string };

async function driveFetch(url: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const token = await getAccessToken();
  const res = await fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token}` },
  });
  // Cached token expired or was revoked: drop it and try once more with a fresh one.
  if (res.status === 401 && retry) {
    await invalidateAccessToken(token);
    return driveFetch(url, init, false);
  }
  if (!res.ok) {
    let message = `Google Drive request failed (${res.status}).`;
    try {
      const body = await res.json();
      if (body?.error?.message) message = `Google Drive: ${body.error.message}`;
    } catch {}
    throw new Error(message);
  }
  return res;
}

/** The app's backup file in Drive, or `null` if none has been uploaded yet. */
export async function findBackupFile(): Promise<RemoteFile | null> {
  const q = encodeURIComponent(`name = '${FILE_NAME}' and trashed = false`);
  const res = await driveFetch(
    `${API}/files?spaces=appDataFolder&q=${q}&orderBy=modifiedTime desc&pageSize=1&fields=files(${FIELDS})`
  );
  const body: { files: RemoteFile[] } = await res.json();
  return body.files[0] ?? null;
}

export async function downloadBackupFile(id: string) {
  const res = await driveFetch(`${API}/files/${id}?alt=media`);
  return res.text();
}

/** Creates the backup file, or overwrites it when `existingId` is given. */
export async function uploadBackupFile(json: string, existingId?: string): Promise<RemoteFile> {
  if (existingId) {
    const res = await driveFetch(
      `${UPLOAD_API}/files/${existingId}?uploadType=media&fields=${FIELDS}`,
      { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: json }
    );
    return res.json();
  }

  const boundary = `vault-${Date.now().toString(36)}`;
  const metadata = { name: FILE_NAME, parents: ['appDataFolder'], mimeType: 'application/json' };
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${json}\r\n` +
    `--${boundary}--`;
  const res = await driveFetch(`${UPLOAD_API}/files?uploadType=multipart&fields=${FIELDS}`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return res.json();
}
