import {
  cleanText,
  getCourse,
  json,
  listCourses,
  notFound,
  requireRegisterPath,
} from "../shared.js";

function normalizeCourse(payload, existing = {}) {
  const year = cleanText(payload.year, 12);
  const title = cleanText(payload.title, 120);
  const description = cleanText(payload.description, 400);
  const href = cleanText(payload.href, 2048);
  const startDate = cleanText(payload.startDate, 32);
  const endDate = cleanText(payload.endDate, 32);
  const lectureNumberFormat = String(payload.lectureNumberFormat ?? existing.lecture_number_format ?? "").trim() || "第{n}回";
  const visibility = cleanText(payload.visibility, 16) || "public";

  if (!year) {
    throw new Error("年度を入力してください。");
  }
  if (!title) {
    throw new Error("講習会名を入力してください。");
  }
  if (!["public", "unlisted", "private"].includes(visibility)) {
    throw new Error("公開範囲を確認してください。");
  }
  if (lectureNumberFormat.length > 80 || !lectureNumberFormat.includes("{n}")) {
    throw new Error("番号の表示形式は {n} を含む 80 文字以内で入力してください。");
  }
  if (!startDate || !endDate) {
    throw new Error("実施期間を入力してください。");
  }
  if (startDate > endDate) {
    throw new Error("実施期間の終了日は開始日以降にしてください。");
  }
  if (href) {
    try {
      new URL(href, "https://ml-lecture.pages.dev");
    } catch {
      throw new Error("リンク先の形式を確認してください。");
    }
  }

  return { year, title, description, href, startDate, endDate, lectureNumberFormat, visibility };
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
        (id, year, title, description, href, start_date, end_date, lecture_number_format,
         visibility, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        course.year,
        course.title,
        course.description,
        course.href,
        course.startDate,
        course.endDate,
        course.lectureNumberFormat,
        course.visibility,
        now,
        now
      )
      .run();

    return json({ course: await getCourse(env.DB, id) }, 201);
  } catch (error) {
    return json({ error: error.message || "講習会を登録できませんでした。" }, 400);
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
      throw new Error("講習会を選択してください。");
    }

    const existing = await env.DB.prepare("SELECT * FROM courses WHERE id = ?")
      .bind(id)
      .first();
    if (!existing) {
      return json({ error: "講習会が見つかりません。" }, 404);
    }

    const course = normalizeCourse(payload, existing);
    const now = new Date().toISOString();

    await env.DB.prepare(
      `UPDATE courses
       SET year = ?, title = ?, description = ?, href = ?, start_date = ?,
           end_date = ?, lecture_number_format = ?, visibility = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        course.year,
        course.title,
        course.description,
        course.href,
        course.startDate,
        course.endDate,
        course.lectureNumberFormat,
        course.visibility,
        now,
        id
      )
      .run();

    return json({ course: await getCourse(env.DB, id) });
  } catch (error) {
    return json({ error: error.message || "講習会を更新できませんでした。" }, 400);
  }
}
