import { writeFileSync } from "node:fs";

const expected = Number(process.env.MOCK_EXPECTED_SIZE);
const state = { uploaded: 0, calls: [], errors: [] };
const ok = (data) => new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } });

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  const bodyLength = init.body == null || init.body instanceof URLSearchParams ? 0 : Buffer.from(init.body).length;
  if (url.pathname === "/oauth2/token") {
    state.calls.push("token");
    return ok({ access_token: "mock-access-token" });
  }
  if (url.pathname.endsWith("/upload_session/start")) {
    state.calls.push("start");
    state.uploaded += bodyLength;
    return ok({ session_id: "mock-session" });
  }
  const arg = JSON.parse(init.headers["Dropbox-API-Arg"]);
  if (url.pathname.endsWith("/upload_session/append_v2")) {
    state.calls.push("append");
    if (arg.cursor.offset !== state.uploaded) state.errors.push("append offset mismatch");
    state.uploaded += bodyLength;
    return new Response(null, { status: 200 });
  }
  if (url.pathname.endsWith("/upload_session/finish")) {
    state.calls.push("finish");
    if (arg.cursor.offset !== state.uploaded) state.errors.push("finish offset mismatch");
    state.uploaded += bodyLength;
    if (state.uploaded !== expected) state.errors.push("uploaded byte count mismatch");
    return ok({ path_display: arg.commit.path });
  }
  throw new Error("Unexpected mocked Dropbox endpoint: " + url.pathname);
};

process.on("exit", () => {
  if (process.env.MOCK_RESULT_FILE) writeFileSync(process.env.MOCK_RESULT_FILE, JSON.stringify(state));
});
