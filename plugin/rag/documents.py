"""Read-only, bounded extraction of supported source documents."""

import ctypes
import io
import os
import stat
import sys
import zipfile
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

from docx import Document
from docx.text.paragraph import Paragraph
from openpyxl import load_workbook
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE
from local_ocr import IMAGE_TYPES, RecognitionError, read_image, read_pdf

FORMATS = {".pdf", ".doc", ".docx", ".pptx", ".xlsx", ".md", ".txt"} | IMAGE_TYPES
MAX_FILE_BYTES = 64 * 1024 * 1024
MAX_OFFICE_BYTES = 192 * 1024 * 1024
MAX_TEXT_CHARS = 1_500_000


class DocumentError(Exception):
    """A short, safe explanation for the library card."""


def checked_stat(path: Path, root: Path) -> os.stat_result:
    root_entry = root.lstat()
    entry = path.lstat()
    if (path.parent != root or not stat.S_ISDIR(root_entry.st_mode) or is_reparse_point(root_entry)
            or root.resolve(strict=True) != root
            or not stat.S_ISREG(entry.st_mode) or is_reparse_point(entry)):
        raise DocumentError("资料路径已变更，或指向资料库之外。")
    return entry


def is_reparse_point(entry: os.stat_result) -> bool:
    return bool(getattr(entry, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)


def identity(entry: os.stat_result) -> list[int]:
    return [entry.st_size, entry.st_mtime_ns, entry.st_ino]


def source_record(path: Path, source: os.stat_result, root: Path) -> dict:
    relative = path.relative_to(root).as_posix()
    return {
        "id": "doc-" + sha256(relative.encode("utf-8")).hexdigest(),
        "name": path.name,
        **({"relativePath": relative} if relative != path.name else {}),
        "type": path.suffix[1:].lower(),
        "size": source.st_size,
        "mtime": datetime.fromtimestamp(source.st_mtime, tz=timezone.utc).isoformat(),
        "identity": identity(source),
    }


def mark_hidden(path: Path) -> None:
    if os.name == "nt":
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        get_attributes = kernel.GetFileAttributesW
        get_attributes.argtypes = [ctypes.c_wchar_p]
        get_attributes.restype = ctypes.c_uint32
        set_attributes = kernel.SetFileAttributesW
        set_attributes.argtypes = [ctypes.c_wchar_p, ctypes.c_uint32]
        set_attributes.restype = ctypes.c_int
        flags = get_attributes(str(path))
        if flags != 0xFFFFFFFF and not flags & 2 and not set_attributes(str(path), flags | 2):
            raise OSError(ctypes.get_last_error(), "Unable to mark the local index directory as hidden")


def read_source(path: Path, root: Path, expected: list[int]) -> bytes:
    first = checked_stat(path, root)
    if identity(first) != expected:
        raise DocumentError("资料刚刚更新，请刷新后重试。")
    if first.st_size > MAX_FILE_BYTES:
        raise DocumentError("资料超过 64 MB，请拆分后导入。")
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0)
    with os.fdopen(os.open(path, flags), "rb") as handle:
        if identity(os.fstat(handle.fileno())) != expected or identity(checked_stat(path, root)) != expected:
            raise DocumentError("资料刚刚更新，请刷新后重试。")
        data = handle.read(MAX_FILE_BYTES + 1)
        if len(data) > MAX_FILE_BYTES or identity(os.fstat(handle.fileno())) != expected:
            raise DocumentError("资料读取期间发生变化，请刷新后重试。")
        return data


def office_stream(payload: bytes) -> io.BytesIO:
    stream = io.BytesIO(payload)
    with zipfile.ZipFile(stream) as archive:
        parts = archive.infolist()
        if len(parts) > 12_000 or sum(part.file_size for part in parts) > MAX_OFFICE_BYTES:
            raise DocumentError("文档解压后过大，请拆分后导入。")
    stream.seek(0)
    return stream


def text_from_word(payload: bytes):
    for block in Document(office_stream(payload)).iter_inner_content():
        if isinstance(block, Paragraph):
            yield block.text
        else:
            for row in block.rows:
                yield " | ".join(cell.text for cell in row.cells)


def slide_text(shapes):
    for shape in shapes:
        if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
            yield from slide_text(shape.shapes)
        elif shape.has_table:
            for row in shape.table.rows:
                yield " | ".join(cell.text for cell in row.cells)
        elif shape.has_text_frame:
            yield shape.text_frame.text


def text_from_ppt(payload: bytes):
    for number, slide in enumerate(Presentation(office_stream(payload)).slides, start=1):
        text = "\n".join(part for part in slide_text(slide.shapes) if part.strip())
        if text:
            yield f"[第 {number} 张幻灯片]\n{text}"


def text_from_sheet(payload: bytes):
    book = load_workbook(office_stream(payload), read_only=True, data_only=True, keep_links=False)
    try:
        for sheet in book.worksheets:
            yield f"[工作表：{sheet.title}]"
            for row in sheet.iter_rows(values_only=True, max_row=min(sheet.max_row or 10000, 10000),
                                       max_col=min(sheet.max_column or 100, 100)):
                cells = [str(cell) for cell in row if cell is not None]
                if cells:
                    yield " | ".join(cells)
    finally:
        book.close()


def text_from_plain(payload: bytes):
    encodings = ["utf-8-sig", "gb18030"]
    if payload.startswith((b"\xff\xfe", b"\xfe\xff")):
        encodings.insert(0, "utf-16")
    for encoding in encodings:
        try:
            text = payload.decode(encoding)
        except UnicodeDecodeError:
            continue
        if "\x00" not in text:
            yield text
            return
    raise DocumentError("文本编码无法识别，请另存为 UTF-8 后导入。")


def convert_legacy_payload(payload: bytes, working_directory: Path) -> bytes:
    scripts = str(Path(__file__).resolve().parents[1] / "scripts")
    if scripts not in sys.path:
        sys.path.insert(0, scripts)
    from canvas_ooxml import CanvasError
    from office_convert import convert_office

    try:
        with TemporaryDirectory(prefix=".legacy-word-", dir=working_directory) as stage:
            source = Path(stage) / "source.doc"
            working_copy = Path(stage) / ".converted.docx"
            source.write_bytes(payload)
            convert_office(source, working_copy, "convert")
            return working_copy.read_bytes()
    except CanvasError as error:
        raise DocumentError(str(error)) from error


def extract(path: Path, root: Path, expected: list[int], recognize, working_directory: Path | None = None) -> str:
    payload = read_source(path, root, expected)
    kind = path.suffix.lower()
    try:
        if kind == ".pdf":
            return join_fragments(read_pdf(payload, recognize))
        if kind in IMAGE_TYPES:
            return join_fragments(read_image(payload, recognize))
    except RecognitionError as error:
        raise DocumentError(str(error)) from error
    if kind == ".doc":
        payload = convert_legacy_payload(payload, working_directory)
        kind = ".docx"
    parser = {".docx": text_from_word, ".pptx": text_from_ppt, ".xlsx": text_from_sheet}.get(kind, text_from_plain)
    return join_fragments(parser(payload))


def join_fragments(parts) -> str:
    fragments = []
    size = 0
    for fragment in parts:
        fragment = fragment.replace("\x00", "").strip()
        size += len(fragment) + 2
        if size > MAX_TEXT_CHARS:
            raise DocumentError("提取出的文字过多，请拆分资料后再导入。")
        if fragment:
            fragments.append(fragment)
    if not fragments:
        raise DocumentError("没有识别到可入库的文字，请检查图片清晰度或资料内容。")
    return "\n\n".join(fragments)
