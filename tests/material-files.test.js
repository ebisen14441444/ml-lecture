import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { serveMaterial } from "../functions/material-files.js";
import { onRequestGet, onRequestHead } from "../functions/api/files/[id].js";

const material = {
  id: "test-pdf", lecture_id: "lecture-1", course_id: "course-1",
  visibility: "public", course_visibility: "public", external_url: "",
  file_key: "fixture.pdf", file_name: "講義資料.pdf", content_type: "application/pdf",
};

test("material serving preserves the waitUntil receiver and logs the requested legacy path", async () => {
  const logged = [];
  const promises = [];
  const context = {
    request: new Request("https://example.test/years/2024/ch01/lecture.pdf"),
    data: { authSession: { userId: "test-user", username: "tester" } },
    env: {
      DB: { prepare() { return { bind(...values) { logged.push(values); return this; }, async run() {} }; } },
      MATERIALS_BUCKET: { async get() { return { body: "pdf", size: 3 }; } },
    },
    waitUntil(promise) { assert.equal(this, context); promises.push(promise); },
  };
  const response = await serveMaterial(context, material);
  await Promise.all(promises);
  assert.equal(await response.text(), "pdf");
  assert.equal(logged.length, 1);
  assert.equal(logged[0][4], "/years/2024/ch01/lecture.pdf");
  assert.equal(logged[0][5], material.id);
});

test("API GET and HEAD retain the original context and HEAD does not fetch an object body", async () => {
  const calls = [];
  const context = {
    request: new Request("https://example.test/api/files/test-pdf", { method: "HEAD", headers: { Range: "bytes=0-1" } }),
    params: { id: material.id }, data: { authSession: { userId: "test-user" } },
    env: {
      DB: { prepare(sql) {
        return { bind() { return this; }, async first() { return material; }, async run() { assert.match(sql, /access_logs/); } };
      } },
      MATERIALS_BUCKET: {
        async get() { calls.push("get"); return { body: "pdf", size: 3 }; },
        async head() { calls.push("head"); return { size: 3 }; },
      },
    },
    waitUntil(promise) { assert.equal(this, context); calls.push("waitUntil"); return promise; },
  };
  const head = await onRequestHead(context);
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("Content-Length"), "3");
  assert.equal(head.headers.get("Content-Range"), null);
  assert.equal(await head.text(), "");
  assert.deepEqual(calls, ["waitUntil", "head"]);
  context.request = new Request("https://example.test/api/files/test-pdf");
  const get = await onRequestGet(context);
  assert.equal(await get.text(), "pdf");
  assert.equal(calls.at(-1), "get");
});

test("private HEAD and range requests are denied before bucket reads or access logging", async () => {
  for (const method of ["GET", "HEAD"]) {
    const response = await serveMaterial({
      request: new Request("https://example.test/years/2024/private.pdf", { method, headers: { Range: "bytes=0-1" } }),
      data: { authSession: { userId: "student" } },
      env: {
        TRAQ_CLIENT_ID: "test-client", ADMIN_TOKEN: "test-admin-token",
        DB: { prepare() { throw new Error("Unauthorized database access"); } },
        MATERIALS_BUCKET: { get() { throw new Error("Unauthorized R2 access"); }, head() { throw new Error("Unauthorized R2 access"); } },
      },
    }, { ...material, course_visibility: "private" });
    assert.equal(response.status, 404);
    if (method === "HEAD") assert.equal(await response.text(), "");
  }
});

test("a version change between metadata and a ranged read falls back to a complete fresh response", async () => {
  const calls = [];
  const oldMetadata = { size: 6, etag: "old", httpEtag: '"old"' };
  const newMetadata = { size: 3, etag: "new", httpEtag: '"new"' };
  const response = await serveMaterial({
    request: new Request("https://example.test/api/files/test-pdf", { headers: { Range: "bytes=3-5", "If-Range": '"old"' } }),
    env: { MATERIALS_BUCKET: {
      async head() { return oldMetadata; },
      async get(key, options) {
        calls.push(options);
        return options ? newMetadata : { ...newMetadata, body: "new" };
      },
    } },
  }, material);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Length"), "3");
  assert.equal(response.headers.get("Content-Range"), null);
  assert.equal(response.headers.get("ETag"), '"new"');
  assert.equal(await response.text(), "new");
  assert.deepEqual(calls[0], { range: { offset: 3, length: 3 }, onlyIf: { etagMatches: "old" } });
  assert.equal(calls[1], undefined);
});

