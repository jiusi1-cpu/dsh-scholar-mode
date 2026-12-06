import { pdfRegion, slideRegion, wordRegion } from './region-text.js';
import { mappedInterval, mapWordFallback, wordPositions, wordRangeAnchor } from './word-region.js';

const libraries = new Map();
const vendor = new URL('./vendor/', import.meta.url);
const clock = () => new Promise((resolve) => requestAnimationFrame(resolve));

function asset(name) {
  return new URL(name, vendor).href;
}

function once(name, load) {
  if (!libraries.has(name)) {
    libraries.set(name, Promise.resolve().then(load).catch((error) => {
      libraries.delete(name);
      throw error;
    }));
  }
  return libraries.get(name);
}

function resource(tag, name) {
  return once(name, () => new Promise((resolve, reject) => {
    const node = document.createElement(tag);
    if (tag === 'script') node.src = asset(name);
    else { node.rel = 'stylesheet'; node.href = asset(name); }
    node.onload = () => resolve(node);
    node.onerror = () => { node.remove(); reject(new Error(`无法加载本地预览资源 ${name}`)); };
    document.head.append(node);
  }));
}

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function lifetime(host, outer) {
  const controller = new AbortController();
  const cleanups = [() => host.remove()];
  function dispose() {
    if (controller.signal.aborted) return;
    controller.abort();
    for (const cleanup of cleanups.reverse()) {
      try { cleanup(); } catch { /* release remaining resources */ }
    }
    outer?.removeEventListener('abort', dispose);
  }
  outer?.addEventListener('abort', dispose, { once: true });
  if (outer?.aborted) dispose();
  return { signal: controller.signal, dispose, cleanups };
}

async function readFile(url, signal) {
  const response = await fetch(url, { signal, credentials: 'same-origin', redirect: 'error' });
  if (!response.ok) throw new Error(`当前版本无法读取（${response.status}）`);
  return response.arrayBuffer();
}

function cleanText(text) {
  return String(text ?? '').replaceAll('\u00a0', ' ').trim();
}

function liveRange(root) {
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  const text = cleanText(selection.toString());
  return text && root.contains(range.startContainer) && root.contains(range.endContainer) ? { range, text } : null;
}

function trackSelection(root, signal, collect) {
  for (const event of ['pointerup', 'keyup']) {
    root.addEventListener(event, () => {
      if (!signal.aborted) requestAnimationFrame(() => { if (!signal.aborted) collect(); });
    }, { signal });
  }
}

function geometry(rect) {
  const { left, top, right, bottom, width, height } = rect;
  return { left, top, right, bottom, width, height };
}

function observeWordPages(target, options, adapter) {
  if (!options.onSurface && !options.onWordNavigation) return;
  const mounted = new Map();
  let frame = 0;
  function sync() {
    frame = 0;
    const pages = [...target.querySelectorAll(adapter.selector)];
    const numbers = new Map(pages.map((element, index) => [element, adapter.number(element, index)]));
    for (const [element, record] of mounted) {
      if (numbers.get(element) !== record.number || (record.dispose && !element.querySelector(':scope > .markup-overlay'))) {
        record.dispose?.();
        mounted.delete(element);
      }
    }
    for (const [element, number] of numbers) {
      if (!Number.isInteger(number) || number < 1 || mounted.has(element)) continue;
      const dispose = options.onSurface?.({ element, number, extract: box => adapter.extract(element, box) }, options.signal);
      mounted.set(element, { number, dispose });
    }
    const total = Math.max(1, adapter.total?.() ?? 0, ...numbers.values());
    options.onWordNavigation?.({ total, scroll: adapter.scroll ?? (number => pages[number - 1]?.scrollIntoView({ block: 'start' })) });
  }
  const observer = new MutationObserver(records => {
    if (!frame && records.some(record => record.type === 'attributes' ||
      [...record.addedNodes, ...record.removedNodes].some(node => node instanceof HTMLElement &&
        (node.matches(adapter.selector) || node.querySelector(adapter.selector))) ||
      (mounted.has(record.target) && [...record.removedNodes].some(node => node instanceof SVGElement &&
        node.classList.contains('markup-overlay'))))) frame = requestAnimationFrame(sync);
  });
  observer.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-page-index'] });
  options.cleanups.push(() => { observer.disconnect(); cancelAnimationFrame(frame); });
  sync();
}

