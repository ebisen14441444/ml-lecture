#!/usr/bin/env python3
"""Move the 17 archive PDFs to the existing private R2 bucket.

Default: read D1 and print a plan; --apply is required for any remote writes.
Run from a checkout with node_modules installed and an authenticated Wrangler.
Apply migrations/0007_material_paths.sql and deploy alias-aware routes first.

Every object is downloaded and SHA-256 verified before one D1 --file import.
That import is atomic (Wrangler's import API restores the original DB on error).
Do not add BEGIN/COMMIT or split the file into individual CLI invocations:
https://developers.cloudflare.com/d1/best-practices/import-export-data/
The SQL deliberately raises a JSON error when any content-table snapshot
changed, including added/deleted rows, to abort the entire import.

No auth tables are read. CLI output, which may include signed upload URLs, is
captured and never printed. Backups and SQL are local, private, and retained.
"""

import argparse
import copy
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from urllib.parse import quote, unquote, urljoin, urlsplit


DATABASE = "ml-lecture-db"
BUCKET = "ml-lecture-materials"
ROOT = Path(__file__).resolve().parents[1]
HOSTS = {"ml-lecture.com", "ml-lecture.pages.dev", "ml-lecture-site.pages.dev"}
PAGES_HOSTS = {"ml-lecture.pages.dev", "ml-lecture-site.pages.dev"}
PDF_PATHS = tuple(sorted(
    [f"/years/2024/ch{i:02d}/lecture.pdf" for i in range(8)]
    + ["/years/2024/slides.pdf", "/years/2024/supplement/competetion.pdf"]
    + [f"/years/2025/document/ml{i}.pdf" for i in range(1, 8)]
))
NEW_MATERIALS = {
    "/years/2024/ch00/lecture.pdf": ("course-2024-ch00", "前置きスライド"),
    "/years/2024/ch01/lecture.pdf": ("course-2024-ch01", "第1回 学習"),
    "/years/2024/ch02/lecture.pdf": ("course-2024-ch02", "第2回 勾配降下法"),
    "/years/2024/ch03/lecture.pdf": ("course-2024-ch03", "第3回 自動微分とPyTorch"),
    "/years/2024/ch04/lecture.pdf": ("course-2024-ch04", "第4回 ニューラルネットワークの構造"),
    "/years/2024/ch05/lecture.pdf": ("course-2024-ch05", "第5回 ニューラルネットワークの学習と評価"),
    "/years/2024/ch06/lecture.pdf": ("course-2024-ch06", "第6回 ニューラルネットワークの実装"),
    "/years/2024/ch07/lecture.pdf": ("course-2024-ch07", "第7回 機械学習の応用、データ分析コンペ"),
    "/years/2024/slides.pdf": ("course-2024-all-slides-pdf", "全体スライド"),
    "/years/2024/supplement/competetion.pdf": ("course-2024-competition", "コンペのルール"),
    **{f"/years/2025/document/ml{i}.pdf": (f"course-2025-ml{i}", f"第{i}回 スライド") for i in range(1, 8)},
}
TABLES = ("materials", "lectures", "courses", "material_paths")
MATERIAL_FIELDS = {
    "id", "lecture_id", "title", "material_type", "visibility", "note",
    "file_key", "file_name", "file_size", "content_type", "external_url",
    "created_at", "updated_at",
}


class MigrationError(Exception):
    """An operator-safe message; never wrap raw CLI output in this exception."""


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def sha256(path):
    result = hashlib.sha256()
    with Path(path).open("rb") as source:
        while chunk := source.read(1024 * 1024):
            result.update(chunk)
    return result.hexdigest()


