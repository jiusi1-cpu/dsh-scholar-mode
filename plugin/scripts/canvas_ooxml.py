"""Parse and replace individual Office XML parts without reserializing the package."""

from pathlib import PurePosixPath
from zipfile import ZIP_DEFLATED, ZipFile

from lxml import etree


class CanvasError(ValueError):
    def __init__(self, message, code="invalid_selection"):
        super().__init__(message)
        self.code = code


def read_xml(package, part):
    if package.getinfo(part).file_size > 32 * 1024 * 1024:
        raise CanvasError("这一段文档内容太大，请拆分后再试。", "file_limit")
    parser = etree.XMLParser(resolve_entities=False, no_network=True, remove_blank_text=False)
    root = etree.fromstring(package.read(part), parser)
    if root.getroottree().docinfo.doctype:
        raise CanvasError("Office 文件包含无法读取的 XML 类型声明。", "damaged_file")
    return root


def replace_xml(package, part, root, output):
    replace_parts(package, {part: root}, output)


def replace_parts(package, parts, output):
    payloads = {part: etree.tostring(root, encoding="UTF-8", standalone=True, xml_declaration=True)
                for part, root in parts.items()}
    with ZipFile(output, "x", compression=ZIP_DEFLATED) as result:
        result.comment = package.comment
        for info in package.infolist():
            result.writestr(info, payloads.pop(info.filename) if info.filename in payloads else package.read(info))
        for part, payload in payloads.items():
            result.writestr(part, payload)


def office_package(path):
    package = ZipFile(path)
    entries = package.infolist()
    if (len(entries) > 10000 or sum(entry.file_size for entry in entries) > 256 * 1024 * 1024
            or len(set(package.namelist())) != len(entries)):
        package.close()
        raise CanvasError("文档解包后过大或包含重复内容，请检查原件。", "file_limit")
    return package


def relationship_part(package, source, identifier):
    source = PurePosixPath(source)
    relations = read_xml(package, str(source.parent / "_rels" / f"{source.name}.rels"))
    for relation in relations:
        if relation.get("Id") != identifier or relation.get("TargetMode") == "External":
            continue
        target = relation.get("Target", "")
        if not target or "\\" in target or ":" in target:
            break
        folders = []
        for folder in (str(source.parent / target) if not target.startswith("/") else target[1:]).split("/"):
            if folder == "..":
                if not folders:
                    raise CanvasError("文档引用超出文件边界。", "damaged_file")
                folders.pop()
            elif folder not in ("", "."):
                folders.append(folder)
        return "/".join(folders)
    raise CanvasError("文档中找不到所选内容。", "stale_selection")


def selection_span(actual, requested, start=None):
    if not isinstance(requested, str) or not requested or len(requested) > 6000:
        raise CanvasError("请选择一段有效文字。")
    if type(start) is int and 0 <= start <= len(actual) and actual.startswith(requested, start):
        return start, start + len(requested)
    start = actual.find(requested)
    if start < 0:
        raise CanvasError("选区与当前版本不一致，请重新划选。", "stale_selection")
    if actual.find(requested, start + 1) >= 0:
        raise CanvasError("这段在本段内重复，请扩大选区或重新划选。")
    return start, start + len(requested)


def clean_replacement(value, limit=6000, multiline=False):
    if not isinstance(value, str):
        raise CanvasError("修改结果应为文字。", "invalid_revision")
    value = value.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not value or len(value) > limit:
        raise CanvasError(f"修改结果为空或超过 {limit} 字。", "invalid_revision")
    if any(ord(char) < 32 and (not multiline or char not in "\n\t") for char in value):
        raise CanvasError("修改结果含有选区不支持的换行或控制字符。", "invalid_revision")
    return value
