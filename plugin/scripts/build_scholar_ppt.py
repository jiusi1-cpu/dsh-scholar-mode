"""Build an editable scholarship deck using eight checked, offline layouts."""

import argparse
from dataclasses import dataclass, field, replace
from functools import lru_cache
from itertools import combinations
import json
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import unicodedata

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, MSO_AUTO_SIZE
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

from scholar_io import load_spec, publish, result


WIDTH, HEIGHT = 40 / 3, 7.5
MAX_BODY_CHARS = 120
MIN_WHITESPACE = 0.35
MAX_PAGES = 120
REVIEW = "[待核实：请补充具体出处/数据]"
LAYOUT_LIMIT = {
    "cover": 2, "toc": 5, "section": 3, "cards_3": 3,
    "two_col": 2, "timeline": 4, "data_highlight": 3, "ending": 3,
}
DEFAULT_NOTES = {
    "cover": "开场先说清楚今天要回答的问题，再交代汇报对象关心的议题。",
    "toc": "按屏幕上的顺序介绍接下来的内容，点明最后要讨论的决定。",
    "section": "这里停一下，交代为什么要进入下一部分。",
    "cards_3": "按卡片顺序讲，每一点带一个已有依据或可以追问的问题。",
    "two_col": "先说清比较维度，再逐栏解释。条件或口径不同时，把差别说清楚。",
    "timeline": "沿着时间顺序展开，交代每个阶段发生的变化和它的依据。",
    "data_highlight": "先说明指标和统计口径，请听众留意它能支持的判断。",
    "ending": "简短回顾要讨论的事项，留出时间听取问题和建议。",
}
TEMPLATE = json.loads((Path(__file__).resolve().parent.parent / "templates" / "scholar_ppt.json").read_text(encoding="utf-8"))


def text(value, name, limit, required=False):
    if value is None:
        value = ""
    if not isinstance(value, str):
        raise ValueError(f"{name} 应为文字")
    cleaned = value.strip()
    if len(cleaned) > limit or (required and not cleaned) or re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", cleaned):
        raise ValueError(f"{name} 须为有效文字，最多 {limit} 字")
    return cleaned


def strings(value, name, count, length):
    if value is None:
        return ()
    if isinstance(value, str):
        value = [value]
    if not isinstance(value, list) or len(value) > count:
        raise ValueError(f"{name} 最多 {count} 条")
    return tuple(text(item, name, length, required=True) for item in value)


def chars(value):
    return sum(not char.isspace() for char in value)


def metric_has_evidence(value, excerpt):
    metric = re.sub(r"\s+", "", unicodedata.normalize("NFKC", value))
    material = re.sub(r"\s+", "", unicodedata.normalize("NFKC", excerpt))
    if not metric:
        return False
    numeral = r"\d零〇一二三四五六七八九十百千万亿两"
    prefix = rf"(?<![{numeral}])(?<!\d[.,])(?<![+\-−])" if re.match(rf"[{numeral}]", metric) else ""
    suffix = rf"(?![{numeral}]|[.,]\d)" if re.search(rf"[{numeral}]$", metric) else ""
    return re.search(prefix + re.escape(metric) + suffix, material) is not None


@lru_cache(maxsize=4096)
def glyph_width(char):
    if unicodedata.combining(char):
        return 0
    if unicodedata.east_asian_width(char) in "WFA" or ord(char) >= 0x1F000:
        return 1.087
    if char.isspace() or char in "ilI.,:;!|'":
        return 0.36
    return 0.95 if char in "MW@%" else 0.72


def text_width(value, pt):
    return sum(map(glyph_width, value)) * pt / 72


def wrap(value, pt, available):
    lines = []
    # Preserve whole Latin words on normal breaks. Split an overlong word only
    # when a single unbroken string is wider than the text box.
    for paragraph in value.splitlines():
        row = ""
        for token in re.findall(r"[A-Za-z0-9_./%+@-]+|.", paragraph):
            if row and text_width(row + token, pt) > available:
                lines.append(row.rstrip())
                row = ""
            if text_width(token, pt) > available:
                for char in token:
                    if text_width(row + char, pt) > available:
                        lines.append(row)
                        row = ""
                    row += char
            elif row or not token.isspace():
                row += token
        lines.append(row.rstrip())
    return tuple(lines)