async function renderedWord(target, buffer, options, paragraphs) {
  await Promise.all([resource('link', 'superdoc.css'), resource('script', 'superdoc.js')]);
  options.signal.throwIfAborted();
  if (typeof globalThis.SuperDoc !== 'function') throw new Error('SuperDoc 启动失败');

  let editor;
  let readyTimer;
  const destroy = () => {
    window.clearTimeout(readyTimer);
    editor?.destroy();
    editor = null;
  };
  const onAbort = () => destroy();
  options.signal.addEventListener('abort', onAbort, { once: true });
  options.cleanups.push(destroy);

  try {
    await new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
      readyTimer = window.setTimeout(() => reject(new Error('SuperDoc 未完成初始化')), 4500);
      const fail = ({ error } = {}) => reject(error instanceof Error ? error : new Error('SuperDoc 载入失败'));
      editor = new globalThis.SuperDoc({
        selector: target,
        document: new File([buffer], '文档.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
        documentMode: 'viewing',
        role: 'viewer',
        allowSelectionInViewMode: true,
        modules: { toolbar: false, comments: false, trackChanges: { enabled: true, visible: true, mode: 'review' } },
        telemetry: { enabled: false },
        fonts: { bundled: false },
        useLayoutEngine: true,
        viewOptions: { layout: 'print' },
        contained: false,
        zoom: options.zoom === 1 ? { mode: 'fit-width' } : { initial: options.zoom * 100 },
        onReady: resolve,
        onContentError: fail,
        onException: fail,
      });
    });
    window.clearTimeout(readyTimer);
    await clock();
    options.signal.throwIfAborted();
    if (!editor.activeEditor?.doc?.selection?.current || !editor.activeEditor?.presentationEditor?.getSelectionRects) {
      throw new Error('SuperDoc 无法定位选区');
    }
    if (options.zoom !== 1) editor.setZoom(options.zoom * 100);
    const { activeEditor } = editor;
    const presentation = activeEditor.presentationEditor;
    const positions = wordPositions(activeEditor.state?.doc ?? activeEditor.view?.state?.doc, paragraphs);
    trackSelection(target, options.signal, () => {
      const active = editor.activeEditor;
      const snapshot = active.doc.selection.current({ includeText: true });
      const text = cleanText(snapshot.text);
      const selection = active.state?.selection ?? active.view?.state?.selection;
      const mapped = selection && positions.find(item => item.first <= selection.from && selection.to <= item.last);
      const interval = !snapshot.empty && text && mapped && mappedInterval(mapped.paragraph, text, selection.from - mapped.first);
      const anchor = interval && { kind: 'paragraph', ...wordRangeAnchor(mapped.paragraph, interval) };
      const rect = anchor && active.presentationEditor.getSelectionRects().at(-1);
      if (rect) {
        const pageElement = [...target.querySelectorAll('.superdoc-page')].find(page => {
          const bounds = page.getBoundingClientRect();
          return bounds.top <= rect.top && bounds.bottom >= rect.top;
        });
        if (pageElement) options.onSelect?.({ anchor, text: anchor.text, rect: geometry(rect), page: Number(pageElement.dataset.pageIndex) + 1 });
      }
    });
    observeWordPages(target, options, {
      selector: '.superdoc-page[data-page-index]', number: element => Number(element.dataset.pageIndex) + 1,
      total: () => presentation.getLayoutSnapshot()?.layout?.pages?.length,
      scroll: (number, behavior = 'smooth') => presentation.scrollToPage(number, behavior),
      extract: (page, box) => wordRegion(page, box, paragraphs, positions),
    });
    notify(options, 'SuperDoc');
  } catch (error) {
    destroy();
    options.signal.removeEventListener('abort', onAbort);
    throw error;
  }
}

