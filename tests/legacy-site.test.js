import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

import worker from "../legacy-site/public/_worker.js";

test("legacy pages, direct files and APIs all redirect with their path and query", async () => {
  for (const path of [
    "/",
    "/course?id=course-2025-ml",
    "/years/2025/document/ml5.pdf?download=1",
    "/years/2025/document/%E6%BC%94%E7%BF%92.ipynb",
    "/api/public/courses",
    "/api/files/material-id?resolve=1",
    "/api/auth/callback?code=example&state=example",
    "/assets/site.css",
    "/_worker.js",
    "/not-found?tag=a&tag=b&encoded=%2F%3F&space=a+b",
  ]) {
    const response = await worker.fetch(new Request(`https://ml-lecture.pages.dev${path}`));
    assert.equal(response.status, 302, path);
    assert.equal(response.headers.get("Location"), `https://ml-lecture.com${path}`, path);
    assert.equal(await response.text(), "", path);
    assert.equal(response.headers.get("Cache-Control"), "no-store", path);
  }
});

test("paths and redirect-like queries cannot override the fixed destination origin", async () => {
  for (const path of [
    "//outside.example/path",
    "/%2F%2Foutside.example/path",
    "/%5C%5Coutside.example/path",
    "/https://outside.example/path",
    "/?url=https://outside.example&redirect_to=//outside.example",
  ]) {
    const request = new Request(`https://old-hash.ml-lecture.pages.dev${path}`, {
      headers: {
        Host: "outside.example",
        "X-Forwarded-Host": "outside.example",
        Forwarded: "host=outside.example;proto=http",
      },
    });
    const response = await worker.fetch(request, { SITE_ORIGIN: "https://outside.example" });
    const target = new URL(response.headers.get("Location"));
    assert.equal(target.origin, "https://ml-lecture.com", path);
    assert.equal(target.pathname, new URL(request.url).pathname, path);
    assert.equal(target.search, new URL(request.url).search, path);
  }
});

test("redirect does not read uploads, access bindings or fetch old content", async (t) => {
  t.mock.method(globalThis, "fetch", () => assert.fail("must not fetch any content"));
  const env = new Proxy({}, { get: () => assert.fail("must not access bindings") });
  for (const method of ["GET", "HEAD", "POST", "PUT", "DELETE", "OPTIONS"]) {
    const request = new Request("https://ml-lecture.pages.dev/api/materials?id=example", {
      method,
      ...(["POST", "PUT"].includes(method) ? { body: "old upload body" } : {}),
    });
    const response = await worker.fetch(request, env);
    assert.equal(response.status, 302, method);
    assert.equal(request.bodyUsed, false, method);
    assert.equal(response.body, null, method);
    assert.equal(response.headers.get("Location"), "https://ml-lecture.com/api/materials?id=example");
  }
});

test("legacy deployment contains only the worker and all-path routing, without storage bindings", async () => {
  const directory = new URL("../legacy-site/public/", import.meta.url);
  assert.deepEqual((await readdir(directory)).sort(), ["_routes.json", "_worker.js"]);
  const routes = JSON.parse(await readFile(new URL("_routes.json", directory), "utf8"));
  assert.deepEqual(routes, { version: 1, include: ["/*"], exclude: [] });

  const config = JSON.parse(await readFile(new URL("../legacy-site/wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(config.name, "ml-lecture");
  assert.equal(config.pages_build_output_dir, "./public");
  for (const binding of ["d1_databases", "r2_buckets", "kv_namespaces", "services", "vars"]) {
    assert.equal(config[binding], undefined, binding);
  }
});