@dataclass(frozen=True)
class Rect:
    x: float
    y: float
    w: float
    h: float

    def intersects(self, other):
        return (min(self.x + self.w, other.x + other.w) - max(self.x, other.x) > 0.004
                and min(self.y + self.h, other.y + other.h) - max(self.y, other.y) > 0.004)

    def check_bounds(self):
        if min(self.x, self.y) < 0 or min(self.w, self.h) <= 0 or self.x + self.w > WIDTH + 0.0001 or self.y + self.h > HEIGHT + 0.0001:
            raise ValueError("幻灯片中的文本框或图形越过画布边界")


@dataclass(frozen=True)
class Text:
    rect: Rect
    lines: tuple
    pt: int
    color: str
    name: str
    bold: bool

    @property
    def occupied(self):
        return Rect(self.rect.x, self.rect.y, max(text_width(line, self.pt) for line in self.lines),
                    len(self.lines) * self.pt * 1.25 / 72)


@dataclass(frozen=True)
class Plate:
    rect: Rect
    color: str
    shape: object = MSO_SHAPE.RECTANGLE


class Reflow(ValueError):
    """The caller should try fewer body characters on this page."""


def union_area(rectangles):
    x_edges = sorted({edge for rect in rectangles for edge in (rect.x, rect.x + rect.w)})
    area = 0
    for left, right in zip(x_edges, x_edges[1:]):
        intervals = sorted((rect.y, rect.y + rect.h) for rect in rectangles if rect.x < right and rect.x + rect.w > left)
        end = 0
        for low, high in intervals:
            area += (right - left) * max(0, high - max(low, end))
            end = max(end, high)
    return area


@dataclass
class Page:
    layout: str
    background: str = "paper"
    plates: list = field(default_factory=list)
    texts: list = field(default_factory=list)
    noted_sources: tuple = ()
    notes: tuple = ()
    density: int = 0

    def plate(self, x, y, w, h, color, shape=MSO_SHAPE.RECTANGLE):
        rect = Rect(x, y, w, h)
        rect.check_bounds()
        self.plates.append(Plate(rect, color, shape))

    def writing(self, value, x, y, w, h, name, color="ink", bold=False, size=20, minimum=18):
        if not value:
            return
        rect = Rect(x, y, w, h)
        rect.check_bounds()
        for pt in range(size, minimum - 1, -1):
            lines = wrap(value, pt, rect.w - 0.055)
            if all(text_width(line, pt) <= rect.w for line in lines) and len(lines) * pt * 1.25 / 72 <= rect.h:
                self.texts.append(Text(rect, lines, pt, color, name, bold))
                return
        raise Reflow(f"{name} 超出当前版式可用区域")

    def inspect(self):
        occupied = [entry.occupied for entry in self.texts]
        for item in occupied:
            item.check_bounds()
        if any(left.intersects(right) for left, right in combinations(occupied, 2)):
            raise ValueError("幻灯片存在文字重叠")
        whitespace = 1 - union_area([*occupied, *(plate.rect for plate in self.plates)]) / (WIDTH * HEIGHT)
        if whitespace < MIN_WHITESPACE:
            raise Reflow("当前内容需要更多版面留白")
        return whitespace


@dataclass(frozen=True)
class Point:
    label: str
    text: str

    def combined(self):
        return self.label + ("　" if self.label else "") + self.text


@dataclass(frozen=True)
class Slide:
    layout: str
    title: str
    subtitle: str
    points: tuple
    notes: tuple
    sources: tuple
    metric: str
    metric_verified: bool


