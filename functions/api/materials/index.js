import {
  cleanText,
  json,
  listLecturesWithMaterials,
  notFound,
  requireRegisterPath,
  SUPPLEMENT_LECTURE_ID,
  toMaterial,
} from "../shared.js";

const FILE_FORMATS = {
  pdf: { materialType: "pdf", contentType: "application/pdf" },
  ppt: { materialType: "ppt", contentType: "application/vnd.ms-powerpoint" },
  pptx: { materialType: "pptx", contentType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
  ipynb: { materialType: "notebook", contentType: "application/x-ipynb+json" },
  json: { materialType: "other", contentType: "application/json" },
  html: { materialType: "other", contentType: "text/html" },
  htm: { materialType: "other", contentType: "text/html" },
};
const ALLOWED_CONTENT_TYPES = new Set([
  "application/pdf",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/octet-stream",
  "application/x-ipynb+json",
  "application/json",
  "text/html",
  "application/xhtml+xml",
]);
const MAX_UPLOAD_SIZE = 100 * 1024 * 1024;

function fileExtension(fileName) {
  const parts = fileName.toLowerCase().split(".");
  return parts.length > 1 ? parts.pop() : "";
}

function formatForFile(fileName) {
  const extension = fileExtension(fileName);
  if (!Object.hasOwn(FILE_FORMATS, extension)) {
    throw new Error("PDF、PPT、PPTX、IPYNB、JSON、HTML のみ登録できます。");
  }
  return { extension, ...FILE_FORMATS[extension] };
}

function normalizeSourceType(value, legacyMaterialType, fallback = "file") {
  if (value !== undefined && value !== null) {
    const sourceType = cleanText(value, 24);
    if (!["file", "url"].includes(sourceType)) {
      throw new Error("ファイルまたは URL を選択してください。");
    }
    return sourceType;
  }
  const legacyType = cleanText(legacyMaterialType, 32);
  return legacyType ? (legacyType === "url" ? "url" : "file") : fallback;
}

function normalizeUrl(value) {
  let parsedUrl;
  try {
    parsedUrl = new URL(cleanText(value, 2048));
  } catch {
    throw new Error("URL の形式を確認してください。");
  }
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error("URL は http または https で始まる必要があります。");
  }
  return parsedUrl.toString();
}

function normalizeMaterialFields(get) {
  const targetType = cleanText(get("targetType"), 24) || "lecture";
  const lectureId = cleanText(get("lectureId"), 80);
  const courseValue = get("courseId");
  const courseId = courseValue === undefined || courseValue === null ? null : cleanText(courseValue, 80);
  const title = cleanText(get("title"), 120);
  const visibility = cleanText(get("visibility"), 16) || "unlisted";
  const note = cleanText(get("note"), 600);

  if (!["lecture", "supplement"].includes(targetType)) {
    throw new Error("登録先を確認してください。");
  }
  if (targetType === "lecture" && !lectureId) {
    throw new Error("講義を選択してください。");
  }
  if (!title) {
    throw new Error("資料タイトルを入力してください。");
  }
  if (!["public", "unlisted", "private"].includes(visibility)) {
    throw new Error("公開範囲を確認してください。");
  }
  return { targetType, lectureId, courseId, title, visibility, note };
}

function hasFileInput(file) {
  return file instanceof File ? Boolean(file.name || file.size) : file !== null && file !== undefined && file !== "";
}

function normalizeMaterial(formData) {
  const material = normalizeMaterialFields((name) => formData.get(name));
  const sourceType = normalizeSourceType(formData.get("sourceType"), formData.get("materialType"));
  const externalUrl = cleanText(formData.get("url"), 2048);
  const file = formData.get("file");

  if (sourceType === "url") {
    if (hasFileInput(file)) throw new Error("ファイルと URL は同時に登録できません。");
    return {
      ...material,
      materialType: "url",
      externalUrl: normalizeUrl(externalUrl),
    };
  }

  if (externalUrl) throw new Error("ファイルと URL は同時に登録できません。");
  if (!(file instanceof File) || !file.name || file.size === 0) {
    throw new Error("ファイルを選択してください。");
  }
  if (file.size > MAX_UPLOAD_SIZE) {
    throw new Error("ファイルサイズが大きすぎます。");
  }

  const format = formatForFile(file.name);
  if (file.type && !ALLOWED_CONTENT_TYPES.has(file.type)) {
    throw new Error("ファイル形式を確認してください。");
  }

  return {
    ...material,
    ...format,
    file,
    externalUrl: "",
  };
}

function normalizeMaterialUpdate(payload, existing) {
  const id = cleanText(payload.id, 80);
  const material = normalizeMaterialFields((name) => payload[name]);
  const existingSourceType = existing.external_url ? "url" : "file";
  const sourceType = normalizeSourceType(payload.sourceType, payload.materialType, existingSourceType);

  if (sourceType !== existingSourceType) {
    throw new Error("URL資料とファイル資料を切り替える場合は新規登録してください。");
  }
  if (hasFileInput(payload.file)) {
    throw new Error("ファイルを差し替える場合は新規登録してください。");
  }

  if (sourceType === "url") {
    return {
      ...material,
      id,
      materialType: "url",
      externalUrl: normalizeUrl(payload.url ?? payload.externalUrl ?? existing.external_url),
    };
  }

  if (cleanText(payload.url ?? payload.externalUrl, 2048)) {
    throw new Error("URL資料とファイル資料を切り替える場合は新規登録してください。");
  }
  return {
    ...material,
    ...formatForFile(existing.file_name || ""),
    id,
    externalUrl: "",
  };
}

