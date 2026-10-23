import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { onRequestDelete } from "../functions/api/courses/index.js";
import { REGISTER_PATH, SUPPLEMENT_LECTURE_ID } from "../functions/api/shared.js";

const EVENT_ID = "course-2024-ml";
const OTHER_EVENT_ID = "course-2025-ml";

function fixture(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  const migrations = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(migrations).filter((name) => name.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(new URL(name, migrations), "utf8"));
  }
  for (const [id, courseId, lectureNo] of [
    ["target-lecture", EVENT_ID, 1],
    ["target-archive", EVENT_ID, 0],
    ["other-lecture", OTHER_EVENT_ID, 1],
  ]) {
    sqlite.prepare(`INSERT INTO lectures
      (id, course_id, year, lecture_no, title, created_at, updated_at)
      VALUES (?, ?, '2026', ?, '講義', 'before', 'before')`).run(id, courseId, lectureNo);
  }
  const insertMaterial = (id, lectureId, fileKey, externalUrl = "") => {
    sqlite.prepare(`INSERT INTO materials
      (id, lecture_id, title, material_type, visibility, file_key, file_name,
       file_size, content_type, external_url, created_at, updated_at)
      VALUES (?, ?, '資料', ?, 'private', ?, ?, 1, ?, ?, 'before', 'before')`)
      .run(id, lectureId, externalUrl ? "url" : "pdf", fileKey, externalUrl || fileKey,
        externalUrl ? "text/uri-list" : "application/pdf", externalUrl);
  };
  insertMaterial("target-file", "target-lecture", "target.pdf");
  insertMaterial("target-duplicate", "target-lecture", "target.pdf");
  insertMaterial("target-shared", "target-lecture", "shared.pdf");
  insertMaterial("target-url", "target-lecture", "", "https://example.org/material");
  insertMaterial("archive-file", "target-archive", "archive.pdf");
  insertMaterial("other-file", "other-lecture", "other.pdf");
  insertMaterial("other-shared", "other-lecture", "shared.pdf");
  insertMaterial("supplement-file", SUPPLEMENT_LECTURE_ID, "supplement.pdf");
  sqlite.exec(`
    INSERT INTO material_paths VALUES ('/years/2024/slides.pdf', 'target-file');
    INSERT INTO material_paths VALUES ('/years/2025/slides.pdf', 'other-file');
    INSERT INTO access_logs
      (id, user_id, username, resource_type, resource_path, material_id,
       course_id, lecture_id, accessed_at)
    VALUES ('access-before', 'fixture-user', 'fixture', 'material', '/api/files/target-file',
      'target-file', 'course-2024-ml', 'target-lecture', 'before');
  `);

  const state = {
    failBatchAt: -1, failCleanup: false, failListRead: "", committed: false,
    batchCalls: 0, batchSql: [], beforeBatch: null,
  };
  const DB = {
    prepare(sql) {
      if (state.committed && (
        (state.failListRead === "courses" && sql.includes("FROM courses c")) ||
        (state.failListRead === "lectures" && sql.startsWith("SELECT * FROM lectures ORDER BY"))
      )) throw new Error("private list read diagnostic");
      const statement = sqlite.prepare(sql);
      let values = [];
      return {
        sql,
        bind(...parameters) { values = parameters; return this; },
        async first() { return statement.get(...values) || null; },
        async all() { return { results: statement.all(...values) }; },
        async run() { return statement.run(...values); },
        executeBatch() {
          if (/^\s*SELECT/.test(sql)) return { results: statement.all(...values) };
          return { results: [], meta: statement.run(...values) };
        },
      };
    },
    async batch(statements) {
      state.batchCalls++;
      state.batchSql = statements.map((statement) => statement.sql);
      if (state.beforeBatch) state.beforeBatch();
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((statement, index) => {
          if (index === state.failBatchAt) throw new Error("private database diagnostic");
          return statement.executeBatch();
        });
        sqlite.exec("COMMIT");
        state.committed = true;
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  const objects = new Set(["target.pdf", "archive.pdf", "shared.pdf", "other.pdf", "supplement.pdf"]);
  const deletedKeys = [];
  const env = {
    DB, TRAQ_CLIENT_ID: "fixture-client", ADMIN_TOKEN: "fixture-admin-token",
    MATERIALS_BUCKET: {
      async delete(fileKey) {
        deletedKeys.push(fileKey);
        assert.equal(sqlite.prepare("SELECT id FROM courses WHERE id = ?").get(EVENT_ID), undefined);
        if (state.failCleanup) throw new Error("private bucket diagnostic");
        objects.delete(fileKey);
      },
    },
  };
  const invoke = (payload = { id: EVENT_ID }, { auth = true, session = true, token = env.ADMIN_TOKEN, rawBody } = {}) =>
    onRequestDelete({
      env,
      data: session ? { authSession: { userId: "fixture-user" } } : {},
      request: new Request("https://ml-lecture.com/api/courses", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          ...(auth ? { "X-Register-Path": REGISTER_PATH, "X-Admin-Token": token } : {}),
        },
        body: rawBody ?? JSON.stringify(payload),
      }),
    });
  return { sqlite, state, objects, deletedKeys, invoke, insertMaterial };
}

