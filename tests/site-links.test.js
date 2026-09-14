import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSiteLink } from "../functions/site-links.js";
import { toCourse, toMaterial } from "../functions/api/shared.js";

test("legacy production, preview, and branch links use the authenticated site", () => {
  for (const host of ["ml-lecture.pages.dev", "ml-lecture-site.pages.dev",
    "old-build.ml-lecture.pages.dev", "main.ml-lecture-site.pages.dev"]) {
    assert.equal(normalizeSiteLink(`https://${host}/years/2024/slides.pdf?download=1#page=2`),
      "https://ml-lecture.com/years/2024/slides.pdf?download=1#page=2");
  }
  // A path starting with two slashes must not become a protocol-relative redirect.
  assert.equal(normalizeSiteLink("https://ml-lecture.pages.dev//example.org/file"),
    "https://ml-lecture.com//example.org/file");
});

test("relative, current-site, and unrelated external URLs retain their destinations", () => {
  for (const value of ["/years/2024/", "https://ml-lecture.com/course?id=1",
    "https://example.org/slides", "https://ml-lecture.pages.dev.example.org/slides",
    "https://not-ml-lecture.pages.dev/slides"]) {
    assert.equal(normalizeSiteLink(value), value);
  }
  assert.equal(normalizeSiteLink(null), "");
});

test("API course and material links no longer expose old deployment destinations", () => {
  const old = "https://ml-lecture.pages.dev/years/2024/";
  assert.equal(toCourse({ href: old }).href, "https://ml-lecture.com/years/2024/");
  const material = toMaterial({ id: "archive", external_url: old, file_name: old });
  assert.equal(material.externalUrl, "https://ml-lecture.com/years/2024/");
  assert.equal(material.fileName, material.externalUrl);
  assert.equal(material.downloadUrl, "/api/files/archive");
});
