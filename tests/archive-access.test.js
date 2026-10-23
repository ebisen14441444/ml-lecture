import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { onRequest } from "../functions/_middleware.js";
import { normalizedPathname } from "../functions/archive-access.js";
import { sessionCookie, sha256Base64Url } from "../functions/auth.js";
import { REGISTER_PATH } from "../functions/api/shared.js";

async function fixture(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  sqlite.exec(`
    CREATE TABLE courses (id TEXT PRIMARY KEY, year TEXT, href TEXT, visibility TEXT);
    CREATE TABLE lectures (id TEXT PRIMARY KEY, course_id TEXT);
    CREATE TABLE materials (id TEXT PRIMARY KEY, lecture_id TEXT, external_url TEXT, visibility TEXT, file_key TEXT, file_name TEXT, file_size INTEGER, content_type TEXT);
    CREATE TABLE material_paths (path TEXT NOT NULL, material_id TEXT NOT NULL, PRIMARY KEY(path, material_id));
    CREATE TABLE auth_sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT, username TEXT, display_name TEXT,
      groups_json TEXT, expires_at INTEGER
    );
    CREATE TABLE access_logs (
      id TEXT, user_id TEXT, username TEXT, resource_type TEXT, resource_path TEXT,
      material_id TEXT, course_id TEXT, lecture_id TEXT, accessed_at TEXT, user_agent TEXT, ip_hash TEXT
    );
    INSERT INTO courses VALUES
      ('course-2024-ml', '2024', '/years/2024/', 'public'),
      ('course-2025-ml', '2025', '/years/2025/', 'private'),
      ('unlisted-course', '2026', 'https://ml-lecture-site.pages.dev/years/2026/index.html', 'unlisted'),
      ('unrelated-course', '2027', '/course?id=unrelated-course', 'public'),
      ('course-2028-ml', '2028', '', 'public');
    INSERT INTO lectures VALUES ('public-lecture', 'course-2024-ml'), ('private-lecture', 'course-2025-ml');
    INSERT INTO materials (id, lecture_id, external_url, visibility) VALUES
      ('private-pdf', 'public-lecture', 'https://ml-lecture.pages.dev/years/2024/private.pdf', 'private'),
      ('private-html', 'public-lecture', 'https://ml-lecture.com/years/2024/private.html', 'private'),
      ('private-index', 'public-lecture', '/years/2024/private-directory/index.html', 'private'),
      ('private-japanese', 'public-lecture', '/years/2024/非公開.pdf', 'private'),
      ('unlisted-pdf', 'public-lecture', '/years/2024/unlisted.pdf', 'unlisted'),
      ('foreign-private', 'public-lecture', 'https://other.example/years/2024/foreign.pdf', 'private'),
      ('private-course-alias', 'private-lecture', '/years/2024/owned-by-private.pdf', 'public');
  `);
  sqlite.exec(`
    INSERT INTO materials (id, lecture_id, external_url, visibility) VALUES
      ('archive-slides', 'public-lecture', '', 'public'),
      ('archive-private-course', 'private-lecture', '', 'public'),
      ('archive-foreign-path', 'public-lecture', '', 'public');
  `);
  for (const [path, id] of [
    ["/years/2024/slides.pdf", "archive-slides"],
    ["/years/2024/private.pdf", "private-pdf"],
    ["/years/2024/非公開.pdf", "private-japanese"],
    ["/years/2024/unlisted.pdf", "unlisted-pdf"],
    ["/years/2024/owned-by-private.pdf", "private-course-alias"],
    ["/years/2024/foreign.pdf", "archive-foreign-path"],
    ["/years/2025/document/slides.pdf", "archive-private-course"],
  ]) {
    sqlite.prepare("INSERT INTO material_paths VALUES (?, ?)").run(path, id);
    sqlite.prepare("UPDATE materials SET external_url = '', file_key = ?, file_name = 'lecture.pdf', file_size = 15, content_type = 'application/pdf' WHERE id = ?")
      .run(`materials/${id}.pdf`, id);
  }
  const token = "local-archive-test-session";
  sqlite.prepare("INSERT INTO auth_sessions VALUES (?, 'user', 'user', 'User', '[]', ?)")
    .run(await sha256Base64Url(token), Math.floor(Date.now() / 1000) + 3600);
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
  const env = {
    DB,
    TRAQ_CLIENT_ID: "test-client",
    TRAQ_CLIENT_SECRET: "test-secret",
    ADMIN_TOKEN: "test-admin-token",
    MATERIALS_BUCKET: {
      async get() { return { body: "protected asset", size: 15 }; },
      async head() { return { size: 15 }; },
    },
  };
  let delivered = 0;
  async function visit(path, { loggedIn = true, admin = false, method = "GET", contentType = "text/html", body = "protected asset", status = 200 } = {}) {
    const headers = {};
    if (loggedIn) headers.Cookie = sessionCookie(token).split(";")[0];
    if (admin) {
      headers["X-Register-Path"] = REGISTER_PATH;
      headers["X-Admin-Token"] = env.ADMIN_TOKEN;
    }
    const pending = [];
    const response = await onRequest({
      env,
      request: new Request(`https://ml-lecture.com${path}`, { headers, method }),
      data: {},
      waitUntil(promise) { pending.push(promise); },
      async next() {
        delivered++;
        return new Response(status === 304 ? null : body, { status, headers: { "Content-Type": contentType } });
      },
    });
    await Promise.all(pending);
    return response;
  }
  return { sqlite, visit, env, delivered: () => delivered };
}

