from __future__ import annotations

import shutil
import time
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"

PUBLIC_FILES = (
    "index.html",
    "course.html",
    "favicon.ico",
    "LICENSE",
    "SECURITY.md",
    "assets/course.js",
    "assets/home-library.js",
    "assets/home.css",
    "assets/public-ui.js",
    "assets/site.css",
    "assets/public-supplements.js",
    "assets/trap-kaggle.png",
)

PUBLIC_DIRS = (
    "register-6f2a9c",
    "years",
)

IGNORED_NAMES = {
    ".DS_Store",
    "__pycache__",
}

MAX_PUBLIC_FILE_SIZE = 25 * 1024 * 1024

MARKDOWN_REPLACEMENTS = {
    "img/gradient_descent.gif": "img/gradient_descent.png",
    "img/momentum.gif": "img/momentum.png",
}


def ignore_public_artifacts(directory: str, names: list[str]) -> set[str]:
    ignored = {name for name in names if name in IGNORED_NAMES}

    for name in names:
        path = Path(directory) / name
        # PDFs are served from the private R2 bucket through authenticated
        # material records. Never leave a second copy in Pages static assets.
        if path.is_file() and path.suffix.lower() == ".pdf":
            ignored.add(name)
            continue
        if path.is_file() and path.stat().st_size > MAX_PUBLIC_FILE_SIZE:
            ignored.add(name)

    return ignored


def copy_file(relative_path: str) -> None:
    source = ROOT / relative_path
    if not source.exists():
        return

    destination = DIST / relative_path
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)


def copy_directory(relative_path: str) -> None:
    source = ROOT / relative_path
    if not source.exists():
        return

    destination = DIST / relative_path
    shutil.copytree(source, destination, ignore=ignore_public_artifacts)


def remove_ignored_artifacts() -> None:
    for path in DIST.rglob(".DS_Store"):
        path.unlink()


def rewrite_markdown_links() -> None:
    for path in DIST.rglob("*.md"):
        content = path.read_text()
        updated = content
        for source, replacement in MARKDOWN_REPLACEMENTS.items():
            updated = updated.replace(source, replacement)
        if updated != content:
            path.write_text(updated)


def main() -> None:
    if DIST.exists():
        shutil.rmtree(DIST)

    DIST.mkdir()

    for path in PUBLIC_FILES:
        copy_file(path)

    for path in PUBLIC_DIRS:
        copy_directory(path)

    time.sleep(0.2)
    remove_ignored_artifacts()
    time.sleep(0.2)
    remove_ignored_artifacts()
    rewrite_markdown_links()

    print(f"Built Cloudflare Pages assets in {DIST.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
