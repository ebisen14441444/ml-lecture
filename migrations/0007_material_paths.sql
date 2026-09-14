-- Preserve old URLs even after their material is deleted: a dangling mapping is
-- a tombstone that must return 404, never fall back to an old static PDF.
CREATE TABLE IF NOT EXISTS material_paths (
  path TEXT NOT NULL,
  material_id TEXT NOT NULL,
  PRIMARY KEY (path, material_id)
);

CREATE INDEX IF NOT EXISTS idx_material_paths_material_id
ON material_paths(material_id);
