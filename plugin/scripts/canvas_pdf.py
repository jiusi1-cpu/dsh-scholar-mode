"""PDF markup keeps each region independent and only writes annotation objects."""

from base64 import b64encode
from io import BytesIO
from math import isfinite, sqrt
from pathlib import Path
import re
import sys
import unicodedata

from canvas_ooxml import CanvasError, clean_replacement


MAX_REGIONS = 8
MAX_PIXELS = 1_500_000
MAX_JPEG_BYTES = 142_000


def inspect_pdf(path):
    import pymupdf

    with pymupdf.open(path) as document:
        unlocked(document)
        pages, annotations = [], []
        for number, page in enumerate(document, 1):
            pages.append({"number": number, "width": page.rect.width, "height": page.rect.height})
            for annotation in page.annots() or ():
                info = annotation.info
                if info["title"] == "Scholar Canvas" and info["content"]:
                    box = annotation.rect * page.rotation_matrix
                    rect = [box.x0 / page.rect.width, box.y0 / page.rect.height,
                            box.x1 / page.rect.width, box.y1 / page.rect.height]
                    annotations.append({"page": number, "rect": [min(1.0, max(0.0, value)) for value in rect],
                                        "text": info["content"]})
        return {"pages": pages, "annotations": annotations}


def unlocked(document):
    if document.needs_pass:
        raise CanvasError("PDF 有密码保护，请先解锁副本。", "encrypted")


def selection_regions(document, anchor):
    import pymupdf

    unlocked(document)
    number = anchor.get("page")
    if type(number) is not int or not 1 <= number <= len(document):
        raise CanvasError("找不到 PDF 对应页，请重新选择。", "stale_selection")
    regions = anchor.get("regions", [{"rect": anchor.get("rect"), "text": anchor.get("text")}])
    if not isinstance(regions, list) or not 1 <= len(regions) <= MAX_REGIONS:
        raise CanvasError("一次可批注 1 至 8 处，请清除多余的圈画。")
    page = document[number - 1]
    result = []
    for item in regions:
        if not isinstance(item, dict):
            raise CanvasError("圈选范围无效，请重新标注。")
        rect = item.get("rect")
        if (not isinstance(rect, list) or len(rect) != 4
                or any(type(value) not in (float, int) or not isfinite(value) or not 0 <= value <= 1 for value in rect)
                or rect[0] >= rect[2] or rect[1] >= rect[3]):
            raise CanvasError("请划选文字或拉出有效的矩形。")
        displayed = pymupdf.Rect(rect[0] * page.rect.width, rect[1] * page.rect.height,
                                 rect[2] * page.rect.width, rect[3] * page.rect.height)
        if displayed.width < 2 or displayed.height < 2:
            raise CanvasError("选区太小，请扩大一些。")
        if any((displayed & other).get_area() > 0 for other, _ in result):
            raise CanvasError("圈选范围有重叠，请重新标注。")
        requested = item.get("text")
        if requested is not None and (not isinstance(requested, str) or len(requested) > 6000
                                      or any(ord(char) < 32 and char not in '\n\r\t' for char in requested)):
            raise CanvasError("选区文字超出可处理范围，请缩小范围。")
        result.append((displayed, requested or ""))
    return page, result


def compact(text):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))


def with_margin(rect, page_rect, horizontal, vertical):
    import pymupdf

    return pymupdf.Rect(rect.x0 - horizontal, rect.y0 - vertical, rect.x1 + horizontal, rect.y1 + vertical) & page_rect


def selected_glyphs(layout, rect):
    """The geometry fallback admits characters whose centers are in the marked region."""
    output = []
    for block in layout["blocks"]:
        for line in block.get("lines", ()):
            characters = []
            for span in line["spans"]:
                for glyph in span["chars"]:
                    left, top, right, bottom = glyph["bbox"]
                    if (rect.x0 <= (left + right) / 2 <= rect.x1
                            and rect.y0 <= (top + bottom) / 2 <= rect.y1):
                        characters.append(glyph["c"])
            text = "".join(characters).strip()
            if text:
                output.append(text)
    return "\n".join(output)


