import assert from "node:assert/strict";
import test from "node:test";
import { fetchPublicJson, PublicRequestError, courseLabels, formatLectureNumber, formatLectureTitle } from "../assets/public-ui.js";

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

test("course metadata shows the start date and counts without a legacy end date", () => {
  assert.deepEqual(courseLabels({ startDate: "2026-09-14", endDate: "2026-12-01", lectureCount: 1, materialCount: 0 }), [
    "2026-09-14", "全1回", "資料 0件",
  ]);
});

test("course totals use registered lectures, including zero, instead of the former planned total", () => {
  assert.deepEqual(courseLabels({ totalLectures: 10, lectureCount: 2, materialCount: 4 }), [
    "全2回", "資料 4件",
  ]);
  assert.deepEqual(courseLabels({ totalLectures: 10, lectureCount: 0 }), [
    "全0回", "資料 0件",
  ]);
});

test("lecture numbers use one course format even when legacy individual labels exist", () => {
  const lecture = { lectureNo: 2, title: "勾配降下法" };
  assert.equal(formatLectureTitle(lecture), "第2回 勾配降下法");
  assert.equal(formatLectureTitle(lecture, { lectureNumberFormat: "epoch{n}" }), "epoch2 勾配降下法");
  assert.equal(formatLectureNumber({ lectureNo: 1 }, { lectureNumberFormat: "layer{n}" }), "layer1");
  assert.equal(formatLectureTitle({ ...lecture, displayLabel: "番外編 🌱" }, { lectureNumberFormat: "epoch{n}" }), "epoch2 勾配降下法");
  assert.equal(formatLectureTitle({ lectureNo: 1, title: "" }), "第1回");
  assert.equal(formatLectureNumber(lecture, { lectureNumberFormat: "{n} / {n}" }), "2 / 2");
  assert.equal(formatLectureNumber(lecture, { lectureNumberFormat: "" }), "");
  assert.equal(formatLectureTitle(lecture, { lectureNumberFormat: "" }), "勾配降下法");
  assert.equal(formatLectureTitle({ lectureNo: 1, title: "" }, { lectureNumberFormat: "" }), "講義");
});
