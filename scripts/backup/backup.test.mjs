import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const uploader = resolve("scripts/backup/dropbox-upload.mjs");
const mock = resolve("scripts/backup/tests/mock-dropbox-fetch.mjs");
const chunkSize = 8 * 1024 * 1024;

async function runUpload(size) {
  const dir = await mkdtemp(join(tmpdir(), "mudaala-backup-test-"));
  try {
    const archive = join(dir, "fixture.tar.gz.age");
    const resultFile = join(dir, "mock-result.json");
    await writeFile(archive, Buffer.alloc(size, 0x5a));
    const result = spawnSync(process.execPath, [
      "--import", mock, uploader, archive
    ], {
      encoding: "utf8",
      env: {
        ...process.env,
        DROPBOX_APP_KEY: "test-key",
        DROPBOX_APP_SECRET: "test-secret",
        DROPBOX_REFRESH_TOKEN: "test-refresh",
        DROPBOX_BACKUP_PATH: "/test-backups",
        MOCK_EXPECTED_SIZE: String(size),
        MOCK_RESULT_FILE: resultFile
      }
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const state = JSON.parse(await readFile(resultFile, "utf8"));
    assert.equal(state.uploaded, size);
    assert.deepEqual(state.errors, []);
    assert.equal(state.calls[0], "token");
    assert.equal(state.calls[1], "start");
    assert.equal(state.calls.at(-1), "finish");
    return state.calls;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("Dropbox uploader commits a single-chunk archive", async () => {
  const calls = await runUpload(1024);
  assert.deepEqual(calls, ["token", "start", "finish"]);
});

test("Dropbox uploader appends chunks and commits a multi-chunk archive", async () => {
  const calls = await runUpload(chunkSize * 2 + 17);
  assert.deepEqual(calls, ["token", "start", "append", "finish"]);
});
