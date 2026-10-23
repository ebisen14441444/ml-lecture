import { normalizeSiteLink } from "../site-links.js";

export const REGISTER_PATH = "register-6f2a9c";
export const SUPPLEMENT_LECTURE_ID = "supplement-materials";

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

export function requireRegisterPath(request, env = {}, authSession = null) {
  if (env.TRAQ_CLIENT_ID && !authSession) {
    return false;
  }

  if (request.headers.get("X-Register-Path") !== REGISTER_PATH) {
    return false;
  }

  const expectedToken = env.ADMIN_TOKEN;
  if (!expectedToken) {
    return false;
  }

  return request.headers.get("X-Admin-Token") === expectedToken;
}

export function notFound() {
  return json({ error: "Not found" }, 404);
}

export function cleanText(value, maxLength) {
  return String(value || "").trim().slice(0, maxLength);
}

export function toLecture(row) {
  return {
    id: row.id,
    courseId: row.course_id || "",
    year: row.year,
    lectureNo: row.lecture_no,
    displayLabel: row.display_label || "",
    title: row.title,
    lectureDate: row.lecture_date || "",
    note: row.note || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toCourse(row) {
  return {
    id: row.id,
    year: row.year,
    title: row.title,
    description: row.description || "",
    href: normalizeSiteLink(row.href),
    startDate: row.start_date || "",
    endDate: row.end_date || "",
    totalLectures: row.lecture_count || 0,
    lectureNumberFormat: row.lecture_number_format || "第{n}回",
    visibility: row.visibility,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lectureCount: row.lecture_count || 0,
    materialCount: row.material_count || 0,
  };
}

export function toMaterial(row) {
  const externalUrl = normalizeSiteLink(row.external_url);

  return {
    id: row.id,
    lectureId: row.lecture_id,
    title: row.title,
    materialType: row.material_type,
    visibility: row.visibility,
    note: row.note || "",
    fileName: row.external_url && row.file_name === row.external_url ? externalUrl : row.file_name,
    fileSize: row.file_size,
    contentType: row.content_type,
    externalUrl,
    downloadUrl: `/api/files/${row.id}`,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listLecturesWithMaterials(db) {
  const lecturesResult = await db
    .prepare(
      "SELECT * FROM lectures ORDER BY CAST(year AS INTEGER) DESC, lecture_no ASC"
    )
    .all();

  const materialsResult = await db
    .prepare("SELECT * FROM materials ORDER BY created_at DESC")
    .all();

  const supplementalMaterials = [];
  const lectures = lecturesResult.results
    .filter((row) => row.id !== SUPPLEMENT_LECTURE_ID &&
      (row.lecture_no > 0 || (row.lecture_no === 0 && row.course_id)))
    .map((row) => ({
      ...toLecture(row),
      materials: [],
    }));
  const byId = new Map(lectures.map((lecture) => [lecture.id, lecture]));

  for (const row of materialsResult.results) {
    if (row.lecture_id === SUPPLEMENT_LECTURE_ID) {
      supplementalMaterials.push(toMaterial(row));
      continue;
    }

    const lecture = byId.get(row.lecture_id);
    if (lecture) {
      lecture.materials.push(toMaterial(row));
    }
  }

  return { lectures, supplementalMaterials };
}

export async function listCourses(db, { includePrivate = false } = {}) {
  const visibilityClause = includePrivate
    ? ""
    : "WHERE c.visibility = 'public'";
  const materialCount = includePrivate
    ? "COUNT(DISTINCT m.id)"
    : "COUNT(DISTINCT CASE WHEN l.lecture_no > 0 AND m.visibility IN ('public', 'unlisted') THEN m.id END)";
  const result = await db
    .prepare(
      `SELECT
         c.*,
         COUNT(DISTINCT CASE WHEN l.lecture_no > 0 THEN l.id END) AS lecture_count,
         ${materialCount} AS material_count
       FROM courses c
       LEFT JOIN lectures l ON l.course_id = c.id
       LEFT JOIN materials m ON m.lecture_id = l.id
       ${visibilityClause}
       GROUP BY c.id
       ORDER BY CAST(c.year AS INTEGER) DESC, c.created_at DESC`
    )
    .all();

  return result.results.map(toCourse);
}

export async function getCourse(db, courseId) {
  const row = await db
    .prepare(
      `SELECT
         c.*,
         COUNT(DISTINCT CASE WHEN l.lecture_no > 0 THEN l.id END) AS lecture_count,
         COUNT(DISTINCT m.id) AS material_count
       FROM courses c
       LEFT JOIN lectures l ON l.course_id = c.id
       LEFT JOIN materials m ON m.lecture_id = l.id
       WHERE c.id = ?
       GROUP BY c.id`
    )
    .bind(courseId)
    .first();

  return row ? toCourse(row) : null;
}

export async function getPublicCourseWithLectures(db, courseId) {
  const courseRow = await db
    .prepare(
      `SELECT
         c.*,
         COUNT(DISTINCT CASE WHEN l.lecture_no > 0 THEN l.id END) AS lecture_count,
         COUNT(DISTINCT CASE WHEN l.lecture_no > 0 AND m.visibility IN ('public', 'unlisted') THEN m.id END) AS material_count
       FROM courses c
       LEFT JOIN lectures l ON l.course_id = c.id
       LEFT JOIN materials m ON m.lecture_id = l.id
       WHERE c.id = ? AND c.visibility IN ('public', 'unlisted')
       GROUP BY c.id`
    )
    .bind(courseId)
    .first();

  if (!courseRow) {
    return null;
  }

  const lecturesResult = await db
    .prepare(
      `SELECT * FROM lectures
       WHERE course_id = ? AND lecture_no > 0
       ORDER BY lecture_no ASC`
    )
    .bind(courseId)
    .all();

  const lectureIds = lecturesResult.results.map((row) => row.id);
  const lectures = lectureIds.map((id) => {
    const row = lecturesResult.results.find((lecture) => lecture.id === id);
    return {
      ...toLecture(row),
      materials: [],
    };
  });

  if (lectureIds.length === 0) {
    return { course: toCourse(courseRow), lectures };
  }

  const placeholders = lectureIds.map(() => "?").join(", ");
  const materialsResult = await db
    .prepare(
      `SELECT * FROM materials
       WHERE lecture_id IN (${placeholders})
         AND visibility IN ('public', 'unlisted')
       ORDER BY created_at ASC`
    )
    .bind(...lectureIds)
    .all();

  const byId = new Map(lectures.map((lecture) => [lecture.id, lecture]));
  for (const row of materialsResult.results) {
    const lecture = byId.get(row.lecture_id);
    if (lecture) {
      lecture.materials.push(toMaterial(row));
    }
  }

  return { course: toCourse(courseRow), lectures };
}
