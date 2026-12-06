"""Patch a verified substring in the main Word story, with native tracked changes."""

from collections import Counter, defaultdict
from copy import deepcopy
from datetime import datetime, timezone
from difflib import SequenceMatcher

from lxml import etree

from canvas_ooxml import CanvasError, clean_replacement, office_package, read_xml, replace_xml, selection_span


PART = "word/document.xml"
WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
SPACE = "{http://www.w3.org/XML/1998/namespace}space"
AUTHOR = "Scholar Canvas"
INS, DEL, MOVE_FROM, MOVE_TO = (WORD + name for name in ("ins", "del", "moveFrom", "moveTo"))


def paragraphs(root):
    body = root.find(WORD + "body")
    return [] if body is None else [p for p in body.iter(WORD + "p") if next(p.iterancestors(WORD + "p"), None) is None]


def run_text(run):
    chunks = []
    for child in run:
        if child.tag in {WORD + "t", WORD + "delText"}:
            chunks.append(child.text or "")
        elif child.tag in {WORD + "br", WORD + "cr"}:
            chunks.append("\n")
        elif child.tag == WORD + "tab":
            chunks.append("\t")
        elif child.tag == WORD + "noBreakHyphen":
            chunks.append("‑")
    return "".join(chunks)


def run_items(paragraph):
    field_depth = 0
    for run in paragraph.iter(WORD + "r"):
        if next(run.iterancestors(WORD + "p"), None) is not paragraph:
            continue
        for field in run.findall(WORD + "fldChar"):
            field_type = field.get(WORD + "fldCharType")
            if field_type == "begin":
                field_depth += 1
            elif field_type == "end":
                field_depth = max(0, field_depth - 1)
        content = run_text(run)
        if not content:
            continue
        parents = {parent.tag for parent in run.iterancestors() if parent is not paragraph}
        revision = "delete" if parents & {DEL, MOVE_FROM} else ("insert" if parents & {INS, MOVE_TO} else None)
        field_content = field_depth or WORD + "fldSimple" in parents
        ordinary_run = all(child.tag in {WORD + "rPr", WORD + "t"} for child in run)
        editable = (revision is None and not field_content and ordinary_run
                    and run.getparent().tag in {WORD + "p", WORD + "hyperlink"})
        yield run, content, revision, editable


def visible(paragraph):
    return "".join(text for _, text, revision, _ in run_items(paragraph) if revision != "delete")


def grid_value(owner, name, default):
    item = owner.find(name)
    value = item.get(WORD + "val", "") if item is not None else ""
    return int(value) if value.isdecimal() else default


def table_cells(root, items):
    """Map XML paragraph identity to grid coordinates, including merged and nested rows."""
    body = root.find(WORD + "body")
    if body is None:
        return {}
    by_cell = defaultdict(list)
    for paragraph in items:
        cell = next(paragraph.iterancestors(WORD + "tc"), None)
        if cell is not None:
            by_cell[cell].append(paragraph)
    cells = {}
    tables = (table for table in body.iter(WORD + "tbl") if next(table.iterancestors(WORD + "p"), None) is None)
    for table_index, table in enumerate(tables):
        rows = (row for row in table.iter(WORD + "tr") if next(row.iterancestors(WORD + "tbl")) is table)
        for row_index, row in enumerate(rows):
            col_index = grid_value(row, f"{WORD}trPr/{WORD}gridBefore", 0)
            row_cells = (cell for cell in row.iter(WORD + "tc") if next(cell.iterancestors(WORD + "tr")) is row)
            for cell in row_cells:
                cell_paragraphs = by_cell[cell]
                cell_text = "\n".join(map(visible, cell_paragraphs))
                for paragraph_index, paragraph in enumerate(cell_paragraphs):
                    cells[paragraph] = {"tableIndex": table_index, "rowIndex": row_index, "colIndex": col_index,
                                        "cellParaIndex": paragraph_index, "cellText": cell_text}
                col_index += max(1, grid_value(cell, f"{WORD}tcPr/{WORD}gridSpan", 1))
    return cells


