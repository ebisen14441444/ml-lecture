import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

test("the 2026 link repair routes the affected course to its lecture list without changing other links", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("CREATE TABLE courses (id TEXT PRIMARY KEY, year TEXT, href TEXT, updated_at TEXT)");
  const targetId = "0afbb903-f109-4551-b6d7-61130bba7853";
  const insert = db.prepare("INSERT INTO courses VALUES (?, ?, ?, 'before')");
  insert.run(targetId, "2026", "/year/2026");
  insert.run("archive-2025", "2025", "/years/2025/");
  insert.run("custom", "2026", "https://example.org/course");
  const sql = readFileSync(new URL("../migrations/0010_fix_2026_course_link.sql", import.meta.url), "utf8");
  db.exec(sql);
  const target = db.prepare("SELECT * FROM courses WHERE id = ?").get(targetId);
  assert.equal(target.href, "");
  assert.notEqual(target.updated_at, "before");
  assert.deepEqual(db.prepare("SELECT href, updated_at FROM courses WHERE id != ? ORDER BY id").all(targetId).map((row) => ({ ...row })), [
    { href: "/years/2025/", updated_at: "before" },
    { href: "https://example.org/course", updated_at: "before" },
  ]);
  db.exec(sql);
  assert.equal(db.prepare("SELECT updated_at FROM courses WHERE id = ?").get(targetId).updated_at, target.updated_at);
});
