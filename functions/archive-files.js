import { notFound, requireRegisterPath } from "./api/shared.js";
import { serveMaterial } from "./material-files.js";

export async function serveArchivePdf(context, pathname) {
  if (!/\.pdf(?:\/|$)/i.test(pathname)) return null;
  if (!/\.pdf$/i.test(pathname)) return notFound();

  const { results: mapped } = await context.env.DB.prepare(
    `SELECT m.*, l.course_id, c.visibility AS course_visibility,
            p.material_id AS archive_material_id
     FROM material_paths p
     LEFT JOIN materials m ON m.id = p.material_id
     LEFT JOIN lectures l ON l.id = m.lecture_id
     LEFT JOIN courses c ON c.id = l.course_id
     WHERE p.path = ?
     ORDER BY p.material_id`
  ).bind(pathname).all();

  // During the staged migration, only paths never mapped to R2 may still use
  // their authenticated static copy. Remove this fallback after cutover.
  if (mapped.length === 0) return null;
  const materials = mapped.filter((material) => material.id);
  if (materials.length === 0) return notFound();
  const restricted = materials.some((material) =>
    material.visibility === "private" || material.course_visibility === "private"
  );
  if (restricted && !requireRegisterPath(context.request, context.env, context.data?.authSession)) {
    return notFound();
  }
  // Never follow a subsequently edited external URL through the old alias.
  // It identifies the uploaded file, not an arbitrary redirect destination.
  const material = materials.find((row) => row.file_key && !row.external_url);
  if (!material) return notFound();
  return serveMaterial(context, material);
}