def inspect(path):
    with office_package(path) as package:
        root = read_xml(package, PART)
        items = paragraphs(root)
        cells = table_cells(root, items)
        result = []
        for index, paragraph in enumerate(items):
            runs = list(run_items(paragraph))
            para_id = paragraph.get("{http://schemas.microsoft.com/office/word/2010/wordml}paraId")
            result.append({
                "index": index,
                "text": "".join(content for _, content, revision, _ in runs if revision != "delete"),
                "runs": [{"text": content, **({"revision": revision} if revision else {})}
                         for _, content, revision, _ in runs],
                **({"paraId": para_id} if para_id else {}),
                **({"cell": cells[paragraph]} if paragraph in cells else {}),
            })
        return {"pages": [{"paragraphs": result}]}


def select_paragraph(items, cells, anchor):
    index = anchor.get("index")
    requested = anchor.get("cell")
    if requested is not None:
        coordinates = ("tableIndex", "rowIndex", "colIndex", "cellParaIndex")
        if (not isinstance(requested, dict) or any(type(requested.get(key)) is not int or requested[key] < 0
                                                  for key in coordinates)
                or not isinstance(requested.get("cellText"), str) or (index is not None and type(index) is not int)):
            raise CanvasError("表格坐标无效，请在原单元格重新圈选。", "stale_selection")
        for offset, item in enumerate(items):
            cell = cells.get(item)
            if cell is None or any(cell[key] != requested[key] for key in coordinates):
                continue
            if cell["cellText"] != requested["cellText"] or (index is not None and index != offset):
                break
            return offset
        raise CanvasError("表格位置或原文字样已经变化，请重新圈选。", "stale_selection")
    if type(index) is not int or not 0 <= index < len(items):
        raise CanvasError("找不到对应段落，请重新划选。", "stale_selection")
    return index


def selected(paragraph, anchor):
    runs = [(node, value, editable) for node, value, revision, editable in run_items(paragraph)
            if revision != "delete"]
    full = "".join(value for _, value, _ in runs)
    requested_start = anchor.get("start")
    start, end = selection_span(full, anchor.get("text"), requested_start)
    if requested_start is not None and (type(requested_start) is not int or requested_start != start):
        raise CanvasError("选区字符与当前版本不一致，请重新圈选。", "stale_selection")
    affected = []
    offset = 0
    for run, value, editable in runs:
        end_offset = offset + len(value)
        if offset < end and end_offset > start:
            if not editable:
                raise CanvasError("选区包含待处理修订、域或换行，请划选同一普通文本段落。")
            affected.append((run, value, max(0, start - offset), min(len(value), end - offset)))
        offset = end_offset
    return full, start, end, affected


def describe_ranges(items, ranges):
    selected_lengths = Counter()
    by_paragraph = defaultdict(list)
    for item in ranges:
        selected_lengths[item["index"]] += len(item["text"])
        by_paragraph[item["index"]].append(item)
    for items_in_paragraph in by_paragraph.values():
        items_in_paragraph.sort(key=lambda item: item["start"])
    descriptions = []
    for number, item in enumerate(ranges, 1):
        index, start, text = item["index"], item["start"], item["text"]
        original = visible(items[index])
        neighbors = by_paragraph[index]
        position = neighbors.index(item)
        prefix_start = 0 if not position else neighbors[position - 1]["start"] + len(neighbors[position - 1]["text"])
        suffix_end = len(original) if position + 1 == len(neighbors) else neighbors[position + 1]["start"]
        descriptions.append({"rangeId": number, "beforeText": text,
                             "unchangedPrefix": original[max(prefix_start, start - 42):start],
                             "unchangedSuffix": original[start + len(text):min(suffix_end, start + len(text) + 42)],
                             "outsideChars": len(original) - selected_lengths[index],
                             **({"region": item["region"]} if "region" in item else {})})
    return descriptions


def selection(path, anchor):
    with office_package(path) as package:
        root = read_xml(package, PART)
        items = paragraphs(root)
        ranges = region_ranges(items, table_cells(root, items), anchor)
        descriptions = describe_ranges(items, ranges)
        blocks = [{"rangeId": item["rangeId"], "text": item["beforeText"],
                   **({"region": item["region"]} if "region" in item else {})} for item in descriptions]
        return {"text": "\n".join(item["text"] for item in blocks), "ranges": descriptions,
                **({"blocks": blocks} if len(blocks) > 1 else {})}


