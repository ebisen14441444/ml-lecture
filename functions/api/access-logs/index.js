import { json, notFound, requireRegisterPath } from "../shared.js";

export async function onRequestGet({ env, request, data }) {
  if (!requireRegisterPath(request, env, data?.authSession)) {
    return notFound();
  }

  const url = new URL(request.url);
  const requestedLimit = Number.parseInt(url.searchParams.get("limit"), 10);
  const limit = Number.isInteger(requestedLimit)
    ? Math.min(Math.max(requestedLimit, 1), 200)
    : 100;
  const result = await env.DB.prepare(
    `SELECT id, user_id, username, resource_type, resource_path, material_id,
            course_id, lecture_id, accessed_at, user_agent, ip_hash
     FROM access_logs
     ORDER BY accessed_at DESC
     LIMIT ?`
  )
    .bind(limit)
    .all();

  return json({ accessLogs: result.results });
}