async function wordFallback(target, buffer, options, paragraphs) {
  const { renderAsync } = await import(asset('docx-preview.mjs'));
  options.signal.throwIfAborted();
  const surface = make('div', 'scholar-word-fallback');
  target.replaceChildren(surface);
  await renderAsync(buffer, surface, surface, {
    className: 'scholar-docx', breakPages: true, renderHeaders: true, renderFooters: true,
    renderChanges: true, renderAltChunks: false, useBase64URL: true, ignoreLastRenderedPageBreak: false,
  });
  options.signal.throwIfAborted();
  mapWordFallback(surface, paragraphs);
  const size = () => {
    const paper = surface.querySelector('section.scholar-docx');
    const width = paper?.offsetWidth || 794;
    surface.style.zoom = Math.max(0.25, Math.min(1, (target.clientWidth - 24) / width)) * options.zoom;
  };
  watchSize(target, size, options);
  trackSelection(surface, options.signal, () => {
    const selected = liveRange(surface);
    if (!selected) return;
    const node = selected.range.startContainer.parentElement?.closest('[data-canvas-paragraph]');
    if (!node || !node.contains(selected.range.endContainer)) return;
    const paragraph = paragraphs.find(item => item.index === Number(node.dataset.canvasParagraph));
    const prefix = selected.range.cloneRange();
    prefix.selectNodeContents(node);
    prefix.setEnd(selected.range.startContainer, selected.range.startOffset);
    const interval = mappedInterval(paragraph, selected.text, prefix.toString().length);
    const anchor = interval && { kind: 'paragraph', ...wordRangeAnchor(paragraph, interval) };
    if (anchor) options.onSelect?.({ anchor, text: anchor.text, rect: geometry(selected.range.getBoundingClientRect()),
      page: [...surface.querySelectorAll('section.scholar-docx')].indexOf(node?.closest('section.scholar-docx')) + 1 });
  });
  observeWordPages(surface, options, { selector: 'section.scholar-docx', number: (_element, index) => index + 1,
    extract: (page, box) => wordRegion(page, box, paragraphs) });
  notify(options, 'docx-preview');
}

async function word(target, options) {
  const buffer = await readFile(options.fileUrl, options.signal);
  const paragraphs = (options.inspection.pages ?? []).flatMap((page) => page.paragraphs ?? []);
  try {
    await renderedWord(target, buffer, options, paragraphs);
  } catch (error) {
    options.signal.throwIfAborted();
    options.onFallback?.('SuperDoc', error);
    target.replaceChildren();
    await wordFallback(target, buffer, options, paragraphs);
  }
}

function watchSize(element, refresh, options) {
  if (options.signal.aborted) return;
  const observer = new ResizeObserver(refresh);
  observer.observe(element);
  options.cleanups.push(() => observer.disconnect());
  refresh();
}

function notify(options, label) {
  options.host.dataset.viewerEngine = label;
  options.onEngine?.(label);
}

function assignFrame(target, element, width, height, zoom, options) {
  const frame = make('div', 'scholar-page-frame');
  target.append(frame);
  frame.append(element);
  element.style.width = `${width}px`;
  element.style.height = `${height}px`;
  watchSize(target, () => {
    const scale = Math.max(0.22, Math.min(1, (target.clientWidth - 24) / width)) * zoom;
    frame.style.width = `${width * scale}px`;
    frame.style.height = `${height * scale}px`;
    element.style.transform = `scale(${scale})`;
  }, options);
  return frame;
}

function inkColor(value, fallback) {
  return /^#[\da-f]{3,8}$/i.test(String(value)) ? value : fallback;
}

