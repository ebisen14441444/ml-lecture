CREATE TABLE IF NOT EXISTS courses (
  id TEXT PRIMARY KEY,
  year TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  href TEXT,
  visibility TEXT NOT NULL DEFAULT 'public',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO courses
  (id, year, title, description, href, visibility, created_at, updated_at)
VALUES
  ('course-2024-ml', '2024', '2024機械学習講習会', '学習、勾配降下法、自動微分、ニューラルネットワーク、PyTorch実装、応用までの全7回です。', '/years/2024/', 'public', '2026-06-10T00:00:00.000Z', '2026-06-10T00:00:00.000Z'),
  ('course-2025-ml', '2025', '2025機械学習講習会', '2025年度の講義スライドと演習用Notebookを掲載しています。', '/years/2025/', 'public', '2026-06-10T00:00:00.000Z', '2026-06-10T00:00:00.000Z'),
  ('course-2026-python-basics', '2026', 'Python基礎講習会', '', '', 'public', '2026-06-10T00:00:00.000Z', '2026-06-10T00:00:00.000Z');

PRAGMA foreign_keys = off;

CREATE TABLE IF NOT EXISTS lectures_new (
  id TEXT PRIMARY KEY,
  course_id TEXT,
  year TEXT NOT NULL,
  lecture_no INTEGER NOT NULL,
  title TEXT NOT NULL,
  lecture_date TEXT,
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(course_id, lecture_no),
  FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL
);

INSERT OR IGNORE INTO lectures_new
  (id, course_id, year, lecture_no, title, lecture_date, note, created_at, updated_at)
SELECT
  id,
  CASE
    WHEN id = 'course-2024-ml' THEN 'course-2024-ml'
    WHEN id = 'course-2025-ml' THEN 'course-2025-ml'
    WHEN id = '28640d1f-a335-4811-944e-e34e003a3f8b' THEN 'course-2026-python-basics'
    ELSE NULL
  END,
  year,
  lecture_no,
  title,
  lecture_date,
  note,
  created_at,
  updated_at
FROM lectures;

DROP TABLE lectures;
ALTER TABLE lectures_new RENAME TO lectures;

PRAGMA foreign_keys = on;

CREATE INDEX IF NOT EXISTS idx_courses_year
ON courses(year);

CREATE INDEX IF NOT EXISTS idx_lectures_year_no
ON lectures(year, lecture_no);

CREATE INDEX IF NOT EXISTS idx_lectures_course_id
ON lectures(course_id);
