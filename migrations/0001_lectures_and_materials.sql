CREATE TABLE IF NOT EXISTS lectures (
  id TEXT PRIMARY KEY,
  year TEXT NOT NULL,
  lecture_no INTEGER NOT NULL,
  title TEXT NOT NULL,
  lecture_date TEXT,
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(year, lecture_no)
);

CREATE TABLE IF NOT EXISTS materials (
  id TEXT PRIMARY KEY,
  lecture_id TEXT NOT NULL,
  title TEXT NOT NULL,
  material_type TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'unlisted',
  note TEXT,
  file_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  content_type TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (lecture_id) REFERENCES lectures(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_lectures_year_no
ON lectures(year, lecture_no);

CREATE INDEX IF NOT EXISTS idx_materials_lecture_id
ON materials(lecture_id);
