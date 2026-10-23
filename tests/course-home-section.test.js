import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import {
  onRequestGet as getAdminCourses,
  onRequestPost as createCourse,
  onRequestPut as updateCourse,
} from "../functions/api/courses/index.js";
import { onRequestGet as getPublicCourses } from "../functions/api/public/courses.js";
import { onRequestGet as getPublicCourse } from "../functions/api/public/course.js";
import { REGISTER_PATH, toCourse } from "../functions/api/shared.js";

const WEEKLY_ID = "0afbb903-f109-4551-b6d7-61130bba7853";
const KAGGLE_ID = "f9325946-6d28-48b3-8486-efda35403416";
const courseInput = {
  year: "2026", title: "Fixture event", startDate: "2026-10-01",
  visibility: "public", lectureNumberFormat: "epoch{n}",
};

function fixture(t, beforeHomeSectionMigration = () => {}) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  const migrations = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(migrations).filter((name) => name.endsWith(".sql")).sort()) {
    if (name === "0011_course_home_section.sql") beforeHomeSectionMigration(sqlite);
    sqlite.exec(readFileSync(new URL(name, migrations), "utf8"));
  }
  const DB = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      let values = [];
      return {
        bind(...parameters) { values = parameters; return this; },
        async first() { return statement.get(...values) || null; },
        async all() { return { results: statement.all(...values) }; },
        async run() { return statement.run(...values); },
      };
    },
  };
  const env = { DB, TRAQ_CLIENT_ID: "fixture-client", ADMIN_TOKEN: "fixture-token" };
  const invoke = (handler, method = "GET", payload, search = "") => handler({
    env,
    data: { authSession: { userId: "fixture-user" } },
    request: new Request(`https://ml-lecture.com/api/courses${search}`, {
      method,
      headers: {
        "Content-Type": "application/json", "X-Register-Path": REGISTER_PATH,
        "X-Admin-Token": env.ADMIN_TOKEN,
      },
      ...(method === "GET" ? {} : { body: JSON.stringify(payload) }),
    }),
  });
  return { sqlite, invoke };
}

async function addCourse(f, fields = {}) {
  const response = await f.invoke(createCourse, "POST", { ...courseInput, ...fields });
  assert.equal(response.status, 201, await response.clone().text());
  return (await response.json()).course;
}

test("home placement is explicit, defaults to archive, and is retained when omitted during editing", async (t) => {
  const f = fixture(t);
  const archived = await addCourse(f, { title: "Weekly ML Club" });
  assert.equal(archived.homeSection, "archive");
  const event = await addCourse(f, { homeSection: "event", title: "2024 materials", year: "2024", startDate: "2024-01-01" });
  assert.equal(event.homeSection, "event");
  assert.equal(f.sqlite.prepare("SELECT home_section FROM courses WHERE id = ?").get(event.id).home_section, "event");
  const retained = await f.invoke(updateCourse, "PUT", { ...courseInput, id: event.id, title: "Edited event" });
  assert.equal(retained.status, 200);
  assert.equal((await retained.json()).course.homeSection, "event");
  const moved = await f.invoke(updateCourse, "PUT", { ...courseInput, id: event.id, homeSection: "archive" });
  assert.equal(moved.status, 200);
  assert.equal((await moved.json()).course.homeSection, "archive");
  const restored = await f.invoke(updateCourse, "PUT", { ...courseInput, id: archived.id, homeSection: "event" });
  assert.equal(restored.status, 200);
  assert.equal((await restored.json()).course.homeSection, "event");
  assert.equal(toCourse({}).homeSection, "archive");
});

test("invalid placement values are rejected without conversion or fallback", async (t) => {
  const f = fixture(t);
  const existing = await addCourse(f, { homeSection: "event" });
  const before = f.sqlite.prepare("SELECT * FROM courses WHERE id = ?").get(existing.id);
  const countBefore = f.sqlite.prepare("SELECT COUNT(*) AS count FROM courses").get().count;
  for (const homeSection of [null, "", 0, 1, true, false, [], {}, ["event"], "Event", "event ", " archive", "current"]) {
    for (const [handler, method] of [[createCourse, "POST"], [updateCourse, "PUT"]]) {
      const response = await f.invoke(handler, method, { ...courseInput, id: existing.id, homeSection });
      assert.equal(response.status, 400, JSON.stringify(homeSection));
      assert.equal((await response.json()).error, "表示先を選択してください。");
    }
  }
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS count FROM courses").get().count, countBefore);
  assert.deepEqual(f.sqlite.prepare("SELECT * FROM courses WHERE id = ?").get(existing.id), before);
});

