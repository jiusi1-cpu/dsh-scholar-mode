"""Inspect slides and change selected text shapes without rebuilding the presentation."""

import base64
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE
from pptx.util import Pt

from canvas_ooxml import CanvasError, clean_replacement, office_package, replace_xml


DRAW = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
PRES = "{http://schemas.openxmlformats.org/presentationml/2006/main}"
SCALE = 914400
IMAGE_TYPES = {"image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp"}


def rgb(color):
    if color is None:
        return None
    try:
        return "#" + str(color.rgb)
    except (AttributeError, TypeError, ValueError):
        return None


def solid_fill(owner):
    try:
        return rgb(owner.fill.fore_color)
    except (AttributeError, TypeError, ValueError):
        return None


def positions(shapes, transform=(0, 0, 1, 1)):
    x, y, scale_x, scale_y = transform
    for shape in shapes:
        left = x + float(shape.left or 0) * scale_x
        top = y + float(shape.top or 0) * scale_y
        width = float(shape.width or 0) * scale_x
        height = float(shape.height or 0) * scale_y
        if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
            mapping = shape._element.grpSpPr.xfrm
            child = mapping.find(DRAW + "chOff")
            span = mapping.find(DRAW + "chExt")
            width_scale = width / max(1, int(span.get("cx")))
            height_scale = height / max(1, int(span.get("cy")))
            yield from positions(shape.shapes, (left - int(child.get("x")) * width_scale,
                                                 top - int(child.get("y")) * height_scale,
                                                 width_scale, height_scale))
        else:
            yield shape, (left, top, width, height)


def text_style(shape):
    if not shape.has_text_frame:
        return {}
    frame = shape.text_frame
    paragraph = next((p for p in frame.paragraphs if p.text.strip()), frame.paragraphs[0])
    run = next((r for r in paragraph.runs if r.text.strip()), None)
    font = run.font if run is not None else paragraph.font
    align = {"LEFT": "left", "CENTER": "center", "RIGHT": "right", "JUSTIFY": "justify"}
    anchor = {"TOP": "top", "MIDDLE": "center", "BOTTOM": "bottom"}
    raw_alignment = getattr(paragraph.alignment, "name", "")
    raw_anchor = getattr(frame.vertical_anchor, "name", "")
    size = font.size or paragraph.font.size or Pt(18)
    try:
        color = rgb(font.color)
    except ValueError:
        color = None
    return {
        "fontSize": size.pt, "font": font.name or paragraph.font.name, "bold": bool(font.bold),
        "color": color, "align": align.get(raw_alignment, "left"),
        "verticalAlign": anchor.get(raw_anchor, "top"),
        "margins": [int(frame.margin_top), int(frame.margin_right), int(frame.margin_bottom), int(frame.margin_left)],
        "wordWrap": frame.word_wrap is not False,
    }


def validate(path):
    with office_package(path):
        pass
    return Presentation(path)


def inspect(path):
    deck = validate(path)
    if len(deck.slides) > 240:
        raise CanvasError("预览支持至多 240 页，请拆分演示文稿。", "file_limit")
    pages = []
    image_budget = 8 * 1024 * 1024
    for number, slide in enumerate(deck.slides, 1):
        shapes = []
        for shape, (x, y, width, height) in positions(slide.shapes):
            contents = shape.text.replace("\v", "\n") if shape.has_text_frame else ""
            spec = {
                "id": shape.shape_id, "name": shape.name, "text": contents,
                "x": round(x), "y": round(y), "width": round(width), "height": round(height),
                "rotation": shape.rotation, "fill": solid_fill(shape),
                "border": solid_fill(getattr(shape, "line", None)),
                **text_style(shape),
                "paragraphs": [paragraph.text.replace("\v", "\n") for paragraph in shape.text_frame.paragraphs]
                if shape.has_text_frame else [],
            }
            if shape.shape_type == MSO_SHAPE_TYPE.AUTO_SHAPE:
                spec["rounded"] = getattr(shape.auto_shape_type, "name", "") == "ROUNDED_RECTANGLE"
            if shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
                image = shape.image
                if image.content_type in IMAGE_TYPES and len(image.blob) <= image_budget:
                    spec["image"] = f"data:{image.content_type};base64," + base64.b64encode(image.blob).decode("ascii")
                    image_budget -= len(image.blob)
            shapes.append(spec)
        pages.append({"number": number, "width": deck.slide_width, "height": deck.slide_height,
                      "background": solid_fill(slide.background) or "#FFFFFF", "shapes": shapes})
    return {"pages": pages}


def paragraph_text(paragraph):
    return paragraph.text.replace("\v", "\n")


