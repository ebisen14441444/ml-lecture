import assert from "node:assert/strict";
import test from "node:test";
import { fetchPublicJson, PublicRequestError, courseLabels } from "../assets/public-ui.js";

test("empty public lists remain empty instead of falling back to old courses", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json([]));
  assert.deepEqual(await fetchPublicJson("/api/public/courses"), []);
});

test("expired sessions and missing courses stay distinguishable for recovery actions", async (t) => {
  for (const status of [401, 404, 503]) {
    const mock = t.mock.method(globalThis, "fetch", async () => new Response("not JSON", { status }));
    await assert.rejects(fetchPublicJson("/api/public/course?id=example"), (error) => {
      assert.ok(error instanceof PublicRequestError);
      assert.equal(error.status, status);
      return true;
    });
    mock.mock.restore();
  }
});

test("failed connections and invalid JSON produce a usable error without leaking parser details", async (t) => {
  for (const response of [() => { throw new TypeError("Failed to fetch"); }, () => new Response("<!doctype html>")]) {
    const mock = t.mock.method(globalThis, "fetch", response);
    await assert.rejects(fetchPublicJson("/api/public/courses"), (error) => {
      assert.ok(error instanceof PublicRequestError);
      assert.match(error.message, /再試行/);
      assert.doesNotMatch(error.message, /Unexpected|Failed to fetch/);
      return true;
    });
    mock.mock.restore();
  }
});

test("stalled requests are aborted so users can retry", async (t) => {
  t.mock.method(globalThis, "fetch", (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }));
  await assert.rejects(fetchPublicJson("/api/public/courses", { timeoutMs: 10 }), /読み込みに時間/);
});

test("course metadata keeps partial dates and renders counts in Japanese", () => {
  assert.deepEqual(courseLabels({ startDate: "2026-09-14", lectureCount: 1, materialCount: 0 }), [
    "2026-09-14 〜", "講義 1件", "資料 0件",
  ]);
});
