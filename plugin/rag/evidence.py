"""Source dates and short verbatim passages for citation cards."""

import re
from datetime import date

DATE = r"(?<!\d)(20\d{2})\s*(?:年|[-/.])\s*(\d{1,2})\s*(?:月|[-/.])\s*(\d{1,2})\s*日?(?!\d)"
SIGNED_DATE = re.compile(
    r"^[ \t]*(?:[-*] )?(?:\*\*)?(?:成稿日期|修订日期|文档日期|发布日期|印发日期|拟稿日期|日期|date)\s*[:：]\s*(?:\*\*)?\s*" + DATE,
    re.I | re.M,
)
HEADING_DATE = re.compile(r"^\s*(?:[（(]\s*)?" + DATE + r"\s*(?:[）)])?\s*$", re.M)
FILENAME_DATE = re.compile(DATE + r"|(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)")
SECTION_LABEL = re.compile(r"(?m)^\s*(?:\[第 \d+ (?:页|张幻灯片)\]|#{1,6}\s+[^\n]+)\s*\n")
TERMS = re.compile(r"[\u3400-\u9fff]{2,}|[a-zA-Z]{2,}|\d+(?:\.\d+)?")
FILLER = {"主要", "观点", "梳理", "变化", "文档", "内容", "告诉", "什么", "资料", "研究", "时间", "核对", "如何", "请问", "根据"}


def document_date(text: str, filename: str) -> str | None:
    # Prefer explicit dates. A date quoted inside the body isn't a document date.
    for matches in (SIGNED_DATE.finditer(text[:1400]), HEADING_DATE.finditer(text[:650]),
                    FILENAME_DATE.finditer(filename)):
        for match in matches:
            try:
                return date(*map(int, filter(None, match.groups()))).isoformat()
            except ValueError:
                continue
    return None


def citation_excerpt(text: str, query: str) -> dict:
    body = text.strip()
    start = 0
    if first_section := SECTION_LABEL.match(body):
        start = first_section.end()
    content = body[start:].lstrip()
    if not content:
        content = body
    terms = set()
    for match in TERMS.finditer(query[:320]):
        term = match.group()
        if term.isascii():
            terms.add(term)
            continue
        for width in range(min(10, len(term)), 1, -1):
            terms.update(term[index:index + width] for index in range(len(term) - width + 1))
    terms -= FILLER

    hits = []
    for term in sorted(terms, key=lambda word: (-len(word), word)):
        for match in re.finditer(re.escape(term), content, re.I):
            left, right = match.span()
            if right <= len(content) and all(right <= lo or left >= hi for lo, hi in hits):
                hits.append((left, right))
            if len(hits) >= 32:
                break
        if len(hits) >= 32:
            break
    anchor = hits[0][0] if hits else 0
    # Keep a contiguous span and some context around the strongest lexical match.
    lo = min(max(0, anchor - 36), max(0, len(content) - 144))
    hi = min(lo + 160, len(content))
    for point in range(hi - 1, max(lo + 100, anchor), -1):
        if content[point] in "。！？\n":
            hi = point + 1
            break
    excerpt = content[lo:hi]
    return {
        "excerpt": excerpt,
        "highlights": [[left - lo, right - lo] for left, right in sorted(hits) if lo <= left < right <= hi][:10],
    }