def default_layout(index, total, title, points, metric):
    if index == 0:
        return "cover"
    if index == total - 1 and (title in {"结语", "交流"} or title.startswith(("致谢", "谢谢", "欢迎交流"))):
        return "ending"
    if title == "目录":
        return "toc"
    if not points and re.match(r"^第[一二三四五六七八九十0-9]+(?:章|部分|节)", title):
        return "section"
    if metric:
        return "data_highlight"
    if len(points) >= 3 and any(word in title for word in ("演变", "时间线", "时间轴", "阶段")) and all(
            isinstance(point, dict) and point.get("label") for point in points):
        return "timeline"
    if len(points) == 2:
        return "two_col"
    return "cards_3"


def parse(raw):
    title = text(raw.get("title"), "主题", 60, required=True)
    presenter = text(raw.get("presenter"), "汇报人", 38)
    date = text(raw.get("date"), "汇报日期", 28)
    slides = raw.get("slides")
    if not isinstance(slides, list) or not 1 <= len(slides) <= 50:
        raise ValueError("请提供 1～50 页幻灯片")
    parsed = []
    for index, row in enumerate(slides):
        if not isinstance(row, dict):
            raise ValueError("每页应为一个带版式、标题和要点的对象")
        points = row.get("points", [])
        if not isinstance(points, list) or len(points) > 35:
            raise ValueError("每页最多提供 35 项要点，长文本会拆页")
        page_title = text(row.get("title", title if index == 0 else None), "页标题", 60 if index == 0 else 49, required=True)
        layout = row.get("layout") or default_layout(index, len(slides), page_title, points, row.get("metric"))
        if not isinstance(layout, str) or layout not in LAYOUT_LIMIT:
            raise ValueError("不支持的幻灯片版式")
        normalized = []
        for point in points:
            if isinstance(point, str):
                point = {"text": point}
            if not isinstance(point, dict):
                raise ValueError("要点应为文字，或包含 label 与 text 的对象")
            normalized.append(Point(text(point.get("label"), "要点标签", 23), text(point.get("text"), "要点正文", 1800, required=True)))
        sources = strings(row.get("sources"), "引文来源", 12, 250)
        metric, verified = "", False
        if layout == "data_highlight":
            claim = row.get("metric") or {}
            if not isinstance(claim, dict):
                raise ValueError("数据页的 metric 应包含 value、source、excerpt")
            metric = text(claim.get("value"), "指标", 31)
            source = text(claim.get("source"), "指标来源", 250)
            evidence = text(claim.get("excerpt"), "指标原文", 800)
            verified = bool(source and metric_has_evidence(metric, evidence))
            metric = metric if verified else REVIEW
            if verified and source not in sources:
                sources += (source,)
        notes = strings(row.get("notes"), "演讲备注", 18, 1500) or (DEFAULT_NOTES[layout],)
        parsed.append(Slide(layout, page_title, text(row.get("subtitle"), "副标题", 82),
                            tuple(normalized), notes, sources, metric, verified))
    return title, presenter, date, parsed


def hero(page, slide, points, presenter, date):
    cover = slide.layout == "cover"
    dark = slide.layout != "ending"
    if dark:
        page.background = "navy"
        page.plate(11.82, 0, WIDTH - 11.82, HEIGHT, "night")
        page.plate(11.80, 1.05, 0.037, 5.35, "blue")
    page.plate(1.09, 1.74, 0.55, 0.049, "amber")
    heading_color = "white" if dark else "navy"
    body_color = "on_dark" if dark else "muted"
    page.writing(slide.title, 1.08, 2.10, 10.5, 1.57, "Slide title", heading_color, True, 34, 28)
    body = "\n".join([*([] if not slide.subtitle else [slide.subtitle]), *(point.combined() for point in points)])
    page.writing(body, 1.09, 3.97, 9.92, 1.88, "Lead", body_color, False, 21, 18)
    credit = "　".join(value for value in (presenter, date) if value) if cover else ""
    page.writing(credit, 1.09, 6.35, 10.3, 0.71, "Presenter and date", body_color, False, 18, 18)