test("event deletion requires a traQ session and administrator authorization", async (t) => {
  const f = fixture(t);
  for (const options of [{ auth: false }, { session: false }, { token: "wrong-token" }]) {
    const response = await f.invoke({ id: EVENT_ID }, options);
    assert.equal(response.status, 404);
  }
  assert.equal(f.state.batchCalls, 0);
  assert.deepEqual(f.deletedKeys, []);
  assert.ok(f.sqlite.prepare("SELECT id FROM courses WHERE id = ?").get(EVENT_ID));
});

test("invalid or missing event deletion targets do not mutate storage", async (t) => {
  const f = fixture(t);
  for (const payload of [{}, { id: "" }, null]) {
    const response = await f.invoke(payload);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /イベント/);
  }
  assert.equal((await f.invoke({}, { rawBody: "{" })).status, 400);
  const missing = await f.invoke({ id: "missing-event" });
  assert.equal(missing.status, 404);
  assert.match((await missing.json()).error, /イベント/);
  assert.equal(f.state.batchCalls, 0);
  assert.deepEqual(f.deletedKeys, []);
});

test("event deletion removes all child rows atomically and retains other events, supplements, aliases and logs", async (t) => {
  const f = fixture(t);
  const otherBefore = f.sqlite.prepare("SELECT * FROM courses WHERE id = ?").get(OTHER_EVENT_ID);
  const response = await f.invoke();
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.deletedId, EVENT_ID);
  assert.equal(result.fileCleanupPending, false);
  assert.equal(f.state.batchCalls, 1);
  assert.match(f.state.batchSql[0], /SELECT DISTINCT m\.file_key/);
  assert.match(f.state.batchSql[1], /^DELETE FROM materials/);
  assert.match(f.state.batchSql[2], /^DELETE FROM lectures/);
  assert.match(f.state.batchSql[3], /^DELETE FROM courses/);
  assert.equal(f.sqlite.prepare("SELECT id FROM courses WHERE id = ?").get(EVENT_ID), undefined);
  assert.deepEqual(f.sqlite.prepare("SELECT id FROM lectures WHERE course_id = ?").all(EVENT_ID), []);
  assert.deepEqual(f.sqlite.prepare("SELECT id FROM materials ORDER BY id").all().map((row) => row.id), ["other-file", "other-shared", "supplement-file"]);
  assert.deepEqual(f.sqlite.prepare("SELECT * FROM courses WHERE id = ?").get(OTHER_EVENT_ID), otherBefore);
  assert.deepEqual(result.courses.map((course) => course.id).sort(), [OTHER_EVENT_ID, "course-2026-python-basics"].sort());
  assert.deepEqual(result.lectures.map((lecture) => lecture.id), ["other-lecture"]);
  assert.deepEqual(result.supplementalMaterials.map((material) => material.id), ["supplement-file"]);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS count FROM material_paths").get().count, 2);
  assert.equal(f.sqlite.prepare("SELECT material_id FROM material_paths WHERE path = '/years/2024/slides.pdf'").get().material_id, "target-file");
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS count FROM access_logs").get().count, 1);
  assert.deepEqual(f.deletedKeys.sort(), ["archive.pdf", "target.pdf"]);
  assert.deepEqual([...f.objects].sort(), ["other.pdf", "shared.pdf", "supplement.pdf"]);
});