def region_ranges(items, cells, anchor):
    ranges = anchor.get("ranges") if anchor.get("kind") == "word-region" else [anchor]
    if not isinstance(ranges, list) or not 1 <= len(ranges) <= 16:
        raise CanvasError("请将圈选范围缩小至 16 段以内。")
    total = 0
    result = []
    for item in ranges:
        if not isinstance(item, dict) or (len(ranges) > 1 and (type(item.get("start")) is not int or item["start"] < 0)):
            raise CanvasError("找不到原来的选区，请重新画框。")
        index = select_paragraph(items, cells, item)
        full, start, end, _ = selected(items[index], item)
        total += end - start
        region = item.get("region")
        result.append({"index": index, "start": start, "text": full[start:end],
                       **({"region": region} if type(region) is int and 1 <= region <= 16 else {})})
    ends = {}
    for item in sorted(result, key=lambda item: (item["index"], item["start"])):
        index, start = item["index"], item["start"]
        if start < ends.get(index, 0):
            raise CanvasError("所选文字范围重叠，请重新圈画。")
        ends[index] = start + len(item["text"])
    if total > 10000:
        raise CanvasError("这次圈选的文字较多，请分段修改。")
    return result


def clone_run(original, value, deleted=False):
    clone = deepcopy(original)
    clone.tail = None
    for child in list(clone):
        if child.tag != WORD + "rPr":
            clone.remove(child)
    content = etree.SubElement(clone, WORD + ("delText" if deleted else "t"))
    content.set(SPACE, "preserve")
    content.text = value
    return clone


def pieces(original, replacement, affected):
    """Keep equal characters in their source runs and format new text at its insertion point."""
    result = [[] for _ in affected]
    stops = []
    offset = 0
    for _, _, left, right in affected:
        stops.append((offset, offset + right - left))
        offset += right - left
    for kind, left, right, new_left, new_right in SequenceMatcher(
            None, original, replacement, autojunk=len(original) > 256).get_opcodes():
        for slot, (start, end) in enumerate(stops):
            start_at, end_at = max(left, start), min(right, end)
            if start_at < end_at:
                result[slot].append(("keep" if kind == "equal" else "delete", original[start_at:end_at]))
            # Insert once, at the position of the edited text. A boundary before a new run
            # belongs to the new run, while an insertion at the end belongs to the last run.
            if kind in {"insert", "replace"} and (
                    start <= left < end or (slot == len(stops) - 1 and left == end)):
                result[slot].append(("insert", replacement[new_left:new_right]))
    return result


def apply_range(paragraph, anchor, replacement, timestamp, revision_id, track):
    full, start, end, affected = selected(paragraph, anchor)
    revision_ids = []
    for (run, value, start, end), edits in zip(affected, pieces(full[start:end], replacement, affected)):
        if value[:start]:
            run.addprevious(clone_run(run, value[:start]))
        for kind, text in edits:
            if kind == "keep" or (kind == "insert" and not track):
                run.addprevious(clone_run(run, text))
            elif track:
                revision_id += 1
                revision = etree.Element(DEL if kind == "delete" else INS)
                revision.set(WORD + "id", str(revision_id))
                revision.set(WORD + "author", AUTHOR)
                revision.set(WORD + "date", timestamp)
                revision.append(clone_run(run, text, deleted=kind == "delete"))
                run.addprevious(revision)
                revision_ids.append(revision_id)
        if value[end:]:
            run.addprevious(clone_run(run, value[end:]))
        run.getparent().remove(run)
    return revision_ids


def subtree(element):
    return etree.tostring(element, with_tail=False) if element is not None else None


def layout_properties(root):
    names = (WORD + name for name in ("tblPr", "tblGrid", "trPr", "tcPr", "sectPr"))
    return [subtree(node) for node in root.iter(*names)]


def format_runs(paragraph):
    return [(len(text), (sorted(node.attrib.items()), subtree(node.find(WORD + "rPr")),
                        subtree(node.getparent().find(WORD + "pPr"))))
            for node, text, revision, _ in run_items(paragraph) if revision != "delete"]


def format_slice(layout, start, end):
    result, offset = [], 0
    for length, properties in layout:
        width = min(offset + length, end) - max(offset, start)
        if width > 0:
            if result and result[-1][1] == properties:
                result[-1] = (result[-1][0] + width, properties)
            else:
                result.append((width, properties))
        offset += length
        if offset >= end:
            break
    return result


