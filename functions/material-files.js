import { recordAccess } from "./auth.js";
import { normalizeSiteLink } from "./site-links.js";
import { json, requireRegisterPath } from "./api/shared.js";

function contentDisposition(disposition, fileName) {
  const fallback = fileName.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(fileName).replace(/[!'()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function fileHeaders(material, object) {
  const fileName = material.file_name || "material";
  const contentType = material.content_type || object.httpMetadata?.contentType || "application/octet-stream";
  const isHtml = /^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(contentType) || /\.html?$/i.test(fileName);
  const isJson = /^(?:application\/json|application\/x-ipynb\+json)(?:;|$)/i.test(contentType) || /\.(?:json|ipynb)$/i.test(fileName);
  const headers = new Headers({
    "Content-Type": contentType,
    "Content-Length": String(object.size),
    "Content-Disposition": contentDisposition(isHtml || isJson ? "attachment" : "inline", fileName),
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
  });
  if (object.httpEtag) headers.set("ETag", object.httpEtag);
  if (object.uploaded) headers.set("Last-Modified", object.uploaded.toUTCString());
  if (isHtml) headers.set("Content-Security-Policy", "sandbox");
  return headers;
}

// Unsupported units, malformed syntax and multipart requests are served in full.
// A syntactically valid single range with no available bytes gets 416.
function singleRange(value, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!match || (!match[1] && !match[2])) return null;
  const total = BigInt(size);
  if (total === 0n) return { unsatisfiable: true };
  if (!match[1]) {
    const suffix = BigInt(match[2]);
    if (suffix === 0n) return { unsatisfiable: true };
    const length = suffix > total ? total : suffix;
    return { offset: Number(total - length), length: Number(length) };
  }
  const start = BigInt(match[1]);
  const requestedEnd = match[2] ? BigInt(match[2]) : total - 1n;
  if (start >= total || requestedEnd < start) return { unsatisfiable: true };
  const end = requestedEnd >= total ? total - 1n : requestedEnd;
  return { offset: Number(start), length: Number(end - start + 1n) };
}

function matchesIfRange(value, object) {
  if (!value) return true;
  // If-Range requires a strong entity tag, or an exact Last-Modified match.
  if (value.startsWith('"')) return value === object.httpEtag;
  if (value.startsWith("W/")) return false;
  return Boolean(object.uploaded && value === object.uploaded.toUTCString());
}

async function materialResponse(context, material) {
  const { env, request, data } = context;
  if (!["GET", "HEAD"].includes(request.method)) {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" } });
  }
  if (!material) return json({ error: "Not found" }, 404);

  const requestUrl = new URL(request.url);
  const resolveExternalUrl = requestUrl.searchParams.get("resolve") === "1";
  if (
    (resolveExternalUrl || material.visibility === "private" || material.course_visibility === "private") &&
    !requireRegisterPath(request, env, data?.authSession)
  ) {
    return json({ error: "Not found" }, 404);
  }

  const accessLog = recordAccess(request, env, data?.authSession, {
    resourceType: "material",
    resourcePath: requestUrl.pathname,
    materialId: material.id,
    courseId: material.course_id || null,
    lectureId: material.lecture_id || null,
  }).catch((error) => {
    console.error("Failed to record material access", error);
  });
  if (context.waitUntil) {
    context.waitUntil(accessLog);
  } else {
    await accessLog;
  }

  if (material.external_url) {
    const externalUrl = normalizeSiteLink(material.external_url);
    if (resolveExternalUrl) return json({ externalUrl });
    return new Response(null, {
      status: 302,
      headers: {
        Location: externalUrl,
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "strict-origin-when-cross-origin",
      },
    });
  }

  const bucket = env.MATERIALS_BUCKET;
  const isHead = request.method === "HEAD";
  const rangeHeader = isHead ? null : request.headers.get("Range");
  if (isHead || rangeHeader) {
    const metadata = await bucket.head(material.file_key);
    if (!metadata) return json({ error: "File not found" }, 404);
    if (isHead) return new Response(null, { headers: fileHeaders(material, metadata) });

    const range = matchesIfRange(request.headers.get("If-Range"), metadata)
      ? singleRange(rangeHeader, metadata.size)
      : null;
    if (range?.unsatisfiable) {
      const headers = fileHeaders(material, metadata);
      headers.set("Content-Range", `bytes */${metadata.size}`);
      headers.set("Content-Length", "0");
      return new Response(null, { status: 416, headers });
    }
    if (range) {
      const object = await bucket.get(material.file_key, {
        range,
        // Do not splice bytes from a different version if an upload raced head().
        onlyIf: { etagMatches: metadata.etag },
      });
      if (!object) return json({ error: "File not found" }, 404);
      if (object.body !== undefined) {
        const headers = fileHeaders(material, object);
        headers.set("Content-Length", String(range.length));
        headers.set("Content-Range", `bytes ${range.offset}-${range.offset + range.length - 1}/${object.size}`);
        return new Response(object.body, { status: 206, headers });
      }
      // A failed condition returns metadata without a body. Fall back to a fresh
      // full response rather than returning an inconsistent partial document.
    }
  }

  const object = await bucket.get(material.file_key);
  if (!object) return json({ error: "File not found" }, 404);
  return new Response(object.body, { headers: fileHeaders(material, object) });
}

/** Serve a joined material row through the same policy for API and legacy URLs. */
export async function serveMaterial(context, material) {
  const response = await materialResponse(context, material);
  if (context.request.method !== "HEAD") return response;
  return new Response(null, { status: response.status, statusText: response.statusText, headers: response.headers });
}
