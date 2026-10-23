UPDATE courses
SET href = '', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = '0afbb903-f109-4551-b6d7-61130bba7853'
  AND year = '2026'
  AND (href LIKE '%/year/2026%' OR href LIKE '%/years/2026%');
