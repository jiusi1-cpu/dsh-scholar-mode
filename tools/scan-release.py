"""Scan a release tree, ZIP, or TGZ without extracting or printing matched values."""

import argparse
import hashlib
import io
import json
import ntpath
import os
import re
import stat
import tarfile
import zipfile
from pathlib import Path, PurePosixPath


MAX_DEPTH = 5
MAX_MEMBER = 128 * 1024 * 1024
MAX_TOTAL = 1024 * 1024 * 1024
MAX_ENTRIES = 50_000
INTERNAL_NAMES = re.compile(
    r"^(?:\.env(?:\..*)?|\.npmrc|\.netrc|\.git|\.codex|\.claude|\.deepseek|\.dsh|"
    r"node_modules|__pycache__|\.venv|\.cache|\.pytest_cache|\.scholar[-_].*|\.lightrag_index|"
    r"qa[-_]audit.*|scholar[-_](?:demo|rag)|dsh-scholar-isolated|"
    r"0[1-4]_[^/]+|"
    r"\.?(?:credentials?|secrets?|model[-_]config|model[-_]settings|scholar[-_]model)\.(?:json|ya?ml|toml)|"
    r".*\.(?:sqlite(?:3)?(?:-(?:wal|shm))?|db|log|pyc|pyo|pem|pfx|key))$", re.I,
)
USER_DIRECTORY = re.compile(
    r"(?:[a-z]:(?:[\\/]+)(?:users|documents and settings)\b|"
    r"(?:^|[^\w:/])/(?:home|Users)/[a-z0-9._-]+/|"
    r"[a-z]:[\\/]+(?:desktop|documents)[\\/]+)", re.I,
)
SECRET = re.compile(
    r"(?<![a-z0-9])(?:sk-(?:proj-|ant-|svcacct-)?[a-z0-9_-]{20,}|"
    r"(?:gh[pousr]_|github_pat_)[a-z0-9_]{24,}|xox[baprs]-[a-z0-9-]{18,}|"
    r"AKIA[0-9A-Z]{16}|-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----)"
    r"|(?i:\bBearer\s+[a-z0-9+/=._-]{25,})"
    r"|(?i:[\"']?(?:api[-_]?key|access[-_]?token|client[-_]?secret|password)[\"']?\s*[:=]\s*)"
    r"[\"']([a-zA-Z0-9!@#$%^&*._+/=-]{12,})[\"']",
    re.I,
)
NON_SECRET_VALUE = re.compile(
    r"^(?:[A-Z_0-9]+|(?:your|example|placeholder|replace|test|fake|mock|dummy|local)-?[_a-z0-9-]*|"
    r"(?:postgresql|sqlite|mongodb|mysql|redis)\+?[a-z0-9_]*://.*)$"
)
CONTACT = re.compile(r"(?:mailto:)?[a-zA-Z0-9._%+~-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}")
PHONE = re.compile(r"(?<!\d)(?:\+?86[- ]?)?1[3-9]\d{9}(?!\d)")
UPSTREAM_CONTACT_NOTICES = {
    "studio/force-graph.NOTICES": "4cc5ad8b8eb48f1a3847e1079246e47790a9b5b6e69036c83e51f3640b46b294",
}


def unsafe_path(name):
    """Reject archive paths that are ambiguous on Windows or outside the release."""
    normalized = name.replace("\\", "/")
    parts = normalized.strip("/").split("/")
    return (
        normalized.startswith("/")
        or not normalized
        or bool(ntpath.splitdrive(normalized)[0])
        or any(part in {"", ".", ".."} or ":" in part or part != part.rstrip(" .") for part in parts)
        or "\\" in name
    )


def archive_format(name, data):
    folded = name.lower()
    if folded.endswith((".zip", ".whl", ".docx", ".pptx", ".xlsx")) or data.startswith(b"PK\x03\x04"):
        return "zip"
    if folded.endswith((".tgz", ".tar.gz", ".tar")) or data.startswith(b"\x1f\x8b"):
        return "tar"
    if folded.endswith((".rar", ".7z", ".cab", ".xz", ".bz2")):
        return "unsupported"
    return None


