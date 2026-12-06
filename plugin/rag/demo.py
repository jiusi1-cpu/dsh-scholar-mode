"""Open the explicitly provisioned, separate demonstration workspace."""

import asyncio
import json
import os
import re
import stat
from hashlib import sha256
from pathlib import Path, PurePosixPath
from uuid import uuid4

from documents import DocumentError, checked_stat, identity, is_reparse_point, read_source
from engine import EMPTY, Library

MANIFEST_NAME = ".scholar-demo.json"
DEMO_DOCUMENTS = "01_演示资料"
DEMO_WORKSPACE = "scholar-demo"
DEMO_KIND = "dsh-scholar-mode:generated-demo"
MAX_SEED_FILE_SIZE = 12_000_000


def demo_id(name: str) -> str:
    return "doc-" + sha256(("dsh:scholar-demo:1:" + name).encode("utf-8")).hexdigest()


def regular_dir(path: Path) -> None:
    entry = path.lstat()
    if not stat.S_ISDIR(entry.st_mode) or is_reparse_point(entry) or path.resolve(strict=True) != path:
        raise DocumentError("演示目录已变更，已保留其中的文件。")


def allowed_file(relative: str) -> bool:
    path = PurePosixPath(relative)
    parts = path.parts
    if (path.is_absolute() or str(path) != relative or any(part in {".", ".."} for part in parts)
            or any(char in relative for char in "\\:\0") or not parts or parts[0] != DEMO_DOCUMENTS):
        return False
    return ((len(parts) == 2 and parts[1].startswith("演示·") and parts[1].endswith(".md"))
            or (len(parts) >= 3 and parts[1] == ".lightrag_index" and (path.suffix in {".json", ".graphml"}
                or (len(parts) == 3 and parts[2] in {".lightrag_anchor.lock", ".lightrag_anchor_bind.lock"})
                or (len(parts) == 4 and parts[2:] == (DEMO_WORKSPACE, ".lightrag_storage.lock")))))


def known_files(root: Path, records: dict[str, str]) -> set[Path]:
    expected = {root / relative for relative in records}
    expected_dirs = {root}
    for file in expected:
        expected_dirs.update(parent for parent in file.parents if parent != root and root in parent.parents)
    visited = set()
    pending = [root]
    while pending:
        current = pending.pop()
        regular_dir(current)
        for file in current.iterdir():
            if file in expected_dirs:
                pending.append(file)
            elif file in expected or file == root / MANIFEST_NAME:
                checked_stat(file, current)
                visited.add(file)
            else:
                raise DocumentError("演示目录内有额外文件，已全部保留。请将自己的资料移到个人资料库后再清理。")
    if visited != expected | {root / MANIFEST_NAME}:
        raise DocumentError("演示目录内容已变更，已保留其中的文件。")
    return expected_dirs


def read_demo_manifest(root: Path) -> dict:
    regular_dir(root)
    marker = root / MANIFEST_NAME
    entry = checked_stat(marker, root)
    if entry.st_size > 140_000:
        raise DocumentError("演示资料校验失败，已保留其中的文件。")
    manifest = json.loads(read_source(marker, root, identity(entry)).decode("utf-8"))
    if (not isinstance(manifest, dict) or manifest.get("schema") != 1 or manifest.get("kind") != DEMO_KIND
            or not isinstance(manifest.get("files"), dict) or not isinstance(manifest.get("clusters"), dict)):
        raise DocumentError("演示资料校验信息无效，已保留其中的文件。")
    records = manifest["files"]
    sources = sum(len(PurePosixPath(path).parts) == 2 for path in records)
    if (sources != 50 or len(records) > 85 or any(not allowed_file(path) for path in records)
            or any(not isinstance(value, str) or not re.fullmatch(r"[a-f0-9]{64}", value) for value in records.values())):
        raise DocumentError("演示资料与索引不匹配，已保留其中的文件。")
    known_files(root, records)
    for path, digest in records.items():
        file = root / path
        entry = checked_stat(file, file.parent)
        # Windows holds an exclusive byte lock on these known SDK files while
        # the workspace is mounted. Their ownership is in the exact path, not
        # in mutable lock bookkeeping bytes.
        if file.suffix == ".lock":
            continue
        if entry.st_size > MAX_SEED_FILE_SIZE or sha256(read_source(file, file.parent, identity(entry))).hexdigest() != digest:
            raise DocumentError("演示文件已有修改，已保留您的文件。")
    return manifest


