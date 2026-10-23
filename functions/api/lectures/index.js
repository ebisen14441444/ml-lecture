import {
  cleanText,
  json,
  listLecturesWithMaterials,
  notFound,
  requireRegisterPath,
  toLecture,
} from "../shared.js";

function normalizeLecture(payload, existing = {}) {
  const courseId = cleanText(payload.courseId, 80);
  const year = cleanText(payload.year, 12);
  const lectureNo = ["number", "string"].includes(typeof payload.lectureNo)
    ? Number(payload.lectureNo)
    : Number.NaN;
  const displayLabel = String(payload.displayLabel ?? existing.display_label ?? "").trim();
  const title = cleanText(payload.title, 120);
  const lectureDate = cleanText(payload.lectureDate, 32);
  const note = cleanText(payload.note, 600);

  if (!courseId) {
    throw new Error("紐づける講習会を選択してください。");
  }
  if (!Number.isSafeInteger(lectureNo) || lectureNo < 1) {
    throw new Error("並び順は 1 以上の整数で入力してください。");
  }
  if (displayLabel.length > 80) {
    throw new Error("番号の表示名は 80 文字以内で入力してください。");
  }
  if (!lectureDate) {
    throw new Error("実施日を入力してください。");
  }

  return { courseId, year, lectureNo, displayLabel, title, lectureDate, note };
}

export async function onRequestGet({ env, request, data }) {
  if (!requireRegisterPath(request, env, data?.authSession)) {
    return notFound();
  }

  return json(await listLecturesWithMaterials(env.DB));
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
    const lecture = normalizeLecture(payload);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    const course = await env.DB.prepare("SELECT id, year FROM courses WHERE id = ?")
      .bind(lecture.courseId)
      .first();
    if (!course) {
      return json({ error: "講習会が見つかりません。" }, 404);
    }

    await env.DB.prepare(
      `INSERT INTO lectures
        (id, course_id, year, lecture_no, display_label, title, lecture_date, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        lecture.courseId,
        lecture.year || course.year,
        lecture.lectureNo,
        lecture.displayLabel,
        lecture.title,
        lecture.lectureDate,
        lecture.note,
        now,
        now
      )
      .run();

    const row = await env.DB.prepare("SELECT * FROM lectures WHERE id = ?")
      .bind(id)
      .first();

    return json({ lecture: { ...toLecture(row), materials: [] } }, 201);
  } catch (error) {
    const message = String(error.message || "");
    if (message.includes("UNIQUE")) {
      return json({ error: "同じ講習会の同じ並び順はすでに登録されています。" }, 409);
    }
    return json({ error: message || "講義を登録できませんでした。" }, 400);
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
      throw new Error("講義を選択してください。");
    }

    const existing = await env.DB.prepare("SELECT * FROM lectures WHERE id = ?")
      .bind(id)
      .first();
    if (!existing) {
      return json({ error: "講義が見つかりません。" }, 404);
    }

    const lecture = normalizeLecture(payload, existing);
    const course = await env.DB.prepare("SELECT id, year FROM courses WHERE id = ?")
      .bind(lecture.courseId)
      .first();
    if (!course) {
      return json({ error: "講習会が見つかりません。" }, 404);
    }

    const now = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE lectures
       SET course_id = ?, year = ?, lecture_no = ?, display_label = ?, title = ?, lecture_date = ?,
           note = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        lecture.courseId,
        lecture.year || course.year,
        lecture.lectureNo,
        lecture.displayLabel,
        lecture.title,
        lecture.lectureDate,
        lecture.note,
        now,
        id
      )
      .run();

    const row = await env.DB.prepare("SELECT * FROM lectures WHERE id = ?")
      .bind(id)
      .first();

    return json({ lecture: { ...toLecture(row), materials: [] } });
  } catch (error) {
    const message = String(error.message || "");
    if (message.includes("UNIQUE")) {
      return json({ error: "同じ講習会の同じ並び順はすでに登録されています。" }, 409);
    }
    return json({ error: message || "講義を更新できませんでした。" }, 400);
  }
}
