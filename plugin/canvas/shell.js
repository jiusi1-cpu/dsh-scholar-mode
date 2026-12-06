import { diffWords, diffWordsWithSpace } from './vendor/jsdiff.mjs';
import { createMarkup } from './markup.js';
import { renderViewer } from './viewers.js';

const byId = id => document.getElementById(id);
const viewer = byId('viewer');
const scroller = byId('paper-space');
const edit = byId('edit');
const review = byId('review');
const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
const highlight = byId('selection');
const instruction = byId('instruction');
const versions = byId('versions');
const versionButton = byId('versions-button');
const status = byId('status');
const popup = byId('note');
const base = new URL('./', location.href);
const lifecycle = new AbortController();
const model = { doc: null, page: 1, pages: 1, zoom: 1, marking: false, mode: 'box', selected: null, preview: null, working: false };
let drawController, dispose, openController, wordNavigation, statusTimer, selectionTimer;
const sessionRequests = new Map();
const paths = {
  previous: 'm14 6-6 6 6 6', next: 'm10 6 6 6-6 6', smaller: 'M6 12h12', larger: 'M6 12h12m-6-6v12',
  'markup-toggle': 'm5 16-1 4 4-1L19 8l-3-3ZM14 7l3 3',
  'box-tool': 'M6 5h12a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z',
  'ink-tool': 'M3 15c2-4 4-6 6-5 2 1-1 5 1 6 2 1 3-8 6-8 2 0 1 5 5 3',
  'clear-tool': 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6',
  external: 'M13 4h7v7m0-7-9 9M10 6H5v13h13v-5',
  close: 'm7 7 10 10M17 7 7 17', send: 'm6 12 4 4 8-8',
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.65', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(key, value);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}

for (const name of Object.keys(paths)) byId(name).prepend(icon(name));
byId('close-note').append(icon('close'));
byId('cancel-edit').append(icon('close'));
byId('review-cancel').prepend(icon('close'));
byId('review-commit').prepend(icon('send'));

function tell(type, extra) {
  if (parent !== window) parent.postMessage({ source: 'scholar-canvas', type, ...extra }, location.origin);
}
function editSession(signal) {
  signal.throwIfAborted();
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error('主工作台暂时无法准备对话，请再试一次。')), 10000);
    function abort() { finish(signal.reason); }
    function finish(error, id) {
      sessionRequests.delete(requestId);
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      if (error) reject(error); else resolve(id);
    }
    sessionRequests.set(requestId, finish);
    signal.addEventListener('abort', abort, { once: true });
    tell('session', { requestId });
  });
}