function slide(target, options) {
  const slides = options.inspection.pages || [];
  if (!slides.length) throw new Error('此演示文稿没有可预览的幻灯片');
  const page = Math.max(1, Math.min(options.page, slides.length));
  const data = slides[page - 1];
  const width = 960;
  const height = width * data.height / data.width;
  const sheet = make('div', 'scholar-slide');
  sheet.style.background = inkColor(data.background, '#fff');
  sheet.setAttribute('aria-label', `第 ${page} 页幻灯片`);
  assignFrame(target, sheet, width, height, options.zoom, options);
  const select = (shape, rect) => {
    const ranges = shape.paragraphs.flatMap((value, paragraphIndex) => value.split('\n').flatMap((text, lineIndex, lines) => {
      if (!text.trim()) return [];
      const startOffset = lines.slice(0, lineIndex).reduce((sum, line) => sum + [...line].length + 1, 0);
      return [{ shapeId: shape.id, paragraphIndex, startOffset, endOffset: startOffset + [...text].length, selectedText: text }];
    }));
    if (!ranges.length) return;
    const anchor = { kind: 'slide', page, ranges };
    const text = ranges.map(range => range.selectedText).join('\n');
    options.onSelect?.({ anchor, text, rect: geometry(rect), page });
  };
  for (const shape of data.shapes) {
    const { x, y, width: w, height: h } = shape;
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) continue;
    const block = make(shape.text ? 'button' : 'div', 'scholar-slide-shape');
    if (shape.text) {
      block.type = 'button';
      block.dataset.shapeId = shape.id;
      block.setAttribute('aria-label', shape.text);
      block.addEventListener('click', () => select(shape, block.getBoundingClientRect()), { signal: options.signal });
    }
    Object.assign(block.style, {
      left: `${x / data.width * 100}%`, top: `${y / data.height * 100}%`, width: `${w / data.width * 100}%`, height: `${h / data.height * 100}%`,
      background: inkColor(shape.fill, 'transparent'), color: inkColor(shape.color, '#121926'),
      borderColor: inkColor(shape.border, 'transparent'), fontWeight: shape.bold ? '700' : '400',
      textAlign: ['left', 'center', 'right', 'justify'].includes(shape.align) ? shape.align : 'left',
      justifyContent: shape.verticalAlign === 'bottom' ? 'flex-end' : shape.verticalAlign === 'center' ? 'center' : 'flex-start',
      ...(Array.isArray(shape.margins) ? { padding: shape.margins.map(margin => `${margin * width / data.width}px`).join(' ') } : {}),
      ...(shape.font ? { fontFamily: `"${shape.font.replace(/["\\;]/gu, '')}", "Microsoft YaHei", sans-serif` } : {}),
      transform: Number.isFinite(shape.rotation) && shape.rotation ? `rotate(${shape.rotation}deg)` : '',
      fontSize: `${(shape.fontSize || 17) * width * 12700 / data.width}px`,
    });
    if (shape.image && /^data:image\/(?:png|jpe?g|gif|webp);base64,/i.test(shape.image)) {
      const image = make('img');
      image.alt = '';
      image.src = shape.image;
      block.append(image);
    }
    if (shape.text) {
      const text = make('span', 'scholar-slide-text');
      shape.paragraphs.forEach((value, index) => {
        if (index) text.append('\n');
        const paragraph = make('span', '', value);
        paragraph.dataset.slideParagraph = index;
        text.append(paragraph);
      });
      block.append(text);
    }
    sheet.append(block);
  }
  options.onSurface?.({ element: sheet, number: page, extract: box => slideRegion(sheet, page, box) }, options.signal);
  options.onPage?.(page, slides.length);
  notify(options, 'PowerPoint 几何预览');
}

function normalized(rect, bounds) {
  const limit = (value) => Math.max(0, Math.min(1, value));
  return [limit((rect.left - bounds.left) / bounds.width), limit((rect.top - bounds.top) / bounds.height),
    limit((rect.right - bounds.left) / bounds.width), limit((rect.bottom - bounds.top) / bounds.height)];
}

