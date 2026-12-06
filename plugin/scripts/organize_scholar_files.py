"""Read-only preview and recoverable copy-based filing for the Scholar library."""

import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
from datetime import date, datetime, timezone
from pathlib import Path, PurePosixPath
from uuid import uuid4

import portalocker

from scholar_io import INBOX, LIBRARY, claim, component, directory, emit, filename_stem, load_spec

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "rag"))
from documents import FORMATS, DocumentError, checked_stat, extract, identity, read_source
from evidence import document_date

LIMIT = 24
HISTORY = ".organize_history.json"
UNVERIFIED = "[待核实：请补充具体出处/数据]"
TEMPLATE = Path(__file__).resolve().parents[1] / "templates" / "archive.json"


def digest(payload):
    return hashlib.sha256(payload).hexdigest()


def signature(value):
    return digest(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode())


def categories():
    return json.loads(TEMPLATE.read_text(encoding="utf-8"))


def child_dir(parent, name):
    target = parent / name
    target.mkdir(exist_ok=True)
    return directory(target)


def source_folder(workspace, spec):
    target = spec.get("folder", INBOX)
    if not isinstance(target, str) or not target.strip():
        raise ValueError("请提供待整理文件夹。")
    path = directory(workspace / target)
    for protected in (LIBRARY, "02_常用模板", "04_AI成品输出"):
        if (workspace / protected).is_relative_to(path) or path.is_relative_to(workspace / protected):
            raise ValueError("请指定独立待整理文件夹，不能使用资料库、模板、成品或其上级目录。")
    return path


def visible_text(text):
    lines = []
    for line in text.splitlines():
        line = line.strip(" #\t")
        if line and not re.match(r"^\[第 \d+ (?:页|张幻灯片)\]|^(?:日期|date)\s*[:：]", line, re.I):
            lines.append(line)
    return lines


def preview(workspace, spec):
    folder = source_folder(workspace, spec)
    library = directory(workspace / LIBRARY)
    names = spec.get("names")
    if names is not None and (not isinstance(names, list) or not names or any(not component(n) for n in names)):
        raise ValueError("请用文件名列表选择要整理的资料。")
    files = sorted(set(names) if names is not None else
                   {p.name for p in folder.iterdir() if p.suffix.lower() in FORMATS and component(p.name)
                    and not p.name.startswith("~$")})
    if len(files) > LIMIT:
        raise ValueError(f"每批最多整理 {LIMIT} 个文件。请按文件名分批预览。")
    choices = categories()
    reserved = set()
    rows = []
    skipped = []
    for name in files:
        path = folder / name
        try:
            if path.suffix.lower() not in FORMATS:
                raise ValueError("不支持此文件格式。")
            before = identity(checked_stat(path, folder))
            originals = read_source(path, folder, before)
            checksum = digest(originals)
            del originals
            try:
                content = extract(path, folder, before, lambda: None)
            except DocumentError as error:
                if not str(error).startswith("没有识别到"):
                    raise
                content = ""
            lines = visible_text(content)
            body = "\n".join(lines)[:2400]
            tag = max(choices, key=lambda label: sum(min(3, body.count(term)) * 2 + name.count(term) for term in choices[label]))
            if not any(term in body or term in name for term in choices[tag]):
                tag = "待进一步分类"
            written = document_date(content, name)
            modified = datetime.fromtimestamp(path.stat().st_mtime).date().isoformat()
            headline = next((line for line in lines[:3] if 6 <= len(line) <= 48 and not re.search(r"[。，；]", line)), path.stem)
            summary = next((line for line in lines if len(line) > 16 and re.search(r"[。；，]", line)), body or UNVERIFIED)
            summary = re.split(r"(?<=[。！？])", " ".join(summary.split()), maxsplit=1)[0]
            summary = summary[:100] + ("…" if len(summary) > 100 else "")
            stem = f"{(written or modified)[:7]}_{tag}_{filename_stem(headline, 32)}"
            for attempt in range(1, 1001):
                revision = "" if attempt == 1 else f"_v{attempt}"
                proposed = f"{stem}{revision}{path.suffix.lower()}"
                relative = f"{tag}/{proposed}"
                if relative.casefold() not in reserved and not os.path.lexists(library / relative):
                    reserved.add(relative.casefold())
                    break
            else:
                raise ValueError("同名文件过多，请调整这份文件。")
            rows.append({"original": name, "sha256": checksum, "originalIdentity": before,
                         "relative": relative, "category": tag, "suggested": proposed, "summary": summary,
                         "date": written or modified, "dateSource": "原稿" if written else "文件修改日期"})
        except (ValueError, OSError, DocumentError) as error:
            skipped.append({"original": name, "reason": str(error) if not isinstance(error, OSError) else "无法安全读取此文件。"})
    plan = {"batchId": uuid4().hex, "folder": spec.get("folder", INBOX), "rows": rows}
    def cell(value):
        return value.replace("|", "｜").replace("\n", " ").replace("\r", "")
    lines = ["| 原文件名 | 建议规范文件名 | 归属分类目录 | 核心一句话摘要 |", "|---|---|---|---|"]
    lines.extend("| " + " | ".join(cell(row[key]) for key in ("original", "suggested", "category", "summary")) + " |"
                 for row in rows)
    return {"status": "preview", "plan": plan, "planDigest": signature(plan), "count": len(rows),
            "table": "\n".join(lines), "skipped": skipped}