test("home placement is returned by admin and public APIs without changing visibility rules", async (t) => {
  const f = fixture(t);
  const expected = new Map();
  for (const homeSection of ["event", "archive"]) {
    for (const visibility of ["public", "unlisted", "private"]) {
      const course = await addCourse(f, { homeSection, visibility, title: `${homeSection} ${visibility}` });
      expected.set(course.id, { homeSection, visibility });
    }
  }
  const admin = (await (await f.invoke(getAdminCourses)).json()).courses;
  const visible = await (await f.invoke(getPublicCourses)).json();
  for (const [id, { homeSection, visibility }] of expected) {
    assert.equal(admin.find((course) => course.id === id).homeSection, homeSection);
    assert.equal(visible.some((course) => course.id === id), visibility === "public");
    const detailResponse = await f.invoke(getPublicCourse, "GET", undefined, `?id=${encodeURIComponent(id)}`);
    assert.equal(detailResponse.status, visibility === "private" ? 404 : 200);
    if (detailResponse.ok) assert.equal((await detailResponse.json()).course.homeSection, homeSection);
  }
  for (const course of visible) {
    assert.equal(course.homeSection, expected.get(course.id)?.homeSection ?? "archive");
  }
});

test("home placement migration changes only the two identified events and preserves existing content", (t) => {
  let beforeCourses;
  let beforeLectures;
  let beforeMaterials;
  const f = fixture(t, (sqlite) => {
    const insert = sqlite.prepare(`INSERT INTO courses
      (id, year, title, description, href, visibility, created_at, updated_at,
       start_date, total_lectures, lecture_number_format)
      VALUES (?, '2026', ?, 'keep description', '/years/2024/', 'unlisted',
       'before', 'before', '2026-10-01', 99, 'epoch{n}')`);
    insert.run(WEEKLY_ID, "Weekly ML Club");
    insert.run(KAGGLE_ID, "kaggle班集会");
    insert.run("same-title-different-id", "Weekly ML Club");
    sqlite.prepare(`INSERT INTO lectures
      (id, course_id, year, lecture_no, title, created_at, updated_at, display_label)
      VALUES ('preserved-lecture', ?, '2026', 7, 'Preserved lecture', 'before', 'before', 'legacy')`).run(WEEKLY_ID);
    sqlite.exec(`INSERT INTO materials
      (id, lecture_id, title, material_type, visibility, file_key, file_name,
       file_size, content_type, created_at, updated_at)
      VALUES ('preserved-material', 'preserved-lecture', 'Preserved file', 'pdf', 'private',
       'preserve.pdf', 'preserve.pdf', 123, 'application/pdf', 'before', 'before')`);
    beforeCourses = sqlite.prepare("SELECT * FROM courses ORDER BY id").all().map((row) => ({ ...row }));
    beforeLectures = sqlite.prepare("SELECT * FROM lectures ORDER BY id").all();
    beforeMaterials = sqlite.prepare("SELECT * FROM materials ORDER BY id").all();
  });
  const after = f.sqlite.prepare("SELECT * FROM courses ORDER BY id").all();
  assert.deepEqual(after.map(({ home_section, ...row }) => row), beforeCourses);
  assert.deepEqual(after.filter((row) => row.home_section === "event").map((row) => row.id).sort(), [WEEKLY_ID, KAGGLE_ID].sort());
  assert.ok(after.filter((row) => ![WEEKLY_ID, KAGGLE_ID].includes(row.id)).every((row) => row.home_section === "archive"));
  assert.deepEqual(f.sqlite.prepare("SELECT * FROM lectures ORDER BY id").all(), beforeLectures);
  assert.deepEqual(f.sqlite.prepare("SELECT * FROM materials ORDER BY id").all(), beforeMaterials);
  assert.throws(() => f.sqlite.prepare("UPDATE courses SET home_section = 'unknown'").run(), /CHECK constraint failed/);
  assert.throws(() => f.sqlite.prepare("UPDATE courses SET home_section = NULL").run(), /NOT NULL constraint failed/);
});

test("the placement migration requires the expected title as well as the target ID", (t) => {
  const f = fixture(t, (sqlite) => {
    sqlite.prepare(`INSERT INTO courses
      (id, year, title, visibility, created_at, updated_at)
      VALUES (?, '2026', 'Renamed event', 'public', 'before', 'before')`).run(WEEKLY_ID);
  });
  assert.equal(f.sqlite.prepare("SELECT home_section FROM courses WHERE id = ?").get(WEEKLY_ID).home_section, "archive");
});