class Audit:
    def __init__(self, needles):
        self.needles = needles
        self.violations = []
        self.entries = 0
        self.bytes = 0
        self.archives = 0

    def record(self, kind, entry):
        # An unexpected filename can itself carry a credential or private path.
        fingerprint = hashlib.sha256(entry.encode("utf-8", "surrogatepass")).hexdigest()[:16]
        if any(detector.search(entry) for detector in (USER_DIRECTORY, SECRET, CONTACT, PHONE)) \
                or any(n in entry for n in self.needles):
            entry = None
        self.violations.append({"rule": kind, "entry": entry, "entry_fingerprint": fingerprint})

    def check_name(self, name, entry):
        if unsafe_path(name):
            self.record("unsafe_member_path", entry)
            return False
        if any(INTERNAL_NAMES.fullmatch(part) for part in PurePosixPath(name).parts):
            self.record("local_state_or_data", entry)
            return False
        if any(detector.search(name) for detector in (USER_DIRECTORY, SECRET, CONTACT, PHONE)) \
                or any(n in name for n in self.needles):
            self.record("private_entry_name", entry)
            return False
        return True

    def reserve(self, size, entry):
        self.entries += 1
        self.bytes += size
        if size > MAX_MEMBER or self.entries > MAX_ENTRIES or self.bytes > MAX_TOTAL:
            self.record("scan_budget_exceeded", entry)
            return False
        return True

    def inspect(self, name, entry, data, depth=0):
        if name.lower().endswith((".doc", ".pdf", ".rtf", ".pptx", ".docx", ".xlsx",
                                  ".heic", ".jpeg", ".jpg", ".gif", ".bmp", ".png")):
            self.record("unexpected_document_or_photo", entry)
        kind = archive_format(name, data)
        if kind:
            if depth >= MAX_DEPTH or kind == "unsupported":
                self.record("unscanned_archive", entry)
                return
            self.archives += 1
            try:
                if kind == "zip":
                    self.inspect_zip(entry, data, depth + 1)
                else:
                    self.inspect_tar(entry, data, depth + 1)
            except (OSError, ValueError, RuntimeError, zipfile.BadZipFile, tarfile.TarError, EOFError):
                self.record("unreadable_archive", entry)
            return
        self.inspect_content(entry, data)

    def inspect_content(self, entry, data):
        default_text = data.decode("utf-8", errors="replace")
        texts = [default_text]
        if data.startswith((b"\xff\xfe", b"\xfe\xff")):
            texts.append(data.decode("utf-16", errors="replace"))
        elif b"\x00" in data:
            texts.append(data.decode("utf-16-le", errors="replace"))
            texts.append(data.decode("utf-16-be", errors="replace"))
        for label, detector in (
            ("hardcoded_credential", lambda value: any(
                not match.group(1) or not NON_SECRET_VALUE.fullmatch(match.group(1))
                for match in SECRET.finditer(value))),
            ("local_absolute_path", USER_DIRECTORY.search),
            ("known_private_value", lambda value: any(n in value for n in self.needles)),
        ):
            if any(detector(value) for value in texts):
                self.record(label, entry)
        known_notice = UPSTREAM_CONTACT_NOTICES.get("/".join(entry.rsplit("/", 2)[-2:]))
        if "/vendor/" not in f"/{entry}/".lower():
            if any(PHONE.search(value) for value in texts):
                self.record("possible_personal_phone", entry)
            if any(CONTACT.search(value) for value in texts) \
                    and (not known_notice or known_notice != hashlib.sha256(data).hexdigest()):
                self.record("possible_personal_email", entry)

    def inspect_zip(self, container, data, depth):
        seen = set()
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if archive.comment:
                self.inspect_content(f"{container}!/ZIP archive comment", archive.comment)
            for member in archive.infolist():
                name = member.filename.rstrip("/")
                entry = f"{container}!/{name}"
                if not self.check_member(name, entry, seen):
                    continue
                if member.comment or member.extra:
                    self.inspect_content(f"{entry}!/ZIP member metadata", member.comment + member.extra)
                mode = stat.S_IFMT(member.external_attr >> 16)
                if mode not in {0, stat.S_IFREG, stat.S_IFDIR}:
                    self.record("non_regular_member", entry)
                elif not member.is_dir() and self.reserve(member.file_size, entry):
                    self.inspect(name, entry, archive.read(member), depth)

    def inspect_tar(self, container, data, depth):
        seen = set()
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:*") as archive:
            for member in archive:
                name = member.name.rstrip("/")
                entry = f"{container}!/{name}"
                if not self.check_member(name, entry, seen):
                    continue
                metadata = "\n".join((member.uname, member.gname, *member.pax_headers.values()))
                if metadata.strip():
                    self.inspect_content(f"{entry}!/TAR member metadata", metadata.encode("utf-8", "replace"))
                if member.isfile() and self.reserve(member.size, entry):
                    with archive.extractfile(member) as source:
                        self.inspect(name, entry, source.read(MAX_MEMBER + 1), depth)
                elif not (member.isfile() or member.isdir()):
                    self.record("non_regular_member", entry)

    def check_member(self, name, entry, seen):
        key = name.casefold()
        if key in seen:
            self.record("duplicate_member", entry)
            return False
        seen.add(key)
        return self.check_name(name, entry)

    def inspect_tree(self, root, directory):
        for item in sorted(directory.iterdir()):
            if directory == root and item.name == ".git":
                continue
            entry = item.relative_to(root).as_posix()
            attributes = item.lstat()
            if not self.check_name(entry, entry):
                continue
            if stat.S_ISLNK(attributes.st_mode) or getattr(attributes, "st_file_attributes", 0) & 0x400:
                self.record("non_regular_member", entry)
            elif stat.S_ISDIR(attributes.st_mode):
                self.inspect_tree(root, item)
            elif stat.S_ISREG(attributes.st_mode) and self.reserve(attributes.st_size, entry):
                self.inspect(item.name, entry, item.read_bytes())
            elif not stat.S_ISREG(attributes.st_mode):
                self.record("non_regular_member", entry)


def inspect_release(path, needles):
    audit = Audit(needles)
    try:
        if path.is_symlink():
            audit.record("non_regular_member", "release")
        elif path.is_dir():
            audit.inspect_tree(path, path)
        elif audit.reserve(path.stat().st_size, "release"):
            audit.inspect(path.name, "release", path.read_bytes())
    except (OSError, RecursionError):
        audit.record("unreadable_release", "release")
    return audit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path, nargs="+", help="clean release directories, ZIPs, or TGZs")
    parser.add_argument("--needle-env", action="append", default=[], metavar="VARIABLE",
                        help="also check for the value of this environment variable without printing it")
    args = parser.parse_args()
    needles = [os.environ.get(name, "") for name in args.needle_env]
    if any(len(value) < 4 for value in needles):
        parser.error("a requested environment variable is missing or shorter than four characters")
    reports = []
    passed = True
    for source, path in enumerate(args.path, 1):
        audit = inspect_release(path, needles)
        reports.append({"source": source, "entries": audit.entries, "archives": audit.archives,
                        "bytes": audit.bytes, "violations": audit.violations})
        passed = passed and bool(audit.entries) and not audit.violations
    print(json.dumps(reports, ensure_ascii=True, indent=2))
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
