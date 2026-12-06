#!/usr/bin/env python3
"""Render Chinese manuscripts, revision logs and evidence-locked reviews."""

from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.shared import Pt

from scholar_word import (
    add_page_number, add_source_lines, add_style, append_text, font_roles, new_document,
    paragraph, row_items, run_builder, template, text_list, typed_text, xml,
)

MODES = {"final": "论文定稿", "revision": "论文修订对照", "review": "论文四遍审稿"}
PASSES = {
    "argument": "一、论证结构与逻辑闭环",
    "evidence": "二、证据充分性与推断边界",
    "writing": "三、学术规范与语言表达",
    "delivery": "四、标题摘要与交付完整性",
}


def configure(doc, settings, fonts):
    body, heading, latin = fonts["body"], fonts["heading"], fonts["latin"]
    size, spacing = settings["bodySize"], settings["lineSpacing"]
    add_style(doc, "Normal", body, latin, size, multiple=spacing, indent_chars=2,
              alignment=WD_ALIGN_PARAGRAPH.JUSTIFY)
    add_style(doc, "Title", heading, latin, settings["titleSize"], bold=True, after=12,
              heading=True, alignment=WD_ALIGN_PARAGRAPH.CENTER, indent_chars=0)
    for index, point_size in enumerate(settings["headingSizes"], start=1):
        add_style(doc, f"Heading {index}", heading, latin, point_size, bold=True,
                  heading=True, before=11, after=5, multiple=1.25, indent_chars=0)
    add_style(doc, "Scholar Abstract", body, latin, size, multiple=spacing, after=4)
    add_style(doc, "Scholar Author", body, latin, size, alignment=WD_ALIGN_PARAGRAPH.CENTER, after=12)
    add_style(doc, "Scholar Running Head", body, latin, 9, color="485564", alignment=WD_ALIGN_PARAGRAPH.RIGHT)
    add_style(doc, "Scholar Page", body, latin, 10)
    add_style(doc, "Scholar Reference", body, latin, 10.5, multiple=1.4, after=4)
    add_style(doc, "Scholar Review Cell", body, latin, size, multiple=1.35, after=2)
    add_style(doc, "Scholar Review Header", heading, latin, size, bold=True, color="19364F",
              multiple=1.25, heading=True)


def render_sections(doc, value):
    previous = 0
    for section in row_items(value, "论文章节"):
        if not isinstance(section, dict):
            raise ValueError("每个论文章节需要是对象。")
        level = section.get("level", 1)
        if type(level) is not int or not 1 <= level <= min(previous + 1, 3):
            raise ValueError("论文章节使用 1 至 3 级标题，逐级递进。")
        heading = typed_text(section.get("title"), "论文章节标题", 110)
        paragraph(doc, heading, f"Heading {level}")
        for text in text_list(section.get("paragraphs", []), "论文正文"):
            paragraph(doc, text)
        previous = level


