import { readFile, stat } from "node:fs/promises";
const filePath = process.argv[2];
if (!filePath) throw new Error("Encrypted archive path required");
const { DROPBOX_APP_KEY: appKey, DROPBOX_APP_SECRET: appSecret, DROPBOX_REFRESH_TOKEN: refreshToken } = process.env;
const destination = process.env.DROPBOX_BACKUP_PATH || "/Mudaala Production Backups";
if (!appKey || !appSecret || !refreshToken) throw new Error("Missing Dropbox OAuth credentials");
const tokenResponse = await fetch("https://api.dropbox.com/oauth2/token", {
  method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: appKey, client_secret: appSecret })
});
if (!tokenResponse.ok) throw new Error("Dropbox token refresh failed: " + tokenResponse.status);
const token = (await tokenResponse.json()).access_token;
const bytes = await readFile(filePath);
const fileInfo = await stat(filePath);
const filename = filePath.split(/[\\/]/).pop();
const normalizedDestination = destination.endsWith("/") ? destination.slice(0, -1) : destination;
const path = normalizedDestination + "/" + filename;
const headers = { Authorization: "Bearer " + token, "Content-Type": "application/octet-stream" };
const chunkSize = 8 * 1024 * 1024;
const first = bytes.subarray(0, Math.min(chunkSize, bytes.length));
const started = await fetch("https://content.dropboxapi.com/2/files/upload_session/start", {
  method: "POST", headers: { ...headers, "Dropbox-API-Arg": JSON.stringify({ close: false }) }, body: first
});
if (!started.ok) throw new Error("Dropbox upload session start failed: " + started.status);
const sessionId = (await started.json()).session_id;
let offset = first.length;
if (offset === bytes.length) {
  const done = await fetch("https://content.dropboxapi.com/2/files/upload_session/finish", {
    method: "POST",
    headers: { ...headers, "Dropbox-API-Arg": JSON.stringify({ cursor: { session_id: sessionId, offset }, commit: { path, mode: "add", autorename: false, mute: true } }) },
    body: new Uint8Array()
  });
  if (!done.ok) throw new Error("Dropbox upload finish failed: " + done.status);
  console.log("Uploaded " + (await done.json()).path_display + " (" + fileInfo.size + " bytes)");
} else {
  while (offset < bytes.length) {
    const end = Math.min(offset + chunkSize, bytes.length);
    const chunk = bytes.subarray(offset, end);
    const isLast = end === bytes.length;
    const endpoint = isLast ? "finish" : "append_v2";
    const arg = isLast
      ? { cursor: { session_id: sessionId, offset }, commit: { path, mode: "add", autorename: false, mute: true } }
      : { cursor: { session_id: sessionId, offset }, close: false };
    const result = await fetch("https://content.dropboxapi.com/2/files/upload_session/" + endpoint, {
      method: "POST", headers: { ...headers, "Dropbox-API-Arg": JSON.stringify(arg) }, body: chunk
    });
    if (!result.ok) throw new Error("Dropbox upload " + endpoint + " failed: " + result.status);
    if (isLast) console.log("Uploaded " + (await result.json()).path_display + " (" + fileInfo.size + " bytes)");
    offset = end;
  }
}
