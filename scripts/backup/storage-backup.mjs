import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { sep, dirname, resolve } from "node:path";

const base = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const root = resolve("backup/storage");
if (!base || !key) throw new Error("Missing Supabase storage credentials");

async function api(path, options = {}) {
  const r = await fetch(base + path, { ...options, headers: {
    apikey: key, Authorization: "Bearer " + key, ...(options.headers || {})
  }});
  if (!r.ok) throw new Error("Storage API failed: " + r.status + " " + path);
  return r;
}
const buckets = await (await api("/storage/v1/bucket")).json();
if (!Array.isArray(buckets) || buckets.length === 0) {
  throw new Error("Storage bucket listing was empty or invalid; refusing to create an incomplete backup");
}
const manifest = { createdAt: new Date().toISOString(), buckets: [], objects: [] };

async function walk(bucket, prefix) {
  let offset = 0;
  const limit = 100;
  while (true) {
    const entries = await (await api("/storage/v1/object/list/" + encodeURIComponent(bucket), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefix, limit, offset, sortBy: { column: "name", order: "asc" } })
    })).json();
    if (!Array.isArray(entries)) throw new Error("Invalid listing for " + bucket + "/" + prefix);
    for (const item of entries) {
      if (typeof item.name !== "string" || !item.name || item.name === "." || item.name === "..") {
        throw new Error("Invalid Storage listing entry in bucket " + bucket);
      }
      const objectPath = prefix ? prefix + "/" + item.name : item.name;
      if (item.id == null && item.metadata == null) {
        await walk(bucket, objectPath);
        continue;
      }
      const encoded = objectPath.split("/").map(encodeURIComponent).join("/");
      const response = await api("/storage/v1/object/" + encodeURIComponent(bucket) + "/" + encoded);
      const bucketRoot = resolve(root, bucket);
      const target = resolve(bucketRoot, objectPath);
      if (target !== bucketRoot && !target.startsWith(bucketRoot + sep)) {
        throw new Error("Unsafe object path encountered in bucket " + bucket);
      }
      await mkdir(dirname(target), { recursive: true });
      const bytes = Buffer.from(await response.arrayBuffer());
      if (Number.isFinite(item.metadata?.size) && bytes.length !== Number(item.metadata.size)) {
        throw new Error("Downloaded size mismatch for " + bucket + "/" + objectPath);
      }
      await writeFile(target, bytes, { flag: "wx" });
      manifest.objects.push({
        bucket, path: objectPath, bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        metadata: item.metadata || null,
        user_metadata: item.user_metadata || null,
        version: item.version || null,
        updated_at: item.updated_at || null,
        created_at: item.created_at || null,
        last_accessed_at: item.last_accessed_at || null
      });
    }
    offset += entries.length;
    if (entries.length < limit) break;
  }
}
for (const bucket of buckets) {
  if (typeof bucket.name !== "string" || !bucket.name) throw new Error("Invalid Storage bucket record");
  manifest.buckets.push({
    id: bucket.id, name: bucket.name, public: bucket.public,
    file_size_limit: bucket.file_size_limit, allowed_mime_types: bucket.allowed_mime_types
  });
  await walk(bucket.name, "");
}
if (manifest.objects.length === 0) {
  throw new Error("No Storage objects were exported; refusing to create an incomplete backup");
}
await mkdir("backup", { recursive: true });
await writeFile("backup/storage-manifest.json", JSON.stringify(manifest, null, 2));
console.log("Storage backup complete: " + manifest.buckets.length + " buckets; " + manifest.objects.length + " objects");