def guard_plan(items, changes):
    grouped = defaultdict(list)
    for item, value in changes:
        grouped[item["index"]].append((item, value))
    plan = {}
    for index, edits in grouped.items():
        paragraph = items[index]
        text, layout = visible(paragraph), format_runs(paragraph)
        expected, outside = [], []
        cursor = written = 0
        for item, value in sorted(edits, key=lambda edit: edit[0]["start"]):
            start = item["start"]
            previous = text[cursor:start]
            expected.extend((previous, value))
            outside.append((written, written + len(previous), format_slice(layout, cursor, start)))
            cursor = start + len(item["text"])
            written += len(previous) + len(value)
        expected.append(text[cursor:])
        outside.append((written, written + len(text) - cursor, format_slice(layout, cursor, len(text))))
        plan[index] = ("".join(expected), outside, subtree(paragraph.find(WORD + "pPr")))
    return plan


def patch(path, output, anchor, replacement, track=True):
    with office_package(path) as package:
        root = read_xml(package, PART)
        items = paragraphs(root)
        ranges = region_ranges(items, table_cells(root, items), anchor)
        if len(ranges) == 1:
            values = [clean_replacement(replacement)]
        else:
            if (not isinstance(replacement, list)
                    or any(not isinstance(item, dict) or type(item.get("rangeId")) is not int for item in replacement)):
                raise CanvasError("修改结果与圈选的段落不匹配。")
            by_id = {item["rangeId"]: item.get("text") for item in replacement}
            if len(replacement) != len(ranges) or set(by_id) != set(range(1, len(ranges) + 1)):
                raise CanvasError("修改结果与圈选的段落不匹配。")
            values = [clean_replacement(by_id[number]) for number in range(1, len(ranges) + 1)]
        changes = [(item, value) for item, value in zip(ranges, values) if item["text"] != value]
        if not changes:
            raise CanvasError("修改结果与原文相同。", "unchanged")
        descriptions = describe_ranges(items, ranges)
        plan = guard_plan(items, changes)
        original_layout = layout_properties(root)
        untouched = {index: subtree(node) for index, node in enumerate(items) if index not in plan}
        existing = [int(value) for value in root.xpath("//@w:id", namespaces={"w": WORD[1:-1]}) if value.isdecimal()]
        revision_id = max(existing, default=0)
        revision_ids = []
        timestamp = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
        for item, value in sorted(changes, key=lambda change: (change[0]["index"], change[0].get("start", 0)), reverse=True):
            new_ids = apply_range(items[item["index"]], item, value, timestamp, revision_id, track)
            revision_ids.extend(new_ids)
            revision_id += len(new_ids)
        if (paragraphs(root) != items or layout_properties(root) != original_layout
                or any(subtree(items[index]) != original for index, original in untouched.items())):
            raise CanvasError("修改影响了圈选以外的段落，已停止保存。", "scope_guard")
        for index, (text, outside, properties) in plan.items():
            paragraph = items[index]
            layout = format_runs(paragraph)
            if (visible(paragraph) != text or subtree(paragraph.find(WORD + "pPr")) != properties
                    or any(format_slice(layout, start, end) != expected for start, end, expected in outside)):
                raise CanvasError("修改影响了圈选外的文字或格式，已停止保存。", "scope_guard")
        if output is not None:
            replace_xml(package, PART, root, output)
    return {"revisionIds": revision_ids, "text": "\n".join(values), "scopeGuard": {
        "outsideCharsChanged": 0, "outsideStyleChanges": 0,
    }, "ranges": [{**entry, "afterText": value} for entry, value in zip(descriptions, values)],
        "layoutMayChange": any(len(value) > len(item["text"]) for item, value in changes)}


def resolve(path, output, revision_ids, accept):
    if (not isinstance(revision_ids, list) or not 1 <= len(revision_ids) <= 12000
            or any(type(value) is not int or value < 0 for value in revision_ids)):
        raise CanvasError("找不到待处理的修订。", "stale_selection")
    wanted = {str(value) for value in revision_ids}
    with office_package(path) as package:
        root = read_xml(package, PART)
        revisions = [node for node in root.iter(INS, DEL)
                     if node.get(WORD + "id") in wanted and node.get(WORD + "author") == AUTHOR]
        if {node.get(WORD + "id") for node in revisions} != wanted:
            raise CanvasError("所选修订已处理，请刷新版本列表。", "stale_selection")
        for revision in revisions:
            keep = (revision.tag == INS) == accept
            if keep:
                for run in list(revision):
                    for text in run.iter(WORD + "delText"):
                        text.tag = WORD + "t"
                    revision.addprevious(run)
            revision.getparent().remove(revision)
        replace_xml(package, PART, root, output)
    return {"revisionIds": []}