def locate(deck, anchor):
    number, ranges = anchor.get("page"), anchor.get("ranges")
    if type(number) is not int or not 1 <= number <= len(deck.slides):
        raise CanvasError("找不到这一页，请重新选择。", "stale_selection")
    if not isinstance(ranges, list) or not 1 <= len(ranges) <= 16:
        raise CanvasError("请精确选择要修改的文字，单次最多 16 个片段。", "stale_selection")
    slide = deck.slides[number - 1]
    shapes = {shape.shape_id: shape for shape, _ in positions(slide.shapes) if shape.has_text_frame}
    matches, intervals = [], {}
    for spec in ranges:
        if not isinstance(spec, dict):
            raise CanvasError("所选文本已变化，请重新圈选。", "stale_selection")
        shape_id, index, start, end, text = (spec.get(key) for key in
            ("shapeId", "paragraphIndex", "startOffset", "endOffset", "selectedText"))
        shape = shapes.get(shape_id) if type(shape_id) is int else None
        if (shape is None or type(index) is not int or not 0 <= index < len(shape.text_frame.paragraphs)
                or type(start) is not int or type(end) is not int or not isinstance(text, str) or not text.strip()):
            raise CanvasError("所选文本已变化，请重新圈选。", "stale_selection")
        paragraph = shape.text_frame.paragraphs[index]
        full = paragraph_text(paragraph)
        if not 0 <= start < end <= len(full) or full[start:end] != text:
            raise CanvasError("选区与当前版本不一致，请重新圈选。", "stale_selection")
        key = (shape_id, index)
        if any(start < right and end > left for left, right in intervals.get(key, ())):
            raise CanvasError("两个圈选片段重叠，请调整圈选。")
        intervals.setdefault(key, []).append((start, end))
        # Text runs have a direct character address. Fields and manual breaks are protected.
        affected_runs(paragraph, start, end)
        matches.append((key, paragraph, start, end, text))
    if sum(len(item[-1]) for item in matches) > 10000:
        raise CanvasError("圈选文字较多，请分段修改。")
    return slide, shapes, matches


def affected_runs(paragraph, start, end):
    offset, affected = 0, []
    for node in paragraph._p:
        if node.tag == DRAW + "br":
            value, contents = "\n", None
        elif node.tag in (DRAW + "r", DRAW + "fld"):
            contents = node.find(DRAW + "t")
            value = contents.text or "" if contents is not None else ""
            if node.tag == DRAW + "fld":
                contents = None
        else:
            continue
        limit = offset + len(value)
        if start < limit and end > offset:
            if contents is None:
                raise CanvasError("选区跨越手动换行或动态字段，请逐段圈选。")
            affected.append((contents, value, max(0, start - offset), min(len(value), end - offset)))
        offset = limit
    if sum(right - left for _, _, left, right in affected) != end - start:
        raise CanvasError("无法核验选区的字符位置，请重新圈选。", "stale_selection")
    return affected


def contexts(shapes, matches):
    result = []
    for number, ((shape_id, paragraph_index), _, start, end, text) in enumerate(matches, 1):
        sections = [paragraph_text(item) for item in shapes[shape_id].text_frame.paragraphs]
        before = "\n".join((*sections[:paragraph_index], sections[paragraph_index][:start]))
        after = "\n".join((sections[paragraph_index][end:], *sections[paragraph_index + 1:]))
        excluded = sum(len(item[-1]) for item in matches if item[0][0] == shape_id)
        result.append({"rangeId": number, "beforeText": text, "unchangedPrefix": before[-42:],
                       "unchangedSuffix": after[:42], "outsideChars": len("\n".join(sections)) - excluded})
    return result


def selection(path, anchor):
    _, shapes, matches = locate(validate(path), anchor)
    ranges = contexts(shapes, matches)
    evidence = {"text": "\n".join(item[-1] for item in matches), "ranges": ranges}
    if len(matches) > 1:
        evidence["blocks"] = [{"rangeId": i, "text": item[-1], "region": spec.get("region", 1)}
                              for i, (item, spec) in enumerate(zip(matches, anchor["ranges"]), 1)]
    return evidence


def replacement_values(replacement, count):
    if count == 1:
        return [clean_replacement(replacement, 1200)]
    if not isinstance(replacement, list) or len(replacement) != count or any(
            not isinstance(item, dict) or type(item.get("rangeId")) is not int for item in replacement):
        raise CanvasError("修改结果与选区编号不匹配。", "invalid_revision")
    items = {item["rangeId"]: item.get("text") for item in replacement}
    if set(items) != set(range(1, count + 1)):
        raise CanvasError("修改结果与选区编号不匹配。", "invalid_revision")
    return [clean_replacement(items[index], 1200) for index in range(1, count + 1)]


def patch(path, output, anchor, replacement):
    deck = validate(path)
    slide, shapes, matches = locate(deck, anchor)
    ranges = contexts(shapes, matches)
    values = replacement_values(replacement, len(matches))
    changes = [(match, value) for match, value in zip(matches, values) if match[-1] != value]
    if not changes:
        raise CanvasError("修改结果与原文相同。", "unchanged")
    expected = {(shape.shape_id, index): paragraph_text(paragraph)
                for shape in shapes.values() for index, paragraph in enumerate(shape.text_frame.paragraphs)}
    for (key, paragraph, start, end, _), value in sorted(changes, key=lambda change: (change[0][0], change[0][2]), reverse=True):
        original = expected[key]
        expected[key] = original[:start] + value + original[end:]
        for index, (node, text, left, right) in enumerate(affected_runs(paragraph, start, end)):
            node.text = text[:left] + (value if index == 0 else "") + text[right:]
    for shape in shapes.values():
        for index, paragraph in enumerate(shape.text_frame.paragraphs):
            if paragraph_text(paragraph) != expected[shape.shape_id, index]:
                raise CanvasError("改动超出圈选区域，未保存文件。", "scope_guard")
    if output is not None:
        with office_package(path) as package:
            replace_xml(package, str(slide.part.partname).lstrip("/"), slide._element, output)
    return {"page": anchor["page"], "changedRanges": len(changes),
            "scopeGuard": {"outsideCharsChanged": 0, "outsideStyleChanges": 0},
            "ranges": [{**item, "afterText": value} for item, value in zip(ranges, values)],
            "layoutMayChange": any(len(value) > len(match[-1]) for match, value in changes)}