function matchesSelectedCourse(material, lecture) {
  return material.targetType === "supplement" || material.courseId === null ||
    Boolean(material.courseId && material.courseId === lecture.course_id);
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

  let material;
  try {
    material = normalizeMaterial(await request.formData());
  } catch (error) {
    return json({ error: error.message }, 400);
  }

  const targetLectureId =
    material.targetType === "supplement" ? SUPPLEMENT_LECTURE_ID : material.lectureId;

  const lecture = await env.DB.prepare("SELECT * FROM lectures WHERE id = ?")
    .bind(targetLectureId)
    .first();

  if (!lecture) {
    return json({ error: "講義が見つかりません。" }, 404);
  }
  if (!matchesSelectedCourse(material, lecture)) {
    return json({ error: "選択したイベントの講義を選択してください。" }, 400);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  if (material.materialType === "url") {
    await env.DB.prepare(
      `INSERT INTO materials
        (id, lecture_id, title, material_type, visibility, note, file_key,
         file_name, file_size, content_type, external_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        targetLectureId,
        material.title,
        material.materialType,
        material.visibility,
        material.note,
        "",
        material.externalUrl,
        0,
        "text/uri-list",
        material.externalUrl,
        now,
        now
      )
      .run();

    const row = await env.DB.prepare("SELECT * FROM materials WHERE id = ?")
      .bind(id)
      .first();

    return json(
      {
        material: toMaterial(row),
        ...(await listLecturesWithMaterials(env.DB)),
      },
      201
    );
  }

  const safeName = material.file.name.replace(/[^\w.\-]+/g, "_");
  const fileKey =
    material.targetType === "supplement"
      ? `materials/supplements/${id}.${material.extension}`
      : `materials/${lecture.year}/lecture-${lecture.lecture_no}/${id}.${material.extension}`;
  const contentType = material.contentType;

  await env.MATERIALS_BUCKET.put(fileKey, material.file.stream(), {
    httpMetadata: {
      contentType,
    },
    customMetadata: {
      materialId: id,
      lectureId: targetLectureId,
      originalFileName: safeName,
    },
  });

  try {
    await env.DB.prepare(
      `INSERT INTO materials
        (id, lecture_id, title, material_type, visibility, note, file_key,
         file_name, file_size, content_type, external_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        targetLectureId,
        material.title,
        material.materialType,
        material.visibility,
        material.note,
        fileKey,
        safeName,
        material.file.size,
        contentType,
        material.externalUrl,
        now,
        now
      )
      .run();
  } catch (error) {
    await env.MATERIALS_BUCKET.delete(fileKey);
    return json({ error: error.message || "資料を登録できませんでした。" }, 400);
  }

  const row = await env.DB.prepare("SELECT * FROM materials WHERE id = ?")
    .bind(id)
    .first();

  return json(
    {
      material: toMaterial(row),
      ...(await listLecturesWithMaterials(env.DB)),
    },
    201
  );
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
  const id = cleanText(payload?.id, 80);
  if (!id) {
    return json({ error: "資料を選択してください。" }, 400);
  }

  const existing = await env.DB.prepare("SELECT * FROM materials WHERE id = ?")
    .bind(id)
    .first();
  if (!existing) {
    return json({ error: "資料が見つかりません。" }, 404);
  }
  let material;
  try {
    material = normalizeMaterialUpdate(payload, existing);
  } catch (error) {
    return json({ error: error.message }, 400);
  }

  const targetLectureId =
    material.targetType === "supplement" ? SUPPLEMENT_LECTURE_ID : material.lectureId;

  const lecture = await env.DB.prepare("SELECT id, course_id FROM lectures WHERE id = ?")
    .bind(targetLectureId)
    .first();
  if (!lecture) {
    return json({ error: "講義が見つかりません。" }, 404);
  }
  if (!matchesSelectedCourse(material, lecture)) {
    return json({ error: "選択したイベントの講義を選択してください。" }, 400);
  }

  const now = new Date().toISOString();
  const fileName =
    material.materialType === "url"
      ? material.externalUrl
      : existing.file_name || existing.external_url || "";
  const contentType =
    material.materialType === "url"
      ? "text/uri-list"
      : material.contentType;

  await env.DB.prepare(
    `UPDATE materials
     SET lecture_id = ?, title = ?, material_type = ?, visibility = ?, note = ?,
         file_name = ?, content_type = ?, external_url = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(
      targetLectureId,
      material.title,
      material.materialType,
      material.visibility,
      material.note,
      fileName,
      contentType,
      material.externalUrl,
      now,
      material.id
    )
    .run();

  const row = await env.DB.prepare("SELECT * FROM materials WHERE id = ?")
    .bind(material.id)
    .first();

  return json({
    material: toMaterial(row),
    ...(await listLecturesWithMaterials(env.DB)),
  });
}

export async function onRequestDelete({ env, request, data }) {
  if (!requireRegisterPath(request, env, data?.authSession)) {
    return notFound();
  }

  let id;
  try {
    const payload = await request.json();
    id = cleanText(payload.id, 80);
  } catch {
    return json({ error: "削除する資料を選択してください。" }, 400);
  }

  if (!id) {
    return json({ error: "削除する資料を選択してください。" }, 400);
  }

  const existing = await env.DB.prepare("SELECT * FROM materials WHERE id = ?")
    .bind(id)
    .first();
  if (!existing) {
    return json({ error: "資料が見つかりません。" }, 404);
  }

  await env.DB.prepare("DELETE FROM materials WHERE id = ?").bind(id).run();

  if (existing.file_key) {
    await env.MATERIALS_BUCKET.delete(existing.file_key);
  }

  return json({
    deletedId: id,
    ...(await listLecturesWithMaterials(env.DB)),
  });
}
