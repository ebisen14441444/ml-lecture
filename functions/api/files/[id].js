import { recordAccess } from "../../auth.js";
import { normalizeSiteLink } from "../../site-links.js";
import { json, requireRegisterPath } from "../shared.js";

function contentDisposition(disposition, fileName) {
  const fallback = fileName.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(fileName).replace(/[!'()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export async function onRequestGet({ env, params, request, data, waitUntil }) {
  const resolveExternalUrl = new URL(request.url).searchParams.get("resolve") === "1";
  const material = await env.DB.prepare(
    `SELECT m.*, l.course_id, c.visibility AS course_visibility
     FROM materials m
     LEFT JOIN lectures l ON l.id = m.lecture_id
     LEFT JOIN courses c ON c.id = l.course_id
     WHERE m.id = ?`
  )
    .bind(params.id)
    .first();

  if (!material) {
    return json({ error: "Not found" }, 404);
  }

  if (
    (resolveExternalUrl || material.visibility === "private" || material.course_visibility === "private") &&
    !requireRegisterPath(request, env, data?.authSession)
  ) {
    return json({ error: "Not found" }, 404);
  }

  const accessLog = recordAccess(request, env, data?.authSession, {
    resourceType: "material",
    resourcePath: `/api/files/${material.id}`,
    materialId: material.id,
    courseId: material.course_id || null,
    lectureId: material.lecture_id || null,
  }).catch((error) => {
    console.error("Failed to record material access", error);
  });
  if (waitUntil) {
    waitUntil(accessLog);
  } else {
    await accessLog;
  }

  if (material.external_url) {
    const externalUrl = normalizeSiteLink(material.external_url);
    if (resolveExternalUrl) {
      return json({ externalUrl });
    }
    return new Response(null, {
      status: 302,
      headers: {
        Location: externalUrl,
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "strict-origin-when-cross-origin",
      },
    });
  }

  const object = await env.MATERIALS_BUCKET.get(material.file_key);
  if (!object) {
    return json({ error: "File not found" }, 404);
  }

  const headers = new Headers();
  const fileName = material.file_name || "material";
  const isHtml =
    material.content_type === "text/html" ||
    material.content_type === "application/xhtml+xml" ||
    fileName.toLowerCase().endsWith(".html") ||
    fileName.toLowerCase().endsWith(".htm");
  const isJson =
    material.content_type === "application/json" ||
    material.content_type === "application/x-ipynb+json" ||
    fileName.toLowerCase().endsWith(".json") ||
    fileName.toLowerCase().endsWith(".ipynb");
  const disposition = isHtml || isJson ? "attachment" : "inline";

  headers.set("Content-Type", material.content_type);
  headers.set("Content-Length", String(object.size));
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Disposition", contentDisposition(disposition, fileName));
  if (isHtml) {
    headers.set("Content-Security-Policy", "sandbox");
  }

  return new Response(object.body, { headers });
}
