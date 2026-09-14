import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { onRequestGet as getFile } from "../functions/api/files/[id].js";
import {
  getPublicCourseWithLectures,
  listCourses,
  REGISTER_PATH,
} from "../functions/api/shared.js";

function fixture(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  sqlite.exec(`
    CREATE TABLE courses (
      id TEXT PRIMARY KEY, year TEXT, title TEXT, visibility TEXT, created_at TEXT
    );
    CREATE TABLE lectures (
      id TEXT PRIMARY KEY, course_id TEXT, year TEXT, lecture_no INTEGER, title TEXT
    );
    CREATE TABLE materials (
      id TEXT PRIMARY KEY, lecture_id TEXT, title TEXT, material_type TEXT,
      visibility TEXT, file_key TEXT, file_name TEXT, file_size INTEGER,
      content_type TEXT, external_url TEXT, created_at TEXT
    );
    CREATE TABLE access_logs (
      id TEXT, user_id TEXT, username TEXT, resource_type TEXT, resource_path TEXT,
      material_id TEXT, course_id TEXT, lecture_id TEXT, accessed_at TEXT,
      user_agent TEXT, ip_hash TEXT
    );
  `);
  for (const visibility of ["public", "unlisted", "private"]) {
    sqlite.prepare("INSERT INTO courses VALUES (?, '2026', ?, ?, '2026-01-01')")
      .run(visibility, visibility, visibility);
    sqlite.prepare("INSERT INTO lectures VALUES (?, ?, '2026', 1, '講義')")
      .run(`${visibility}-lecture`, visibility);
    for (const materialVisibility of ["public", "unlisted", "private"]) {
      sqlite.prepare(`INSERT INTO materials VALUES
        (?, ?, '資料', 'pdf', ?, 'file.pdf', 'lecture.pdf', 7, 'application/pdf', '', '2026-01-01')`)
        .run(`${visibility}-${materialVisibility}`, `${visibility}-lecture`, materialVisibility);
    }
  }
  sqlite.exec(`
    INSERT INTO lectures VALUES ('hidden-lecture', 'public', '2026', 0, '集約用');
    INSERT INTO materials VALUES ('hidden-material', 'hidden-lecture', '資料', 'pdf',
      'public', 'hidden.pdf', 'hidden.pdf', 7, 'application/pdf', '', '2026-01-01');
    INSERT INTO lectures VALUES ('supplement-materials', NULL, 'supplement', 0, '補足');
    INSERT INTO materials VALUES ('supplement', 'supplement-materials', '資料', 'pdf',
      'public', 'supplement.pdf', 'supplement.pdf', 7, 'application/pdf', '', '2026-01-01');
  `);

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
  let bucketReads = 0;
  const env = {
    DB,
    TRAQ_CLIENT_ID: "test-client",
    ADMIN_TOKEN: "test-admin-token",
    MATERIALS_BUCKET: {
      async get() {
        bucketReads++;
        return { body: "example", size: 7 };
      },
    },
  };
  const readFile = (id, admin = false, search = "") => getFile({
    env,
    params: { id },
    request: new Request(`https://example.org/api/files/${id}${search}`, {
      headers: admin ? {
        "X-Register-Path": REGISTER_PATH,
        "X-Admin-Token": env.ADMIN_TOKEN,
      } : {},
    }),
    data: { authSession: { userId: "test-user", username: "test-user" } },
  });

  return { sqlite, DB, readFile, bucketReads: () => bucketReads };
}

test("unlisted courses open by direct ID while private courses remain hidden", async (t) => {
  const { DB } = fixture(t);
  assert.deepEqual((await listCourses(DB)).map((course) => course.id), ["public"]);
  assert.equal((await getPublicCourseWithLectures(DB, "unlisted")).course.id, "unlisted");
  assert.equal(await getPublicCourseWithLectures(DB, "private"), null);
  assert.equal(await getPublicCourseWithLectures(DB, "missing"), null);
});

test("public counts match visible materials, excluding private and hidden lecture rows", async (t) => {
  const { DB } = fixture(t);
  const courses = await listCourses(DB);
  const detail = await getPublicCourseWithLectures(DB, "public");
  assert.equal(courses[0].materialCount, 2);
  assert.equal(detail.course.materialCount, 2);
  assert.deepEqual(detail.lectures.flatMap((lecture) => lecture.materials.map((material) => material.visibility)).sort(),
    ["public", "unlisted"]);
  const adminCourses = await listCourses(DB, { includePrivate: true });
  assert.equal(adminCourses.length, 3);
  assert.equal(adminCourses.find((course) => course.id === "public").materialCount, 4);
});

test("private courses block every child file until an administrator opens it", async (t) => {
  const { readFile, bucketReads } = fixture(t);
  for (const visibility of ["public", "unlisted", "private"]) {
    assert.equal((await readFile(`private-${visibility}`)).status, 404);
  }
  assert.equal(bucketReads(), 0);
  assert.equal((await readFile("private-public", true)).status, 200);
  assert.equal(bucketReads(), 1);
});

