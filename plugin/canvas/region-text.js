import { mappedInterval, wordRangeAnchor } from './word-region.js';
export { wordPositions } from './word-region.js';

const clamp = value => Math.min(1, Math.max(0, value));

export function boxOnScreen(element, box) {
  const { x, y, width, height } = element.getBoundingClientRect();
  return new DOMRect(x + width * box[0], y + height * box[1], width * (box[2] - box[0]), height * (box[3] - box[1]));
}

export function overlap(a, b) {
  const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return width * height / Math.max(1, Math.min(a.width * a.height, b.width * b.height));
}

function textNodes(element) {
  const items = [];
  if (!element) return items;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.length && !node.parentElement?.closest('del, svg, .superdoc-list-marker')) items.push(node);
  }
  return items;
}

function characterSpans(node, box, precise = false) {
  const range = document.createRange();
  range.selectNodeContents(node);
  if (!overlap(range.getBoundingClientRect(), box)) return [];
  const spans = [];
  let start = 0;
  for (const character of node.data) {
    const end = start + character.length;
    range.setStart(node, start);
    range.setEnd(node, end);
    const glyph = range.getBoundingClientRect();
    const hit = precise ? (glyph.width > 0 && glyph.height > 0 &&
      glyph.left + glyph.width / 2 >= box.left && glyph.right - glyph.width / 2 <= box.right &&
      glyph.top + glyph.height / 2 >= box.top && glyph.bottom - glyph.height / 2 <= box.bottom)
      : overlap(glyph, box) >= .34;
    if (hit) {
      if (spans.at(-1)?.[1] === start) spans.at(-1)[1] = end;
      else spans.push([start, end]);
    }
    start = end;
  }
  return spans;
}

export function wordRegion(page, box, paragraphs, positions = null) {
  const screen = boxOnScreen(page, box);
  const intervals = [];
  const byIndex = new Map(paragraphs.map(item => [item.index, item]));
  function collect(nodes, paragraph, position) {
    for (const node of nodes) {
      const spans = characterSpans(node, screen);
      if (spans.length) {
        const source = mappedInterval(paragraph, node.data, position);
        if (!source && spans.some(([first, last]) => node.data.slice(first, last).trim())) {
          throw new Error('这处文字无法在当前页的原稿中精确定位，请重新圈选。');
        }
        if (source) for (const [first, last] of spans) {
          if (node.data.slice(first, last).trim()) intervals.push({ index: source.index, start: source.start + first, end: source.start + last });
        }
      }
      position += node.length;
    }
  }
  if (positions) {
    for (const run of page.querySelectorAll('.superdoc-text-run[data-pm-start]')) {
      if (run.closest('.superdoc-page-header, .superdoc-page-footer, del') || !overlap(run.getBoundingClientRect(), screen)) continue;
      const start = Number(run.dataset.pmStart);
      const mapped = positions.find(({ first, last }) => first <= start && start < last);
      collect(textNodes(run), mapped?.paragraph, mapped ? start - mapped.first : 0);
    }
  } else {
    for (const block of page.querySelectorAll('[data-canvas-paragraph]')) {
      if (!overlap(block.getBoundingClientRect(), screen)) continue;
      collect(textNodes(block), byIndex.get(Number(block.dataset.canvasParagraph)), 0);
    }
  }
  const merged = [];
  for (const current of intervals.sort((a, b) => a.index - b.index || a.start - b.start)) {
    const previous = merged.at(-1);
    if (previous?.index === current.index && (current.start <= previous.end ||
      /^\s*$/u.test(byIndex.get(current.index).text.slice(previous.end, current.start)))) {
      previous.end = Math.max(previous.end, current.end);
    } else merged.push(current);
  }
  if (!merged.length) throw new Error('选区内没有能对应到原稿的文字，请把框移到正文上。');
  if (merged.length > 16) throw new Error('此选区跨越较多文字块，请缩小范围后再提交。');
  const ranges = merged.map(item => {
    const paragraph = byIndex.get(item.index);
    const selected = paragraph.text.slice(item.start, item.end);
    const start = item.start + selected.length - selected.trimStart().length;
    const end = item.end - (selected.length - selected.trimEnd().length);
    return wordRangeAnchor(paragraph, { start, end });
  });
  return { anchor: ranges.length === 1 ? { kind: 'paragraph', ...ranges[0] } : { kind: 'word-region', ranges },
    text: ranges.map(item => item.text).join('\n') };
}