def archive_path(value):
    """Recognize only site-owned archive URLs, with one unambiguous decoding."""
    if not isinstance(value, str) or not value:
        return None
    if "\\" in value or re.search(r"[\x00-\x20\x7f]", value):
        return None
    try:
        parsed = urlsplit(urljoin("https://ml-lecture.com/", value))
        host = parsed.hostname
        allowed = host in HOSTS or any(host and host.endswith("." + item) for item in PAGES_HOSTS)
        if (not allowed or parsed.scheme not in ("http", "https")
                or parsed.username is not None or parsed.password is not None
                or parsed.port not in (None, 443 if parsed.scheme == "https" else 80)):
            return None
        path = unquote(parsed.path, errors="strict")
    except (ValueError, UnicodeError):
        return None
    if ("\\" in path or "//" in path or re.search(r"[\x00-\x20\x7f]|%[0-9a-fA-F]{2}", path)
            or any(part in (".", "..") for part in path.split("/"))):
        return None
    return path if path.startswith("/years/") else None


def inventory(root):
    actual = {"/" + path.relative_to(root).as_posix() for path in (root / "years").rglob("*")
              if path.is_file() and path.suffix.lower() == ".pdf"}
    if actual != set(PDF_PATHS):
        raise MigrationError("Archive PDF inventory differs from the fixed 17-file scope; review it first.")
    result = {}
    for path in PDF_PATHS:
        source = root / path.lstrip("/")
        if source.is_symlink() or not source.resolve().is_relative_to(root.resolve()):
            raise MigrationError("Archive PDF source must be a regular file inside this checkout.")
        with source.open("rb") as stream:
            if stream.read(5) != b"%PDF-":
                raise MigrationError("An archive PDF does not have a PDF signature.")
        result[path] = {"source": str(source), "sha256": sha256(source), "size": source.stat().st_size}
    return result


def object_key(path, material_id, digest):
    # quote is injective for IDs; different records must never share an object,
    # because the existing material DELETE API deletes that record's file_key.
    if not isinstance(material_id, str) or not material_id or len(material_id) > 250:
        raise MigrationError("Unsupported material ID for immutable object naming.")
    return f"materials/{path.split('/')[2]}/archive/{quote(material_id, safe='-_.')}-{digest}.pdf"


def build_plan(snapshot, files, timestamp=None):
    timestamp = timestamp or utc_now()
    if set(files) != set(PDF_PATHS):
        raise MigrationError("All 17 PDFs are required in a migration plan.")
    materials = {row["id"]: row for row in snapshot["materials"]}
    lectures = {row["id"]: row for row in snapshot["lectures"]}
    courses = {row["id"]: row for row in snapshot["courses"]}
    if len(materials) != len(snapshot["materials"]):
        raise MigrationError("Duplicate material IDs in snapshot.")
    associations = {path: set() for path in PDF_PATHS}
    aliases_by_id = {}
    for alias in snapshot["material_paths"]:
        path, material_id = alias["path"], alias["material_id"]
        aliases_by_id.setdefault(material_id, set()).add(path)
        if path in associations:
            if material_id not in materials:
                raise MigrationError("An archive PDF alias is a deletion tombstone; refusing to resurrect it.")
            associations[path].add(material_id)
    for row in materials.values():
        if not MATERIAL_FIELDS.issubset(row):
            raise MigrationError("Unexpected materials schema; all original metadata must be available.")
        path = archive_path(row["external_url"])
        if path and path.lower().endswith(".pdf"):
            if path not in associations:
                raise MigrationError("A production archive PDF URL is outside the fixed 17-file inventory.")
            associations[path].add(row["id"])

    new_rows = {}
    for path, ids in associations.items():
        if ids:
            continue
        new_id, title = NEW_MATERIALS[path]
        if new_id in materials or new_id in aliases_by_id:
            raise MigrationError("A new archive material ID already exists or was deleted; manual review required.")
        year = path.split("/")[2]
        course_id = f"course-{year}-ml"
        candidates = [row for row in lectures.values() if row.get("course_id") == course_id
                      and str(row.get("year")) == year and row.get("lecture_no") == 0]
        if len(candidates) != 1 or course_id not in courses or str(courses[course_id].get("year")) != year:
            raise MigrationError("Cannot identify the existing archive lecture; no lecture will be created.")
        new_rows[new_id] = {
            "id": new_id, "lecture_id": candidates[0]["id"], "title": title,
            "material_type": "pdf", "visibility": "unlisted", "note": "",
            "file_key": "", "file_name": "lecture.pdf", "file_size": 0,
            "content_type": "application/pdf", "external_url": "",
            "created_at": timestamp, "updated_at": timestamp,
        }
        ids.add(new_id)

    entries = []
    seen = set()
    for path in PDF_PATHS:
        for material_id in sorted(associations[path]):
            if material_id in seen:
                raise MigrationError("One material is associated with different PDFs; manual review required.")
            seen.add(material_id)
            before = materials.get(material_id)
            row = before or new_rows[material_id]
            if aliases_by_id.get(material_id, set()) - {path}:
                raise MigrationError("A PDF material has conflicting existing aliases.")
            lecture = lectures.get(row["lecture_id"])
            if not lecture or lecture.get("course_id") not in courses:
                raise MigrationError("A PDF material has no existing parent lecture/course.")
            key = object_key(path, material_id, files[path]["sha256"])
            if before and before["file_key"] and before["file_key"] != key:
                raise MigrationError("A PDF record already points to another R2 object; refusing to replace it.")
            if before and before["external_url"] and archive_path(before["external_url"]) != path:
                raise MigrationError("A PDF alias disagrees with its material URL.")
            after = dict(row, file_key=key, external_url="", file_name=Path(path).name,
                         file_size=files[path]["size"], content_type="application/pdf", material_type="pdf")
            changed = before is None or any(before.get(key) != value for key, value in after.items())
            if changed:
                after["updated_at"] = timestamp
            entries.append({"path": path, "before": before, "after": after,
                            "changed": changed, **files[path]})
    expected = copy.deepcopy(snapshot)
    replacements = {entry["after"]["id"]: entry["after"] for entry in entries}
    expected["materials"] = [replacements.get(row["id"], row) for row in snapshot["materials"]]
    expected["materials"].extend(replacements[material_id] for material_id in new_rows)
    aliases = {(row["path"], row["material_id"]) for row in snapshot["material_paths"]}
    aliases.update((entry["path"], entry["after"]["id"]) for entry in entries)
    expected["material_paths"] = [{"path": path, "material_id": material_id} for path, material_id in sorted(aliases)]
    return {"created_at": timestamp, "entries": entries, "before": snapshot, "after": expected}


