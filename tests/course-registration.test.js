import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import {
  onRequestPost as createCourse,
  onRequestPut as updateCourse,
} from "../functions/api/courses/index.js";
import {
  onRequestPost as createLecture,
  onRequestPut as updateLecture,
} from "../functions/api/lectures/index.js";
import {
  getCourse,
  getPublicCourseWithLectures,
  listCourses,
  listLecturesWithMaterials,
  REGISTER_PATH,
  toCourse,
  toLecture,
} from "../functions/api/shared.js";

const courseInput = {
  year: "2026",
  title: "機械学習講習会",
  startDate: "2026-10-01",
  endDate: "2026-12-01",
  visibility: "public",
};
const lectureInput = {
  lectureNo: 1,
  title: "導入",
  lectureDate: "2026-10-01",
};

function fixture(t, beforeNumberingMigration = () => {}) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  const migrations = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(migrations).filter((name) => name.endsWith(".sql")).sort()) {
    if (name === "0008_lecture_numbering.sql") beforeNumberingMigration(sqlite);
    sqlite.exec(readFileSync(new URL(name, migrations), "utf8"));
  }
  const DB = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      let values = [];
      return {
        bind(...parameters) {
          values = parameters;
          return this;
        },
        async first() { return statement.get(...values) || null; },
        async all() { return { results: statement.all(...values) }; },
        async run() { return statement.run(...values); },
      };
    },
  };
  const env = { DB, TRAQ_CLIENT_ID: "test-client", ADMIN_TOKEN: "test-admin-token" };
  const invoke = (handler, method, payload) => handler({
    env,
    data: { authSession: { userId: "test-user" } },
    request: new Request("https://ml-lecture.com/api/test", {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Register-Path": REGISTER_PATH,
        "X-Admin-Token": env.ADMIN_TOKEN,
      },
      body: JSON.stringify(payload),
    }),
  });
  return { sqlite, DB, invoke };
}

async function addCourse(f, payload = {}) {
  const response = await f.invoke(createCourse, "POST", { ...courseInput, ...payload });
  assert.equal(response.status, 201, await response.clone().text());
  return (await response.json()).course;
}

async function addLecture(f, courseId, payload = {}) {
  const response = await f.invoke(createLecture, "POST", { ...lectureInput, courseId, ...payload });
  assert.equal(response.status, 201, await response.clone().text());
  return (await response.json()).lecture;
}

test("numbering migration preserves existing courses and derives counts without archive or material duplication", async (t) => {
  const f = fixture(t, (sqlite) => {
    sqlite.exec(`
      INSERT INTO lectures
        (id, course_id, year, lecture_no, title, created_at, updated_at)
      VALUES
        ('legacy-archive', 'course-2024-ml', '2024', 0, 'アーカイブ', 'before', 'before'),
        ('legacy-one', 'course-2024-ml', '2024', 2, '既存講義', 'before', 'before'),
        ('legacy-two', 'course-2024-ml', '2024', 7, '既存講義2', 'before', 'before');
      UPDATE courses SET total_lectures = 99 WHERE id = 'course-2024-ml';
      INSERT INTO materials
        (id, lecture_id, title, material_type, visibility, file_key, file_name,
         file_size, content_type, created_at, updated_at)
      VALUES
        ('one-pdf', 'legacy-one', 'PDF', 'pdf', 'public', 'one.pdf', 'one.pdf', 1, 'application/pdf', 'before', 'before'),
        ('one-notebook', 'legacy-one', 'Notebook', 'notebook', 'private', 'one.json', 'one.json', 1, 'application/json', 'before', 'before');
    `);
  });

  const stored = f.sqlite.prepare("SELECT * FROM courses WHERE id = 'course-2024-ml'").get();
  assert.equal(stored.lecture_number_format, "第{n}回");
  assert.equal(stored.total_lectures, 99);
  const legacyLecture = f.sqlite.prepare("SELECT * FROM lectures WHERE id = 'legacy-one'").get();
  assert.equal(legacyLecture.display_label, "");
  assert.equal(legacyLecture.updated_at, "before");
  for (const includePrivate of [false, true]) {
    const course = (await listCourses(f.DB, { includePrivate })).find((course) => course.id === stored.id);
    assert.equal(course.totalLectures, 2);
    assert.equal(course.lectureCount, 2);
    assert.equal(course.lectureNumberFormat, "第{n}回");
  }
  const publicCourse = await getPublicCourseWithLectures(f.DB, stored.id);
  assert.equal(publicCourse.course.totalLectures, 2);
  assert.deepEqual(publicCourse.lectures.map((lecture) => lecture.lectureNo), [2, 7]);
  assert.deepEqual(publicCourse.lectures.map((lecture) => lecture.displayLabel), ["", ""]);
  assert.equal(toCourse({ total_lectures: 99 }).totalLectures, 0);
  assert.equal(toCourse({}).lectureNumberFormat, "第{n}回");
  assert.equal(toLecture({}).displayLabel, "");
});