def header(page, slide):
    page.plate(0.84, 0.68, 0.45, 0.041, "amber")
    page.writing(slide.title, 0.82, 0.95, 11.62, 1.20, "Slide title", "navy", True, 32, 28)
    page.writing(slide.subtitle, 0.84, 2.18, 11.55, 0.68, "Subtitle", "muted", False, 19, 18)
    return 2.94 if slide.subtitle else 2.29


def add_panels(page, points, top, columns):
    step = 11.66 / columns
    width = step - 0.17
    for index, point in enumerate(points):
        left = 0.84 + index * step
        page.plate(left + 0.035, top + 0.052, width, 3.14, "line", MSO_SHAPE.ROUNDED_RECTANGLE)
        page.plate(left, top, width, 3.14, "white" if index == 0 or columns == 3 else "ice", MSO_SHAPE.ROUNDED_RECTANGLE)
        page.plate(left + 0.26, top + 0.35, 0.46, 0.037, "amber" if index == 0 else "blue")
        page.writing(point.label, left + 0.25, top + 0.59, width - 0.50, 0.96, "Panel heading", "navy", True, 20, 18)
        top_inset = max(1.37, 0.76 + page.texts[-1].occupied.h) if point.label else 0.62
        page.writing(point.text, left + 0.25, top + top_inset, width - 0.50, 2.85 - top_inset, "Panel text")


def add_timeline(page, points, top):
    step = 11.65 / max(3, len(points))
    if points:
        page.plate(0.98, top + 0.91, max(0.14, (len(points) - 1) * step + 0.05), 0.025, "line")
    for index, point in enumerate(points):
        left = 0.85 + index * step
        page.writing(point.label, left, top + 0.08, step - 0.25, 0.72, "Stage", "navy", True, 20, 18)
        page.plate(left + 0.08, top + 0.85, 0.155, 0.155, "amber" if index == 0 else "blue", MSO_SHAPE.OVAL)
        page.writing(point.text, left, top + 1.16, step - 0.34, 2.03, "Stage summary")


def add_toc(page, points, top, start):
    for index, point in enumerate(points, start=1):
        y = top + (index - 1) * 0.64
        page.writing(f"{start + index:02}", 0.88, y + 0.03, 0.60, 0.40, "Entry number", "blue", True, 18, 18)
        page.writing(point.combined(), 1.69, y, 10.42, 0.625, "Contents entry", "ink", False, 20, 18)
        page.plate(0.88, y + 0.629, 11.25, 0.012, "line")


def add_metric(page, slide, points, top):
    page.plate(0.85, top, 4.12, 3.08, "ice", MSO_SHAPE.ROUNDED_RECTANGLE)
    page.plate(1.14, top + 0.38, 0.56, 0.038, "amber")
    size = 34 if slide.metric_verified else 20
    page.writing(slide.metric, 1.13, top + 0.91, 3.54, 1.80, "Evidence value",
                 "navy" if slide.metric_verified else "alert", True, size, 18)
    for index, point in enumerate(points):
        y = top + 0.09 + index * 1.05
        page.plate(5.32, y + 0.11, 0.075, 0.075, "amber", MSO_SHAPE.OVAL)
        page.writing(point.combined(), 5.56, y, 6.84, 0.92, "Evidence context")


def arrange(slide, points, producer, first_number, continuation):
    title = slide.title
    if continuation:
        # Reserve the suffix before fitting the same topic in the narrower header.
        title = title[:44] + ("…" if len(title) > 44 else "") + "（续）"
    chosen = replace(slide, title=title, subtitle="" if continuation else slide.subtitle)
    cover_credit = producer if chosen.layout == "cover" and not continuation else ("", "")
    density = chars(chosen.subtitle + "".join(point.combined() for point in points) + "".join(cover_credit) + chosen.metric)
    if density > MAX_BODY_CHARS:
        raise Reflow("正文超过 120 字")
    page = Page(chosen.layout, density=density, notes=chosen.notes, noted_sources=chosen.sources)
    if continuation:
        page.notes = ("承接上一页，请说明这一小节与前一个要点的联系。", *chosen.notes)
    if chosen.layout in ("cover", "section", "ending"):
        hero(page, chosen, points, *cover_credit)
    else:
        top = header(page, chosen)
        if chosen.layout in ("cards_3", "two_col"):
            add_panels(page, points, top, LAYOUT_LIMIT[chosen.layout])
        elif chosen.layout == "timeline":
            add_timeline(page, points, top)
        elif chosen.layout == "toc":
            add_toc(page, points, top, first_number)
        else:
            add_metric(page, chosen, points, top)
    page.inspect()
    return page


