"""UTF-8 JSON bridge for versioned Scholar Canvas selection and file revisions."""

from decimal import Decimal, InvalidOperation
from pathlib import Path
import re
import sys
from zipfile import BadZipFile

from canvas_ooxml import CanvasError, clean_replacement, office_package, read_xml, relationship_part, replace_xml
from canvas_pdf import inspect_pdf, patch_pdf, select_pdf
from scholar_io import directory, emit, load_spec


SPREADSHEET = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL_ID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
SPACE = "{http://www.w3.org/XML/1998/namespace}space"
TYPES = {".docx": "paragraph", ".pptx": "slide", ".xlsx": "cell", ".pdf": "pdf"}
SHEET_ROWS, SHEET_COLUMNS = 500, 50


def inspect_xlsx(path):
    from openpyxl import load_workbook

    with office_package(path):
        pass
    book = load_workbook(path, read_only=True, keep_links=False)
    try:
        sheets = []
        remaining = 3_000_000
        for sheet in book.worksheets[:32]:
            rows = []
            row_count = min(sheet.max_row or SHEET_ROWS, SHEET_ROWS)
            column_count = min(sheet.max_column or SHEET_COLUMNS, SHEET_COLUMNS)
            for index, row in enumerate(sheet.iter_rows(max_row=row_count, max_col=column_count), 1):
                cells = []
                for cell in row:
                    if cell.value is None:
                        continue
                    value = cell.value
                    contents = value if isinstance(value, str) else str(value)
                    text = contents[:min(4000, remaining)]
                    remaining -= len(text)
                    color = getattr(cell.fill, "fgColor", None)
                    alignment = cell.alignment.horizontal if cell.alignment else None
                    cells.append({"cell": cell.coordinate, "text": text,
                                  "formula": cell.data_type == "f", "bold": bool(cell.font and cell.font.bold),
                                  "fill": f"#{color.rgb[-6:]}" if cell.fill.patternType == "solid"
                                  and color and color.type == "rgb" else None, "align": alignment})
                if cells:
                    rows.append({"index": index, "cells": cells})
                if not remaining:
                    break
            sheets.append({"name": sheet.title, "rows": rows,
                           "truncated": not remaining or (sheet.max_row or 0) > SHEET_ROWS
                           or (sheet.max_column or 0) > SHEET_COLUMNS})
            if not remaining:
                break
        return {"sheets": sheets, "truncated": not remaining or len(book.worksheets) > 32}
    finally:
        book.close()


def locate_cell(path, anchor):
    from openpyxl import load_workbook
    from openpyxl.utils.cell import coordinate_to_tuple

    name, coordinate = anchor.get("sheet"), anchor.get("cell")
    if not isinstance(name, str) or not isinstance(coordinate, str) or not re.fullmatch(r"[A-Z]{1,3}[1-9]\d{0,6}", coordinate):
        raise CanvasError("请选择一个单元格。")
    row, column = coordinate_to_tuple(coordinate)
    if row > SHEET_ROWS or column > SHEET_COLUMNS:
        raise CanvasError("单元格超出预览范围。")
    with office_package(path):
        pass
    book = load_workbook(path, read_only=True, keep_links=False)
    try:
        if name not in book.sheetnames:
            raise CanvasError("找不到工作表，请重新选择。", "stale_selection")
        value = book[name][coordinate]
        if value.value is None:
            raise CanvasError("请选择包含文字或数值的单元格。")
        if value.data_type == "f":
            raise CanvasError("该单元格包含公式。请选择文字或数值单元格。", "formula_protected")
        return str(value.value), value.data_type
    finally:
        book.close()


def patch_xlsx(path, output, anchor, replacement):
    from lxml import etree

    old, data_type = locate_cell(path, anchor)
    replacement = clean_replacement(replacement, 3000, multiline=True)
    if old == replacement:
        raise CanvasError("修改结果与原文相同。", "unchanged")
    with office_package(path) as package:
        workbook = read_xml(package, "xl/workbook.xml")
        sheet = next((entry for entry in workbook.iter(SPREADSHEET + "sheet")
                      if entry.get("name") == anchor["sheet"]), None)
        if sheet is None:
            raise CanvasError("找不到对应工作表。", "stale_selection")
        part = relationship_part(package, "xl/workbook.xml", sheet.get(REL_ID))
        root = read_xml(package, part)
        cell = next((entry for entry in root.iter(SPREADSHEET + "c") if entry.get("r") == anchor["cell"]), None)
        if cell is None:
            raise CanvasError("找不到待修改的单元格。", "stale_selection")
        for child in list(cell):
            if child.tag in {SPREADSHEET + "f", SPREADSHEET + "v", SPREADSHEET + "is"}:
                cell.remove(child)
        numeric = False
        if data_type == "n" and re.fullmatch(r"[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[Ee][+-]?\d{1,3})?", replacement):
            try:
                value = Decimal(replacement)
                numeric = value.is_finite() and -308 <= value.adjusted() <= 308
            except InvalidOperation:
                pass
        if numeric:
            cell.set("t", "n")
            etree.SubElement(cell, SPREADSHEET + "v").text = replacement
        else:
            # Inline strings are literal even when the model starts them with an equals sign.
            cell.set("t", "inlineStr")
            text = etree.SubElement(etree.SubElement(cell, SPREADSHEET + "is"), SPREADSHEET + "t")
            text.set(SPACE, "preserve")
            text.text = replacement
        if output is not None:
            replace_xml(package, part, root, output)
    return {"sheet": anchor["sheet"], "cell": anchor["cell"], "text": replacement,
            "scopeGuard": {"outsideCharsChanged": 0, "outsideStyleChanges": 0},
            "ranges": [{"rangeId": 1, "beforeText": old, "afterText": replacement,
                        "unchangedPrefix": "", "unchangedSuffix": "", "outsideChars": 0}]}