def render_table(doc, settings, rows):
    if not rows:
        return
    table = doc.add_table(rows=1, cols=3)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    table.rows[0]._tr.get_or_add_trPr().append(xml("tblHeader", val=1))
    table.rows[0]._tr.get_or_add_trPr().append(xml("cantSplit"))
    table_properties = table._tbl.tblPr
    borders = xml("tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        borders.append(xml(side, val="single", sz=4, color=settings["tableBorderColor"]))
    table_properties.insert_element_before(borders, "w:tblLayout", "w:tblCellMar", "w:tblLook")
    margins = xml("tblCellMar")
    for side in ("top", "left", "bottom", "right"):
        margins.append(xml(side, w=110, type="dxa"))
    table_properties.insert_element_before(margins, "w:tblLook")

    section = doc.sections[0]
    line_width = section.page_width - section.left_margin - section.right_margin
    widths = [round(line_width * percent / 100) for percent in settings["tableWidths"]]
    for column, width in zip(table.columns, widths):
        column.width = width

    for cell, width, label in zip(table.rows[0].cells, widths, ("原文", "修订建议", "审稿理由")):
        cell.width = width
        cell._tc.get_or_add_tcPr().append(xml("shd", fill=settings["tableHeaderColor"], val="clear"))
        cell.paragraphs[0].style = "Scholar Review Header"
        cell.paragraphs[0].add_run(label)

    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("每项审稿意见需要提供定位、原文、修订建议与理由。")
        location = typed_text(row.get("location"), "原文定位", 150)
        cells = (
            typed_text(row.get("original"), "逐字原文", 1800),
            typed_text(row.get("suggestion"), "修订建议", 1800),
            typed_text(row.get("reason"), "审稿理由", 1800),
        )
        new_row = table.add_row()
        if max(map(len, (location + cells[0], *cells[1:]))) <= 240:
            new_row._tr.get_or_add_trPr().append(xml("cantSplit"))
        for index, (cell, width, value) in enumerate(zip(new_row.cells, widths, cells)):
            cell.width = width
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.TOP
            para = cell.paragraphs[0]
            para.style = "Scholar Review Cell"
            if not index:
                para.add_run(location).bold = True
                para.add_run().add_break()
            append_text(para, value)


def render_review(doc, settings, passes):
    if not isinstance(passes, dict) or passes.keys() != PASSES.keys():
        raise ValueError("四遍审稿需要依次提供 argument、evidence、writing、delivery 的意见。")
    total = 0
    for key, heading in PASSES.items():
        paragraph(doc, heading, "Heading 1")
        review = passes[key]
        if not isinstance(review, dict):
            raise ValueError("每遍审稿包含 summary 与 rows。")
        rows = row_items(review.get("rows", []), "审稿意见", 40)
        summary = typed_text(review.get("summary"), "审稿小结", 1000, optional=bool(rows))
        if summary:
            paragraph(doc, summary)
        render_table(doc, settings, rows)
        total += len(rows)
    return total


def build(spec):
    mode = spec.get("mode", "final")
    if not isinstance(mode, str) or mode not in MODES:
        raise ValueError("请选择定稿、修订对照或四遍审稿模式。")
    title = typed_text(spec.get("title"), "论文标题", 160)
    author = typed_text(spec.get("author"), "作者或审稿人", 150, optional=True)
    settings = template("academic-word.json")
    fonts = font_roles(settings)
    doc = new_document(settings, title, author, MODES[mode])
    configure(doc, settings, fonts)
    running_head = doc.sections[0].header.paragraphs[0]
    running_head.style = "Scholar Running Head"
    running_head.add_run(MODES[mode])
    add_page_number(doc)
    paragraph(doc, title, "Title")
    if author:
        paragraph(doc, author, "Scholar Author")

    count = 0
    if mode == "review":
        count = render_review(doc, settings, spec.get("passes"))
    elif mode == "revision":
        rows = row_items(spec.get("rows"), "修订对照", 100)
        if not rows:
            raise ValueError("请提供有原文定位的修订对照。")
        render_table(doc, settings, rows)
        count = len(rows)
        render_sections(doc, spec.get("sections", []))
    else:
        abstract = typed_text(spec.get("abstract"), "摘要", 1600, optional=True)
        keywords = text_list(spec.get("keywords", []), "关键词", 12)
        if abstract:
            p = paragraph(doc, "摘要　", "Scholar Abstract")
            p.runs[0].bold = True
            append_text(p, abstract)
        if keywords:
            p = paragraph(doc, "关键词　", "Scholar Abstract")
            p.runs[0].bold = True
            append_text(p, "，".join(keywords))
        sections = row_items(spec.get("sections"), "论文章节")
        if not sections:
            raise ValueError("请提供已经确认的论文章节。")
        render_sections(doc, sections)

    add_source_lines(doc, spec.get("notes", []), "注释")
    add_source_lines(doc, spec.get("references", []), "参考文献")
    if doc.element.body[-2].tag == qn("w:tbl"):
        # Word requires a terminal paragraph after a table. Size it explicitly
        # so the default body line cannot force an empty trailing page.
        add_style(doc, "Scholar Table End", fonts["body"], fonts["latin"], 1, exact_line=1)
        for cell in doc.tables[-1].rows[-1].cells:
            cell.paragraphs[-1].paragraph_format.keep_with_next = True
        doc.add_paragraph(style="Scholar Table End")
    return title, doc, {"kind": "academic", "mode": mode, "reviewRows": count, "fonts": fonts}


if __name__ == "__main__":
    run_builder("生成学术论文、修订对照或四遍审稿 Word", build)
