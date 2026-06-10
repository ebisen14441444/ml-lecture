import { json, listCourses } from "../shared.js";

export async function onRequestGet({ env }) {
  return json(await listCourses(env.DB, { includePrivate: false }));
}
