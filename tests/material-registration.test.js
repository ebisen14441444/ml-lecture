import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { onRequestPost, onRequestPut } from "../functions/api/materials/index.js";
import { REGISTER_PATH, SUPPLEMENT_LECTURE_ID } from "../functions/api/shared.js";

const COURSE_ID = "course-2026-python-basics";
const OTHER_COURSE_ID = "course-2025-ml";
const LECTURE_ID = "material-lecture";
const OTHER_LECTURE_ID = "other-material-lecture";

function fixture(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  const migrations = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(migrations).filter((name) => name.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(new URL(name, migrations), "utf8"));
  }
  for (const [id, courseId, year] of [[LECTURE_ID, COURSE_ID, "2026"], [OTHER_LECTURE_ID, OTHER_COURSE_ID, "2025"]]) {
    sqlite.prepare(`INSERT INTO lectures
      (id, course_id, year, lecture_no, title, created_at, updated_at)
      VALUES (?, ?, ?, 1, '講義', 'before', 'before')`).run(id, courseId, year);
  }
  let failInsert = false;
  const DB = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      let values = [];
      return {
        bind(...parameters) { values = parameters; return this; },
        async first() { return statement.get(...values) || null; },
        async all() { return { results: statement.all(...values) }; },
        async run() {
          if (failInsert && /^INSERT INTO materials/.test(sql)) throw new Error("insert failed");
          return statement.run(...values);
        },
      };
    },
  };
  const objects = new Map();
  const bucketCalls = [];
  const env = {
    DB, TRAQ_CLIENT_ID: "test-client", ADMIN_TOKEN: "test-admin-token",
    MATERIALS_BUCKET: {
      async put(key, body, options) {
        bucketCalls.push(["put", key]);
        objects.set(key, { bytes: await new Response(body).arrayBuffer(), ...options });
      },
      async delete(key) { bucketCalls.push(["delete", key]); objects.delete(key); },
    },
  };
  const invoke = (handler, method, payload, { rawForm = false } = {}) => {
    const form = payload instanceof FormData;
    const request = new Request("https://ml-lecture.com/api/materials", {
      method,
      headers: {
        "X-Register-Path": REGISTER_PATH, "X-Admin-Token": env.ADMIN_TOKEN,
        ...(!form ? { "Content-Type": "application/json" } : {}),
      },
      body: rawForm ? undefined : form ? payload : JSON.stringify(payload),
    });
    if (rawForm) request.formData = async () => payload;
    return handler({ env, request, data: { authSession: { userId: "test-user" } } });
  };
  return { sqlite, invoke, objects, bucketCalls, failInserts() { failInsert = true; } };
}

function form(fields = {}, file = new File(["contents"], "slides.pdf", { type: "application/pdf" })) {
  const payload = new FormData();
  for (const [name, value] of Object.entries({
    targetType: "lecture", courseId: COURSE_ID, lectureId: LECTURE_ID,
    title: "資料", sourceType: "file", visibility: "unlisted", ...fields,
  })) {
    if (value !== null && value !== undefined) payload.set(name, value);
  }
  if (file !== null) payload.set("file", file);
  return payload;
}

function update(id, fields = {}) {
  return { id, targetType: "lecture", courseId: COURSE_ID, lectureId: LECTURE_ID, title: "更新後", ...fields };
}

async function created(f, payload) {
  const response = await f.invoke(onRequestPost, "POST", payload);
  assert.equal(response.status, 201, await response.clone().text());
  return (await response.json()).material;
}