async function fetchJson(route, { query, body, signal = lifecycle.signal } = {}) {
  const url = new URL(route, base);
  if (query) url.search = new URLSearchParams(query).toString();
  const response = await fetch(url, body ? { signal, method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' } } : { signal });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || '画布暂时无法读取这一版文档。');
  return data;
}

function notice(message, delay = 0) {
  clearTimeout(statusTimer);
  status.textContent = message || '';
  status.hidden = !message;
  if (delay) statusTimer = setTimeout(() => notice(''), delay);
}

function refreshInput() {
  instruction.style.height = '0px';
  instruction.style.height = Math.min(108, instruction.scrollHeight + 2) + 'px';
  byId('send').disabled = model.working || !instruction.value.trim();
}

function clearSelection() {
  markup.clear();
  model.selected = null;
  edit.hidden = true;
  highlight.hidden = true;
  highlight.removeAttribute('data-state');
  instruction.value = '';
  byId('clear-tool').disabled = true;
  clearTimeout(selectionTimer);
}

function placeHighlight(rect) {
  const top = Math.max(44, rect.top);
  const left = Math.max(0, rect.left);
  Object.assign(highlight.style, { left: left + 'px', top: top + 'px',
    width: Math.max(2, Math.min(innerWidth, rect.right) - left) + 'px',
    height: Math.max(2, Math.min(innerHeight, rect.bottom) - top) + 'px' });
}

function placeInput(rect, surface = edit) {
  const width = Math.min(surface === review ? 360 : 300, innerWidth - 16);
  const height = surface.offsetHeight || 119;
  const below = rect.bottom + 8;
  const floor = innerHeight - 53;
  const ceiling = model.marking ? 98 : 49;
  const top = Math.max(ceiling, Math.min(floor - height, below + height <= floor ? below : rect.top - height - 8));
  surface.style.left = Math.max(8, Math.min(innerWidth - width - 8, (rect.left + rect.right - width) / 2)) + 'px';
  surface.style.top = top + 'px';
}

function alignDraft() {
  const selected = model.selected;
  if (!selected || model.working) return;
  const rect = selected.draft ? markup.locate() : selected.rect;
  const visible = rect && rect.bottom > 44 && rect.top < innerHeight - 12 && rect.right > 0 && rect.left < innerWidth;
  edit.hidden = Boolean(model.preview) || !visible || Boolean(selected.draft && !model.marking);
  if (!edit.hidden) placeInput(rect);
  if (model.preview) placeInput(visible ? rect : new DOMRect(innerWidth / 2, 92, 0, 0), review);
}

function presentSelection(selection, fresh) {
  if (fresh) instruction.value = '';
  model.selected = selection;
  edit.hidden = false;
  byId('edit-location').textContent = '第 ' + selection.page + ' 页 · ' + (selection.draft ? '已圈选区域' : '已选取内容');
  refreshInput();
  alignDraft();
  if (fresh && !edit.hidden) instruction.focus({ preventScroll: true });
}

function onDraft(draft, fresh) {
  if (!draft) {
    if (model.selected?.draft) {
      model.selected = null;
      edit.hidden = true;
      instruction.value = '';
    }
    byId('clear-tool').disabled = true;
    return;
  }
  byId('clear-tool').disabled = false;
  presentSelection({ draft, page: draft.number }, fresh);
}

function onViewport() {
  if (model.doc?.extension === 'docx') {
    const page = markup.activePage();
    if (page && page !== model.page && !model.working) {
      model.page = page;
      toolbar();
    }
  }
  alignDraft();
}

const markup = createMarkup({ viewport: scroller, onDraft, onViewport, signal: lifecycle.signal });

function showVersionMessage() {
  const latest = model.doc.versions.at(-1);
  if (model.doc.version !== latest.number) notice('请切回最新版再修改。', 3600);
  else notice('请先在版本菜单里处理当前草稿。', 3600);
}

function choose(selection) {
  if (model.working || model.preview || model.marking || !selection?.anchor || !selection.rect) return;
  const latest = model.doc.versions.at(-1);
  if (model.doc.version !== latest.number || latest.revisionIds?.length || latest.draft) {
    showVersionMessage();
    return;
  }
  clearSelection();
  highlight.hidden = false;
  placeHighlight(selection.rect);
  presentSelection({ ...selection, page: selection.page ?? model.page }, true);
}

function versionMenu(show) {
  versionButton.setAttribute('aria-expanded', String(show));
  versions.hidden = !show;
  if (!show || !model.doc) return;
  versions.style.left = Math.max(8, Math.min(innerWidth - versions.offsetWidth - 8, versionButton.getBoundingClientRect().left)) + 'px';
  versions.replaceChildren();
  const { version, versions: list } = model.doc;
  function addAction(label, callback) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'version-action';
    button.textContent = label;
    button.addEventListener('click', () => { versionMenu(false); void callback(); });
    versions.append(button);
  }
  for (const item of [...list].reverse()) {
    const button = document.createElement('button');
    const label = document.createElement('span');
    button.type = 'button';
    button.setAttribute('aria-current', String(item.number === version));
    label.textContent = item.label;
    button.append('第 ' + item.number + ' 版', label);
    button.addEventListener('click', () => { versionMenu(false); void switchVersion(item.number); });
    versions.append(button);
  }
  const latest = list.at(-1);
  const current = list.find(item => item.number === version);
  if (version !== latest.number) addAction('恢复第 ' + version + ' 版为新版', () => change('rollback'));
  if (version === latest.number && latest.draft) {
    addAction('确认保存草稿', () => change('confirm'));
    addAction('撤回草稿', () => change('rollback', { version: latest.from }));
  }
  if (version === latest.number && latest.revisionIds?.length) {
    addAction('接受修订', () => change('resolve', { mode: 'accept' }));
    addAction('拒绝修订', () => change('resolve', { mode: 'reject' }));
  }
  if (model.doc.canExport && !current?.draft && !current?.revisionIds?.length) addAction('将这一版导出为 PDF', exportPdf);
}

function toolbar() {
  const { doc, page, pages, zoom, working } = model;
  if (!doc) return;
  const name = doc.name.split(/[\\/]/).at(-1);
  const title = byId('filename');
  title.textContent = name.replace(/\.[^.]+$/, '');
  title.title = name;
  versionButton.hidden = false;
  versionButton.disabled = Boolean(working || model.preview);
  versionButton.textContent = '第 ' + doc.version + ' 版 ▾';
  byId('view-controls').hidden = false;
  byId('pages').hidden = pages === 1 && doc.extension === 'xlsx';
  byId('page-label').textContent = page + ' / ' + pages;
  byId('page-label').title = doc.extension === 'docx' ? '预览页码。打印页码以 Office 或导出的 PDF 为准。' : '当前页 / 总页数';
  byId('previous').disabled = page <= 1 || working || Boolean(model.preview);
  byId('next').disabled = page >= pages || working || Boolean(model.preview);
  byId('zoom').hidden = false;
  byId('zoom-level').textContent = Math.round(zoom * 100) + '%';
  byId('smaller').disabled = zoom <= .5 || working || Boolean(model.preview);
  byId('larger').disabled = zoom >= 2.5 || working || Boolean(model.preview);
  byId('zoom-level').disabled = working || Boolean(model.preview);
  byId('markup-toggle').disabled = Boolean(working || model.preview || doc.extension === 'xlsx');
  byId('external').disabled = false;
  byId('box-tool').disabled = byId('ink-tool').disabled = Boolean(working || model.preview);
  if (working || model.preview) byId('clear-tool').disabled = true;
  else byId('clear-tool').disabled = !model.selected?.draft;
}

function setMarkup(value) {
  model.marking = value;
  viewer.toggleAttribute('data-marking', value);
  if (model.selected && !model.selected.draft) clearSelection();
  markup.setEnabled(value);
  const toggle = byId('markup-toggle');
  toggle.setAttribute('aria-pressed', String(value));
  toggle.querySelector('span').textContent = value ? '完成标注' : '标注';
  byId('markup-tools').hidden = !value;
  alignDraft();
}

function setMode(mode) {
  model.mode = mode;
  markup.setMode(mode);
  byId('box-tool').setAttribute('aria-pressed', String(mode === 'box'));
  byId('ink-tool').setAttribute('aria-pressed', String(mode === 'ink'));
}

function viewQuery() { return { id: model.doc.id, version: model.doc.version }; }

async function render(preserve = false) {
  drawController?.abort();
  dispose?.();
  dispose = undefined;
  wordNavigation = null;
  const controller = new AbortController();
  drawController = controller;
  const signal = AbortSignal.any([lifecycle.signal, controller.signal, openController.signal]);
  const { doc } = model;
  const requestedPage = model.page;
  const file = new URL('file', base);
  file.search = new URLSearchParams(viewQuery()).toString();
  const scroll = preserve ? scroller.scrollTop : 0;
  toolbar();
  try {
    if (!model.inspection) {
      notice('正在打开文档…');
      model.inspection = await fetchJson('inspect', { query: viewQuery(), signal });
    }
    signal.throwIfAborted();
    if (doc.extension !== 'docx') {
      model.pages = model.inspection.sheets?.length || model.inspection.pages?.length || model.inspection.pageCount || 1;
      model.page = Math.min(model.pages, requestedPage);
    }
    viewer.replaceChildren();
    viewer.dataset.extension = doc.extension;
    const cleanup = await renderViewer({ container: viewer, extension: doc.extension, fileUrl: file.href,
      inspection: model.inspection, page: model.page, zoom: model.zoom, signal,
      onSelect: choose, onSurface: markup.attach,
      onWordNavigation: navigation => { wordNavigation = navigation; model.pages = navigation.total; toolbar(); },
      onPage: (page, total) => { model.pages = total; model.page = page; toolbar(); },
      onNavigate: showPage, onEngine: label => { if (!signal.aborted) viewer.dataset.engine = label; },
    });
    if (signal.aborted) { cleanup?.(); return false; }
    dispose = cleanup;
    if (wordNavigation && requestedPage > 1) wordNavigation.scroll(Math.min(requestedPage, model.pages), 'instant');
    else scroller.scrollTop = scroll;
    toolbar();
    markup.queue();
    notice('');
    return true;
  } catch (error) {
    if (!signal.aborted) notice(error.message || '暂时无法预览这一版。');
    return false;
  }
}

async function open(ref) {
  void dismissReview(false, true);
  openController?.abort();
  drawController?.abort();
  const controller = new AbortController();
  openController = controller;
  const signal = AbortSignal.any([controller.signal, lifecycle.signal]);
  clearSelection();
  markup.feedback(null);
  setMarkup(false);
  setMode('box');
  versionMenu(false);
  popup.hidden = true;
  model.working = false;
  notice('正在打开文档…');
  try {
    const doc = await fetchJson('open', { body: ref, signal });
    signal.throwIfAborted();
    Object.assign(model, { doc, page: 1, pages: 1, zoom: 1, inspection: null });
    await render();
  } catch (error) {
    if (!signal.aborted) notice(error.message);
  }
}

function switchVersion(version) {
  if (model.working || model.preview || model.doc.version === version) return;
  clearSelection();
  markup.feedback(null);
  setMarkup(false);
  popup.hidden = true;
  model.doc.version = version;
  model.inspection = null;
  return render(true);
}

function showPage(page) {
  if (model.working || model.preview || page < 1 || page > model.pages || page === model.page) return;
  if (model.selected && !model.selected.draft) clearSelection();
  model.page = page;
  if (wordNavigation) {
    toolbar();
    wordNavigation.scroll(page, 'smooth');
  } else void render();
}

function setZoom(value) {
  if (model.working || model.preview) return;
  if (model.selected && !model.selected.draft) clearSelection();
  model.zoom = Math.max(.5, Math.min(2.5, Math.round(value * 10) / 10));
  void render(true);
}

async function exportPdf() {
  if (model.working) return;
  const signal = AbortSignal.any([lifecycle.signal, openController.signal]);
  model.working = true;
  clearSelection();
  toolbar();
  notice('正在本地导出 PDF…');
  try {
    const { name } = await fetchJson('export', { body: viewQuery(), signal });
    signal.throwIfAborted();
    await open({ kind: 'output', name });
  } catch (error) {
    if (!signal.aborted) notice(error.message, 4600);
  } finally {
    if (!signal.aborted) { model.working = false; toolbar(); }
  }
}

function showAdvice(note) {
  byId('note-text').textContent = note;
  popup.hidden = false;
}

function drawReview(prepared) {
  const scope = byId('review-scope');
  const warning = byId('review-warning');
  const body = byId('review-body');
  const { ranges, page, annotation } = prepared;
  const single = ranges.length === 1 ? ranges[0] : null;
  scope.textContent = `第 ${page} 页 · ` + (annotation ? `为 ${ranges.length} 处圈选拟写批注`
    : single ? `仅替换圈选 ${[...single.beforeText].length} 字` + (single.outsideChars ? ` · 其余 ${single.outsideChars} 字不变` : '')
      : `仅替换 ${ranges.length} 个圈选片段 · 其余文字不变`);
  warning.textContent = prepared.warning ?? '';
  warning.hidden = !prepared.warning;
  body.replaceChildren();
  for (const { unchangedPrefix, unchangedSuffix, beforeText, afterText } of ranges) {
    const line = document.createElement('p');
    line.className = 'review-range';
    if (annotation) {
      const note = document.createElement('ins');
      note.textContent = afterText;
      line.append(beforeText ? `${beforeText}\n` : '', note);
    } else {
      const old = document.createElement('del');
      const next = document.createElement('ins');
      const words = diffWords(beforeText, afterText, { intlSegmenter: segmenter, timeout: 140 })
        ?? diffWordsWithSpace(beforeText, afterText, { timeout: 70 });
      if (words) {
        for (const word of words) {
          for (const [target, omit, changed] of [[old, word.added, word.removed], [next, word.removed, word.added]]) {
            if (omit) continue;
            const fragment = document.createElement('span');
            if (changed) fragment.className = 'changed-word';
            fragment.textContent = word.value;
            target.append(fragment);
          }
        }
      }
      // Word segmentation may collapse whitespace. The strings shown must exactly match the file plan.
      if (old.textContent !== beforeText) old.textContent = beforeText;
      if (next.textContent !== afterText) next.textContent = afterText;
      line.append(unchangedPrefix ?? '', old, ' ', next, unchangedSuffix ?? '');
    }
    body.append(line);
  }
  byId('review-commit').lastChild.textContent = annotation ? '确认添加批注' : '确认替换';
  review.hidden = false;
  body.scrollTop = 0;
  scope.focus({ preventScroll: true });
}

async function dismissReview(tune = false, unloading = false) {
  const preview = model.preview;
  if (!preview) return;
  const body = { id: preview.documentId, version: preview.version, previewId: preview.previewId };
  if (unloading) {
    void fetch(new URL('discard-edit', base), { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), keepalive: true }).catch(() => {});
  } else {
    for (const button of review.querySelectorAll('button')) button.disabled = true;
    try {
      await fetchJson('discard-edit', { body, signal: AbortSignal.any([lifecycle.signal, AbortSignal.timeout(10_000)]) });
    } catch (error) {
      notice(error.message || '暂时无法放弃，请再点击一次。', 4000);
      return;
    } finally { for (const button of review.querySelectorAll('button')) button.disabled = false; }
  }
  if (model.preview !== preview) return;
  model.preview = null;
  review.hidden = true;
  markup.feedback(null);
  highlight.removeAttribute('data-state');
  if (!tune) clearSelection();
  toolbar();
  if (tune) { alignDraft(); refreshInput(); instruction.focus({ preventScroll: true }); }
}

