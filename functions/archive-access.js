import { requireRegisterPath } from "./api/shared.js";

const SITE_HOSTS = new Set([
  "ml-lecture.com",
  "ml-lecture-site.pages.dev",
  "ml-lecture.pages.dev",
]);

export function normalizedPathname(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  // Reject ambiguous paths instead of relying on the asset server's decoding.
  if (
    /[\\\u0000-\u001f\u007f]/.test(decoded) ||
    /%[0-9a-f]{2}/i.test(decoded) ||
    decoded.includes("//") ||
    decoded.split("/").some((part) => part === "." || part === "..")
  ) {
    return null;
  }
  return decoded;
}

function sitePath(value, request, env) {
  if (!value) return null;
  try {
    const requestUrl = new URL(request.url);
    const url = new URL(value, `${requestUrl.origin}/`);
    const siteHost = env.SITE_ORIGIN ? new URL(env.SITE_ORIGIN).hostname : "ml-lecture.com";
    const knownHost = SITE_HOSTS.has(url.hostname) ||
      url.hostname === requestUrl.hostname || url.hostname === siteHost ||
      url.hostname.endsWith(".ml-lecture-site.pages.dev") ||
      url.hostname.endsWith(".ml-lecture.pages.dev");
    if (!["http:", "https:"].includes(url.protocol) || !knownHost) return null;
    return normalizedPathname(url.pathname);
  } catch {
    return null;
  }
}

function canonicalStaticPath(pathname) {
  return pathname
    .replace(/\/$/, "")
    .replace(/\/index(?:\.html)?$/, "")
    .replace(/\.html$/, "");
}

export async function canAccessArchivePath({ env, request, pathname, session }) {
  const match = pathname.match(/^\/years\/([^/]+)(?:\/|$)/);
  if (!match) return false;

  const year = match[1];
  const archiveRoot = `/years/${year}`;
  const { results: courses } = await env.DB.prepare(
    "SELECT id, year, href, visibility FROM courses"
  ).all();
  const owners = courses.filter((course) => {
    const coursePath = sitePath(course.href, request, env);
    return course.id === `course-${year}-ml` ||
      (coursePath !== null && canonicalStaticPath(coursePath) === archiveRoot);
  });
  // A matching year alone is not ownership: another course can share that year.
  if (owners.length === 0) return false;

  const isAdmin = requireRegisterPath(request, env, session);
  if (owners.some((course) => !["public", "unlisted"].includes(course.visibility))) {
    return isAdmin;
  }

  const { results: restrictedMaterials } = await env.DB.prepare(
    `SELECT m.external_url
     FROM materials m
     LEFT JOIN lectures l ON l.id = m.lecture_id
     LEFT JOIN courses c ON c.id = l.course_id
     WHERE m.external_url IS NOT NULL AND m.external_url != ''
       AND (m.visibility = 'private' OR c.visibility = 'private')`
  ).all();
  const target = canonicalStaticPath(pathname);
  const restricted = restrictedMaterials.some((material) => {
    const materialPath = sitePath(material.external_url, request, env);
    return materialPath !== null && canonicalStaticPath(materialPath) === target;
  });
  return !restricted || isAdmin;
}