test("courses can be created without a planned total and never persist a supplied legacy total", async (t) => {
  const f = fixture(t);
  for (const payload of [{}, { totalLectures: 500 }]) {
    const course = await addCourse(f, payload);
    assert.equal(course.totalLectures, 0);
    assert.equal(course.lectureCount, 0);
    assert.equal(course.lectureNumberFormat, "第{n}回");
    assert.equal(f.sqlite.prepare("SELECT total_lectures FROM courses WHERE id = ?").get(course.id).total_lectures, null);
  }
});

test("course format saves free text, keeps omitted updates, and resets an explicit blank", async (t) => {
  const f = fixture(t);
  const created = await addCourse(f, { lectureNumberFormat: "  Day {n} / 演習 {n}  " });
  assert.equal(created.lectureNumberFormat, "Day {n} / 演習 {n}");
  await addLecture(f, created.id, { lectureNo: 20 });
  f.sqlite.prepare("UPDATE courses SET total_lectures = 400 WHERE id = ?").run(created.id);
  const response = await f.invoke(updateCourse, "PUT", { ...courseInput, id: created.id, title: "更新した講習会", totalLectures: 100 });
  assert.equal(response.status, 200);
  const updated = (await response.json()).course;
  assert.equal(updated.lectureNumberFormat, created.lectureNumberFormat);
  assert.equal(updated.totalLectures, 1);
  assert.equal(updated.lectureCount, 1);
  assert.equal(f.sqlite.prepare("SELECT total_lectures FROM courses WHERE id = ?").get(created.id).total_lectures, 400);
  const reset = await f.invoke(updateCourse, "PUT", { ...courseInput, id: created.id, lectureNumberFormat: "   " });
  assert.equal((await reset.json()).course.lectureNumberFormat, "第{n}回");
});

test("invalid number formats are rejected before saving a course", async (t) => {
  const f = fixture(t);
  const course = await addCourse(f, { lectureNumberFormat: "Lecture {n}" });
  for (const lectureNumberFormat of ["第n回", "{N}", `${"x".repeat(78)}{n}`]) {
    const createResponse = await f.invoke(createCourse, "POST", { ...courseInput, lectureNumberFormat });
    assert.equal(createResponse.status, 400);
    assert.match((await createResponse.json()).error, /\{n\}.*80/);
    const updateResponse = await f.invoke(updateCourse, "PUT", { ...courseInput, id: course.id, lectureNumberFormat });
    assert.equal(updateResponse.status, 400);
    assert.equal((await getCourse(f.DB, course.id)).lectureNumberFormat, "Lecture {n}");
  }
  const boundary = await addCourse(f, { lectureNumberFormat: `${"x".repeat(77)}{n}` });
  assert.equal(boundary.lectureNumberFormat.length, 80);
});