def exact_text(layout, page, displayed, requested):
    if requested.strip():
        # This halo verifies provenance only. It is never placed in the model input.
        verification = with_margin(displayed, page.rect, 3.0, 3.0) * page.derotation_matrix
        if compact(requested) not in compact(selected_glyphs(layout, verification)):
            raise CanvasError("文字层与当前选区不一致，请稍微放大后重新圈选。", "stale_selection")
        return requested
    return selected_glyphs(layout, displayed * page.derotation_matrix)[:6000]


def recognized_words(prediction, rect):
    from pymupdf import Rect

    result = []
    for token in prediction.word_results or ():
        if len(token) != 3 or not isinstance(token[0], str) or token[2] is None:
            continue
        value, score, coordinates = token
        try:
            xs, ys = zip(*coordinates)
            box = Rect(min(xs), min(ys), max(xs), max(ys))
            confidence = float(score)
        except (TypeError, ValueError):
            continue
        if (box.get_area() > 0 and isfinite(confidence) and 0 <= confidence <= 1 and rect.intersects(box)
                and (box & rect).get_area() / box.get_area() >= 0.45):
            result.append((value, confidence, box))
    return result


def recognized_lines(prediction, rect):
    """Use only fully enclosed lines when character positions are unavailable."""
    from pymupdf import Rect

    if prediction.boxes is None:
        return []
    result = []
    for coordinates, text, confidence in zip(prediction.boxes, prediction.txts or (), prediction.scores or ()):
        xs, ys = zip(*coordinates)
        box = Rect(min(xs), min(ys), max(xs), max(ys))
        if rect.contains(box) and isfinite(confidence) and 0 <= confidence <= 1:
            result.append((text, float(confidence), box))
    return result


def join_recognized(tokens):
    text = []
    previous = None
    for value, _confidence, box in tokens:
        if previous is not None:
            height = min(previous.height, box.height)
            if abs(box.y0 - previous.y0) > height * 0.65:
                text.append("\n")
            elif box.x0 - previous.x1 > height * 0.48:
                text.append(" ")
        text.append(value)
        previous = box
    return "".join(text).strip()[:6000]