test("uploaded material type and MIME follow the file extension without a material type field", async (t) => {
  const f = fixture(t);
  for (const [extension, type, contentType] of [
    ["pdf", "pdf", "application/pdf"],
    ["ppt", "ppt", "application/vnd.ms-powerpoint"],
    ["PPTX", "pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    ["ipynb", "notebook", "application/x-ipynb+json"],
    ["json", "other", "application/json"],
    ["html", "other", "text/html"],
    ["htm", "other", "text/html"],
  ]) {
    await t.test(extension, async () => {
      const material = await created(f, form({}, new File(["contents"], `lecture.${extension}`, { type: "application/octet-stream" })));
      assert.equal(material.materialType, type);
      assert.equal(material.contentType, contentType);
      const row = f.sqlite.prepare("SELECT * FROM materials WHERE id = ?").get(material.id);
      assert.equal(row.lecture_id, LECTURE_ID);
      assert.equal(row.file_size, 8);
      assert.equal(row.external_url, "");
      assert.match(row.file_key, new RegExp(`\\.${extension.toLowerCase()}$`));
      assert.equal(f.objects.get(row.file_key).httpMetadata.contentType, contentType);
      assert.equal(new TextDecoder().decode(f.objects.get(row.file_key).bytes), "contents");
    });
  }
});

test("legacy material type hints remain compatible and cannot disguise the uploaded extension", async (t) => {
  const f = fixture(t);
  for (const [fileName, materialType, expectedType] of [
    ["deck.pptx", "pdf", "pptx"], ["exercise.ipynb", "other", "notebook"], ["data.json", "notebook", "other"],
  ]) {
    const material = await created(f, form({ sourceType: null, materialType, courseId: null }, new File(["data"], fileName, { type: "application/pdf" })));
    assert.equal(material.materialType, expectedType);
  }
  const explicit = await created(f, form({ materialType: "url" }));
  assert.equal(explicit.materialType, "pdf");
  const url = await created(f, form({ sourceType: null, materialType: "url", courseId: null, url: "https://example.org/slides.pdf" }, null));
  assert.equal(url.materialType, "url");
  assert.equal(url.contentType, "text/uri-list");
});

test("source selection rejects mixed inputs, invalid files and invalid URLs before any writes", async (t) => {
  const f = fixture(t);
  const cases = [
    form({ sourceType: "other" }),
    form({ sourceType: "" }),
    form({ sourceType: "url", url: "https://example.org/" }),
    form({ url: "https://example.org/" }),
    form({}, null),
    form({}, new File([], "empty.pdf", { type: "application/pdf" })),
    form({}, "not a file"),
    form({}, new File(["x"], "image.png", { type: "application/octet-stream" })),
    form({}, new File(["x"], "slides.pdf", { type: "image/png" })),
    form({ sourceType: "url", url: "javascript:alert(1)" }, null),
    form({ sourceType: "url", url: "data:text/html,contents" }, null),
    form({ sourceType: "url", url: "invalid" }, null),
    form({ sourceType: "url", url: "" }, null),
  ];
  for (const payload of cases) {
    const response = await f.invoke(onRequestPost, "POST", payload);
    assert.equal(response.status, 400, await response.clone().text());
  }
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS count FROM materials").get().count, 0);
  assert.deepEqual(f.bucketCalls, []);

  const oversized = new File(["x"], "large.pdf", { type: "application/pdf" });
  Object.defineProperty(oversized, "size", { value: 100 * 1024 * 1024 + 1 });
  const response = await f.invoke(onRequestPost, "POST", form({}, oversized), { rawForm: true });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /サイズ/);
  assert.deepEqual(f.bucketCalls, []);
});

test("URL registration ignores an empty browser file input and never stores an R2 object", async (t) => {
  const f = fixture(t);
  const response = await f.invoke(onRequestPost, "POST", form({ sourceType: "url", url: "https://example.org/slides.pdf" }, new File([], "")), { rawForm: true });
  assert.equal(response.status, 201, await response.clone().text());
  const material = (await response.json()).material;
  assert.equal(material.materialType, "url");
  assert.equal(material.externalUrl, "https://example.org/slides.pdf");
  assert.equal(material.fileSize, 0);
  assert.deepEqual(f.bucketCalls, []);
});

test("selected courses must own the selected lecture before upload or metadata changes", async (t) => {
  const f = fixture(t);
  for (const fields of [{ courseId: OTHER_COURSE_ID }, { courseId: "" }, { lectureId: "missing" }]) {
    const response = await f.invoke(onRequestPost, "POST", form(fields));
    assert.equal(response.status, fields.lectureId ? 404 : 400);
  }
  assert.deepEqual(f.bucketCalls, []);
  const material = await created(f, form());
  const original = f.sqlite.prepare("SELECT * FROM materials WHERE id = ?").get(material.id);
  const mismatch = await f.invoke(onRequestPut, "PUT", update(material.id, { sourceType: "file", lectureId: OTHER_LECTURE_ID }));
  assert.equal(mismatch.status, 400);
  assert.deepEqual(f.sqlite.prepare("SELECT * FROM materials WHERE id = ?").get(material.id), original);
  const moved = await f.invoke(onRequestPut, "PUT", update(material.id, { sourceType: "file", courseId: OTHER_COURSE_ID, lectureId: OTHER_LECTURE_ID }));
  assert.equal(moved.status, 200);
  assert.equal((await moved.json()).material.lectureId, OTHER_LECTURE_ID);
  assert.equal(f.sqlite.prepare("SELECT file_key FROM materials WHERE id = ?").get(material.id).file_key, original.file_key);
  assert.equal(f.bucketCalls.length, 1);
});