test("only deployed JS and CSS are accessible before login, never SPA fallbacks", async (t) => {
  const { visit, delivered } = await fixture(t);
  for (const [path, contentType] of [
    ["/assets/site.css", "text/css; charset=utf-8"],
    ["/assets/home.css?v=1", "text/css; charset=utf-8"],
    ["/assets/course.js", "application/javascript"],
    ["/assets/home-library.js", "application/javascript; charset=utf-8"],
    ["/assets/public-ui.js", "text/javascript"],
    ["/assets/public-supplements.js?v=1", "text/javascript"],
  ]) {
    assert.equal((await visit(path, { loggedIn: false, contentType })).status, 200);
  }
  assert.equal(delivered(), 6);
  for (const path of ["/assets", "/assets/", "/assets/no-such-file", "/assets/template.html", "/assets/site%2ecss", "/assets/config.yaml", "/assets/home.css.bak", "/assets/home-library.js.map", "/assets/home-library%2ejs"]) {
    const response = await visit(path, { loggedIn: false });
    assert.equal(response.status, 404, path);
    assert.doesNotMatch(await response.text(), /protected asset/);
  }
  assert.equal(delivered(), 6);
  for (const path of ["/assets/site.css", "/assets/home.css", "/assets/home-library.js"]) {
    assert.equal((await visit(path, { loggedIn: false, contentType: "text/html" })).status, 404);
  }
  assert.equal((await visit("/assets/home.css", { loggedIn: false, contentType: "text/css", method: "HEAD" })).status, 200);
  assert.equal((await visit("/assets/home-library.js", { loggedIn: false, contentType: "text/javascript", method: "HEAD" })).status, 200);
  assert.equal((await visit("/assets/home-library.js", { loggedIn: false, contentType: "text/javascript", method: "POST" })).status, 404);
  assert.equal((await visit("/assets/site.css", { loggedIn: false, status: 304 })).status, 304);
});

test("protected pages, archives and APIs still require a traQ session", async (t) => {
  const { visit, delivered } = await fixture(t);
  for (const path of ["/", "/course?id=course-2024-ml", "/years/2024/", "/years/2024/slides.pdf", "/register-6f2a9c/"]) {
    assert.equal((await visit(path, { loggedIn: false })).status, 302, path);
  }
  for (const path of ["/api/materials", "/api/files/test", "/api/public/courses", "/api/auth/%6Cogin"]) {
    assert.equal((await visit(path, { loggedIn: false })).status, 401, path);
  }
  assert.equal(delivered(), 0);
});