def safe_clear(root: Path) -> int:
    try:
        root.lstat()
    except FileNotFoundError:
        return 0
    manifest = read_demo_manifest(root)
    quarantine = root.with_name(f".{root.name}-clearing-{uuid4().hex}")
    regular_dir(root.parent)
    root.rename(quarantine)
    try:
        # Revalidate after the atomic rename. Unlink only individual manifest
        # paths. There is no recursive delete of an arbitrary subtree.
        records = read_demo_manifest(quarantine)["files"]
        dirs = known_files(quarantine, records)
        for relative in records:
            file = quarantine / relative
            regular_dir(file.parent)
            checked_stat(file, file.parent)
            file.unlink()
        marker = quarantine / MANIFEST_NAME
        checked_stat(marker, quarantine)
        marker.unlink()
        for directory in sorted(dirs, key=lambda path: len(path.parts), reverse=True):
            regular_dir(directory)
            directory.rmdir()
    except Exception:
        if not root.exists() and quarantine.exists():
            quarantine.rename(root)
        raise
    return sum(len(PurePosixPath(path).parts) == 2 for path in manifest["files"])


class DemoLibrary:
    def __init__(self, root: Path | None):
        self.root = root
        self.guard = asyncio.Lock()
        self.library = None
        self.clusters = {}

    async def start(self, model_task) -> None:
        if self.root is None:
            return
        async with self.guard:
            try:
                manifest = await asyncio.to_thread(read_demo_manifest, self.root)
            except (OSError, DocumentError, ValueError):
                return
            library = Library(self.root / DEMO_DOCUMENTS, DEMO_WORKSPACE, read_only=True)
            self.library = library
            self.clusters = manifest["clusters"]
            await library.start(model_task)

    def snapshot(self, primary: dict) -> dict:
        if self.library is None or not self.library.initialized:
            return {**primary, "demoCount": 0}
        documents = [row for row in self.library.snapshot()["documents"] if row["status"] == "ready"]
        return {**primary, "documents": sorted([*primary["documents"], *documents],
                key=lambda row: row["indexedAt"] or row["mtime"], reverse=True), "demoCount": len(documents)}

    async def graph(self, primary: dict) -> dict:
        async with self.guard:
            if self.library is None or not self.library.initialized:
                return {**primary, "demoCount": 0}
            seeded = await self.library.graph()
            doc_clusters = {row["id"]: row.get("cluster", "") for row in seeded["documents"]}
            ids = {row["id"]: "demo-" + row["id"] if row["id"].startswith("ent-") else row["id"]
                   for row in seeded["nodes"]}
            nodes = [{**row, "id": ids[row["id"]], "demo": True,
                      "cluster": doc_clusters.get(row["id"], self.clusters.get(row["name"], ""))}
                     for row in seeded["nodes"]]
            edges = [{**row, "source": ids[row["source"]], "target": ids[row["target"]], "demo": True}
                     for row in seeded["links"]]
            totals = {key: value + seeded["totals"][key] for key, value in primary["totals"].items()}
            return {**primary, "documents": [*primary["documents"], *seeded["documents"]],
                    "nodes": [*primary["nodes"], *nodes], "links": [*primary["links"], *edges], "totals": totals,
                    "demoCount": len(doc_clusters), "truncated": primary["truncated"] or seeded["truncated"]}

    async def context(self, query: str, document_id: str | None,
                      document_ids: frozenset[str] | None = None, timeline: bool = False) -> dict:
        async with self.guard:
            if self.library is None or not self.library.initialized:
                return EMPTY
            return await self.library.context(query, document_id, document_ids, timeline)

    async def clear(self) -> int:
        if self.root is None:
            return 0
        async with self.guard:
            # Reject a modified workspace before releasing the live graph.
            if os.path.lexists(self.root):
                await asyncio.to_thread(read_demo_manifest, self.root)
            if self.library is not None:
                await self.library.stop()
                self.library = None
            self.clusters = {}
            return await asyncio.to_thread(safe_clear, self.root)

    async def stop(self) -> None:
        async with self.guard:
            if self.library is not None:
                await self.library.stop()
                self.library = None


def merge_context(primary: dict, demo: dict) -> dict:
    if not primary["context"]:
        return {**demo, "context": "【模拟演示资料】\n" + demo["context"]} if demo["context"] else demo
    if not demo["context"]:
        return primary
    return {"context": "【个人资料】\n" + primary["context"] + "\n\n【模拟演示资料】\n" + demo["context"],
            "citations": [*primary["citations"], *demo["citations"]], "hits": primary["hits"] + demo["hits"],
            "passages": [*primary["passages"], *demo["passages"]]}
