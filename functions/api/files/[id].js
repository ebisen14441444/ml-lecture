import { serveMaterial } from "../../material-files.js";

export async function onRequestGet(context) {
  const material = await context.env.DB.prepare(
    `SELECT m.*, l.course_id, c.visibility AS course_visibility
     FROM materials m
     LEFT JOIN lectures l ON l.id = m.lecture_id
     LEFT JOIN courses c ON c.id = l.course_id
     WHERE m.id = ?`
  )
    .bind(context.params.id)
    .first();
  return serveMaterial(context, material);
}

export const onRequestHead = onRequestGet;
