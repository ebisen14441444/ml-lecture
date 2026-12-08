import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import {
  onRequestPost as createCourse,
  onRequestPut as updateCourse,
} from "../functions/api/courses/index.js";
import {
  onRequestDelete as deleteLecture,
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
  visibility: "public",
};
const lectureInput = {
  lectureNo: 1,
  title: "導入",
  lectureDate: "2026-10-01",
};

function fixture(t, beforeNumberingMigration = () => {}, { applyEndDateMigration = true } = {}) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  const migrations = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(migrations).filter((name) => name.endsWith(".sql")).sort()) {
    if (name === "0009_drop_course_end_date.sql" && !applyEndDateMigration) continue;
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
        executeBatch() {
          if (/^\s*SELECT/.test(sql)) return { results: statement.all(...values) };
          return { results: [], meta: statement.run(...values) };
        },
      };
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.executeBatch());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  const deletedFiles = [];
  const MATERIALS_BUCKET = { async delete(key) { deletedFiles.push(key); } };
  const env = { DB, MATERIALS_BUCKET, TRAQ_CLIENT_ID: "test-client", ADMIN_TOKEN: "test-admin-token" };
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
  return { sqlite, DB, invoke, deletedFiles };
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
  assert.ok(publicCourse.lectures.every((lecture) => !Object.hasOwn(lecture, "displayLabel")));
  assert.equal(toCourse({ total_lectures: 99 }).totalLectures, 0);
  assert.equal(toCourse({}).lectureNumberFormat, "第{n}回");
  assert.equal(Object.hasOwn(toLecture({ display_label: "旧表示名" }), "displayLabel"), false);
});

test("courses can be created with only a start date and never use a supplied legacy total or end date", async (t) => {
  const f = fixture(t);
  for (const payload of [{}, { totalLectures: 500, endDate: "1900-01-01" }]) {
    const course = await addCourse(f, payload);
    assert.equal(course.startDate, courseInput.startDate);
    assert.equal(Object.hasOwn(course, "endDate"), false);
    assert.equal(course.totalLectures, 0);
    assert.equal(course.lectureCount, 0);
    assert.equal(course.lectureNumberFormat, "");
    assert.equal(f.sqlite.prepare("SELECT total_lectures FROM courses WHERE id = ?").get(course.id).total_lectures, null);
  }
  assert.equal(Object.hasOwn(toCourse({ end_date: "2026-12-01" }), "endDate"), false);
});

test("course registration ignores link inputs and preserves existing navigation before and after the end-date migration", async (t) => {
  for (const applyEndDateMigration of [false, true]) {
    const f = fixture(t, undefined, { applyEndDateMigration });
    const created = await addCourse(f, { href: "https://example.com/new-link" });
    assert.equal(created.href, "");
    assert.equal(f.sqlite.prepare("SELECT href FROM courses WHERE id = ?").get(created.id).href, "");
    const update = await f.invoke(updateCourse, "PUT", {
      ...courseInput,
      id: created.id,
      href: "https://example.com/changed-link",
      endDate: "1900-01-01",
    });
    assert.equal(update.status, 200);
    const updated = (await update.json()).course;
    assert.equal(updated.href, "");
    assert.equal(Object.hasOwn(updated, "endDate"), false);

    if (!applyEndDateMigration) {
      f.sqlite.exec("UPDATE courses SET end_date = '2020-01-01' WHERE id = 'course-2024-ml'");
    }
    const existing = await f.invoke(updateCourse, "PUT", {
      ...courseInput,
      id: "course-2024-ml",
      href: "https://example.com/replace-archive",
    });
    assert.equal(existing.status, 200);
    const course = (await existing.json()).course;
    assert.equal(course.href, "/years/2024/");
    assert.equal(course.startDate, courseInput.startDate);
    assert.equal(Object.hasOwn(course, "endDate"), false);
    assert.equal(f.sqlite.prepare("SELECT href FROM courses WHERE id = 'course-2024-ml'").get().href, "/years/2024/");
    if (!applyEndDateMigration) {
      assert.equal(f.sqlite.prepare("SELECT end_date FROM courses WHERE id = 'course-2024-ml'").get().end_date, "2020-01-01");
    }
  }
});

