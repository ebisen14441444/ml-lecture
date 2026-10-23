"""Local tests only: SQLite models D1's atomic import; R2/Wrangler are fakes."""

import contextlib
import copy
import importlib.util
import io
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import unittest
from unittest.mock import patch


SPEC = importlib.util.spec_from_file_location("archive_pdf_migration", Path(__file__).resolve().parents[1] / "scripts/migrate_archive_pdfs.py")
migration = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(migration)
STAMP = "2026-09-15T00:00:00.000Z"


def initial_snapshot():
    courses = [{"id": f"course-{year}-ml", "year": str(year), "visibility": "public"} for year in (2024, 2025, 2026)]
    lectures = [{"id": row["id"], "course_id": row["id"], "year": row["year"], "lecture_no": 0} for row in courses]
    return {"materials": [material("current-2026", "", "course-2026-ml", file_key="materials/current.pdf")],
            "lectures": lectures, "courses": courses, "material_paths": []}


def material(material_id, url, lecture_id="course-2024-ml", **overrides):
    return {
        "id": material_id, "lecture_id": lecture_id,
        "title": "日本語 'quoted'; DROP TABLE materials; --",
        "material_type": "pdf", "visibility": "private", "note": "元の備考\n'\x00",
        "file_key": "", "file_name": url or "current.pdf", "file_size": 0,
        "content_type": "text/uri-list", "external_url": url,
        "created_at": STAMP, "updated_at": STAMP, **overrides,
    }


def database(snapshot):
    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.executescript("""
        PRAGMA foreign_keys = ON;
        CREATE TABLE courses (id TEXT PRIMARY KEY, year TEXT, visibility TEXT);
        CREATE TABLE lectures (id TEXT PRIMARY KEY, course_id TEXT REFERENCES courses(id), year TEXT, lecture_no INTEGER);
        CREATE TABLE materials (
            id TEXT PRIMARY KEY, lecture_id TEXT NOT NULL REFERENCES lectures(id), title TEXT NOT NULL,
            material_type TEXT NOT NULL, visibility TEXT NOT NULL, note TEXT,
            file_key TEXT NOT NULL, file_name TEXT NOT NULL, file_size INTEGER NOT NULL,
            content_type TEXT NOT NULL, external_url TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE TABLE material_paths (path TEXT NOT NULL, material_id TEXT NOT NULL, PRIMARY KEY(path, material_id));
        CREATE INDEX idx_material_paths_material_id ON material_paths(material_id);
    """)
    for table in ("courses", "lectures", "materials", "material_paths"):
        for row in snapshot[table]:
            columns = ", ".join(row)
            db.execute(f"INSERT INTO {table} ({columns}) VALUES ({', '.join('?' for _ in row)})", list(row.values()))
    db.commit()
    return db


class FakeClient:
    def __init__(self, snapshot):
        self.db = database(snapshot)
        self.objects = {}
        self.events = []
        self.corrupt_upload = False
        self.before_switch = None

    def snapshot(self):
        self.events.append("snapshot")
        return {table: [dict(row) for row in self.db.execute(f"SELECT * FROM {table}")] for table in migration.TABLES}

    def get(self, key, target):
        self.events.append(("get", key))
        if key not in self.objects:
            return False
        Path(target).write_bytes(self.objects[key])
        return True

    def put(self, key, source):
        self.events.append(("put", key))
        self.objects[key] = b"corrupt" if self.corrupt_upload else Path(source).read_bytes()

    def switch(self, sql_file):
        self.events.append("switch")
        if self.before_switch:
            self.before_switch(self.db)
        try:
            # D1 --file supplies the transaction. SQLite test must supply it.
            self.db.executescript("BEGIN;\n" + Path(sql_file).read_text() + "COMMIT;")
        except sqlite3.DatabaseError:
            self.db.rollback()
            raise

    def close(self):
        self.db.close()


class MigrationTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        for index, path in enumerate(migration.PDF_PATHS):
            source = self.root / path.lstrip("/")
            source.parent.mkdir(parents=True, exist_ok=True)
            source.write_bytes(b"%PDF-1.7\n" + str(index).encode() + b"\n%%EOF")
        self.files = migration.inventory(self.root)
        self.snapshot = initial_snapshot()

    def plan(self, snapshot=None):
        return migration.build_plan(snapshot or self.snapshot, self.files, STAMP)

    def apply(self, plan, client):
        return migration.apply_plan(plan, client, self.root, report=lambda _: None)

    def client(self):
        client = FakeClient(self.snapshot)
        self.addCleanup(client.close)
        return client

    def test_all_17_unregistered_pdfs_attach_to_existing_archive_lectures(self):
        plan = self.plan()
        self.assertEqual(len(plan["entries"]), 17)
        self.assertEqual(len(plan["after"]["materials"]), 18)
        self.assertEqual(plan["after"]["lectures"], self.snapshot["lectures"])
        for entry in plan["entries"]:
            row = entry["after"]
            self.assertIsNone(entry["before"])
            self.assertEqual(row["visibility"], "unlisted")
            self.assertEqual(row["lecture_id"], "course-" + entry["path"].split("/")[2] + "-ml")
            self.assertEqual(row["external_url"], "")
        self.assertEqual(plan["entries"][0]["after"]["title"], "前置きスライド")

    def test_numbering_settings_survive_archive_pdf_migration(self):
        client = self.client()
        client.db.executescript((migration.ROOT / "migrations/0008_lecture_numbering.sql").read_text())
        client.db.execute("UPDATE courses SET lecture_number_format = ? WHERE id = ?",
                          ("epoch{n}", "course-2024-ml"))
        client.db.execute("UPDATE lectures SET display_label = ? WHERE id = ?",
                          ("layer1 特別編", "course-2024-ml"))
        client.db.commit()
        snapshot = client.snapshot()
        plan = self.plan(snapshot)
        for table in ("courses", "lectures"):
            self.assertEqual(plan["after"][table], snapshot[table])

        self.apply(plan, client)
        actual = client.snapshot()
        self.assertEqual(migration.sorted_snapshot(actual), migration.sorted_snapshot(plan["after"]))
        course = next(row for row in actual["courses"] if row["id"] == "course-2024-ml")
        lecture = next(row for row in actual["lectures"] if row["id"] == "course-2024-ml")
        self.assertEqual(course["lecture_number_format"], "epoch{n}")
        self.assertEqual(lecture["display_label"], "layer1 特別編")

    def test_existing_and_duplicate_path_rows_are_preserved_with_distinct_keys(self):
        path = "/years/2024/ch01/lecture.pdf"
        rows = [material("custom-a", "https://ml-lecture.pages.dev" + path),
                material("custom-b", "https://hash.ml-lecture-site.pages.dev" + path + "?download=1#p2", visibility="unlisted")]
        self.snapshot["materials"].extend(rows)
        plan = self.plan()
        matching = [entry for entry in plan["entries"] if entry["path"] == path]
        self.assertEqual(len(matching), 2)
        self.assertNotEqual(matching[0]["after"]["file_key"], matching[1]["after"]["file_key"])
        for before, entry in zip(rows, matching):
            for field in ("id", "title", "visibility", "lecture_id", "note", "created_at"):
                self.assertEqual(entry["after"][field], before[field])
        client = self.client()
        self.apply(plan, client)
        self.assertEqual(migration.sorted_snapshot(client.snapshot()), migration.sorted_snapshot(plan["after"]))

    def test_upload_verification_precedes_atomic_switch_and_backups_are_private(self):
        plan = self.plan()
        client = self.client()
        directory = self.apply(plan, client)
        self.assertEqual(os.stat(directory).st_mode & 0o777, 0o700)
        for name in ("snapshot.json", "plan.json", "switch.sql", "verified.json"):
            self.assertEqual(os.stat(directory / name).st_mode & 0o777, 0o600)
        self.assertEqual(set(json.loads((directory / "snapshot.json").read_text())), set(migration.TABLES))
        switch_position = client.events.index("switch")
        self.assertEqual(sum(event[0] == "put" for event in client.events[:switch_position] if isinstance(event, tuple)), 17)
        self.assertTrue(all(isinstance(event, str) for event in client.events[switch_position:]))
        self.assertEqual(client.db.execute("SELECT title FROM materials WHERE id='current-2026'").fetchone()[0], self.snapshot["materials"][0]["title"])

    def test_repeated_apply_reuses_objects_and_preserves_metadata_timestamps(self):
        client = self.client()
        first = self.plan()
        self.apply(first, client)
        before = client.snapshot()
        second = migration.build_plan(before, self.files, "2026-09-16T00:00:00.000Z")
        self.assertTrue(all(not entry["changed"] for entry in second["entries"]))
        client.events.clear()
        self.apply(second, client)
        self.assertFalse(any(event[0] == "put" for event in client.events if isinstance(event, tuple)))
        self.assertEqual(migration.sorted_snapshot(before), migration.sorted_snapshot(client.snapshot()))

    def test_failed_get_hash_never_switches_d1(self):
        client = self.client()
        client.corrupt_upload = True
        with self.assertRaisesRegex(migration.MigrationError, "SHA-256"):
            self.apply(self.plan(), client)
        self.assertNotIn("switch", client.events)
        self.assertEqual(migration.sorted_snapshot(client.snapshot()), migration.sorted_snapshot(self.snapshot))

    def test_wrong_immutable_object_is_not_overwritten(self):
        client = self.client()
        plan = self.plan()
        client.objects[plan["entries"][0]["after"]["file_key"]] = b"wrong bytes"
        with self.assertRaisesRegex(migration.MigrationError, "immutable"):
            self.apply(plan, client)
        self.assertFalse(any(event[0] == "put" for event in client.events if isinstance(event, tuple)))
        self.assertNotIn("switch", client.events)

    def test_local_pdf_modified_after_plan_stops_before_upload(self):
        client = self.client()
        plan = self.plan()
        Path(plan["entries"][0]["source"]).write_bytes(b"%PDF-changed")
        with self.assertRaisesRegex(migration.MigrationError, "source PDF changed"):
            self.apply(plan, client)
        self.assertFalse(client.events)

    def test_edit_during_upload_cancels_before_import(self):
        client = self.client()
        plan = self.plan()
        client.db.execute("UPDATE materials SET visibility='public'")
        client.db.commit()
        with self.assertRaisesRegex(migration.MigrationError, "changed during upload"):
            self.apply(plan, client)
        self.assertNotIn("switch", client.events)

    def test_cas_catches_edit_even_after_last_read(self):
        client = self.client()
        plan = self.plan()

        def edit(db):
            db.execute("UPDATE materials SET title='concurrent edit' WHERE id='current-2026'")
            db.commit()

        client.before_switch = edit
        with self.assertRaisesRegex(sqlite3.DatabaseError, "malformed JSON"):
            self.apply(plan, client)
        self.assertEqual(client.db.execute("SELECT COUNT(*) FROM materials").fetchone()[0], 1)
        self.assertEqual(client.db.execute("SELECT title FROM materials").fetchone()[0], "concurrent edit")
        self.assertEqual(client.db.execute("SELECT COUNT(*) FROM material_paths").fetchone()[0], 0)

    def test_postcondition_failure_rolls_back_new_materials_and_aliases(self):
        client = self.client()
        client.db.execute("""CREATE TRIGGER mutate_during_import AFTER INSERT ON material_paths BEGIN
            UPDATE materials SET title='unexpected trigger' WHERE id='current-2026'; END""")
        with self.assertRaisesRegex(sqlite3.DatabaseError, "malformed JSON"):
            self.apply(self.plan(), client)
        self.assertEqual(migration.sorted_snapshot(client.snapshot()), migration.sorted_snapshot(self.snapshot))

    def test_cas_catches_concurrent_new_rows(self):
        client = self.client()

        def add(db):
            db.execute("INSERT INTO material_paths VALUES ('/years/deleted.pdf', 'deleted-id')")
            db.commit()

        client.before_switch = add
        with self.assertRaisesRegex(sqlite3.DatabaseError, "malformed JSON"):
            self.apply(self.plan(), client)
        self.assertEqual(client.db.execute("SELECT COUNT(*) FROM materials").fetchone()[0], 1)

    def test_deleted_alias_never_resurrects_material(self):
        self.snapshot["material_paths"].append({"path": migration.PDF_PATHS[0], "material_id": "deleted-id"})
        with self.assertRaisesRegex(migration.MigrationError, "tombstone"):
            self.plan()

    def test_missing_or_ambiguous_archive_lecture_fails(self):
        for change in ("missing", "ambiguous"):
            with self.subTest(change=change):
                snapshot = copy.deepcopy(self.snapshot)
                if change == "missing":
                    snapshot["lectures"] = snapshot["lectures"][1:]
                else:
                    snapshot["lectures"].append(dict(snapshot["lectures"][0], id="another-archive"))
                with self.assertRaisesRegex(migration.MigrationError, "archive lecture"):
                    self.plan(snapshot)

    def test_new_id_collision_does_not_overwrite_existing_material(self):
        self.snapshot["materials"].append(material("course-2024-ch00", "https://example.com/other.pdf"))
        with self.assertRaisesRegex(migration.MigrationError, "already exists"):
            self.plan()

    def test_conflicting_aliases_and_existing_r2_object_fail(self):
        path = migration.PDF_PATHS[0]
        self.snapshot["materials"].append(material("existing", "https://ml-lecture.com" + path, file_key="materials/other.pdf"))
        with self.assertRaisesRegex(migration.MigrationError, "another R2 object"):
            self.plan()
        self.snapshot["materials"][-1]["file_key"] = ""
        self.snapshot["material_paths"].append({"path": migration.PDF_PATHS[1], "material_id": "existing"})
        with self.assertRaises(migration.MigrationError):
            self.plan()

    def test_unknown_production_archive_pdf_is_not_silently_dropped(self):
        self.snapshot["materials"].append(material("unknown", "https://ml-lecture.com/years/2024/new.pdf"))
        with self.assertRaisesRegex(migration.MigrationError, "outside"):
            self.plan()

    def test_inventory_requires_exact_17_files_and_pdf_signatures(self):
        source = self.root / migration.PDF_PATHS[0].lstrip("/")
        source.unlink()
        with self.assertRaisesRegex(migration.MigrationError, "17-file"):
            migration.inventory(self.root)
        source.write_bytes(b"<html>not PDF</html>")
        with self.assertRaisesRegex(migration.MigrationError, "signature"):
            migration.inventory(self.root)

    def test_default_cli_only_reads_and_never_prints_existing_metadata(self):
        client = self.client()
        output = io.StringIO()
        with patch.object(migration, "ROOT", self.root), patch.object(migration, "Wrangler", return_value=client), contextlib.redirect_stdout(output):
            self.assertEqual(migration.main([]), 0)
        self.assertEqual(client.events, ["snapshot"])
        self.assertIn("READ-ONLY PLAN", output.getvalue())
        self.assertNotIn("DROP TABLE", output.getvalue())


