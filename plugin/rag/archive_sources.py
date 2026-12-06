"""Resolve only nested archive entries published by the organizer."""

import json
from pathlib import PurePosixPath

from documents import DocumentError, FORMATS, checked_stat, identity, read_source


def index_source(row):
    # LightRAG keeps only a basename. Prefix nested sources to distinguish
    # them from root files and other archive copies with the same display name.
    return f"{row['id']}-{row['name']}" if "relativePath" in row else row["name"]


def archived_path(root, relative):
    parts = PurePosixPath(relative).parts
    if (len(parts) != 2 or relative != "/".join(parts) or any(p.startswith(".") or "\\" in p or ":" in p for p in parts)
            or PurePosixPath(parts[1]).suffix.lower() not in FORMATS):
        raise DocumentError("归档文件路径无效。")
    return root.joinpath(*parts)


def source_entry(root, row):
    if "relativePath" in row:
        return archived_path(root, row["relativePath"])
    return root / row["name"]


def archived_entries(root):
    ledger = root / ".organize_history.json"
    try:
        entry = checked_stat(ledger, root)
        if entry.st_size > 8_000_000:
            return
        data = json.loads(read_source(ledger, root, identity(entry)))
        if data["version"] != 1:
            return
        for batch in data["batches"].values():
            for record in batch["entries"]:
                if record["state"] in {"archived", "prepared", "moving"}:
                    path = archived_path(root, record["relative"])
                    if record["state"] != "prepared":
                        yield path
                    else:
                        try:
                            if identity(checked_stat(path, path.parent)) == record.get("copyIdentity"):
                                yield path
                        except (OSError, DocumentError):
                            continue
    except (OSError, ValueError, DocumentError, TypeError, KeyError, AttributeError):
        return
