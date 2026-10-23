ALTER TABLE courses ADD COLUMN lecture_number_format TEXT NOT NULL DEFAULT '第{n}回';
ALTER TABLE lectures ADD COLUMN display_label TEXT NOT NULL DEFAULT '';