async function change(action, options = {}) {
  if (!model.doc || model.working || model.preview) return;
  const signal = AbortSignal.any([lifecycle.signal, openController.signal]);
  model.working = true;
  clearSelection();
  toolbar();
  notice('正在保存版本…');
  try {
    model.doc = await fetchJson('edit', { body: { ...viewQuery(), action, ...options }, signal });
    signal.throwIfAborted();
    model.inspection = null;
    await render(true);
    notice('已保存第 ' + model.doc.version + ' 版', 2200);
  } catch (error) {
    if (!signal.aborted) notice(error.message, 5500);
  } finally {
    if (!signal.aborted) { model.working = false; toolbar(); }
  }
}

async function revise() {
  const command = instruction.value.trim();
  const selection = model.selected;
  if (!command || !selection || model.working || model.preview) return;
  const initial = viewQuery();
  const { draft, page } = selection;
  const signal = AbortSignal.any([lifecycle.signal, openController.signal]);
  model.working = true;
  toolbar();
  edit.hidden = true;
  popup.hidden = true;
  if (draft) markup.feedback(draft, 'pending');
  else highlight.dataset.state = 'working';
  notice('正在核对圈选文字并准备对比…');
  try {
    if (draft && draft.regions.length > 8) throw new Error('请将圈选范围缩小到 8 处以内。');
    const picked = draft ? await markup.extract(draft) : { anchor: selection.anchor };
    const sessionId = await editSession(signal);
    const prepared = await fetchJson('preview-edit', { body: { ...initial, ...picked, page, instruction: command, sessionId,
      ...(draft ? { markup: { pageIndex: draft.number - 1, mode: draft.mode, regions: draft.regions } } : {}) }, signal });
    signal.throwIfAborted();
    if (prepared.advice) { clearSelection(); markup.feedback(null); showAdvice(prepared.note); }
    else {
      model.preview = { ...prepared, documentId: initial.id, version: initial.version };
      if (draft) markup.feedback(draft, 'preview');
      else highlight.removeAttribute('data-state');
      drawReview(prepared);
    }
    notice('');
  } catch (error) {
    if (!signal.aborted) { markup.feedback(null); highlight.removeAttribute('data-state'); notice(error.message, 5500); }
  } finally {
    if (!signal.aborted) { model.working = false; toolbar(); alignDraft(); refreshInput(); }
  }
}

