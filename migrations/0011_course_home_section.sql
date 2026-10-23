ALTER TABLE courses ADD COLUMN home_section TEXT NOT NULL DEFAULT 'archive'
  CHECK (home_section IN ('event', 'archive'));

UPDATE courses SET home_section = 'event'
WHERE (id = '0afbb903-f109-4551-b6d7-61130bba7853' AND title = 'Weekly ML Club')
   OR (id = 'f9325946-6d28-48b3-8486-efda35403416' AND title = 'kaggle班集会');
