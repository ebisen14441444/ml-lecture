import { json, requireRegisterPath } from "../shared.js";

export async function onRequestGet({ env, params, request }) {
  const material = await env.DB.prepare("SELECT * FROM materials WHERE id = ?")
    .bind(params.id)
    .first();

  if (!material) {
    return json({ error: "Not found" }, 404);
  }

  if (material.visibility === "private" && !requireRegisterPath(request, env)) {
    return json({ error: "Not found" }, 404);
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
  headers.set("Cache-Control", "public, max-age=3600");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Disposition", `${disposition}; filename="${fileName}"`);
  if (isHtml) {
    headers.set("Content-Security-Policy", "sandbox");
  }

  return new Response(object.body, { headers });
}