test("only the explicit favicon PNG and ICO paths are public with matching image types", async (t) => {
  const { visit, delivered } = await fixture(t);
  for (const [path, contentType] of [
    ["/assets/trap-kaggle.png?v=20261023-favicon-v1", "image/png"],
    ["/favicon.ico", "image/vnd.microsoft.icon"],
    ["/favicon.ico?v=1", "image/x-icon"],
  ]) {
    for (const method of ["GET", "HEAD"]) {
      const response = await visit(path, { loggedIn: false, contentType, method });
      assert.equal(response.status, 200, `${method} ${path}`);
      assert.equal(response.headers.get("Content-Type"), contentType);
    }
  }
  assert.equal(delivered(), 6);
  for (const [path, contentTypes] of [
    ["/assets/trap-kaggle.png", ["text/html", "image/svg+xml", "image/jpeg", "image/x-icon"]],
    ["/favicon.ico", ["text/html", "image/svg+xml", "image/png", "application/octet-stream"]],
  ]) {
    for (const contentType of contentTypes) {
      const response = await visit(path, { loggedIn: false, contentType });
      assert.equal(response.status, 404, `${path} ${contentType}`);
      assert.doesNotMatch(await response.text(), /protected asset/);
    }
    const beforePost = delivered();
    assert.equal((await visit(path, { loggedIn: false, method: "POST" })).status, 404);
    assert.equal(delivered(), beforePost);
  }
  const beforeRejectedPaths = delivered();
  for (const path of [
    "/assets/trap-kaggle%2epng", "/assets/%74rap-kaggle.png", "/favicon%2eico", "/%66avicon.ico",
    "/assets/trap-kaggle.png.bak", "/assets/trap-kaggle.png/", "/assets/favicon.ico", "/assets/another.png",
  ]) {
    assert.equal((await visit(path, { loggedIn: false, contentType: "image/png" })).status, 404, path);
  }
  for (const path of ["/favicon.ico.bak", "/favicon.ico/", "/other/favicon.ico"]) {
    const response = await visit(path, { loggedIn: false, contentType: "image/x-icon" });
    assert.equal(response.status, 302, path);
    assert.match(response.headers.get("Location"), /\/api\/auth\/login/);
  }
  assert.equal(delivered(), beforeRejectedPaths);
});

