import { json, SUPPLEMENT_LECTURE_ID, toMaterial } from "../shared.js";

export async function onRequestGet({ env }) {
  const result = await env.DB.prepare(
    `SELECT * FROM materials
     WHERE lecture_id = ? AND visibility = 'public'
     ORDER BY created_at DESC`
  )
    .bind(SUPPLEMENT_LECTURE_ID)
    .all();

  return json(result.results.map(toMaterial));
}