def red_frame_jpeg(image, rect, number):
    from PIL import Image, ImageDraw

    overlay = ImageDraw.Draw(image)
    # Keep the red line visible over red stamps without masking the selected glyphs.
    box = [max(0, int(rect.x0) - 2), max(0, int(rect.y0) - 2),
           min(image.width - 1, int(rect.x1) + 2), min(image.height - 1, int(rect.y1) + 2)]
    overlay.rectangle(box, outline=(255, 247, 241), width=4)
    overlay.rectangle(box, outline=(231, 29, 51), width=2)
    encoded = BytesIO()
    while True:
        encoded.seek(0)
        encoded.truncate()
        image.save(encoded, "JPEG", quality=83, optimize=True)
        if encoded.tell() <= MAX_JPEG_BYTES:
            break
        image = image.resize((max(1, image.width * 4 // 5), max(1, image.height * 4 // 5)), Image.Resampling.LANCZOS)
    return {"mediaType": "image/jpeg", "data": b64encode(encoded.getvalue()).decode("ascii"),
            "width": image.width, "height": image.height, "region": number}


def recognize_region(page, displayed, number):
    import numpy as np
    from PIL import Image
    from pymupdf import Matrix, Rect, csRGB

    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "rag"))
    from local_ocr import pdf_recognizer

    context = with_margin(displayed, page.rect, 20, min(42, max(12, displayed.height)))
    zoom = min(4.2, sqrt(MAX_PIXELS / context.get_area()))
    transform = Matrix(zoom, zoom)
    pixels = page.get_pixmap(matrix=transform, clip=context, colorspace=csRGB, alpha=False, annots=False)
    image = Image.frombytes("RGB", (pixels.width, pixels.height), pixels.samples)
    frame = displayed * transform - (pixels.x, pixels.y, pixels.x, pixels.y)
    # Run OCR on the original pixels. The highlighting is only for the vision attachment.
    prediction = pdf_recognizer().ocr_engine(np.asarray(image), return_word_box=True)
    matches = recognized_words(prediction, Rect(frame)) or recognized_lines(prediction, Rect(frame))
    confidence = round(sum(score for _text, score, _box in matches) / len(matches), 4) if matches else 0
    return {"text": join_recognized(matches), "extraction": "ocr", "confidence": confidence}, red_frame_jpeg(image, frame, number)


def select_pdf(path, anchor):
    import pymupdf

    with pymupdf.open(path) as document:
        page, regions = selection_regions(document, anchor)
        layout = page.get_text("rawdict", flags=pymupdf.TEXTFLAGS_RAWDICT & ~pymupdf.TEXT_PRESERVE_IMAGES)
        blocks, images = [], []
        for number, (displayed, requested) in enumerate(regions, 1):
            text = exact_text(layout, page, displayed, requested)
            if text:
                evidence = {"text": text, "extraction": "text"}
            else:
                evidence, image = recognize_region(page, displayed, number)
                images.append(image)
            blocks.append({"rangeId": number, "region": number, **evidence})
        text = "\n".join(block["text"] for block in blocks)
        extraction_types = {block["extraction"] for block in blocks}
        result = {"text": text, "extraction": next(iter(extraction_types)) if len(extraction_types) == 1 else "mixed"}
        if len(blocks) > 1:
            result["blocks"] = blocks
        elif "confidence" in blocks[0]:
            result["confidence"] = blocks[0]["confidence"]
        if images:
            result["visuals"] = images
        return result


def annotation_notes(replacement, count):
    if isinstance(replacement, str):
        # A single note is supported for clients with one shared instruction.
        return [clean_replacement(replacement, 2000, multiline=True)] * count
    if (not isinstance(replacement, list) or len(replacement) != count
            or any(not isinstance(item, dict) or type(item.get("rangeId")) is not int for item in replacement)):
        raise CanvasError("批注数量与圈选区域不一致。", "invalid_revision")
    notes = {item["rangeId"]: clean_replacement(item.get("text"), 2000, multiline=True) for item in replacement}
    if set(notes) != set(range(1, count + 1)):
        raise CanvasError("批注编号与圈选区域不一致。", "invalid_revision")
    return [notes[number] for number in range(1, count + 1)]


def patch_pdf(path, output, anchor, replacement):
    import pymupdf

    with pymupdf.open(path) as document:
        page, regions = selection_regions(document, anchor)
        notes = annotation_notes(replacement, len(regions))
        if output is not None:
            for (displayed, _), note in zip(regions, notes):
                annotation = page.add_rect_annot(displayed * page.derotation_matrix)
                annotation.set_colors(stroke=(0.12, 0.5, 0.98), fill=(0.34, 0.61, 1.0))
                annotation.set_border(width=0.7, dashes=[3, 2])
                annotation.set_info(content=note, title="Scholar Canvas", subject="局部批注")
                annotation.update(opacity=0.24)
            staged = BytesIO()
            document.save(staged, garbage=1, deflate=True)
            with output.open("xb") as finalized:
                finalized.write(staged.getbuffer())
    return {"page": anchor["page"], "annotation": True, "text": "\n".join(notes),
            "ranges": [{"rangeId": number, "beforeText": requested, "afterText": note,
                        "unchangedPrefix": "", "unchangedSuffix": "", "outsideChars": 0}
                       for number, ((_, requested), note) in enumerate(zip(regions, notes), 1)],
            "scopeGuard": {"outsideCharsChanged": 0, "outsideStyleChanges": 0}}