def sql_literal(value):
    if value is None:
        return "NULL"
    if isinstance(value, str):
        # Hex encoding handles quotes, Unicode, NUL and newlines without SQL
        # injection or embedded semicolons confusing Wrangler's SQL parser.
        return "CAST(X'" + value.encode("utf-8").hex() + "' AS TEXT)"
    if isinstance(value, int):
        return str(value)
    raise MigrationError("Unsupported value in database snapshot.")


def identifier(name):
    if not re.fullmatch(r"[a-z_][a-z0-9_]*", name):
        raise MigrationError("Unexpected database column identifier.")
    return '"' + name + '"'


def row_condition(row):
    return " AND ".join(f"{identifier(key)} IS {sql_literal(value)}" for key, value in sorted(row.items()))


def assertion(condition):
    # JSON extension is supported by both SQLite and D1. CASE short-circuits;
    # only a mismatch evaluates malformed JSON and aborts the atomic import.
    return f"SELECT CASE WHEN ({condition}) THEN 1 ELSE json('archive migration snapshot mismatch') END;"


def snapshot_assertions(snapshot):
    statements = []
    for table in TABLES:
        rows = snapshot[table]
        statements.append(assertion(f"(SELECT COUNT(*) FROM {identifier(table)}) = {len(rows)}"))
        for row in rows:
            statements.append(assertion(f"EXISTS (SELECT 1 FROM {identifier(table)} WHERE {row_condition(row)})"))
    return statements


