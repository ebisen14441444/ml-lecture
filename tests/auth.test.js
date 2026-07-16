import assert from "node:assert/strict";
import test from "node:test";

import {
  callbackUrl,
  canonicalOrigin,
  createOAuthRequest,
  oauthCookie,
  parseCookies,
  safeReturnTo,
  sessionCookie,
  sha256Base64Url,
} from "../functions/auth.js";
import { onRequest as authMiddleware } from "../functions/_middleware.js";
import { REGISTER_PATH, requireRegisterPath, toMaterial } from "../functions/api/shared.js";

test("safeReturnTo accepts local paths and rejects external redirects", () => {
  assert.equal(safeReturnTo("/course?id=abc"), "/course?id=abc");
  assert.equal(safeReturnTo("https://evil.example/"), "/");
  assert.equal(safeReturnTo("//evil.example/"), "/");
  assert.equal(safeReturnTo("javascript:alert(1)"), "/");
});

test("auth cookies use host-only security attributes", () => {
  for (const value of [sessionCookie("session"), oauthCookie("oauth")]) {
    assert.match(value, /Path=\//);
    assert.match(value, /HttpOnly/);
    assert.match(value, /Secure/);
    assert.match(value, /SameSite=Lax/);
    assert.doesNotMatch(value, /Domain=/);
  }
});

test("malformed cookie encoding does not crash authentication", () => {
  const request = new Request("https://ml-lecture.com/", {
    headers: { Cookie: "broken=%E0%A4%A; valid=value" },
  });

  assert.deepEqual(parseCookies(request), {
    broken: "%E0%A4%A",
    valid: "value",
  });
});

test("unauthenticated page redirects are never cached", async () => {
  const response = await authMiddleware({
    request: new Request("https://ml-lecture.com/course?id=course-1"),
    env: {
      TRAQ_CLIENT_ID: "client-id",
      TRAQ_CLIENT_SECRET: "client-secret",
    },
    data: {},
  });

  assert.equal(response.status, 302);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Vary"), "Cookie");
  assert.equal(
    response.headers.get("Location"),
    "https://ml-lecture.com/api/auth/login?return_to=%2Fcourse%3Fid%3Dcourse-1"
  );
});

test("canonical callback uses ml-lecture.com outside local development", () => {
  const productionRequest = new Request("https://ml-lecture-site.pages.dev/");
  assert.equal(canonicalOrigin(productionRequest), "https://ml-lecture.com");
  assert.equal(
    callbackUrl(productionRequest),
    "https://ml-lecture.com/api/auth/callback"
  );

  const localRequest = new Request("http://127.0.0.1:8788/");
  assert.equal(canonicalOrigin(localRequest), "http://127.0.0.1:8788");
});

test("OAuth request uses state, PKCE, and the minimum OIDC scopes", async () => {
  const statements = [];
  const env = {
    TRAQ_CLIENT_ID: "client-id",
    TRAQ_CLIENT_SECRET: "client-secret",
    DB: {
      prepare(sql) {
        const statement = {
          sql,
          values: [],
          bind(...values) {
            this.values = values;
            return this;
          },
        };
        statements.push(statement);
        return statement;
      },
      async batch(batchStatements) {
        assert.equal(batchStatements.length, 2);
      },
    },
  };

  const result = await createOAuthRequest(
    new Request("https://ml-lecture.com/course?id=abc"),
    env,
    "/course?id=abc"
  );
  const authorizeUrl = new URL(result.authorizeUrl);

  assert.equal(authorizeUrl.origin, "https://q.trap.jp");
  assert.equal(authorizeUrl.pathname, "/api/v3/oauth2/authorize");
  assert.equal(authorizeUrl.searchParams.get("client_id"), "client-id");
  assert.equal(authorizeUrl.searchParams.get("scope"), "openid profile");
  assert.equal(authorizeUrl.searchParams.get("code_challenge_method"), "S256");
  assert.ok(authorizeUrl.searchParams.get("state"));
  assert.ok(authorizeUrl.searchParams.get("code_challenge"));
  assert.ok(result.browserToken);
  assert.equal(statements.length, 2);
});

test("admin authorization requires both traQ session and configured token", () => {
  const request = new Request("https://ml-lecture.com/api/courses", {
    headers: {
      "X-Register-Path": REGISTER_PATH,
      "X-Admin-Token": "admin-secret",
    },
  });
  const env = {
    TRAQ_CLIENT_ID: "client-id",
    ADMIN_TOKEN: "admin-secret",
  };

  assert.equal(requireRegisterPath(request, env, { userId: "user" }), true);
  assert.equal(requireRegisterPath(request, env, null), false);
  assert.equal(requireRegisterPath(request, { TRAQ_CLIENT_ID: "client-id" }, { userId: "user" }), false);
});

test("material links always pass through the authenticated file endpoint", () => {
  const material = toMaterial({
    id: "material-id",
    lecture_id: "lecture-id",
    title: "外部資料",
    material_type: "url",
    visibility: "public",
    note: "",
    file_name: "https://example.com/slides",
    file_size: 0,
    content_type: "text/uri-list",
    external_url: "https://example.com/slides",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  });

  assert.equal(material.downloadUrl, "/api/files/material-id");
  assert.equal(material.externalUrl, "https://example.com/slides");
});

test("SHA-256 helper returns URL-safe output", async () => {
  const digest = await sha256Base64Url("ml-lecture");
  assert.match(digest, /^[A-Za-z0-9_-]+$/);
  assert.equal(digest.includes("="), false);
});