def selection_anchor(spec, extension):
    anchor = spec.get("anchor")
    kinds = {TYPES[extension], "word-region"} if extension == ".docx" else {TYPES[extension]}
    if not isinstance(anchor, dict) or anchor.get("kind") not in kinds:
        raise CanvasError("选区与文件类型不匹配。")
    return anchor


def run(spec):
    action = spec.get("action")
    source = spec.get("file")
    if not isinstance(source, str) or not Path(source).is_absolute():
        raise CanvasError("找不到当前文档。", "file_missing")
    path = Path(source)
    extension = path.suffix.lower()
    if action in {"convert", "export-pdf"}:
        from office_convert import convert_office

        destination = spec.get("output")
        if not isinstance(destination, str):
            raise CanvasError("请提供独立的输出路径。", "invalid_output")
        return convert_office(path, Path(destination), action)
    if not path.is_file() or path.is_symlink() or extension not in TYPES:
        raise CanvasError("文件不存在或格式不受支持。", "file_missing")
    directory(path.parent)

    if extension == ".docx":
        import patch_docx as engine
        inspect, selection, patch = engine.inspect, engine.selection, engine.patch
    elif extension == ".pptx":
        import patch_ppt as engine
        inspect, selection, patch = engine.inspect, engine.selection, engine.patch
    elif extension == ".xlsx":
        inspect, patch = inspect_xlsx, patch_xlsx

        def selection(path, anchor):
            return {"text": locate_cell(path, anchor)[0]}
    else:
        inspect, selection, patch = inspect_pdf, select_pdf, patch_pdf

    if action == "inspect":
        return {"extension": extension[1:], **inspect(path)}
    if action == "selection":
        return selection(path, selection_anchor(spec, extension))
    if action == "plan":
        anchor, replacement = selection_anchor(spec, extension), spec.get("replacement")
        if extension == ".docx":
            return patch(path, None, anchor, replacement, track=spec.get("mode") != "apply")
        return patch(path, None, anchor, replacement)
    if action not in {"patch", "resolve"}:
        raise CanvasError("未知的文档操作。", "unknown_action")
    output = spec.get("output")
    if not isinstance(output, str) or not Path(output).is_absolute():
        raise CanvasError("请提供独立的新版本路径。", "invalid_output")
    output = Path(output)
    if output.suffix.lower() != extension or output.exists() or output.is_symlink() or output.resolve() == path.resolve():
        raise CanvasError("不能覆盖原件或已有版本。", "invalid_output")
    directory(output.parent)
    if action == "resolve":
        if extension != ".docx" or spec.get("mode") not in {"accept", "reject"}:
            raise CanvasError("只可处理当前 Word 版本的待定修订。")
        return engine.resolve(path, output, spec.get("revisionIds"), spec["mode"] == "accept")
    anchor, replacement = selection_anchor(spec, extension), spec.get("replacement")
    if extension == ".docx":
        return patch(path, output, anchor, replacement, track=spec.get("mode") != "apply")
    return patch(path, output, anchor, replacement)


def main():
    try:
        result = run(load_spec("-"))
        emit({"ok": True, **result})
    except CanvasError as error:
        emit({"ok": False, "error": str(error), "code": error.code})
        return 1
    except (BadZipFile, KeyError, OSError, ValueError):
        import traceback
        traceback.print_exc(file=sys.stderr)
        emit({"ok": False, "error": "无法读取或保存文档，请确认文件完整并重试。", "code": "damaged_file"})
        return 1
    except Exception:
        import traceback
        traceback.print_exc(file=sys.stderr)
        emit({"ok": False, "error": "本地文档引擎无法处理该文件。", "code": "engine_error"})
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