def paginate(slide, producer):
    draft = list(slide.points)
    if slide.layout == "cover":
        # Carry excess subtitle wording into a continuation page if the supplied
        # presenter and date already use most of the cover's content budget.
        preferred = MAX_BODY_CHARS - sum(map(chars, producer))
        if chars(slide.subtitle) > preferred:
            subtitle_end = next(index for index, letter in enumerate(slide.subtitle)
                                if not letter.isspace() and chars(slide.subtitle[:index]) >= preferred)
            draft.insert(0, Point("", slide.subtitle[subtitle_end:].lstrip()))
            slide = replace(slide, subtitle=slide.subtitle[:subtitle_end].rstrip())
    if not draft:
        return [arrange(slide, (), producer, 0, False)]
    output = []
    numbered = 0
    while draft:
        if len(output) >= MAX_PAGES:
            raise ValueError("分页超过 120 页，请把附录材料移入演讲备注或分成独立文件")
        limit = min(len(draft), LAYOUT_LIMIT[slide.layout])
        for size in range(limit, 0, -1):
            try:
                page = arrange(slide, draft[:size], producer, numbered, bool(output))
            except Reflow:
                continue
            output.append(page)
            numbered += size
            del draft[:size]
            break
        else:
            first = draft[0]
            # Find a fitting fragment with the actual layout calculator. Keep
            # the remainder intact and search a nearby sentence break.
            low, high = 1, min(MAX_BODY_CHARS, len(first.text) - 1)
            best = 0
            while low <= high:
                middle = (low + high) // 2
                try:
                    arrange(slide, [replace(first, text=first.text[:middle].rstrip())], producer, numbered, bool(output))
                except Reflow:
                    high = middle - 1
                else:
                    best = middle
                    low = middle + 1
            if best == 0:
                if not output and (slide.subtitle or slide.layout == "cover"):
                    output.append(arrange(slide, (), producer, numbered, False))
                    continue
                raise ValueError(f"「{slide.title}」的标题、标签或正文超出版式约束")
            boundaries = [match.end() for match in re.finditer(r"[。！？；，\s]", first.text[:best]) if match.end() >= best * 0.7]
            cut = boundaries[-1] if boundaries else best
            chunk = replace(first, text=first.text[:cut].rstrip())
            output.append(arrange(slide, [chunk], producer, numbered, bool(output)))
            draft[0] = replace(first, text=first.text[cut:].lstrip())
            numbered += 1
    return output


def locate_font():
    system = platform.system()
    candidates = TEMPLATE["fonts"].get(system, TEMPLATE["fonts"]["Linux"])
    registered = ""
    if system == "Windows":
        import winreg
        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts") as key:
                registered = "\n".join(winreg.EnumValue(key, i)[0] for i in range(winreg.QueryInfoKey(key)[1]))
        except OSError:
            pass
    elif fc_list := shutil.which("fc-list"):
        try:
            scan = subprocess.run([fc_list, "--format=%{family}\\n"], check=True, capture_output=True, timeout=3)
            registered = scan.stdout.decode("utf-8", errors="replace")
        except (OSError, subprocess.SubprocessError):
            pass
    return next((name for name in candidates if name.casefold() in registered.casefold()), candidates[0])


