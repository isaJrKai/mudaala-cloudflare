const objects = {
  "root.txt": Buffer.from("root object"),
  "nested/child.txt": Buffer.from("nested object")
};
const ok = (data) => new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } });

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  if (url.pathname === "/storage/v1/bucket") {
    return ok([{ id: "test-bucket", name: "test-bucket", public: false, file_size_limit: 1048576, allowed_mime_types: ["text/plain"] }]);
  }
  if (url.pathname === "/storage/v1/object/list/test-bucket") {
    const body = JSON.parse(init.body);
    if (body.prefix === "") {
      return ok([
        { name: "nested", id: null, metadata: null },
        { name: "root.txt", id: "root-id", metadata: { size: objects["root.txt"].length, mimetype: "text/plain" } }
      ]);
    }
    if (body.prefix === "nested") {
      return ok([{ name: "child.txt", id: "child-id", metadata: { size: objects["nested/child.txt"].length, mimetype: "text/plain" } }]);
    }
    return ok([]);
  }
  if (url.pathname.startsWith("/storage/v1/object/test-bucket/")) {
    const key = decodeURIComponent(url.pathname.slice("/storage/v1/object/test-bucket/".length));
    const bytes = objects[key];
    if (!bytes) return new Response("not found", { status: 404 });
    return new Response(bytes, { status: 200 });
  }
  throw new Error("Unexpected mocked Storage endpoint: " + url.pathname);
};
