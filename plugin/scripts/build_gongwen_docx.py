#!/usr/bin/env python3
"""Create editable Chinese policy and institutional documents."""

import re
from unicodedata import east_asian_width

from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.shared import Pt

from scholar_word import (
    add_page_number, add_style, font_roles, new_document, paragraph, row_items,
    run_builder, template, text_list, typed_text, xml,
)

KINDS = {"speech": "发言稿", "policy": "政策建言", "application": "课题申报", "report": "工作或调研报告"}
NUMBERS = "零一二三四五六七八九"
EXISTING_NUMBER = re.compile(r"^(?:[一二三四五六七八九十]+、|[（(][一二三四五六七八九十]+[）)]|\d+[.．](?!\d))\s*")


def balance_title(text, section, size):
    if "\n" in text:
        return text
    limit = (section.page_width - section.left_margin - section.right_margin) / Pt(size)
    widths = [1 if east_asian_width(char) in {"F", "W"} else .56 for char in text]
    total = sum(widths)
    if not limit < total < 2 * limit:
        return text
    width = 0
    candidates = []
    for point in range(1, len(text)):
        width += widths[point - 1]
        previous, following = text[point - 1], text[point]
        if limit < max(width, total - width) or previous in "（《【“" or following in "，。、；：？！）》】”":
            continue
        if previous.isascii() and following.isascii() and previous.isalnum() and following.isalnum():
            continue
        score = abs(width - total / 2) + (.7 if width < total / 2 else 0)
        candidates.append((score, point))
    if candidates:
        _, point = min(candidates)
        return text[:point].rstrip() + "\n" + text[point:].lstrip()
    return text


def chinese_number(value):
    if value < 10:
        return NUMBERS[value]
    tens, ones = divmod(value, 10)
    return (NUMBERS[tens] if tens > 1 else "") + "十" + (NUMBERS[ones] if ones else "")


def configure(doc, settings, fonts):
    size, line, latin = settings["bodySize"], settings["lineHeight"], fonts["latin"]
    add_style(doc, "Normal", fonts["body"], latin, size, exact_line=line,
              indent_chars=2, alignment=WD_ALIGN_PARAGRAPH.JUSTIFY)
    add_style(doc, "Title", fonts["title"], latin, settings["titleSize"], bold=fonts["title"] != "方正小标宋简体",
              exact_line=33, heading=True, after=12, alignment=WD_ALIGN_PARAGRAPH.CENTER, indent_chars=0)
    for level, key in enumerate(("heading", "second", "body"), start=1):
        add_style(doc, f"Heading {level}", fonts[key], latin, size, bold=level > 1,
                  exact_line=line, heading=True, indent_chars=2)
    add_style(doc, "Scholar Page", fonts["footer"], latin, settings["footerSize"], exact_line=20)
    add_style(doc, "Scholar Reference", fonts["body"], latin, size, exact_line=line, indent_chars=2)
    add_style(doc, "Scholar Signature", fonts["body"], latin, size, exact_line=line,
              alignment=WD_ALIGN_PARAGRAPH.RIGHT, heading=True)
    add_style(doc, "Scholar Issuer", fonts["title"], latin, 27, bold=True, exact_line=38,
              color=settings["redHeadColor"], alignment=WD_ALIGN_PARAGRAPH.CENTER, heading=True, after=7, indent_chars=0)
    add_style(doc, "Scholar Issue Number", fonts["body"], latin, size, exact_line=line,
              alignment=WD_ALIGN_PARAGRAPH.CENTER, heading=True, after=12, indent_chars=0)


def add_red_head(doc, value, red):
    if value is None:
        return
    if not isinstance(value, dict):
        raise ValueError("版头请提供真实的发文机关与选填文号。")
    issuer = typed_text(value.get("issuer"), "发文机关", 100)
    number = typed_text(value.get("number"), "发文字号", 100, optional=True)
    p = paragraph(doc, issuer, "Scholar Issuer")
    if number:
        p = paragraph(doc, number, "Scholar Issue Number")
    border = xml("pBdr")
    border.append(xml("bottom", val="single", sz=12, space=5, color=red))
    p._p.get_or_add_pPr().insert_element_before(border, "w:spacing", "w:ind", "w:jc")