def journal(library):
    ledger = library / HISTORY
    if not os.path.lexists(ledger):
        return {"version": 1, "batches": {}}
    before = identity(checked_stat(ledger, library))
    if ledger.stat().st_size > 8_000_000:
        raise ValueError("撤销账本超出容量，请联系管理员保留现有记录。")
    value = json.loads(read_source(ledger, library, before))
    if value.get("version") != 1 or not isinstance(value.get("batches"), dict):
        raise ValueError("撤销账本格式有误，已保留原有记录。")
    return value


def save(library, history):
    temp = None
    try:
        with tempfile.NamedTemporaryFile(dir=library, mode="w", encoding="utf-8", prefix=".organize-", delete=False) as output:
            temp = Path(output.name)
            json.dump(history, output, ensure_ascii=False, indent=2)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temp, library / HISTORY)
    finally:
        if temp:
            temp.unlink(missing_ok=True)


def archive_path(row, library, create=False):
    category, name, *rest = PurePosixPath(row["relative"]).parts
    if (rest or category not in categories() or not component(name)
            or Path(name).suffix.lower() not in FORMATS or not re.fullmatch(r"\d{4}-\d{2}_.+", name)):
        raise ValueError("整理方案中的归档路径有误。")
    folder = child_dir(library, category) if create else directory(library / category)
    return folder / name


def verified_copy(target, row):
    if not os.path.lexists(target):
        return False
    current = identity(checked_stat(target, target.parent))
    return current == row.get("copyIdentity") and digest(read_source(target, target.parent, current)) == row["sha256"]