test("public and unlisted archives retain direct pages, image and stylesheet access", async (t) => {
  const { visit } = await fixture(t);
  for (const path of ["/years/2024/", "/years/2024/index.html", "/years/2024/slides.pdf", "/years/2024/ch01/img/image.png", "/years/2024/style.css", "/years/2024/unlisted.pdf", "/years/2026/", "/years/2028/", "/y%65ars/2024/slides.pdf"]) {
    const response = await visit(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  }
});

test("private course visibility is inherited by every static descendant including HEAD", async (t) => {
  const { visit, delivered } = await fixture(t);
  for (const path of ["/years/2025", "/years/2025/", "/years/2025/index.html", "/years/2025/document/slides.pdf", "/years/2025/image.png", "/years/2025/style.css", "/years%2f2025/document/slides.pdf"]) {
    assert.equal((await visit(path)).status, 404, path);
  }
  assert.equal((await visit("/years/2025/document/slides.pdf", { method: "HEAD" })).status, 404);
  assert.equal(delivered(), 0);
  assert.equal((await visit("/years/2025/document/slides.pdf", { admin: true })).status, 200);
  assert.equal((await visit("/years/2025/", { admin: true, loggedIn: false })).status, 302);
});

test("registered private static files respect old hosts, UTF-8 and Pages HTML aliases", async (t) => {
  const { visit } = await fixture(t);
  for (const path of ["/years/2024/private.pdf", "/years/2024/private.pdf?download=1", "/years/2024/private.html", "/years/2024/private", "/years/2024/private/", "/years/2024/private-directory/", "/years/2024/private-directory", "/years/2024/private-directory/index.html", "/years/2024/private-directory/index", "/years/2024/%E9%9D%9E%E5%85%AC%E9%96%8B.pdf", "/years/2024/owned-by-private.pdf"]) {
    assert.equal((await visit(path)).status, 404, path);
    assert.equal((await visit(path, { admin: true })).status, 200, path);
  }
  assert.equal((await visit("/years/2024/foreign.pdf")).status, 200);
});

test("a private index URL with a trailing slash protects every alias of the same page", async (t) => {
  const { sqlite, visit } = await fixture(t);
  sqlite.exec("INSERT INTO materials (id, lecture_id, external_url, visibility) VALUES ('private-root', 'public-lecture', '/years/2024/index/', 'private')");
  for (const path of ["/years/2024", "/years/2024/", "/years/2024/index", "/years/2024/index/", "/years/2024/index.html", "/years/2024/index.html/"]) {
    assert.equal((await visit(path)).status, 404, path);
    assert.equal((await visit(path, { admin: true })).status, 200, path);
  }
  for (const path of ["/years/2024/private.html/", "/years/2024/private-directory/index/", "/years/2024/private-directory/index.html/"]) {
    assert.equal((await visit(path)).status, 404, path);
  }
  assert.equal((await visit("/years/2024/slides.pdf")).status, 200);
});

test("unknown archives cannot be opened through a different course sharing their year", async (t) => {
  const { sqlite, visit } = await fixture(t);
  for (const path of ["/years", "/years/", "/years/2027/", "/years/2099/slides.pdf"]) {
    assert.equal((await visit(path)).status, 404, path);
    assert.equal((await visit(path, { admin: true })).status, 404, path);
  }
  sqlite.exec("DELETE FROM courses WHERE id = 'course-2024-ml'; INSERT INTO courses VALUES ('same-year', '2024', '/course?id=same-year', 'public')");
  assert.equal((await visit("/years/2024/slides.pdf")).status, 404);
});

test("private ownership wins if several courses explicitly share an archive", async (t) => {
  const { sqlite, visit } = await fixture(t);
  sqlite.exec("INSERT INTO courses VALUES ('second-owner', '2024', '/years/2024/index.html', 'private')");
  assert.equal((await visit("/years/2024/slides.pdf")).status, 404);
  assert.equal((await visit("/years/2024/slides.pdf", { admin: true })).status, 200);
});

test("linking to one archive document does not make a course the owner of the whole year", async (t) => {
  const { sqlite, visit } = await fixture(t);
  sqlite.exec("INSERT INTO courses VALUES ('reference-course', '2024', '/years/2024/supplement/colab.html', 'private')");
  assert.equal((await visit("/years/2024/slides.pdf")).status, 200);
});

test("ambiguous encodings and traversal cannot reach the static asset handler", async (t) => {
  const { visit, delivered } = await fixture(t);
  for (const path of ["/assets/%2e%2e%2fyears/2025/", "/assets/%252e%252e%252fyears/2025/", "/y%2565ars/2025/", "/years//2025/", "/years/2024/%5c../2025/slides.pdf", "/years/2024/%00.pdf", "/years/%ZZ/"]) {
    assert.equal((await visit(path)).status, 404, path);
  }
  assert.equal(delivered(), 0);
  assert.equal(normalizedPathname("/years/2024/%E6%97%A5%E6%9C%AC%E8%AA%9E.pdf"), "/years/2024/日本語.pdf");
});

test("a visibility change takes effect on the next request without an authorization cache", async (t) => {
  const { sqlite, visit } = await fixture(t);
  assert.equal((await visit("/years/2024/slides.pdf")).status, 200);
  sqlite.exec("UPDATE courses SET visibility = 'private' WHERE id = 'course-2024-ml'");
  assert.equal((await visit("/years/2024/slides.pdf")).status, 404);
});

function mapPdf(sqlite, env, id = "migrated", path = "/years/2024/migrated.pdf") {
  sqlite.prepare(`INSERT INTO materials
    (id, lecture_id, external_url, visibility, file_key, file_name, file_size, content_type)
    VALUES (?, 'public-lecture', '', 'public', ?, '移行資料.pdf', 9, 'application/pdf')`)
    .run(id, `materials/archive/${id}.pdf`);
  sqlite.prepare("INSERT INTO material_paths VALUES (?, ?)").run(path, id);
  env.MATERIALS_BUCKET = {
    async get(key) { return { size: 9, body: `R2 PDF ${id}`, httpEtag: '"test"' }; },
    async head(key) { return { size: 9, httpEtag: '"test"' }; },
  };
}

test("migrated old PDF URLs serve the R2 stream instead of the static asset", async (t) => {
  const { sqlite, visit, env, delivered } = await fixture(t);
  mapPdf(sqlite, env);
  const response = await visit("/years/2024/migrated.pdf?download=1");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "application/pdf");
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(await response.text(), "R2 PDF migrated");
  assert.equal(delivered(), 0);
  assert.equal(sqlite.prepare("SELECT material_id FROM access_logs").get().material_id, "migrated");
  assert.equal((await visit("/years/2024/migrated.pdf", { loggedIn: false })).status, 302);
});

