import {
  cleanText,
  getCourse,
  json,
  listCourses,
  listLecturesWithMaterials,
  notFound,
  requireRegisterPath,
} from "../shared.js";

function normalizeCourse(payload, existing = {}) {
  const year = cleanText(payload.year, 12);
  const title = cleanText(payload.title, 120);
  const description = cleanText(payload.description, 400);
  const startDate = cleanText(payload.startDate, 32);
  const lectureNumberFormat = String(payload.lectureNumberFormat ?? existing.lecture_number_format ?? "").trim();
  const visibility = cleanText(payload.visibility, 16) || "public";
  const homeSection = payload.homeSection === undefined
    ? existing.home_section ?? "archive"
    : payload.homeSection;

  if (!year) {
    throw new Error("年度を入力してください。");
  }
  if (!title) {
    throw new Error("イベント名を入力してください。");
  }
  if (!["public", "unlisted", "private"].includes(visibility)) {
    throw new Error("公開範囲を確認してください。");
  }
  if (!["event", "archive"].includes(homeSection)) {
    throw new Error("表示先を選択してください。");
  }
  if (lectureNumberFormat.length > 80 || (lectureNumberFormat && !lectureNumberFormat.includes("{n}"))) {
    throw new Error("番号の表示形式は {n} を含む 80 文字以内で入力してください。");
  }
  if (!startDate) {
    throw new Error("実施開始日を入力してください。");
  }

  return { year, title, description, startDate, lectureNumberFormat, visibility, homeSection };
}

export async function onRequestGet({ env, request, data }) {
  if (!requireRegisterPath(request, env, data?.authSession)) {
    return notFound();
  }

  return json({ courses: await listCourses(env.DB, { includePrivate: true }) });
}

export async function onRequestPost({ env, request, data }) {
  if (!requireRegisterPath(request, env, data?.authSession)) {
    return notFound();
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "JSON を読み込めませんでした。" }, 400);
  }

  try {
    const course = normalizeCourse(payload);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    await env.DB.prepare(
      `INSERT INTO courses
        (id, year, title, description, href, start_date, lecture_number_format,
         visibility, home_section, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        course.year,
        course.title,
        course.description,
        "",
        course.startDate,
        course.lectureNumberFormat,
        course.visibility,
        course.homeSection,
        now,
        now
      )
      .run();

    return json({ course: await getCourse(env.DB, id) }, 201);
  } catch (error) {
    return json({ error: error.message || "イベントを登録できませんでした。" }, 400);
  }
}

export async function onRequestPut({ env, request, data }) {
  if (!requireRegisterPath(request, env, data?.authSession)) {
    return notFound();
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "JSON を読み込めませんでした。" }, 400);
  }

  try {
    const id = cleanText(payload.id, 80);
    if (!id) {
      throw new Error("イベントを選択してください。");
    }

    const existing = await env.DB.prepare("SELECT * FROM courses WHERE id = ?")
      .bind(id)
      .first();
    if (!existing) {
      return json({ error: "イベントが見つかりません。" }, 404);
    }

    const course = normalizeCourse(payload, existing);
    const now = new Date().toISOString();

    await env.DB.prepare(
      `UPDATE courses
       SET year = ?, title = ?, description = ?, start_date = ?,
           lecture_number_format = ?, visibility = ?, home_section = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        course.year,
        course.title,
        course.description,
        course.startDate,
        course.lectureNumberFormat,
        course.visibility,
        course.homeSection,
        now,
        id
      )
      .run();

    return json({ course: await getCourse(env.DB, id) });
  } catch (error) {
    return json({ error: error.message || "イベントを更新できませんでした。" }, 400);
  }
}

export async function onRequestDelete({ env, request, data }) {
  if (!requireRegisterPath(request, env, data?.authSession)) {
    return notFound();
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "JSON を読み込めませんでした。" }, 400);
  }
  const id = cleanText(payload?.id, 80);
  if (!id) {
    return json({ error: "削除するイベントを選択してください。" }, 400);
  }

  let fileKeys;
  try {
    const existing = await env.DB.prepare("SELECT id FROM courses WHERE id = ?")
      .bind(id)
      .first();
    if (!existing) return json({ error: "イベントが見つかりません。" }, 404);

    // Enumerate objects inside the same transaction as the deletes so a newly
    // attached material cannot be deleted from D1 without entering cleanup.
    const [files] = await env.DB.batch([
      env.DB.prepare(
        `SELECT DISTINCT m.file_key
         FROM materials m
         JOIN lectures l ON l.id = m.lecture_id
         WHERE l.course_id = ? AND m.file_key != ''`
      ).bind(id),
      env.DB.prepare(
        "DELETE FROM materials WHERE lecture_id IN (SELECT id FROM lectures WHERE course_id = ?)"
      ).bind(id),
      env.DB.prepare("DELETE FROM lectures WHERE course_id = ?").bind(id),
      env.DB.prepare("DELETE FROM courses WHERE id = ?").bind(id),
    ]);
    fileKeys = files.results.map((row) => row.file_key);
  } catch {
    return json({ error: "イベントを削除できませんでした。再度お試しください。" }, 500);
  }

  const cleanup = await Promise.allSettled(fileKeys.map(async (fileKey) => {
    const referenced = await env.DB.prepare("SELECT id FROM materials WHERE file_key = ? LIMIT 1")
      .bind(fileKey)
      .first();
    if (!referenced) await env.MATERIALS_BUCKET.delete(fileKey);
  }));
  const fileCleanupPending = cleanup.some((result) => result.status === "rejected");

  const deleted = {
    deletedId: id,
    fileCleanupPending,
  };
  try {
    return json({
      ...deleted,
      courses: await listCourses(env.DB, { includePrivate: true }),
      ...(await listLecturesWithMaterials(env.DB)),
    });
  } catch {
    return json({ ...deleted, refreshRequired: true });
  }
}
