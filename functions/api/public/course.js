import { getPublicCourseWithLectures, json, notFound } from "../shared.js";

export async function onRequestGet({ env, request }) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") || "";

  if (!id) {
    return notFound();
  }

  const course = await getPublicCourseWithLectures(env.DB, id);
  if (!course) {
    return notFound();
  }

  return json(course);
}