export function pdfRegion(page, number, box) {
  const screen = boxOnScreen(page, box);
  const fragments = [];
  for (const node of textNodes(page.querySelector('.textLayer'))) {
    const bits = characterSpans(node, screen, true).map(([start, end]) => node.data.slice(start, end)).join('');
    if (bits) fragments.push(bits);
  }
  const text = fragments.join(' ');
  return { anchor: { kind: 'pdf', page: number, rect: box, ...(text ? { text } : {}) }, text,
    visual: cropRaster(page.querySelector('canvas'), box) };
}

function outputCanvas(width, height) {
  const scale = Math.min(1, 512 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  return canvas;
}

function jpeg(canvas) {
  const data = canvas.toDataURL('image/jpeg', .68).split(',')[1];
  return data && data.length <= 95_000 ? { mediaType: 'image/jpeg', data, width: canvas.width, height: canvas.height } : undefined;
}

function cropRaster(source, box) {
  if (!source?.width) return;
  const [x, y, width, height] = [box[0] * source.width, box[1] * source.height,
    (box[2] - box[0]) * source.width, (box[3] - box[1]) * source.height];
  const canvas = outputCanvas(width, height);
  canvas.getContext('2d').drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height);
  return jpeg(canvas);
}

export function slideRegion(page, number, box) {
  const screen = boxOnScreen(page, box);
  const blocks = [...page.querySelectorAll('.scholar-slide-shape')];
  const ranges = [];
  for (const block of blocks) {
    const shapeId = Number(block.dataset.shapeId);
    if (!shapeId || !overlap(block.getBoundingClientRect(), screen)) continue;
    for (const paragraph of block.querySelectorAll('[data-slide-paragraph]')) {
      const paragraphIndex = Number(paragraph.dataset.slideParagraph);
      let cursor = 0;
      for (const node of textNodes(paragraph)) {
        for (const [start, end] of characterSpans(node, screen, true)) {
          const selectedText = node.data.slice(start, end);
          if (!selectedText.trim()) continue;
          ranges.push({ shapeId, paragraphIndex, startOffset: cursor + [...node.data.slice(0, start)].length,
            endOffset: cursor + [...node.data.slice(0, end)].length, selectedText });
        }
        cursor += [...node.data].length;
      }
    }
  }
  const visual = slideCrop(page, blocks, screen);
  if (!ranges.length) throw new Error('框内没有可改写的文字，请把画框移到目标字词上。');
  return { anchor: { kind: 'slide', page: number, ranges }, text: ranges.map(range => range.selectedText).join('\n'), visual };
}

function slideCrop(page, blocks, screen) {
  const canvas = outputCanvas(screen.width, screen.height);
  const ctx = canvas.getContext('2d');
  const scale = canvas.width / screen.width;
  ctx.scale(scale, scale);
  ctx.translate(-screen.left, -screen.top);
  ctx.fillStyle = getComputedStyle(page).backgroundColor;
  ctx.fillRect(screen.left, screen.top, screen.width, screen.height);
  const pageScale = page.getBoundingClientRect().width / page.offsetWidth;
  for (const block of blocks) {
    const rect = block.getBoundingClientRect();
    if (!overlap(rect, screen)) continue;
    const style = getComputedStyle(block);
    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    const image = block.querySelector('img');
    if (image?.complete && image.naturalWidth) ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height);
    const text = block.querySelector('.scholar-slide-text');
    if (!text) continue;
    ctx.fillStyle = style.color;
    const textStyle = getComputedStyle(text);
    ctx.font = `${textStyle.fontWeight} ${parseFloat(textStyle.fontSize) * pageScale}px ${textStyle.fontFamily}`;
    ctx.textBaseline = 'middle';
    for (const node of textNodes(text)) {
      const range = document.createRange();
      let start = 0;
      let line;
      const paint = () => { if (line) ctx.fillText(line.text, line.left, line.y); };
      for (const character of node.data) {
        const end = start + character.length;
        range.setStart(node, start);
        range.setEnd(node, end);
        const location = range.getBoundingClientRect();
        if (location.height && (!line || Math.abs(line.top - location.top) > 1)) {
          paint();
          line = { text: '', left: location.left, top: location.top, y: location.top + location.height / 2 };
        }
        if (location.width && line) line.text += character;
        start = end;
      }
      paint();
    }
  }
  return jpeg(canvas);
}

export function normalizedPoint(rect, event) {
  return [clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height)];
}
