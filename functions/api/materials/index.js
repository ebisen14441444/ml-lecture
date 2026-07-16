import {
  cleanText,
  json,
  listLecturesWithMaterials,
  notFound,
  requireRegisterPath,
  SUPPLEMENT_LECTURE_ID,
  toMaterial,
} from "../shared.js";

const ALLOWED_EXTENSIONS = new Set(["pdf", "ppt", "pptx", "ipynb", "json", "html", "htm"]);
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

function normalizeMaterial(formData) {
  const targetType = cleanText(formData.get("targetType"), 24) || "lecture";
  const lectureId = cleanText(formData.get("lectureId"), 80);
  const title = cleanText(formData.get("title"), 120);
  const materialType = cleanText(formData.get("materialType"), 32);
  const visibility = cleanText(formData.get("visibility"), 16) || "unlisted";
  const note = cleanText(formData.get("note"), 600);
  const externalUrl = cleanText(formData.get("url"), 2048);
  const file = formData.get("file");

  if (!["lecture", "supplement"].includes(targetType)) {
    throw new Error("登録先を確認してください。");
  }
  if (targetType === "lecture" && !lectureId) {
    throw new Error("講義を選択してください。");
  }
  if (!title) {
    throw new Error("資料タイトルを入力してください。");
  }
  if (!["pdf", "ppt", "pptx", "notebook", "url", "other"].includes(materialType)) {
    throw new Error("資料種別を確認してください。");
  }
  if (!["public", "unlisted", "private"].includes(visibility)) {
    throw new Error("公開範囲を確認してください。");
  }

  if (materialType === "url") {
    let parsedUrl;
    try {
      parsedUrl = new URL(externalUrl);
    } catch {
      throw new Error("URL の形式を確認してください。");
    }

    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      throw new Error("URL は http または https で始まる必要があります。");
    }

    return {
      lectureId,
      targetType,
      title,
      materialType,
      visibility,
      note,
      externalUrl: parsedUrl.toString(),
    };
  }

  if (!(file instanceof File) || !file.name || file.size === 0) {
    throw new Error("ファイルを選択してください。");
  }
  if (file.size > MAX_UPLOAD_SIZE) {
    throw new Error("ファイルサイズが大きすぎます。");
  }

  const extension = fileExtension(file.name);
  if (!ALLOWED_EXTENSIONS.has(extension)) {
    throw new Error("PDF、PPT、PPTX、IPYNB、JSON、HTML のみ登録できます。");
  }
  if (file.type && !ALLOWED_CONTENT_TYPES.has(file.type)) {
    throw new Error("ファイル形式を確認してください。");
  }

  return {
    lectureId,
    targetType,
    title,
    materialType,
    visibility,
    note,
    file,
    extension,
    externalUrl: "",
  };
}

function normalizeMaterialUpdate(payload) {
  const id = cleanText(payload.id, 80);
  const targetType = cleanText(payload.targetType, 24) || "lecture";
  const lectureId = cleanText(payload.lectureId, 80);
  const title = cleanText(payload.title, 120);
  const materialType = cleanText(payload.materialType, 32);
  const visibility = cleanText(payload.visibility, 16) || "unlisted";
  const note = cleanText(payload.note, 600);
  const externalUrl = cleanText(payload.url || payload.externalUrl, 2048);

  if (!id) {
    throw new Error("資料を選択してください。");
  }
  if (!["lecture", "supplement"].includes(targetType)) {
    throw new Error("登録先を確認してください。");
  }
  if (targetType === "lecture" && !lectureId) {
    throw new Error("講義を選択してください。");
  }
  if (!title) {
    throw new Error("資料タイトルを入力してください。");
  }
  if (!["pdf", "ppt", "pptx", "notebook", "url", "other"].includes(materialType)) {
    throw new Error("資料種別を確認してください。");
  }
  if (!["public", "unlisted", "private"].includes(visibility)) {
    throw new Error("公開範囲を確認してください。");
  }

  if (materialType === "url") {
    let parsedUrl;
    try {
      parsedUrl = new URL(externalUrl);
    } catch {
      throw new Error("URL の形式を確認してください。");
    }

    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      throw new Error("URL は http または https で始まる必要があります。");
    }

    return {
      id,
      targetType,
      lectureId,
      title,
      materialType,
      visibility,
      note,
      externalUrl: parsedUrl.toString(),
    };
  }

  return {
    id,
    targetType,
    lectureId,
    title,
    materialType,
    visibility,
    note,
    externalUrl: "",
  };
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
  const contentType = material.file.type || "application/octet-stream";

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

  let material;
  try {
    material = normalizeMaterialUpdate(await request.json());
  } catch (error) {
    return json({ error: error.message }, 400);
  }

  const existing = await env.DB.prepare("SELECT * FROM materials WHERE id = ?")
    .bind(material.id)
    .first();
  if (!existing) {
    return json({ error: "資料が見つかりません。" }, 404);
  }
  if (Boolean(existing.external_url) !== (material.materialType === "url")) {
    return json(
      { error: "URL資料とファイル資料を切り替える場合は新規登録してください。" },
      400
    );
  }

  const targetLectureId =
    material.targetType === "supplement" ? SUPPLEMENT_LECTURE_ID : material.lectureId;

  const lecture = await env.DB.prepare("SELECT id FROM lectures WHERE id = ?")
    .bind(targetLectureId)
    .first();
  if (!lecture) {
    return json({ error: "講義が見つかりません。" }, 404);
  }

  const now = new Date().toISOString();
  const fileName =
    material.materialType === "url"
      ? material.externalUrl
      : existing.file_name || existing.external_url || "";
  const contentType =
    material.materialType === "url"
      ? "text/uri-list"
      : existing.content_type || "application/octet-stream";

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