async function commitReview() {
  const preview = model.preview;
  if (!preview || model.working) return;
  const selection = model.selected;
  const signal = AbortSignal.any([lifecycle.signal, openController.signal]);
  model.working = true;
  toolbar();
  for (const button of review.querySelectorAll('button')) button.disabled = true;
  notice('正在保存已确认的修改…');
  if (selection?.draft) markup.feedback(selection.draft, 'pending');
  try {
    const doc = await fetchJson('commit-edit', { body: { ...viewQuery(), previewId: preview.previewId }, signal });
    signal.throwIfAborted();
    model.preview = null;
    review.hidden = true;
    model.doc = doc;
    model.inspection = null;
    model.page = selection?.page ?? model.page;
    clearSelection();
    const rendered = await render(true);
    signal.throwIfAborted();
    if (doc.note) showAdvice(doc.note);
    if (rendered && selection?.draft) markup.feedback(selection.draft, 'saved');
    else if (rendered && selection?.rect) {
      placeHighlight(selection.rect);
      highlight.hidden = false;
      highlight.dataset.state = 'saved';
      selectionTimer = setTimeout(() => { highlight.hidden = true; }, 1500);
    }
    notice(rendered ? '已保存第 ' + doc.version + ' 版' : '新版本已保存，请重新打开文档查看。', 2300);
  } catch (error) {
    if (!signal.aborted) { await dismissReview(true); notice(error.message, 5500); }
  } finally {
    for (const button of review.querySelectorAll('button')) button.disabled = false;
    if (!signal.aborted) { model.working = false; toolbar(); alignDraft(); refreshInput(); }
  }
}