test("file metadata updates derive type from the stored filename and preserve the R2 object", async (t) => {
  const f = fixture(t);
  const material = await created(f, form({}, new File(["pptx"], "deck.pptx", { type: "application/octet-stream" })));
  f.sqlite.prepare("UPDATE materials SET material_type = 'pdf', content_type = 'application/pdf' WHERE id = ?").run(material.id);
  const original = f.sqlite.prepare("SELECT * FROM materials WHERE id = ?").get(material.id);
  for (const fields of [{ sourceType: "file", materialType: "notebook" }, { materialType: "pdf", courseId: undefined }]) {
    const response = await f.invoke(onRequestPut, "PUT", update(material.id, fields));
    assert.equal(response.status, 200, await response.clone().text());
    const updated = (await response.json()).material;
    assert.equal(updated.materialType, "pptx");
    assert.equal(updated.contentType, "application/vnd.openxmlformats-officedocument.presentationml.presentation");
    assert.equal(updated.fileName, original.file_name);
    assert.equal(updated.title, "更新後");
  }
  assert.equal(f.sqlite.prepare("SELECT file_key FROM materials WHERE id = ?").get(material.id).file_key, original.file_key);
  assert.equal(f.bucketCalls.length, 1);
});

test("URL updates stay URL materials and source conversions or file replacement require new registration", async (t) => {
  const f = fixture(t);
  const file = await created(f, form());
  const url = await created(f, form({ sourceType: "url", url: "https://example.org/old" }, null));
  for (const fields of [{ sourceType: "url", materialType: "pdf" }, { materialType: "url" }, {}]) {
    const response = await f.invoke(onRequestPut, "PUT", update(url.id, { ...fields, url: "https://example.org/new.ipynb" }));
    assert.equal(response.status, 200, await response.clone().text());
    const updated = (await response.json()).material;
    assert.equal(updated.materialType, "url");
    assert.equal(updated.externalUrl, "https://example.org/new.ipynb");
    assert.equal(updated.contentType, "text/uri-list");
  }
  for (const [id, fields] of [
    [file.id, { sourceType: "url", url: "https://example.org/" }],
    [file.id, { materialType: "url", url: "https://example.org/" }],
    [file.id, { sourceType: "file", url: "https://example.org/" }],
    [file.id, { sourceType: "file", file: { name: "new.pdf" } }],
    [url.id, { sourceType: "file" }], [url.id, { materialType: "pdf" }],
    [url.id, { sourceType: "bad" }], [url.id, { sourceType: "url", url: "javascript:alert(1)" }],
  ]) {
    const response = await f.invoke(onRequestPut, "PUT", update(id, fields));
    assert.equal(response.status, 400, await response.clone().text());
  }
  assert.equal(f.sqlite.prepare("SELECT external_url FROM materials WHERE id = ?").get(file.id).external_url, "");
  assert.equal(f.sqlite.prepare("SELECT external_url FROM materials WHERE id = ?").get(url.id).external_url, "https://example.org/new.ipynb");
  assert.equal(f.bucketCalls.length, 1);
});

test("supplemental files and URLs need no course or lecture and can receive existing files", async (t) => {
  const f = fixture(t);
  const fields = { targetType: "supplement", courseId: null, lectureId: null };
  const file = await created(f, form(fields, new File(["{}"], "data.json", { type: "application/json" })));
  const url = await created(f, form({ ...fields, sourceType: "url", url: "https://example.org/supplement" }, null));
  assert.equal(file.lectureId, SUPPLEMENT_LECTURE_ID);
  assert.equal(file.materialType, "other");
  assert.equal(url.lectureId, SUPPLEMENT_LECTURE_ID);
  assert.match(f.sqlite.prepare("SELECT file_key FROM materials WHERE id = ?").get(file.id).file_key, /^materials\/supplements\//);
  const lectureFile = await created(f, form());
  const response = await f.invoke(onRequestPut, "PUT", update(lectureFile.id, { targetType: "supplement", courseId: undefined, lectureId: undefined, sourceType: "file" }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).material.lectureId, SUPPLEMENT_LECTURE_ID);
});

test("a failed database insert removes its uploaded R2 object", async (t) => {
  const f = fixture(t);
  f.failInserts();
  const response = await f.invoke(onRequestPost, "POST", form());
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /insert failed/);
  assert.deepEqual(f.bucketCalls.map(([operation]) => operation), ["put", "delete"]);
  assert.equal(f.objects.size, 0);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS count FROM materials").get().count, 0);
});
