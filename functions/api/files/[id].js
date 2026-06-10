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
  headers.set("Content-Type", material.content_type);
  headers.set("Content-Length", String(object.size));
  headers.set("Cache-Control", "public, max-age=3600");
  headers.set("Content-Disposition", `inline; filename="${material.file_name}"`);

  return new Response(object.body, { headers });
}