byId('review-tune').addEventListener('click', () => { void dismissReview(true); });
byId('review-cancel').addEventListener('click', async () => { await dismissReview(); if (!model.preview) scroller.focus({ preventScroll: true }); });
byId('review-commit').addEventListener('click', commitReview);
edit.addEventListener('submit', event => { event.preventDefault(); revise(); });
instruction.addEventListener('input', () => { refreshInput(); alignDraft(); });
instruction.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  revise();
});
for (const [id, request] of [['intent-brief', '请精简选中内容，保留事实和要点。'], ['intent-polish', '请润色选中内容，保持原意，措辞更严谨。']]) {
  byId(id).addEventListener('click', () => {
    instruction.value = request;
    refreshInput();
    alignDraft();
    instruction.focus({ preventScroll: true });
  });
}
byId('send').addEventListener('click', revise);
byId('cancel-edit').addEventListener('click', () => { clearSelection(); scroller.focus({ preventScroll: true }); });
versionButton.addEventListener('click', () => versionMenu(versions.hidden));
byId('previous').addEventListener('click', () => showPage(model.page - 1));
byId('next').addEventListener('click', () => showPage(model.page + 1));
byId('smaller').addEventListener('click', () => setZoom(model.zoom - .1));
byId('larger').addEventListener('click', () => setZoom(model.zoom + .1));
byId('zoom-level').addEventListener('click', () => setZoom(1));
byId('markup-toggle').addEventListener('click', () => {
  if (model.marking) return setMarkup(false);
  const latest = model.doc.versions.at(-1);
  if (model.doc.version !== latest.number || latest.draft) return showVersionMessage();
  setMarkup(true);
});
byId('box-tool').addEventListener('click', () => setMode('box'));
byId('ink-tool').addEventListener('click', () => setMode('ink'));
byId('clear-tool').addEventListener('click', clearSelection);
byId('external').addEventListener('click', () => tell('native', viewQuery()));
byId('close').addEventListener('click', () => { void dismissReview(false, true); tell('close'); });
byId('close-note').addEventListener('click', () => { popup.hidden = true; });
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('#versions, #versions-button')) versionMenu(false);
  if (!model.working && !model.preview && model.selected && !model.selected.draft && !event.target.closest('#edit')) clearSelection();
});
viewer.addEventListener('click', event => {
  const link = event.target.closest('a[href]');
  if (link && !link.getAttribute('href').startsWith('#')) event.preventDefault();
}, { capture: true, signal: lifecycle.signal });
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.isComposing || model.working) return;
  if (!versions.hidden) { versionMenu(false); versionButton.focus(); }
  else if (model.preview) { void dismissReview().then(() => { if (!model.preview) scroller.focus({ preventScroll: true }); }); }
  else if (!edit.hidden) { clearSelection(); scroller.focus({ preventScroll: true }); }
  else if (!popup.hidden) popup.hidden = true;
  else if (model.marking) setMarkup(false);
});
document.addEventListener('scroll', () => {
  if (!model.working && !model.preview && model.selected && !model.selected.draft) clearSelection();
}, { capture: true, passive: true, signal: lifecycle.signal });
window.addEventListener('message', event => {
  if (event.source !== parent || event.origin !== location.origin || event.data?.source !== 'scholar-canvas-parent') return;
  const { type, ref, dark, text, requestId, sessionId } = event.data;
  if (type === 'document') void open(ref);
  if (type === 'session-result') sessionRequests.get(requestId)?.(sessionId ? null : new Error(text), sessionId);
  if (type === 'theme') {
    const theme = dark ? 'dark' : 'light';
    if (document.documentElement.dataset.theme !== theme) {
      document.documentElement.dataset.theme = theme;
      if (model.doc?.extension === 'xlsx' && !model.working) void render(true);
    }
  }
  if (type === 'notice') notice(text, 3500);
}, { signal: lifecycle.signal });
window.addEventListener('pagehide', () => {
  if (!model.working) dismissReview(false, true);
  lifecycle.abort();
  drawController?.abort();
  dispose?.();
  clearTimeout(statusTimer);
  clearTimeout(selectionTimer);
}, { once: true });
tell('ready');