def switch_sql(plan):
    statements = snapshot_assertions(plan["before"])
    for entry in plan["entries"]:
        row = entry["after"]
        if entry["before"] is None:
            columns = sorted(row)
            statements.append("INSERT INTO materials (" + ", ".join(map(identifier, columns))
                              + ") VALUES (" + ", ".join(sql_literal(row[key]) for key in columns) + ");")
        elif entry["changed"]:
            changed = {key: value for key, value in row.items() if value != entry["before"].get(key)}
            statements.append("UPDATE materials SET " + ", ".join(f"{identifier(key)} = {sql_literal(value)}"
                              for key, value in sorted(changed.items()))
                              + " WHERE " + row_condition(entry["before"]) + ";")
        statements.append("INSERT OR IGNORE INTO material_paths (path, material_id) VALUES ("
                          + sql_literal(entry["path"]) + ", " + sql_literal(row["id"]) + ");")
    # Check both updates and aliases before commit, including unchanged rows.
    statements.extend(snapshot_assertions(plan["after"]))
    if any(len(statement.encode("utf-8")) >= 100_000 for statement in statements):
        raise MigrationError("A SQL statement exceeds D1's query length limit.")
    return "\n".join(statements) + "\n"


def private_write(path, content):
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
        stream.write(content)


class Wrangler:
    def __init__(self, root=ROOT, executable=None, run=subprocess.run):
        self.root = root
        self.executable = str(executable or root / "node_modules/.bin/wrangler")
        self.run = run
        self.logs = tempfile.TemporaryDirectory(prefix="ml-lecture-migration-logs-")
        # Wrangler emits even --json through logger.log after restoring this
        # level. "error" would suppress a successful response entirely.
        self.environment = dict(os.environ, WRANGLER_SEND_METRICS="false", WRANGLER_LOG="log",
                                WRANGLER_LOG_SANITIZE="true", WRANGLER_LOG_PATH=str(Path(self.logs.name) / "wrangler.log"))
        private_write(Path(self.logs.name) / "wrangler.log", "")

    def close(self):
        self.logs.cleanup()

    def command(self, args, label, missing_ok=False):
        try:
            result = self.run([self.executable, *args], cwd=self.root, env=self.environment,
                              capture_output=True, text=True, check=False, timeout=600)
        except (OSError, subprocess.TimeoutExpired):
            raise MigrationError(f"Wrangler {label} did not finish. Remote state may be uncertain; rerun the read-only plan.") from None
        if result.returncode:
            if missing_ok and "The specified key does not exist." in result.stdout + result.stderr:
                return None
            raise MigrationError(f"Wrangler {label} failed (exit {result.returncode}); raw CLI output was suppressed.")
        return result.stdout

    def query(self, sql):
        result = self.command(["d1", "execute", DATABASE, "--remote", "--json", "--command", sql], "D1 read")
        try:
            payload = json.loads(result)
            if not isinstance(payload, list) or not all(item.get("success") is True and isinstance(item.get("results"), list) for item in payload):
                raise ValueError()
            return [item["results"] for item in payload]
        except (ValueError, TypeError, AttributeError):
            raise MigrationError("Unexpected Wrangler D1 response; no metadata will be changed.") from None

    def snapshot(self):
        schema = self.query("PRAGMA table_info(material_paths); PRAGMA foreign_key_list(material_paths);")
        if (len(schema) != 2 or {row["name"]: (row["notnull"], row["pk"]) for row in schema[0]}
                != {"path": (1, 1), "material_id": (1, 2)} or schema[1]):
            raise MigrationError("Apply migration 0007 with tombstone-preserving material_paths first.")
        result = self.query(" ".join(f"SELECT * FROM {table} ORDER BY " + ("path, material_id" if table == "material_paths" else "id") + ";" for table in TABLES))
        if len(result) != len(TABLES):
            raise MigrationError("Incomplete D1 content snapshot.")
        return dict(zip(TABLES, result))

    def get(self, key, target):
        return self.command(["r2", "object", "get", f"{BUCKET}/{key}", "--remote", "--file", str(target)], "R2 download", missing_ok=True) is not None

    def put(self, key, source):
        self.command(["r2", "object", "put", f"{BUCKET}/{key}", "--remote", "--file", str(source),
                      "--content-type", "application/pdf", "--cache-control", "private, no-store", "--force"], "R2 upload")

    def switch(self, sql_file):
        self.command(["d1", "execute", DATABASE, "--remote", "--file", str(sql_file), "--yes", "--json"], "D1 atomic import")