test("file cleanup inventory includes materials added before the deletion transaction", async (t) => {
  const f = fixture(t);
  f.objects.add("new.pdf");
  f.state.beforeBatch = () => f.insertMaterial("new-material", "target-lecture", "new.pdf");
  const response = await f.invoke();
  assert.equal(response.status, 200);
  assert.ok(f.deletedKeys.includes("new.pdf"));
  assert.equal(f.objects.has("new.pdf"), false);
  assert.equal(f.sqlite.prepare("SELECT id FROM materials WHERE id = 'new-material'").get(), undefined);
});

test("a failed deletion transaction rolls back child rows and never deletes R2 objects", async (t) => {
  const f = fixture(t);
  const before = f.sqlite.prepare("SELECT * FROM materials ORDER BY id").all();
  f.state.failBatchAt = 2;
  const response = await f.invoke();
  assert.equal(response.status, 500);
  const result = await response.json();
  assert.match(result.error, /イベントを削除できませんでした/);
  assert.doesNotMatch(JSON.stringify(result), /private database diagnostic/);
  assert.deepEqual(f.sqlite.prepare("SELECT * FROM materials ORDER BY id").all(), before);
  assert.ok(f.sqlite.prepare("SELECT id FROM lectures WHERE id = 'target-lecture'").get());
  assert.ok(f.sqlite.prepare("SELECT id FROM courses WHERE id = ?").get(EVENT_ID));
  assert.deepEqual(f.deletedKeys, []);
});

test("R2 cleanup failure reports successful event deletion with a pending cleanup flag", async (t) => {
  const f = fixture(t);
  f.state.failCleanup = true;
  const response = await f.invoke();
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.deletedId, EVENT_ID);
  assert.equal(result.fileCleanupPending, true);
  assert.ok(result.courses.every((course) => course.id !== EVENT_ID));
  assert.equal(f.sqlite.prepare("SELECT id FROM courses WHERE id = ?").get(EVENT_ID), undefined);
  assert.doesNotMatch(JSON.stringify(result), /private bucket diagnostic/);
  assert.deepEqual(f.deletedKeys.sort(), ["archive.pdf", "target.pdf"]);
  assert.equal(f.objects.has("target.pdf"), true);
});

test("a failed list refresh after commit still reports successful event deletion", async (t) => {
  for (const list of ["courses", "lectures"]) {
    await t.test(list, async (t) => {
      const f = fixture(t);
      f.state.failListRead = list;
      const response = await f.invoke();
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.deepEqual(result, { deletedId: EVENT_ID, fileCleanupPending: false, refreshRequired: true });
      assert.equal(f.sqlite.prepare("SELECT id FROM courses WHERE id = ?").get(EVENT_ID), undefined);
      assert.deepEqual(f.sqlite.prepare("SELECT id FROM lectures WHERE course_id = ?").all(EVENT_ID), []);
      assert.equal(f.sqlite.prepare("SELECT id FROM materials WHERE id = 'target-file'").get(), undefined);
      assert.deepEqual(f.deletedKeys.sort(), ["archive.pdf", "target.pdf"]);
      assert.doesNotMatch(JSON.stringify(result), /private list read diagnostic/);
    });
  }
});