test("private course URLs are protected before redirecting, while public supplements still open", async (t) => {
  const { sqlite, readFile } = fixture(t);
  sqlite.exec("UPDATE materials SET external_url = 'https://example.org/slides' WHERE id = 'private-public'");
  assert.equal((await readFile("private-public")).status, 404);
  const adminResponse = await readFile("private-public", true);
  assert.equal(adminResponse.status, 302);
  assert.equal(adminResponse.headers.get("Location"), "https://example.org/slides");
  assert.equal((await readFile("supplement")).status, 200);
});

test("material visibility still protects private files in otherwise accessible courses", async (t) => {
  const { readFile } = fixture(t);
  for (const course of ["public", "unlisted"]) {
    assert.equal((await readFile(`${course}-public`)).status, 200);
    assert.equal((await readFile(`${course}-unlisted`)).status, 200);
    assert.equal((await readFile(`${course}-private`)).status, 404);
    assert.equal((await readFile(`${course}-private`, true)).status, 200);
  }
});

test("external URL resolution requires admin access and logs before returning JSON", async (t) => {
  const { sqlite, readFile } = fixture(t);
  sqlite.exec("UPDATE materials SET external_url = 'https://example.org/slides' WHERE id = 'public-public'");
  assert.equal((await readFile("public-public", false, "?resolve=1")).status, 404);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM access_logs").get().count, 0);

  const response = await readFile("public-public", true, "?resolve=1");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Location"), null);
  assert.deepEqual(await response.json(), { externalUrl: "https://example.org/slides" });
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM access_logs WHERE material_id = 'public-public'").get().count, 1);

  const normalResponse = await readFile("public-public");
  assert.equal(normalResponse.status, 302);
  assert.equal(normalResponse.headers.get("Location"), "https://example.org/slides");
});

test("resolve requests protect private course URLs and preserve file responses", async (t) => {
  const { sqlite, readFile } = fixture(t);
  sqlite.exec("UPDATE materials SET external_url = 'https://example.org/private-slides' WHERE id = 'private-public'");
  assert.equal((await readFile("private-public", false, "?resolve=1")).status, 404);
  const resolved = await readFile("private-public", true, "?resolve=1");
  assert.deepEqual(await resolved.json(), { externalUrl: "https://example.org/private-slides" });
  assert.equal((await readFile("public-unlisted", false, "?resolve=1")).status, 404);
  const fileResponse = await readFile("public-unlisted", true, "?resolve=1");
  assert.equal(fileResponse.headers.get("Content-Type"), "application/pdf");
  assert.equal(await fileResponse.text(), "example");
});

test("archive redirects and admin resolution use the current protected domain", async (t) => {
  const { sqlite, readFile } = fixture(t);
  sqlite.exec("UPDATE materials SET external_url = 'https://old.ml-lecture.pages.dev/years/2024/slides.pdf' WHERE id = 'public-public'");
  const response = await readFile("public-public");
  assert.equal(response.headers.get("Location"), "https://ml-lecture.com/years/2024/slides.pdf");
  const resolved = await readFile("public-public", true, "?resolve=1");
  assert.deepEqual(await resolved.json(), { externalUrl: "https://ml-lecture.com/years/2024/slides.pdf" });
});

test("Unicode download names have a safe ASCII fallback and preserve the UTF-8 name", async (t) => {
  const { sqlite, readFile } = fixture(t);
  const name = '第1回 講義"資料".pdf';
  sqlite.prepare("UPDATE materials SET file_name = ? WHERE id = 'public-public'").run(name);
  const response = await readFile("public-public");
  assert.equal(response.status, 200);
  const disposition = response.headers.get("Content-Disposition");
  assert.match(disposition, /^inline; filename="[\x20-\x21\x23-\x5b\x5d-\x7e]+"; filename\*=UTF-8''/);
  assert.equal(decodeURIComponent(disposition.split("filename*=UTF-8''")[1]), name);
  assert.equal(response.headers.get("Content-Type"), "application/pdf");
  assert.equal(await response.text(), "example");
});

test("HTML and notebook uploads remain attachments with the new disposition encoding", async (t) => {
  const { sqlite, readFile } = fixture(t);
  for (const [fileName, contentType] of [["資料.html", "text/html"], ["演習.ipynb", "application/x-ipynb+json"]]) {
    sqlite.prepare("UPDATE materials SET file_name = ?, content_type = ? WHERE id = 'public-public'")
      .run(fileName, contentType);
    const response = await readFile("public-public");
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Content-Disposition"), /^attachment;/);
    if (contentType === "text/html") {
      assert.equal(response.headers.get("Content-Security-Policy"), "sandbox");
    }
  }
});