def render_body(doc, sections):
    previous = 0
    numbers = [0, 0, 0]
    for section in sections:
        if not isinstance(section, dict):
            raise ValueError("公文章节需要提供 title、level 与 paragraphs。")
        level = section.get("level", 1)
        if type(level) is not int or not 1 <= level <= min(previous + 1, 3):
            raise ValueError("公文章节使用 1 至 3 级标题，逐级递进。")
        title = typed_text(section.get("title"), "章节标题", 100)
        title = typed_text(EXISTING_NUMBER.sub("", title), "章节标题", 100)
        numbers[level - 1] += 1
        numbers[level:] = [0] * (3 - level)
        number = numbers[level - 1]
        prefix = f"{number}. " if level == 3 else chinese_number(number)
        if level == 1:
            prefix += "、"
        elif level == 2:
            prefix = f"（{prefix}）"
        paragraph(doc, prefix + title, f"Heading {level}")
        for line in text_list(section.get("paragraphs", []), "公文章节正文"):
            paragraph(doc, line)
        previous = level


def build(spec):
    kind = spec.get("kind", "report")
    if not isinstance(kind, str) or kind not in KINDS:
        raise ValueError("请选择发言稿、政策建言、课题申报或工作/调研报告。")
    pagination = spec.get("pagination", "centered")
    if pagination not in ("centered", "gb9704"):
        raise ValueError("页码方式可选 centered 或 gb9704。")
    title = typed_text(spec.get("title"), "公文标题", 150)
    signature = typed_text(spec.get("signature"), "署名", 110, optional=True)
    date = typed_text(spec.get("date"), "成文日期", 50, optional=True)
    source_lines = text_list(spec.get("sources", []), "参考资料", 80)
    settings = template("gongwen-word.json")
    fonts = font_roles(settings)
    doc = new_document(settings, title, signature, KINDS[kind])
    configure(doc, settings, fonts)
    section = doc.sections[0]
    size = settings["lineHeight"]
    grid = section._sectPr.find(qn("w:docGrid"))
    if grid is not None:
        grid.set(qn("w:linePitch"), str(size * 20))
    add_page_number(doc, framed=True, official=pagination == "gb9704", size=settings["footerSize"])
    add_red_head(doc, spec.get("redHead"), settings["redHeadColor"])
    paragraph(doc, balance_title(title, section, settings["titleSize"]), "Title")
    for line in text_list(spec.get("opening", []), "开头正文", 20):
        paragraph(doc, line)

    core = typed_text(spec.get("core"), "核心判断", 300, optional=kind != "policy")
    sections = row_items(spec.get("sections", []), "公文章节", 60)
    if core:
        sections = [{"level": 1, "title": "核心判断", "paragraphs": [core]}, *sections]
    render_body(doc, sections)
    for line in text_list(spec.get("closing", []), "结尾正文", 20):
        paragraph(doc, line)
    if not sections and not (spec.get("opening") or spec.get("closing")):
        raise ValueError("请提供发言稿正文或相应的公文章节。")

    if source_lines:
        paragraph(doc, "参考资料", "Heading 1")
        for line in source_lines:
            paragraph(doc, line, "Scholar Reference")
    if signature:
        p = paragraph(doc, signature, "Scholar Signature")
        p.paragraph_format.keep_with_next = bool(date)
    if date:
        p = paragraph(doc, date, "Scholar Signature")
        p.paragraph_format.keep_with_next = False
    return title, doc, {"kind": kind, "pagination": pagination, "fonts": fonts}


if __name__ == "__main__":
    run_builder("生成发言、政策建言、课题申报或工作调研报告 Word", build)