test("end-date migration removes the stored column and values while preserving courses and related data", async (t) => {
  const f = fixture(t, undefined, { applyEndDateMigration: false });
  const course = await addCourse(f, { lectureNumberFormat: "Lesson {n}" });
  const lecture = await addLecture(f, course.id);
  f.sqlite.prepare("UPDATE courses SET end_date = '2099-12-31' WHERE id = ?").run(course.id);
  f.sqlite.prepare(`INSERT INTO materials
    (id, lecture_id, title, material_type, visibility, file_key, file_name,
     file_size, content_type, created_at, updated_at)
    VALUES ('migration-pdf', ?, 'PDF', 'pdf', 'public', 'file.pdf', 'file.pdf',
     1, 'application/pdf', 'before', 'before')`).run(lecture.id);
  const coursesBefore = f.sqlite.prepare("SELECT * FROM courses ORDER BY id").all()
    .map(({ end_date, ...row }) => row);
  const lecturesBefore = f.sqlite.prepare("SELECT * FROM lectures ORDER BY id").all();
  const materialsBefore = f.sqlite.prepare("SELECT * FROM materials ORDER BY id").all();
  const indexesBefore = f.sqlite.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'index' ORDER BY name").all();

  f.sqlite.exec(readFileSync(new URL("../migrations/0009_drop_course_end_date.sql", import.meta.url), "utf8"));

  assert.ok(f.sqlite.prepare("PRAGMA table_info(courses)").all().every((column) => column.name !== "end_date"));
  assert.throws(() => f.sqlite.prepare("SELECT end_date FROM courses"), /no such column/);
  assert.deepEqual(f.sqlite.prepare("SELECT * FROM courses ORDER BY id").all().map((row) => ({ ...row })), coursesBefore);
  assert.deepEqual(f.sqlite.prepare("SELECT * FROM lectures ORDER BY id").all(), lecturesBefore);
  assert.deepEqual(f.sqlite.prepare("SELECT * FROM materials ORDER BY id").all(), materialsBefore);
  assert.deepEqual(f.sqlite.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'index' ORDER BY name").all(), indexesBefore);
  const detail = await getPublicCourseWithLectures(f.DB, course.id);
  assert.equal(detail.course.lectureNumberFormat, "Lesson {n}");
  assert.equal(detail.course.lectureCount, 1);
  assert.equal(detail.lectures[0].materials[0].id, "migration-pdf");
});

test("course format saves free text, keeps omitted updates, and allows an explicit blank for no numbering", async (t) => {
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
  assert.equal((await reset.json()).course.lectureNumberFormat, "");
  assert.equal((await getPublicCourseWithLectures(f.DB, created.id)).course.lectureNumberFormat, "");
  const preservedBlank = await f.invoke(updateCourse, "PUT", { ...courseInput, id: created.id });
  assert.equal((await preservedBlank.json()).course.lectureNumberFormat, "");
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

test("lecture APIs ignore legacy display labels while preserving stored values and numeric ordering", async (t) => {
  const f = fixture(t);
  const course = await addCourse(f, { lectureNumberFormat: "Lesson {n}" });
  const lecture = await addLecture(f, course.id, { lectureNo: 10, displayLabel: "旧表示名".repeat(81) });
  assert.equal(Object.hasOwn(lecture, "displayLabel"), false);
  assert.equal(f.sqlite.prepare("SELECT display_label FROM lectures WHERE id = ?").get(lecture.id).display_label, "");
  assert.equal(lecture.lectureNo, 10);
  const ordinary = await addLecture(f, course.id, { lectureNo: 2 });
  assert.equal(Object.hasOwn(ordinary, "displayLabel"), false);
  f.sqlite.prepare("UPDATE lectures SET display_label = '既存の互換値' WHERE id = ?").run(lecture.id);
  const publicCourse = await getPublicCourseWithLectures(f.DB, course.id);
  assert.equal(publicCourse.course.totalLectures, 2);
  assert.equal(publicCourse.course.lectureNumberFormat, "Lesson {n}");
  assert.deepEqual(publicCourse.lectures.map((lecture) => lecture.lectureNo), [2, 10]);
  assert.ok(publicCourse.lectures.every((lecture) => !Object.hasOwn(lecture, "displayLabel")));
  const admin = await listLecturesWithMaterials(f.DB);
  assert.equal(Object.hasOwn(admin.lectures.find((row) => row.id === lecture.id), "displayLabel"), false);

  const preserved = await f.invoke(updateLecture, "PUT", { ...lectureInput, id: lecture.id, courseId: course.id, lectureNo: 10, title: "新しいタイトル" });
  assert.equal(preserved.status, 200);
  const updated = (await preserved.json()).lecture;
  assert.equal(updated.title, "新しいタイトル");
  assert.equal(Object.hasOwn(updated, "displayLabel"), false);
  const ignored = await f.invoke(updateLecture, "PUT", { ...lectureInput, id: lecture.id, courseId: course.id, lectureNo: 10, displayLabel: " " });
  assert.equal(ignored.status, 200);
  assert.equal(Object.hasOwn((await ignored.json()).lecture, "displayLabel"), false);
  assert.equal(f.sqlite.prepare("SELECT display_label FROM lectures WHERE id = ?").get(lecture.id).display_label, "既存の互換値");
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
  assert.equal((await getCourse(f.DB, course.id)).totalLectures, 1);
});

test("blank lecture numbers receive the next event order without counting archives or other events", async (t) => {
  const f = fixture(t);
  const course = await addCourse(f);
  const other = await addCourse(f);
  await addLecture(f, other.id, { lectureNo: 100 });
  f.sqlite.prepare(`INSERT INTO lectures
    (id, course_id, year, lecture_no, title, created_at, updated_at)
    VALUES ('auto-archive', ?, '2026', 0, 'アーカイブ資料', 'before', 'before')`).run(course.id);

  const numbers = [];
  for (const lectureNo of [undefined, null, "", " \t "]) {
    const response = await f.invoke(createLecture, "POST", {
      courseId: course.id, lectureDate: lectureInput.lectureDate, lectureNo,
    });
    assert.equal(response.status, 201, await response.clone().text());
    const lecture = (await response.json()).lecture;
    numbers.push(lecture.lectureNo);
    assert.equal(lecture.title, "");
    assert.equal(lecture.year, course.year);
  }
  assert.deepEqual(numbers, [1, 2, 3, 4]);
  await addLecture(f, course.id, { lectureNo: 20 });
  const next = await addLecture(f, course.id, { lectureNo: "" });
  assert.equal(next.lectureNo, 21);
  assert.equal((await getCourse(f.DB, course.id)).totalLectures, 6);
  const detail = await getPublicCourseWithLectures(f.DB, course.id);
  assert.deepEqual(detail.lectures.map((lecture) => lecture.lectureNo), [1, 2, 3, 4, 20, 21]);
  assert.equal(detail.course.lectureCount, 6);
  assert.equal(f.sqlite.prepare("SELECT lecture_no FROM lectures WHERE id = 'auto-archive'").get().lecture_no, 0);
});

test("concurrent unnumbered registrations use unique orders from the insertion statement", async (t) => {
  const f = fixture(t);
  const course = await addCourse(f);
  const responses = await Promise.all(Array.from({ length: 6 }, () => f.invoke(createLecture, "POST", {
    courseId: course.id, lectureDate: lectureInput.lectureDate,
  })));
  const numbers = [];
  for (const response of responses) {
    assert.equal(response.status, 201, await response.clone().text());
    numbers.push((await response.json()).lecture.lectureNo);
  }
  assert.deepEqual(numbers.sort((a, b) => a - b), [1, 2, 3, 4, 5, 6]);
  assert.equal((await getCourse(f.DB, course.id)).totalLectures, 6);
});

test("lecture updates with blank numbers preserve their current order and archive zero", async (t) => {
  const f = fixture(t);
  const course = await addCourse(f);
  const lecture = await addLecture(f, course.id, { lectureNo: 7 });
  for (const lectureNo of [undefined, null, "", "  "]) {
    const response = await f.invoke(updateLecture, "PUT", {
      ...lectureInput, id: lecture.id, courseId: course.id, lectureNo, title: "番号なしで編集",
    });
    assert.equal(response.status, 200, await response.clone().text());
    const updated = (await response.json()).lecture;
    assert.equal(updated.lectureNo, 7);
    assert.equal(updated.title, "番号なしで編集");
  }
  f.sqlite.prepare(`INSERT INTO lectures
    (id, course_id, year, lecture_no, title, created_at, updated_at)
    VALUES ('update-archive', ?, '2026', 0, 'アーカイブ資料', 'before', 'before')`).run(course.id);
  const archive = await f.invoke(updateLecture, "PUT", {
    courseId: course.id, id: "update-archive", lectureDate: lectureInput.lectureDate,
  });
  assert.equal(archive.status, 200);
  assert.equal((await archive.json()).lecture.lectureNo, 0);
  assert.equal((await getCourse(f.DB, course.id)).lectureCount, 1);
});

test("blank-number moves retain conflict checks and explicit invalid update numbers are rejected", async (t) => {
  const f = fixture(t);
  const source = await addCourse(f);
  const destination = await addCourse(f);
  const lecture = await addLecture(f, source.id, { lectureNo: 3 });
  await addLecture(f, destination.id, { lectureNo: 3 });
  const conflict = await f.invoke(updateLecture, "PUT", {
    ...lectureInput, id: lecture.id, courseId: destination.id, lectureNo: "",
  });
  assert.equal(conflict.status, 409);
  assert.match((await conflict.json()).error, /同じイベント.*同じ並び順/);
  assert.equal(f.sqlite.prepare("SELECT course_id FROM lectures WHERE id = ?").get(lecture.id).course_id, source.id);
  for (const lectureNo of [0, -1, 1.5, "2x", false, [], {}, Number.MAX_SAFE_INTEGER + 1]) {
    const invalid = await f.invoke(updateLecture, "PUT", {
      ...lectureInput, id: lecture.id, courseId: source.id, lectureNo,
    });
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).error, /並び順.*整数/);
  }
  const moved = await f.invoke(updateLecture, "PUT", {
    ...lectureInput, id: lecture.id, courseId: destination.id, lectureNo: 4,
  });
  assert.equal(moved.status, 200);
  assert.equal((await moved.json()).lecture.lectureNo, 4);
  assert.equal((await getCourse(f.DB, source.id)).lectureCount, 0);
  assert.equal((await getCourse(f.DB, destination.id)).lectureCount, 2);
});

test("automatic numbering does not save an unsafe integer when the event order is exhausted", async (t) => {
  const f = fixture(t);
  const course = await addCourse(f);
  await addLecture(f, course.id, { lectureNo: Number.MAX_SAFE_INTEGER });
  const response = await f.invoke(createLecture, "POST", {
    courseId: course.id, lectureDate: lectureInput.lectureDate,
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /自動.*番号を指定/);
  assert.equal((await getCourse(f.DB, course.id)).lectureCount, 1);
});

test("choosing an order already used in the same event swaps the two lectures", async (t) => {
  const f = fixture(t);
  const course = await addCourse(f);
  const first = await addLecture(f, course.id, { lectureNo: 1, title: "A" });
  const second = await addLecture(f, course.id, { lectureNo: 2, title: "B" });
  const response = await f.invoke(updateLecture, "PUT", {
    ...lectureInput, id: second.id, courseId: course.id, lectureNo: 1, title: "B",
  });
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal((await response.json()).lecture.lectureNo, 1);
  const order = f.sqlite.prepare("SELECT id, lecture_no FROM lectures WHERE course_id = ? ORDER BY lecture_no").all(course.id);
  assert.deepEqual(order.map((row) => [row.id, row.lecture_no]), [[second.id, 1], [first.id, 2]]);
});

test("deleting a lecture removes only its materials and unreferenced files", async (t) => {
  const f = fixture(t);
  const course = await addCourse(f);
  const target = await addLecture(f, course.id, { lectureNo: 1 });
  const other = await addLecture(f, course.id, { lectureNo: 2 });
  const insert = f.sqlite.prepare(`INSERT INTO materials
    (id, lecture_id, title, material_type, visibility, file_key, file_name,
     file_size, content_type, created_at, updated_at)
    VALUES (?, ?, '資料', 'pdf', 'public', ?, 'a.pdf', 1, 'application/pdf', 'before', 'before')`);
  insert.run("target-only", target.id, "only.pdf");
  insert.run("target-shared", target.id, "shared.pdf");
  insert.run("other-shared", other.id, "shared.pdf");

  const response = await f.invoke(deleteLecture, "DELETE", { id: target.id });
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.equal(result.deletedId, target.id);
  assert.equal(result.fileCleanupPending, false);
  assert.deepEqual(result.lectures.map((lecture) => lecture.id), [other.id]);
  assert.equal(result.courses[0].lectureCount, 1);
  assert.deepEqual(f.deletedFiles, ["only.pdf"]);
  assert.deepEqual(f.sqlite.prepare("SELECT id FROM materials ORDER BY id").all().map((row) => row.id), ["other-shared"]);

  assert.equal((await f.invoke(deleteLecture, "DELETE", { id: target.id })).status, 404);
  assert.equal((await f.invoke(deleteLecture, "DELETE", { id: "supplement-materials" })).status, 400);
});