test("R2 runtime serves complete, HEAD, range and If-Range PDF responses", { timeout: 30000 }, async (t) => {
  const bundled = await build({
    stdin: {
      contents: `import { serveMaterial } from './functions/material-files.js';
        const material = ${JSON.stringify(material)};
        export default { fetch(request, env, ctx) {
          const row = new URL(request.url).pathname === '/empty.pdf' ? { ...material, file_key: 'empty.pdf' } : material;
          return serveMaterial({ request, env, waitUntil(promise) { ctx.waitUntil(promise); } }, row);
        } };`,
      resolveDir: process.cwd(),
    },
    bundle: true, write: false, format: "esm", platform: "browser", logLevel: "silent",
  });
  const mf = new Miniflare({
    modules: true, script: bundled.outputFiles[0].text,
    compatibilityDate: "2026-05-01", r2Buckets: ["MATERIALS_BUCKET"],
    host: "127.0.0.1", port: 0,
  });
  t.after(() => mf.dispose());
  const bucket = await mf.getR2Bucket("MATERIALS_BUCKET");
  const pdf = "%PDF-1.4\n0123456789abcdefghijklmnopqrstuvwxyz\n%%EOF\n";
  const uploaded = await bucket.put("fixture.pdf", pdf, { httpMetadata: { contentType: "application/pdf" } });
  await bucket.put("empty.pdf", "");
  const request = (headers = {}, method = "GET", path = "/years/2024/ch01/lecture.pdf") =>
    mf.dispatchFetch(`https://example.test${path}`, { method, headers });

  await t.test("full PDF streams with its total size and validators", async () => {
    const response = await request();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Content-Length"), String(pdf.length));
    assert.equal(response.headers.get("Accept-Ranges"), "bytes");
    assert.equal(response.headers.get("ETag"), uploaded.httpEtag);
    assert.equal(response.headers.get("Last-Modified"), uploaded.uploaded.toUTCString());
    assert.match(response.headers.get("Cache-Control"), /no-store/);
    assert.match(response.headers.get("Content-Disposition"), /filename\*=UTF-8''/);
    assert.equal(await response.text(), pdf);
  });

  await t.test("HEAD returns full metadata and no body, ignoring Range", async () => {
    const response = await request({ Range: "bytes=0-3" }, "HEAD");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Content-Length"), String(pdf.length));
    assert.equal(response.headers.get("Content-Range"), null);
    assert.equal(await response.text(), "");
  });

  for (const [range, start, end] of [
    ["bytes=0-3", 0, 3], ["bytes=9-", 9, pdf.length - 1],
    ["bytes=-5", pdf.length - 5, pdf.length - 1],
    ["bytes=3-9999999999999999999999", 3, pdf.length - 1],
    ["bytes=-9999999999999999999999", 0, pdf.length - 1],
  ]) {
    await t.test(range, async () => {
      const response = await request({ Range: range });
      assert.equal(response.status, 206);
      assert.equal(response.headers.get("Content-Length"), String(end - start + 1));
      assert.equal(response.headers.get("Content-Range"), `bytes ${start}-${end}/${pdf.length}`);
      assert.equal(await response.text(), pdf.slice(start, end + 1));
    });
  }

  for (const range of ["bytes=999-", "bytes=-0", "bytes=9-3", "bytes=999999999999999999999-"]) {
    await t.test(`unsatisfiable ${range}`, async () => {
      const response = await request({ Range: range });
      assert.equal(response.status, 416);
      assert.equal(response.headers.get("Content-Range"), `bytes */${pdf.length}`);
      assert.equal(response.headers.get("Content-Length"), "0");
      assert.equal(await response.text(), "");
    });
  }

  for (const range of ["bytes=0-1,5-6", "items=0-1", "bytes=bad", "bytes=-"]) {
    await t.test(`ignored ${range}`, async () => {
      const response = await request({ Range: range });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("Content-Range"), null);
      assert.equal(await response.text(), pdf);
    });
  }

  for (const validator of [uploaded.httpEtag, uploaded.uploaded.toUTCString()]) {
    await t.test(`matching If-Range ${validator}`, async () => {
      const response = await request({ Range: "bytes=0-3", "If-Range": validator });
      assert.equal(response.status, 206);
      assert.equal(await response.text(), pdf.slice(0, 4));
    });
  }
  for (const validator of ['"different"', `W/${uploaded.httpEtag}`, "Wed, 01 Jan 2020 00:00:00 GMT", "Wed, 01 Jan 2031 00:00:00 GMT", "invalid"]) {
    await t.test(`nonmatching If-Range ${validator}`, async () => {
      const response = await request({ Range: "bytes=0-3", "If-Range": validator });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("Content-Range"), null);
      assert.equal(await response.text(), pdf);
    });
  }
  await t.test("a range on an empty object is unsatisfiable", async () => {
    const response = await request({ Range: "bytes=0-" }, "GET", "/empty.pdf");
    assert.equal(response.status, 416);
    assert.equal(response.headers.get("Content-Range"), "bytes */0");
  });
});