def apply(workspace, library, history, spec):
    plan = spec.get("plan")
    if spec.get("confirmation") != "确认整理" or not isinstance(plan, dict) or signature(plan) != spec.get("planDigest"):
        raise ValueError("先预览，然后使用该份预览方案并明确确认整理。")
    batch_id = plan.get("batchId", "")
    rows = plan.get("rows")
    if not re.fullmatch(r"[a-f0-9]{32}", batch_id) or not isinstance(rows, list) or not 0 < len(rows) <= LIMIT:
        raise ValueError("整理方案无效或没有可整理资料。")
    folders = source_folder(workspace, plan)
    batches = history["batches"]
    if batch_id in batches:
        prior = batches[batch_id]
        if prior.get("planDigest") == spec["planDigest"] and all(r.get("state") == "archived" for r in prior["entries"]):
            return {"status": "archived", "batchId": batch_id, "files": [r["relative"] for r in prior["entries"]]}
        raise ValueError("本批次已开始或已撤销，可先撤销对应批次，再重新预览。")
    for row in rows:
        if not component(row.get("original")) or not re.fullmatch(r"[a-f0-9]{64}", row.get("sha256", "")):
            raise ValueError("预览条目无效。")
        source = folders / row["original"]
        if digest(read_source(source, folders, row["originalIdentity"])) != row["sha256"]:
            raise ValueError("原件在预览后发生变化，请重新预览。")
        target = archive_path(row, library, create=True)
        if os.path.lexists(target):
            raise ValueError("归档位置已有同名文件，请重新预览。")
    entries = [{"relative": row["relative"], "original": row["original"], "sha256": row["sha256"],
                "state": "planned"} for row in rows]
    batches[batch_id] = {"planDigest": spec["planDigest"], "createdAt": datetime.now(timezone.utc).isoformat(),
                         "entries": entries}
    save(library, history)
    for row, entry in zip(rows, entries):
        source = folders / row["original"]
        data = read_source(source, folders, row["originalIdentity"])
        if digest(data) != row["sha256"]:
            raise ValueError(f"原件在归档期间变更。已归档部分可撤销，批次 {batch_id}。")
        target = archive_path(row, library)
        with tempfile.NamedTemporaryFile(dir=target.parent, prefix=".organize-copy-", delete=False) as output:
            temp = Path(output.name)
            try:
                output.write(data)
                output.flush()
                os.fsync(output.fileno())
                output.close()
                os.utime(temp, ns=(temp.stat().st_atime_ns, row["originalIdentity"][1]))
                entry["copyIdentity"] = identity(temp.stat())
                entry["state"] = "prepared"
                save(library, history)
                claim(temp, target)
                entry["state"] = "archived"
                save(library, history)
            except OSError as error:
                raise ValueError(f"归档中断，原件已保留。可撤销批次 {batch_id} 后再试。") from error
            finally:
                output.close()
                temp.unlink(missing_ok=True)
    return {"status": "archived", "batchId": batch_id, "files": [row["relative"] for row in rows]}


def undo(library, history, spec):
    requested = spec.get("batchId")
    batches = history["batches"]
    batch_id = requested or next((key for key, batch in reversed(list(batches.items()))
                                  if any(row["state"] in {"prepared", "archived", "moving"} for row in batch["entries"])), None)
    if spec.get("confirmation") != "撤销整理" or not isinstance(batch_id, str) or not re.fullmatch(r"[a-f0-9]{32}", batch_id):
        raise ValueError("请明确选择撤销整理，且需要有归档记录。")
    batch = batches.get(batch_id)
    if not batch:
        raise ValueError("找不到要撤销的归档批次。")
    undone, retained = [], []
    for row in batch["entries"]:
        if row["state"] not in {"prepared", "archived", "moving"}:
            continue
        try:
            path = archive_path(row, library)
            recovery = child_dir(child_dir(library, ".organize_recovery"), batch_id)
            category_dir = child_dir(recovery, path.parent.name)
            safe_copy = category_dir / path.name
            if row["state"] == "moving" and not path.exists() and verified_copy(safe_copy, row):
                row["state"] = "undone"
            elif not os.path.lexists(path):
                row["state"] = "missing"
            elif not verified_copy(path, row) or os.path.lexists(safe_copy):
                retained.append(row["relative"])
                continue
            else:
                row["state"] = "moving"
                save(library, history)
                os.rename(path, safe_copy)
                row["state"] = "undone"
            save(library, history)
            undone.append(row["relative"])
        except (OSError, ValueError, DocumentError):
            retained.append(row["relative"])
    return {"status": "undone", "batchId": batch_id, "files": undone, "retained": retained}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", required=True)
    parser.add_argument("--input", default="-")
    options = parser.parse_args()
    root = directory(options.workspace)
    spec = load_spec(options.input)
    action = spec.get("action", "preview")
    if action == "preview":
        emit(preview(root, spec))
        return
    library = directory(root / LIBRARY)
    lock = library / ".organize.lock"
    if os.path.lexists(lock):
        checked_stat(lock, library)
    with portalocker.Lock(lock, mode="a+b", timeout=4):
        history = journal(library)
        if action == "apply":
            emit(apply(root, library, history, spec))
        elif action == "undo":
            emit(undo(library, history, spec))
        else:
            raise ValueError("无法识别整理操作。")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, DocumentError, portalocker.LockException) as error:
        emit({"status": "error", "error": str(error) if not isinstance(error, OSError) else "无法安全读取或写入整理目录。"})
        sys.exit(1)
