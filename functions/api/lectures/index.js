import {
  cleanText,
  json,
  listLecturesWithMaterials,
  notFound,
  requireRegisterPath,
  toLecture,
} from "../shared.js";

function normalizeLecture(payload) {
  const courseId = cleanText(payload.courseId, 80);
  const year = cleanText(payload.year, 12);
  const hasLectureNo = payload.lectureNo !== undefined && payload.lectureNo !== null &&
    !(typeof payload.lectureNo === "string" && payload.lectureNo.trim() === "");
  const lectureNo = !hasLectureNo ? null : ["number", "string"].includes(typeof payload.lectureNo)
    ? Number(payload.lectureNo)
    : Number.NaN;
  const title = cleanText(payload.title, 120);
  const lectureDate = cleanText(payload.lectureDate, 32);
  const note = cleanText(payload.note, 600);

  if (!courseId) {
    throw new Error("紐づけるイベントを選択してください。");
  }
  if (lectureNo !== null && (!Number.isSafeInteger(lectureNo) || lectureNo < 1)) {
    throw new Error("並び順は 1 以上の整数で入力してください。");
  }
  if (!lectureDate) {
    throw new Error("実施日を入力してください。");
  }

  return { courseId, year, lectureNo, title, lectureDate, note };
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
      return json({ error: "イベントが見つかりません。" }, 404);
    }

    await env.DB.prepare(
      `INSERT INTO lectures
        (id, course_id, year, lecture_no, title, lecture_date, note, created_at, updated_at)
       VALUES (?, ?, ?, COALESCE(?, (
         SELECT CASE WHEN COALESCE(MAX(lecture_no), 0) < 9007199254740991
           THEN COALESCE(MAX(lecture_no), 0) + 1 END
         FROM lectures WHERE course_id = ? AND lecture_no > 0
       )), ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        lecture.courseId,
        lecture.year || course.year,
        lecture.lectureNo,
        lecture.courseId,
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
      return json({ error: "同じイベントの同じ並び順はすでに登録されています。" }, 409);
    }
    if (message.includes("NOT NULL constraint failed: lectures.lecture_no")) {
      return json({ error: "並び順を自動で割り当てられませんでした。番号を指定してください。" }, 400);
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

    const existing = await env.DB.prepare("SELECT id, lecture_no FROM lectures WHERE id = ?")
      .bind(id)
      .first();
    if (!existing) {
      return json({ error: "講義が見つかりません。" }, 404);
    }

    const lecture = normalizeLecture(payload);
    const course = await env.DB.prepare("SELECT id, year FROM courses WHERE id = ?")
      .bind(lecture.courseId)
      .first();
    if (!course) {
      return json({ error: "イベントが見つかりません。" }, 404);
    }

    const now = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE lectures
       SET course_id = ?, year = ?, lecture_no = COALESCE(?, lecture_no), title = ?, lecture_date = ?,
           note = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        lecture.courseId,
        lecture.year || course.year,
        lecture.lectureNo,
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
      return json({ error: "同じイベントの同じ並び順はすでに登録されています。" }, 409);
    }
    return json({ error: message || "講義を更新できませんでした。" }, 400);
  }
}