async function pdf(target, options) {
  const [engine, buffer] = await Promise.all([
    import(asset('pdfjs/pdf.min.mjs')),
    readFile(options.fileUrl, options.signal),
  ]);
  options.signal.throwIfAborted();
  engine.GlobalWorkerOptions.workerSrc = asset('pdfjs/pdf.worker.min.mjs');
  const loading = engine.getDocument({
    data: new Uint8Array(buffer), cMapUrl: asset('pdfjs/cmaps/'), cMapPacked: true,
    iccUrl: asset('pdfjs/iccs/'), standardFontDataUrl: asset('pdfjs/standard_fonts/'),
    wasmUrl: asset('pdfjs/wasm/'), isEvalSupported: false, enableXfa: false,
  });
  options.cleanups.push(() => { loading.destroy().catch(() => {}); });
  const documentProxy = await loading.promise;
  options.signal.throwIfAborted();
  const number = Math.max(1, Math.min(options.page, documentProxy.numPages));
  const documentPage = await documentProxy.getPage(number);
  options.signal.throwIfAborted();
  const viewport = documentPage.getViewport({ scale: 1.25 });
  const sheet = make('div', 'scholar-pdf-page');
  sheet.style.setProperty('--total-scale-factor', viewport.scale * documentPage.userUnit);
  sheet.style.setProperty('--scale-round-x', '1px');
  sheet.style.setProperty('--scale-round-y', '1px');
  assignFrame(target, sheet, viewport.width, viewport.height, options.zoom, options);
  const canvas = make('canvas');
  const pixelScale = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(viewport.width * pixelScale);
  canvas.height = Math.floor(viewport.height * pixelScale);
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${viewport.height}px`;
  const textLayer = make('div', 'textLayer');
  sheet.append(canvas, textLayer);
  const paint = documentPage.render({ canvas, viewport, transform: [pixelScale, 0, 0, pixelScale, 0, 0] });
  options.cleanups.push(() => paint.cancel());
  const text = new engine.TextLayer({ textContentSource: documentPage.streamTextContent(), container: textLayer, viewport });
  options.cleanups.push(() => text.cancel());
  await Promise.all([paint.promise, text.render()]);
  options.signal.throwIfAborted();
  const select = (rect, box, content = '') => {
    if (box[2] > box[0] && box[3] > box[1]) {
      options.onSelect?.({ anchor: { kind: 'pdf', page: number, rect: box, text: content }, text: content, rect, page: number });
    }
  };
  for (const annotation of options.inspection.annotations ?? []) {
    if (annotation.page !== number || !Array.isArray(annotation.rect)) continue;
    const [x0, y0, x1, y1] = annotation.rect;
    const note = make('button', 'scholar-pdf-note');
    note.type = 'button';
    note.title = String(annotation.text ?? '批注');
    note.setAttribute('aria-label', note.title);
    Object.assign(note.style, { left: `${100 * x0}%`, top: `${100 * y0}%`, width: `${100 * (x1 - x0)}%`, height: `${100 * (y1 - y0)}%` });
    note.addEventListener('click', () => select(geometry(note.getBoundingClientRect()), annotation.rect, ''), { signal: options.signal });
    sheet.append(note);
  }
  trackSelection(textLayer, options.signal, () => {
    const selected = liveRange(textLayer);
    if (!selected) return;
    const rect = selected.range.getBoundingClientRect();
    select(geometry(rect), normalized(rect, sheet.getBoundingClientRect()), selected.text);
  });
  options.onSurface?.({ element: sheet, number, extract: box => pdfRegion(sheet, number, box) }, options.signal);
  options.onPage?.(number, documentProxy.numPages);
  notify(options, 'PDF.js');
}

function columnName(number) {
  let label = '';
  for (let index = number; index > 0; index = Math.floor((index - 1) / 26)) {
    label = String.fromCharCode(65 + (index - 1) % 26) + label;
  }
  return label;
}

function spreadsheetFallback(target, sheet, options) {
  const table = make('table', 'scholar-grid');
  table.setAttribute('aria-label', sheet.name);
  table.style.zoom = options.zoom;
  const rows = sheet.rows || [];
  const columns = [...new Set(rows.flatMap((row) => (row.cells || []).map((cell) => cell.cell.replace(/\d+$/, ''))))];
  columns.sort((a, b) => a.length - b.length || a.localeCompare(b));
  if (!columns.length) columns.push('A');
  const headings = table.createTHead().insertRow();
  headings.append(make('th', '', ''));
  for (const name of columns) {
    const heading = make('th', '', name);
    heading.scope = 'col';
    headings.append(heading);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const line = body.insertRow();
    const heading = make('th', '', row.index);
    heading.scope = 'row';
    line.append(heading);
    const contents = new Map((row.cells || []).map((cell) => [cell.cell, cell]));
    for (const column of columns) {
      const cell = `${column}${row.index}`;
      const value = contents.get(cell);
      const button = make('button', '', value?.text ?? '');
      button.type = 'button';
      if (value?.bold) button.style.fontWeight = '700';
      if (value?.fill) button.style.background = inkColor(value.fill, '');
      button.setAttribute('aria-label', `${cell} ${value?.text || '空白'}`);
      button.addEventListener('click', () => {
        options.onSelect?.({ anchor: { kind: 'cell', sheet: sheet.name, cell }, text: value?.text ?? '', rect: geometry(button.getBoundingClientRect()) });
      }, { signal: options.signal });
      line.insertCell().append(button);
    }
  }
  target.append(table);
  notify(options, '本地表格预览');
}

async function spreadsheet(target, options) {
  const sheets = options.inspection.sheets || [];
  if (!sheets.length) throw new Error('此工作簿没有可预览的工作表');
  const page = Math.max(1, Math.min(options.page, sheets.length));
  const current = sheets[page - 1];
  if (sheets.length > 1) {
    const navigation = make('nav', 'scholar-grid-tabs');
    navigation.setAttribute('aria-label', '工作表');
    sheets.forEach((sheet, index) => {
      const button = make('button', '', sheet.name);
      button.type = 'button';
      button.setAttribute('aria-current', String(index + 1 === page));
      button.addEventListener('click', () => options.onNavigate?.(index + 1), { signal: options.signal });
      navigation.append(button);
    });
    if (options.onNavigate) target.append(navigation);
  }
  const surface = make('div', 'scholar-grid-surface');
  target.append(surface);
  let disposeUniver;
  try {
    const [engine] = await Promise.all([import(asset('univer.mjs')), resource('link', 'univer.css')]);
    options.signal.throwIfAborted();
    disposeUniver = engine.mountWorkbook({
      element: surface, sheet: current, zoom: options.zoom,
      dark: document.documentElement.dataset.theme === 'dark' || document.body.dataset.theme === 'dark',
      onCell(row, column, box) {
        const cell = `${columnName(column + 1)}${row + 1}`;
        const text = current.rows.find((item) => item.index === row + 1)?.cells.find((item) => item.cell === cell)?.text ?? '';
        options.onSelect?.({ anchor: { kind: 'cell', sheet: current.name, cell }, text, rect: geometry(box) });
      },
    });
    options.cleanups.push(disposeUniver);
    notify(options, 'Univer Sheets');
  } catch {
    disposeUniver?.();
    options.signal.throwIfAborted();
    surface.replaceChildren();
    spreadsheetFallback(surface, current, options);
  }
  options.onPage?.(page, sheets.length);
}

const engines = { docx: word, pptx: slide, xlsx: spreadsheet, pdf };

export async function renderViewer(config) {
  const extension = config.extension.toLowerCase().replace(/^\./, '');
  const engine = engines[extension];
  if (!engine) throw new Error('当前文件格式暂时不支持画布预览');
  const host = make('div', `scholar-viewer scholar-viewer--${extension}`);
  const lifecycle = lifetime(host, config.signal);
  lifecycle.signal.throwIfAborted();
  config.container.replaceChildren(host);
  const options = { ...config, ...lifecycle, host, page: Number(config.page) || 1,
    zoom: Math.max(0.25, Math.min(3, Number(config.zoom) || 1)), inspection: config.inspection || {} };
  try {
    await engine(host, options);
    return lifecycle.dispose;
  } catch (error) {
    lifecycle.dispose();
    throw error;
  }
}