def sorted_snapshot(snapshot):
    return {table: sorted((json.dumps(row, sort_keys=True) for row in snapshot[table])) for table in TABLES}


def apply_plan(plan, client, backup_dir=None, report=print):
    # Persist the exact pre-update content and SQL before the first remote write.
    directory = Path(tempfile.mkdtemp(prefix="ml-lecture-pdf-migration-", dir=backup_dir))
    private_write(directory / "snapshot.json", json.dumps(plan["before"], ensure_ascii=False, indent=2) + "\n")
    private_write(directory / "plan.json", json.dumps(plan, ensure_ascii=False, indent=2) + "\n")
    sql_file = directory / "switch.sql"
    private_write(sql_file, switch_sql(plan))
    report(f"Private backup: {directory}")
    with tempfile.TemporaryDirectory(prefix="ml-lecture-pdf-verify-") as work:
        for index, entry in enumerate(plan["entries"], 1):
            key = entry["after"]["file_key"]
            source = Path(entry["source"])
            if source.stat().st_size != entry["size"] or sha256(source) != entry["sha256"]:
                raise MigrationError("A source PDF changed since planning; no D1 metadata was changed.")
            download = Path(work) / "verify.pdf"
            if client.get(key, download):
                if sha256(download) != entry["sha256"]:
                    raise MigrationError("An immutable R2 key contains unexpected bytes; refusing to overwrite it.")
            else:
                client.put(key, source)
                if not client.get(key, download) or sha256(download) != entry["sha256"]:
                    raise MigrationError("R2 download SHA-256 verification failed; no D1 metadata was changed.")
            report(f"Verified R2 PDF {index}/{len(plan['entries'])}")
    # The fresh read gives an operator-friendly error; SQL repeats these checks
    # inside the atomic import, closing the race between this read and commit.
    if sorted_snapshot(client.snapshot()) != sorted_snapshot(plan["before"]):
        raise MigrationError("Content metadata changed during upload; D1 switch cancelled. Rerun the plan.")
    client.switch(sql_file)
    if sorted_snapshot(client.snapshot()) != sorted_snapshot(plan["after"]):
        raise MigrationError("D1 post-import verification differs from the plan; inspect the private backup before retrying.")
    private_write(directory / "verified.json", json.dumps({"verified_at": utc_now(), "pdf_count": 17,
                  "material_count": len(plan["entries"]), "sha256": {entry["path"]: entry["sha256"] for entry in plan["entries"]}}, indent=2) + "\n")
    report("Verified all 17 archive PDF paths and every associated material in D1.")
    return directory


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="upload/verify R2 and atomically switch D1 (default: read-only plan)")
    parser.add_argument("--backup-dir", type=Path, help="existing private parent directory for a retained 0700 backup folder")
    parser.add_argument("--wrangler", type=Path, help="Wrangler executable path (one executable, never a shell command)")
    args = parser.parse_args(argv)
    client = None
    try:
        files = inventory(ROOT)
        client = Wrangler(executable=args.wrangler)
        plan = build_plan(client.snapshot(), files)
        entries = plan["entries"]
        print(f"{'APPLY' if args.apply else 'READ-ONLY PLAN'}: {DATABASE} / {BUCKET}")
        print(f"17 PDFs, {sum(item['size'] for item in files.values()):,} source bytes; "
              f"{len(entries)} material records, {sum(item['before'] is None for item in entries)} new unlisted record(s).")
        for path in PDF_PATHS:
            count = sum(entry["path"] == path for entry in entries)
            print(f"  {path}: {count} material record(s)")
        if args.apply:
            apply_plan(plan, client, args.backup_dir)
        else:
            print("No remote writes performed. Review this plan, then rerun with --apply.")
        return 0
    except MigrationError as error:
        print(f"Migration stopped: {error}", file=sys.stderr)
        return 1
    except OSError:
        print("Migration stopped: local file operation failed; inspect file permissions and paths.", file=sys.stderr)
        return 1
    finally:
        if client:
            client.close()


if __name__ == "__main__":
    raise SystemExit(main())
