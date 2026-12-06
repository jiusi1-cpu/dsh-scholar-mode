"""Bounded inputs and non-replacing publication for bundled Scholar builders."""

import json
import os
import re
import stat
import sys
import tempfile
import unicodedata
from datetime import date
from pathlib import Path

INPUT_LIMIT = 1_000_000
LIBRARY = "01_个人资料库"
INBOX = "03_待处理文件"
OUTPUT = "04_AI成品输出"
INVALID_NAME = re.compile(r'[<>:"/\\|?*\x00-\x1f\x7f]')
RESERVED = re.compile(r"^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)", re.I)


def reparse(entry):
    return bool(getattr(entry, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)


def directory(value):
    path = Path(os.path.abspath(value))
    entry = path.lstat()
    if not stat.S_ISDIR(entry.st_mode) or reparse(entry) or path.resolve(strict=True) != path:
        raise ValueError("需要使用普通本地目录，且目录路径不能经过链接。")
    return path


def component(name):
    return (isinstance(name, str) and 0 < len(name) <= 220 and not name.startswith(".")
            and name == name.strip(" .") and not INVALID_NAME.search(name) and not RESERVED.match(name))


def filename_stem(title, limit=55):
    if not isinstance(title, str) or not title.strip():
        raise ValueError("请提供成品标题。")
    cleaned = INVALID_NAME.sub(" ", unicodedata.normalize("NFKC", title))
    cleaned = " ".join(cleaned.split())[:limit].strip(" .")
    return cleaned if component(cleaned) else "学者办公成品"


def load_spec(path):
    if path == "-":
        payload = sys.stdin.buffer.read(INPUT_LIMIT + 1)
    else:
        with open(path, "rb") as source:
            payload = source.read(INPUT_LIMIT + 1)
    if len(payload) > INPUT_LIMIT:
        raise ValueError("成品输入超过 1 MB，请分批处理。")
    value = json.loads(payload.decode("utf-8-sig"))
    if not isinstance(value, dict):
        raise ValueError("请输入 JSON 对象。")
    return value


def publish(workspace, title, suffix, artifact):
    """Build in a private staging file and atomically claim a new filename."""
    if suffix not in {".docx", ".pptx", ".md"}:
        raise ValueError("成品格式不受支持。")
    target = directory(directory(workspace) / OUTPUT)
    stem = filename_stem(title)
    today = date.today().strftime("%Y%m%d")
    with tempfile.NamedTemporaryFile(dir=target, prefix=".scholar-", delete=False) as staged:
        temp = Path(staged.name)
        try:
            artifact(staged)
            staged.flush()
            os.fsync(staged.fileno())
            staged.close()
            directory(target)
            for revision in range(1, 1001):
                name = stem if revision == 1 else f"{stem}_v{revision}"
                destination = target / f"{name}_{today}{suffix}"
                try:
                    claim(temp, destination)
                except FileExistsError:
                    continue
                return destination
            raise ValueError("同名成品过多，请更换标题。")
        finally:
            staged.close()
            temp.unlink(missing_ok=True)


def claim(staged, destination):
    if os.name == "nt":
        os.rename(staged, destination)
    else:
        os.link(staged, destination)


def emit(payload):
    sys.stdout.buffer.write((json.dumps(payload, ensure_ascii=False, allow_nan=False) + "\n").encode("utf-8"))


def result(path, **details):
    emit({**details, "name": path.name, "path": f"{OUTPUT}/{path.name}"})
