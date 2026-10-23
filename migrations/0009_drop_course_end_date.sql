-- Deploy code that no longer reads or writes end_date before applying this migration.
ALTER TABLE courses DROP COLUMN end_date;