test("lecture display labels persist in admin and public APIs and reset separately from numeric ordering", async (t) => {
  const f = fixture(t);
  const course = await addCourse(f, { lectureNumberFormat: "Lesson {n}" });
  const lecture = await addLecture(f, course.id, { lectureNo: 10, displayLabel: "  導入・前編 A  " });
  assert.equal(lecture.displayLabel, "導入・前編 A");
  assert.equal(lecture.lectureNo, 10);
  const ordinary = await addLecture(f, course.id, { lectureNo: 2 });
  assert.equal(ordinary.displayLabel, "");
  const publicCourse = await getPublicCourseWithLectures(f.DB, course.id);
  assert.equal(publicCourse.course.totalLectures, 2);
  assert.equal(publicCourse.course.lectureNumberFormat, "Lesson {n}");
  assert.deepEqual(publicCourse.lectures.map((lecture) => [lecture.lectureNo, lecture.displayLabel]), [[2, ""], [10, "導入・前編 A"]]);
  const admin = await listLecturesWithMaterials(f.DB);
  assert.equal(admin.lectures.find((row) => row.id === lecture.id).displayLabel, lecture.displayLabel);

  const preserved = await f.invoke(updateLecture, "PUT", { ...lectureInput, id: lecture.id, courseId: course.id, lectureNo: 10, title: "新しいタイトル" });
  assert.equal(preserved.status, 200);
  assert.equal((await preserved.json()).lecture.displayLabel, lecture.displayLabel);
  const renamed = await f.invoke(updateLecture, "PUT", { ...lectureInput, id: lecture.id, courseId: course.id, lectureNo: 10, displayLabel: "後編・β" });
  assert.equal(renamed.status, 200);
  assert.equal((await renamed.json()).lecture.displayLabel, "後編・β");
  assert.equal(f.sqlite.prepare("SELECT display_label FROM lectures WHERE id = ?").get(lecture.id).display_label, "後編・β");
  const reset = await f.invoke(updateLecture, "PUT", { ...lectureInput, id: lecture.id, courseId: course.id, lectureNo: 10, displayLabel: " " });
  assert.equal(reset.status, 200);
  assert.equal((await reset.json()).lecture.displayLabel, "");
});

test("moving lectures changes both courses' live counts without changing archived rows", async (t) => {
  const f = fixture(t);
  const source = await addCourse(f);
  const destination = await addCourse(f, { title: "別の講習会" });
  const lecture = await addLecture(f, source.id);
  await addLecture(f, source.id, { lectureNo: 3 });
  f.sqlite.prepare(`INSERT INTO lectures
    (id, course_id, year, lecture_no, title, created_at, updated_at)
    VALUES ('archive', ?, '2026', 0, 'アーカイブ資料', 'before', 'before')`).run(source.id);
  assert.equal((await getCourse(f.DB, source.id)).totalLectures, 2);
  const moved = await f.invoke(updateLecture, "PUT", { ...lectureInput, id: lecture.id, courseId: destination.id });
  assert.equal(moved.status, 200);
  assert.equal((await moved.json()).lecture.courseId, destination.id);
  for (const id of [source.id, destination.id]) {
    const course = await getCourse(f.DB, id);
    assert.equal(course.totalLectures, 1);
    assert.equal(course.lectureCount, 1);
    assert.equal((await getPublicCourseWithLectures(f.DB, id)).course.totalLectures, 1);
  }
  assert.equal(f.sqlite.prepare("SELECT lecture_no FROM lectures WHERE id = 'archive'").get().lecture_no, 0);
});

test("lecture ordering stays a positive integer and has localized validation and conflict errors", async (t) => {
  const f = fixture(t);
  const course = await addCourse(f);
  for (const lectureNo of [0, -1, 1.5, "2x", true, [1], Number.MAX_SAFE_INTEGER + 1]) {
    const response = await f.invoke(createLecture, "POST", { ...lectureInput, courseId: course.id, lectureNo });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /並び順.*整数/);
  }
  await addLecture(f, course.id);
  const conflict = await f.invoke(createLecture, "POST", { ...lectureInput, courseId: course.id });
  assert.equal(conflict.status, 409);
  assert.match((await conflict.json()).error, /同じ並び順/);
  const tooLong = await f.invoke(createLecture, "POST", { ...lectureInput, courseId: course.id, lectureNo: 2, displayLabel: "a".repeat(81) });
  assert.equal(tooLong.status, 400);
  assert.match((await tooLong.json()).error, /80/);
  assert.equal((await getCourse(f.DB, course.id)).totalLectures, 1);
});
