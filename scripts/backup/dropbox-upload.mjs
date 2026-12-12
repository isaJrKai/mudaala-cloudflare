import { open, stat } from "node:fs/promises";

const filePath = process.argv[2];
if (!filePath) throw new Error("Encrypted archive path required");
const { DROPBOX_APP_KEY: appKey, DROPBOX_APP_SECRET: appSecret, DROPBOX_REFRESH_TOKEN: refreshToken } = process.env;
const destination = process.env.DROPBOX_BACKUP_PATH || "/Mudaala Production Backups";
if (!appKey || !appSecret || !refreshToken) throw new Error("Missing Dropbox OAuth credentials");

const tokenResponse = await fetch("https://api.dropbox.com/oauth2/token", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: appKey,
    client_secret: appSecret
  })
});
if (!tokenResponse.ok) throw new Error("Dropbox token refresh failed: " + tokenResponse.status);
const tokenPayload = await tokenResponse.json();
if (!tokenPayload.access_token) throw new Error("Dropbox token refresh returned no access token");

const fileInfo = await stat(filePath);
if (!fileInfo.isFile() || fileInfo.size <= 0) throw new Error("Backup archive is empty or not a regular file");
const filename = filePath.split(/[\\/]/).pop();
const normalizedDestination = destination.endsWith("/") ? destination.slice(0, -1) : destination;
const path = normalizedDestination + "/" + filename;
const headers = { Authorization: "Bearer " + tokenPayload.access_token, "Content-Type": "application/octet-stream" };
const chunkSize = 8 * 1024 * 1024;
const file = await open(filePath, "r");

async function readChunk(position, length) {
  const buffer = Buffer.allocUnsafe(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  if (bytesRead !== length) throw new Error("Unexpected end of backup file while uploading");
  return buffer;
}

try {
  const firstLength = Math.min(chunkSize, fileInfo.size);
  const first = await readChunk(0, firstLength);
  const started = await fetch("https://content.dropboxapi.com/2/files/upload_session/start", {
    method: "POST",
    headers: { ...headers, "Dropbox-API-Arg": JSON.stringify({ close: false }) },
    body: first
  });
  if (!started.ok) throw new Error("Dropbox upload session start failed: " + started.status);
  const sessionId = (await started.json()).session_id;
  if (!sessionId) throw new Error("Dropbox upload session returned no session ID");

  let offset = firstLength;
  while (offset < fileInfo.size) {
    const length = Math.min(chunkSize, fileInfo.size - offset);
    const chunk = await readChunk(offset, length);
    const isLast = offset + length === fileInfo.size;
    const endpoint = isLast ? "finish" : "append_v2";
    const arg = isLast
      ? { cursor: { session_id: sessionId, offset }, commit: { path, mode: "add", autorename: false, mute: true } }
      : { cursor: { session_id: sessionId, offset }, close: false };
    const result = await fetch("https://content.dropboxapi.com/2/files/upload_session/" + endpoint, {
      method: "POST",
      headers: { ...headers, "Dropbox-API-Arg": JSON.stringify(arg) },
      body: chunk
    });
    if (!result.ok) throw new Error("Dropbox upload " + endpoint + " failed: " + result.status);
    if (isLast) {
      const uploaded = await result.json();
      if (!uploaded.path_display) throw new Error("Dropbox upload finish returned no committed path");
      console.log("Uploaded " + uploaded.path_display + " (" + fileInfo.size + " bytes)");
    }
    offset += length;
  }

  if (offset === fileInfo.size && fileInfo.size <= chunkSize) {
    const done = await fetch("https://content.dropboxapi.com/2/files/upload_session/finish", {
      method: "POST",
      headers: {
        ...headers,
        "Dropbox-API-Arg": JSON.stringify({
          cursor: { session_id: sessionId, offset },
          commit: { path, mode: "add", autorename: false, mute: true }
        })
      },
      body: new Uint8Array()
    });
    if (!done.ok) throw new Error("Dropbox upload finish failed: " + done.status);
    const uploaded = await done.json();
    if (!uploaded.path_display) throw new Error("Dropbox upload finish returned no committed path");
    console.log("Uploaded " + uploaded.path_display + " (" + fileInfo.size + " bytes)");
  }
} finally {
  await file.close();
}
