"""Shared native Word formatting for the Scholar document tools."""

import argparse
import json
import re
import shutil
import subprocess
import sys
from functools import lru_cache
from pathlib import Path

from docx import Document
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_COLOR_INDEX
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

from scholar_io import load_spec, publish, result

VERIFY = "[待核实：请补充具体出处/数据]"
MARKS = re.compile(r"(\[(?:待核实[：:][^\]\n]*|待填入具体数据|建议补充证据|注[1-9]\d*)\])")


def row_items(value, label, maximum=120):
    if not isinstance(value, list) or len(value) > maximum:
        raise ValueError(f"{label}需要是最多 {maximum} 项的列表。")
    return value


def typed_text(value, label, maximum=12000, *, optional=False):
    if optional and (value is None or value == ""):
        return ""
    if not isinstance(value, str) or not value.strip() or len(value) > maximum:
        raise ValueError(f"{label}需要提供不超过 {maximum} 字的正文。")
    if any(ord(ch) < 32 and ch not in "\t\n\r" for ch in value):
        raise ValueError(f"{label}含有不可用于 Word 的控制字符。")
    return value.strip()


def text_list(value, label, maximum=120):
    return [typed_text(item, label) for item in row_items(value, label, maximum)]


def template(name):
    root = Path(__file__).resolve().parent.parent
    return json.loads((root / "templates" / name).read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def font_families():
    if sys.platform == "win32":
        import winreg

        families = set()
        for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
            try:
                with winreg.OpenKey(hive, r"Software\Microsoft\Windows NT\CurrentVersion\Fonts") as fonts:
                    for index in range(winreg.QueryInfoKey(fonts)[1]):
                        display, _, _ = winreg.EnumValue(fonts, index)
                        name = re.sub(r"\s*\([^()]*\)\s*$", "", display)
                        families.update(item.strip().casefold() for item in name.split(" & "))
            except OSError:
                continue
        return families
    if executable := shutil.which("fc-list"):
        try:
            output = subprocess.run([executable, "--format=%{family}\n"], check=True,
                                    capture_output=True, encoding="utf-8", timeout=3).stdout
            return {name.strip().casefold() for name in re.split(r"[\n,]", output)}
        except (OSError, subprocess.SubprocessError):
            pass
    if sys.platform == "darwin":
        return {name.casefold() for name in ("Songti SC", "STFangsong", "Heiti SC", "Kaiti SC", "Times New Roman")}
    return set()


def font_choice(candidates):
    installed = font_families()
    for group in candidates:
        for family in group:
            if family.casefold() in installed:
                return group[0] if sys.platform == "win32" else family
    return candidates[-1][0]


def font_roles(settings):
    return {role: font_choice(candidates) for role, candidates in settings["fonts"].items()}


def xml(tag, **attributes):
    element = OxmlElement(f"w:{tag}")
    for key, value in attributes.items():
        element.set(qn(f"w:{key}"), str(value))
    return element


def apply_font(owner, east_asian, latin, size, *, bold=False, color="000000"):
    owner.font.name = latin
    owner.font.size = Pt(size)
    owner.font.bold = bold
    owner.font.color.rgb = RGBColor.from_string(color)
    rpr = owner._element.get_or_add_rPr()
    fonts = rpr.rFonts
    for attribute in ("asciiTheme", "hAnsiTheme", "eastAsiaTheme", "cstheme", "csTheme"):
        fonts.attrib.pop(qn(f"w:{attribute}"), None)
    fonts.set(qn("w:eastAsia"), east_asian)
    fonts.set(qn("w:cs"), latin)
    fonts.set(qn("w:hint"), "eastAsia")
    lang = rpr.find(qn("w:lang"))
    if lang is None:
        rpr.append(xml("lang", val="zh-CN", eastAsia="zh-CN"))
    else:
        lang.set(qn("w:eastAsia"), "zh-CN")


def add_style(doc, name, font, latin, size, *, bold=False, color="000000", before=0, after=0,
              heading=False, alignment=WD_ALIGN_PARAGRAPH.LEFT, exact_line=None, multiple=None,
              indent_chars=None):
    style = doc.styles[name] if name in doc.styles else doc.styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
    apply_font(style, font, latin, size, bold=bold, color=color)
    ppr = style._element.get_or_add_pPr()
    border = ppr.find(qn("w:pBdr"))
    if border is not None:
        ppr.remove(border)
    format_ = style.paragraph_format
    format_.alignment = alignment
    format_.space_before = Pt(before)
    format_.space_after = Pt(after)
    format_.keep_with_next = heading
    format_.keep_together = heading
    format_.widow_control = True
    if exact_line is not None:
        format_.line_spacing = Pt(exact_line)
    elif multiple is not None:
        format_.line_spacing = multiple
    if indent_chars is not None:
        format_.first_line_indent = Pt(size * indent_chars)
        ppr.ind.set(qn("w:firstLineChars"), str(indent_chars * 100))
    return style


def new_document(settings, title, author, subject):
    doc = Document()
    doc.core_properties.title = title
    doc.core_properties.subject = subject
    doc.core_properties.author = author
    doc.core_properties.last_modified_by = ""
    doc.core_properties.comments = ""
    section = doc.sections[0]
    section.page_width, section.page_height = Cm(21), Cm(29.7)
    for edge in ("top", "bottom", "left", "right"):
        setattr(section, f"{edge}_margin", Cm(settings["page"][edge]))
    section.header_distance = Cm(settings["page"]["header"])
    section.footer_distance = Cm(settings["page"]["footer"])
    return doc


def append_text(paragraph, content):
    for part in MARKS.split(content):
        if not part:
            continue
        run = paragraph.add_run(part)
        if part.startswith(("[待核实", "[待填入具体数据]", "[建议补充证据]")):
            run.font.color.rgb = RGBColor.from_string("9C1C2A")
            run.font.highlight_color = WD_COLOR_INDEX.YELLOW
        elif re.fullmatch(r"\[注[1-9]\d*\]", part):
            run.font.superscript = True
    return paragraph


def paragraph(doc, content, style="Normal"):
    return append_text(doc.add_paragraph(style=style), content)


def add_page_number(doc, *, framed=False, official=False, size=14):
    section = doc.sections[0]
    footers = [(section.footer, WD_ALIGN_PARAGRAPH.CENTER)]
    if official:
        doc.settings.odd_and_even_pages_header_footer = True
        footers = [(section.footer, WD_ALIGN_PARAGRAPH.RIGHT), (section.even_page_footer, WD_ALIGN_PARAGRAPH.LEFT)]
    for footer, align in footers:
        p = footer.paragraphs[0]
        p.style = "Scholar Page"
        p.alignment = align
        if align == WD_ALIGN_PARAGRAPH.RIGHT:
            p.paragraph_format.right_indent = Pt(size)
        elif align == WD_ALIGN_PARAGRAPH.LEFT:
            p.paragraph_format.left_indent = Pt(size)
        if framed:
            p.add_run("— ")
        p.add_run()._r.append(xml("fldChar", fldCharType="begin"))
        instruction = xml("instrText")
        instruction.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
        instruction.text = " PAGE "
        p.add_run()._r.append(instruction)
        p.add_run()._r.append(xml("fldChar", fldCharType="separate"))
        p.add_run("1")
        p.add_run()._r.append(xml("fldChar", fldCharType="end"))
        if framed:
            p.add_run(" —")


def add_source_lines(doc, sources, heading="参考资料"):
    entries = text_list(sources, heading, 80)
    if entries:
        paragraph(doc, heading, "Heading 1")
    for entry in entries:
        paragraph(doc, entry, "Scholar Reference")


def run_builder(description, build):
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("--workspace", required=True)
    parser.add_argument("--input", required=True, help="JSON file, or - for stdin")
    args = parser.parse_args()
    try:
        spec = load_spec(args.input)
        title, document, details = build(spec)
        path = publish(args.workspace, title, ".docx", document.save)
        result(path, **details)
    except (ValueError, OSError) as error:
        parser.exit(2, f"Word 生成失败：{error}\n")