test("R2 aliases enforce current material and parent visibility after external URL removal", async (t) => {
  const { sqlite, visit, env, delivered } = await fixture(t);
  mapPdf(sqlite, env);
  sqlite.exec("UPDATE materials SET visibility = 'private' WHERE id = 'migrated'");
  assert.equal((await visit("/years/2024/migrated.pdf")).status, 404);
  assert.equal((await visit("/years/2024/migrated.pdf", { admin: true })).status, 200);
  sqlite.exec("UPDATE materials SET visibility = 'public', lecture_id = 'private-lecture' WHERE id = 'migrated'");
  assert.equal((await visit("/years/2024/migrated.pdf")).status, 404);
  assert.equal((await visit("/years/2024/migrated.pdf", { admin: true })).status, 200);
  assert.equal(delivered(), 0);
});

test("deleted or missing R2 files cannot resurrect a static PDF", async (t) => {
  const { sqlite, visit, env, delivered } = await fixture(t);
  mapPdf(sqlite, env);
  env.MATERIALS_BUCKET.get = async () => null;
  assert.equal((await visit("/years/2024/migrated.pdf")).status, 404);
  sqlite.exec("DELETE FROM materials WHERE id = 'migrated'");
  assert.equal((await visit("/years/2024/migrated.pdf")).status, 404);
  assert.equal((await visit("/years/2024/migrated.pdf/extra")).status, 404);
  assert.equal(delivered(), 0);
});

test("when several materials share an old path, private visibility wins", async (t) => {
  const { sqlite, visit, env } = await fixture(t);
  mapPdf(sqlite, env, "first");
  mapPdf(sqlite, env, "second");
  sqlite.exec("UPDATE materials SET visibility = 'private' WHERE id = 'second'");
  assert.equal((await visit("/years/2024/migrated.pdf")).status, 404);
  assert.equal((await visit("/years/2024/migrated.pdf", { admin: true })).status, 200);
});


test("unregistered PDF paths return 404 instead of a Pages fallback", async (t) => {
  const { visit, delivered } = await fixture(t);
  for (const path of ["/years/2024/not-registered.pdf", "/years/2024/not-registered.PDF", "/years/2024/slides.pdf/"]) {
    assert.equal((await visit(path)).status, 404);
    assert.equal((await visit(path, { admin: true })).status, 404);
  }
  assert.equal(delivered(), 0);
});