def add_run(paragraph, contents, name, pt, color, bold):
    run = paragraph.add_run()
    run.text = contents
    run.font.name = name
    run.font.size = Pt(pt)
    run.font.bold = bold
    run.font.color.rgb = RGBColor.from_string(TEMPLATE["colors"][color])
    properties = run._r.get_or_add_rPr()
    east_asian = OxmlElement("a:ea")
    east_asian.set("typeface", name)
    properties.append(east_asian)


def add_notes(slide, page, family):
    frame = slide.notes_slide.notes_text_frame
    frame.clear()
    add_run(frame.paragraphs[0], "演讲备注", family, 14, "navy", True)
    for cue in page.notes:
        paragraph = frame.add_paragraph()
        bullet = OxmlElement("a:buChar")
        bullet.set("char", "•")
        paragraph._p.get_or_add_pPr().append(bullet)
        add_run(paragraph, cue, family, 13, "ink", False)
    if page.noted_sources:
        frame.add_paragraph()
        add_run(frame.add_paragraph(), "引用资料", family, 14, "navy", True)
        for source in page.noted_sources:
            add_run(frame.add_paragraph(), source, family, 12, "muted", False)


def write(pages, title, family):
    deck = Presentation()
    deck.slide_width, deck.slide_height = Inches(WIDTH), Inches(HEIGHT)
    deck.core_properties.title = title
    deck.core_properties.author = ""
    for page in pages:
        slide = deck.slides.add_slide(deck.slide_layouts[6])
        slide.background.fill.solid()
        slide.background.fill.fore_color.rgb = RGBColor.from_string(TEMPLATE["colors"][page.background])
        for plate in page.plates:
            rect = plate.rect
            shape = slide.shapes.add_shape(plate.shape, *map(Inches, (rect.x, rect.y, rect.w, rect.h)))
            shape.fill.solid()
            shape.fill.fore_color.rgb = RGBColor.from_string(TEMPLATE["colors"][plate.color])
            shape.line.fill.background()
            shape._element.spPr.append(OxmlElement("a:effectLst"))
            if plate.shape == MSO_SHAPE.ROUNDED_RECTANGLE:
                shape.adjustments[0] = 0.08
        for block in page.texts:
            box = block.rect
            shape = slide.shapes.add_textbox(*map(Inches, (box.x, box.y, box.w, box.h)))
            shape.name = block.name
            frame = shape.text_frame
            frame.margin_left = frame.margin_right = frame.margin_top = frame.margin_bottom = Pt(0)
            frame.vertical_anchor, frame.auto_size, frame.word_wrap = MSO_ANCHOR.TOP, MSO_AUTO_SIZE.NONE, False
            for index, line in enumerate(block.lines):
                paragraph = frame.paragraphs[0] if index == 0 else frame.add_paragraph()
                paragraph.line_spacing = Pt(block.pt * 1.25)
                paragraph.space_before = paragraph.space_after = Pt(0)
                add_run(paragraph, line, family, block.pt, block.color, block.bold)
        add_notes(slide, page, family)
    return deck


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", required=True, type=Path)
    parser.add_argument("--input", required=True)
    args = parser.parse_args()
    try:
        title, presenter, date, slides = parse(load_spec(args.input))
        pages = []
        for slide in slides:
            pages.extend(paginate(slide, (presenter, date)))
            if len(pages) > MAX_PAGES:
                raise ValueError("全稿超过 120 页，请分为独立汇报文件")
        family = locate_font()
        deck = write(pages, title, family)
        destination = publish(args.workspace, title, ".pptx", deck.save)
        result(destination, message="已通过版面自检", slides=len(pages), checks={
            "layouts": list(dict.fromkeys(page.layout for page in pages)),
            "continuedSlides": len(pages) - len(slides),
            "minBodyPt": min((item.pt for page in pages for item in page.texts if item.name != "Slide title"), default=18),
            "maxBodyChars": max(page.density for page in pages),
            "minWhitespacePct": round(min(page.inspect() for page in pages) * 100, 1),
            "font": family, "speakerNotes": len(pages), "overflow": 0, "textOverlap": 0,
        })
    except (OSError, TypeError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