class UrlAndCliTest(unittest.TestCase):
    def test_only_fixed_origins_and_pages_subdomains_are_mapped(self):
        path = "/years/2024/ch01/lecture.pdf"
        for host in ("ml-lecture.com", "ml-lecture.pages.dev", "ml-lecture-site.pages.dev", "a.b.ml-lecture-site.pages.dev"):
            self.assertEqual(migration.archive_path("https://" + host + path + "?a=1#page=2"), path)
        self.assertEqual(migration.archive_path(path), path)
        self.assertEqual(migration.archive_path("https://ml-lecture.com/years/2024/ch01/%6cecture.pdf"), path)
        for value in ("https://evil.test" + path, "https://ml-lecture.com.evil.test" + path,
                      "https://ml-lecture.pages.dev.evil.test" + path, "https://user@ml-lecture.com" + path,
                      "https://ml-lecture.com:8000" + path, "https://ml-lecture.com/years/2024/%256cecture.pdf",
                      "https://ml-lecture.com/years/2024/%2e%2e/ch01/lecture.pdf",
                      "https://ml-lecture.com/years/2024/%5clecture.pdf", "data:text/html,example"):
            self.assertIsNone(migration.archive_path(value), value)

    def test_sql_literals_round_trip_quotes_unicode_and_nul(self):
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        for value in ("日本語 '; DROP TABLE materials; --\n\x00", "", None, 17):
            self.assertEqual(db.execute("SELECT " + migration.sql_literal(value)).fetchone()[0], value)

    def test_commands_are_arrays_remote_and_fixed_target(self):
        calls = []

        def run(command, **kwargs):
            calls.append((command, kwargs))
            return subprocess.CompletedProcess(command, 0, "", "")

        client = migration.Wrangler(run=run)
        self.addCleanup(client.close)
        client.put("materials/test.pdf", Path("/tmp/a;$(example).pdf"))
        client.get("materials/test.pdf", Path("/tmp/download.pdf"))
        client.switch(Path("/tmp/switch.sql"))
        for command, kwargs in calls:
            self.assertIsInstance(command, list)
            self.assertIn("--remote", command)
            self.assertTrue(kwargs["capture_output"])
            self.assertNotIn("shell", kwargs)
            self.assertEqual(kwargs["env"]["WRANGLER_LOG_SANITIZE"], "true")
            self.assertEqual(kwargs["env"]["WRANGLER_LOG"], "log")
        self.assertIn("ml-lecture-materials/materials/test.pdf", calls[0][0])
        self.assertIn("/tmp/a;$(example).pdf", calls[0][0])
        self.assertIn("ml-lecture-db", calls[2][0])
        self.assertIn("--file", calls[2][0])
        self.assertNotIn("--command", calls[2][0])

    def test_cli_error_suppresses_signed_url_and_auth_failure_is_not_missing_object(self):
        def run(command, **kwargs):
            return subprocess.CompletedProcess(command, 1, "signed-url=private", "Authorization Bearer secret")

        client = migration.Wrangler(run=run)
        self.addCleanup(client.close)
        with self.assertRaises(migration.MigrationError) as raised:
            client.get("materials/test.pdf", Path("/tmp/test.pdf"))
        self.assertNotIn("secret", str(raised.exception))
        self.assertNotIn("signed-url", str(raised.exception))

    def test_missing_object_is_the_only_nonfatal_cli_failure(self):
        def run(command, **kwargs):
            return subprocess.CompletedProcess(command, 1, "", "The specified key does not exist.")

        client = migration.Wrangler(run=run)
        self.addCleanup(client.close)
        self.assertFalse(client.get("materials/test.pdf", Path("/tmp/test.pdf")))

    def test_schema_must_preserve_tombstones(self):
        client = migration.Wrangler()
        self.addCleanup(client.close)
        with patch.object(client, "query", return_value=[[{"name": "path", "notnull": 1, "pk": 1},
                                                        {"name": "material_id", "notnull": 1, "pk": 2}], [{"table": "materials"}]]):
            with self.assertRaisesRegex(migration.MigrationError, "tombstone-preserving"):
                client.snapshot()


if __name__ == "__main__":
    unittest.main()
