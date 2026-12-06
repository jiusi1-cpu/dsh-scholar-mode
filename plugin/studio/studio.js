const $ = id => document.getElementById(id);
const svgNamespace = 'http://www.w3.org/2000/svg';
const embedded = window.parent !== window && location.pathname.startsWith('/api/dsh-scholar-studio/');
const api = embedded ? '/api/dsh-scholar-studio/api' : '/graph-studio/api';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const { categories: palette, stars, create } = window.ScholarNebula;

function element(tag, text, className) {
  const component = document.createElement(tag);
  if (text !== undefined) component.textContent = text;
  if (className) component.className = className;
  return component;
}

function icon(name) {
  const svg = document.createElementNS(svgNamespace, 'svg');
  const use = document.createElementNS(svgNamespace, 'use');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#' + name);
  svg.append(use);
  return svg;
}

function button(text, handler, className = 'chip') {
  const node = element('button', text, className);
  node.type = 'button';
  node.addEventListener('click', handler);
  return node;
}

function capability() {
  const key = 'scholar-studio-access';
  const hash = location.hash.slice(1);
  if (/^[a-f0-9]{64}$/.test(hash)) {
    history.replaceState(null, '', location.pathname);
    try { sessionStorage.setItem(key, hash); } catch { /* Private browser storage can be disabled. */ }
    return hash;
  }
  try { return sessionStorage.getItem(key); } catch { return null; }
}

function dateText(value, clock = false, full = false) {
  const date = new Date(typeof value === 'number' && value < 10_000_000_000 ? value * 1000 : value ?? NaN);
  if (!Number.isFinite(date.getTime())) return '日期未知';
  const month = `${date.getMonth() + 1}月${date.getDate()}日`;
  const year = full || date.getFullYear() !== new Date().getFullYear() ? `${date.getFullYear()}年` : '';
  const time = clock ? ` ${new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)}` : '';
  return year + month + time;
}

function documentDate(doc) {
  if (!doc || !(doc.indexedAt ?? doc.mtime)) return '';
  return dateText(doc.indexedAt ?? doc.mtime).replace(/^\d{4}年/, '');
}

const token = embedded ? null : capability();
const lifetime = new AbortController();
const desktopActions = new Map();
let floating;
let hoverTimer;
let leaveTimer;
function request(path, init = {}) {
  return fetch(api + path, { ...init, signal: init.signal ?? lifetime.signal,
    headers: { ...init.headers, ...(token ? { Authorization: 'Bearer ' + token } : {}) } });
}

if (embedded) {
  $('back').hidden = false;
  $('back').onclick = () => window.parent.postMessage({ type: 'dsh-scholar-studio-return' }, location.origin);
  $('return-guide').onclick = $('back').onclick;
  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== location.origin ||
        event.data?.type !== 'dsh-scholar-studio-action-result') return;
    desktopActions.get(event.data.requestId)?.(event.data.error);
  }, { signal: lifetime.signal });
}

function desktopAction(action, fields) {
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    function finish(error) {
      clearTimeout(timeout);
      lifetime.signal.removeEventListener('abort', cancel);
      desktopActions.delete(requestId);
      if (error) reject(new Error(error));
      else resolve();
    }
    const cancel = () => finish('星图已关闭。');
    const timeout = setTimeout(() => finish('桌面暂未响应，请重试。'), 18_000);
    lifetime.signal.addEventListener('abort', cancel, { once: true });
    desktopActions.set(requestId, finish);
    window.parent.postMessage({ type: 'dsh-scholar-studio-action', requestId, action, ...fields }, location.origin);
  });
}

async function* events(response) {
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new Error(problem?.error ?? '星图接口暂时不可用。');
  }
  if (!response.body) throw new Error('当前浏览器无法读取流式回答。');
  let pending = '';
  for await (const block of response.body.pipeThrough(new TextDecoderStream())) {
    pending += block;
    let end;
    while ((end = pending.indexOf('\n\n')) >= 0) {
      const line = pending.slice(0, end);
      pending = pending.slice(end + 2);
      if (line.startsWith('data: ')) yield JSON.parse(line.slice(6));
    }
  }
}

const plot = $('plot');
const categoryFilters = new Set(palette.keys());
const colorOf = node => stars[node.tone]?.light ?? stars[3].light;
const shown = node => !!node && (node.star || categoryFilters.has(node.category));
const nodesById = new Map();
const documents = new Map();
let nodes = [];
let neighbors = new Map();
let signature;
let selected;
let refreshTimer;
const graph = create(plot, {
  shown, reduced,
  onSelect: node => { hidePopovers(); focusNode(node); },
  onBackground: () => { hidePopovers(); if (selected) clearFocus(); },
  date: node => documentDate(documents.get(node.id) ??
    (node.documentIds?.length === 1 ? documents.get(node.documentIds[0]) : null)),
});

function hidePopovers() {
  $('node-results').hidden = true;
  toggleFilters(false);
  toggleHistory(false);
}

function setEmpty(title, text, guide = false) {
  $('empty').hidden = false;
  $('empty-title').textContent = title;
  $('empty-text').textContent = text;
  $('return-guide').hidden = !guide;
}

function renderStats(data) {
  const total = data.totals ?? {};
  const stats = `${total.documents ?? documents.size} 份资料 · ${total.entities ?? 0} 个知识点 · ${total.relations ?? 0} 条关联`;
  $('totals').textContent = `${total.documents ?? documents.size} 份资料`;
  $('totals').title = data.truncated ? '优先显示关联度高的知识点。统计包含所有已入库资料。' : stats;
  const demoCount = data.demoCount ?? [...documents.values()].filter(item => item.demo).length;
  $('demo-clear').hidden = !demoCount;
}

async function loadGraph() {
  const response = await request('/graph');
  if (!response.ok) throw new Error('无法读取星图。');
  const data = await response.json();
  if (data.state === 'offline') {
    setEmpty('知识引擎暂未就绪', '请在桌面资料库里重试知识引擎。', true);
  } else if (data.state === 'starting') {
    setEmpty('知识引擎正在准备', '可以先提问，关系网会在就绪后显示。');
  } else if (data.nodes?.length) {
    $('empty').hidden = true;
  } else {
    const indexing = data.state === 'indexing';
    setEmpty(indexing ? '正在学习新资料' : '还没有知识点',
      indexing ? '入库完成后，资料里的关系会出现在这里。' : '在桌面资料库导入论文、发言稿或简报。入库完成，知识点会在这里相连。', !indexing);
  }
  const next = JSON.stringify([data.nodes, data.links, data.documents]);
  if (signature !== next) {
    signature = next;
    documents.clear();
    for (const doc of data.documents ?? []) documents.set(doc.id, doc);
    const model = graph.organize(data.nodes ?? [], data.links ?? []);
    nodes = model.nodes;
    neighbors = model.adjacency;
    nodesById.clear();
    for (const node of nodes) nodesById.set(node.id, node);
    graph.load(model);
    if (selected) {
      const current = nodesById.get(selected);
      if (current) focusNode(current, false);
      else clearFocus();
    }
  }
  renderStats(data);
  refreshTimer = setTimeout(() => void refresh(), data.state === 'ready' ? 23000 : 5000);
}

async function refresh() {
  try { await loadGraph(); }
  catch { if (!lifetime.signal.aborted) stop(); }
}

function dot(color) {
  const node = element('span', undefined, 'dot');
  node.style.setProperty('--node-color', color);
  node.setAttribute('aria-hidden', 'true');
  return node;
}

const filterButtons = new Map();
for (const [category, color] of palette) {
  const toggle = button(category, () => {
    if (!categoryFilters.delete(category)) categoryFilters.add(category);
    toggle.setAttribute('aria-pressed', categoryFilters.has(category));
    updateFilterCount();
    if (selected && !shown(nodesById.get(selected))) clearFocus();
    graph.refresh();
  }, '');
  toggle.prepend(dot(color));
  toggle.setAttribute('aria-label', category);
  toggle.setAttribute('aria-pressed', 'true');
  filterButtons.set(category, toggle);
  $('filters').append(toggle);
}

function updateFilterCount() {
  const count = palette.size - categoryFilters.size;
  $('filter-count').hidden = count === 0;
  $('filter-count').textContent = String(count);
  $('filter-toggle').setAttribute('aria-label', count ? `筛选知识分类，已隐藏 ${count} 类` : '筛选知识分类');
}

function toggleFilters(open) {
  $('filter-menu').hidden = !open;
  $('filter-toggle').setAttribute('aria-expanded', String(open));
}
$('filter-toggle').onclick = () => toggleFilters($('filter-menu').hidden);

function showCategory(category) {
  categoryFilters.add(category);
  filterButtons.get(category)?.setAttribute('aria-pressed', 'true');
  updateFilterCount();
}

function focusNode(node, move = true) {
  if (!node) return;
  if (!node.star) showCategory(node.category);
  selected = node.id;
  const relevant = new Set([node.id, ...(neighbors.get(node.id) ?? [])]);
  for (const candidate of nodes) {
    if (node.group && candidate.group === node.group) relevant.add(candidate.id);
  }
  graph.spotlight(node, relevant);
  $('focus-name').textContent = node.name;
  $('focus-name').title = node.name;
  $('focus-label').hidden = false;
  paintDetails(node);
  if (move) graph.center(node);
}

function focusDocument(doc) {
  const node = nodesById.get(doc.id);
  if (node) focusNode(node);
}

function clearFocus() {
  selected = undefined;
  $('details').hidden = true;
  $('focus-label').hidden = true;
  graph.spotlight(undefined);
}

$('clear-focus').onclick = clearFocus;

function fileChip(doc) {
  const chip = button(`《${doc.name}》 · ${documentDate(doc) || '日期未知'}`, () => focusDocument(doc), 'chip local');
  const timestamp = doc.indexedAt ?? doc.mtime;
  chip.title = timestamp ? dateText(timestamp, false, true) + ' · 在星图中定位' : '在星图中定位';
  chip.prepend(icon('file'));
  return chip;
}

function paintDetails(node) {
  const close = button('', () => { $('details').hidden = true; }, 'icon-button');
  close.title = '关闭知识点详情';
  close.setAttribute('aria-label', close.title);
  close.append(icon('close'));
  const head = element('div', undefined, 'detail-top');
  head.append(dot(colorOf(node)), element('h2', node.name), close);
  const title = node.star ? '主题星系' : [nodesById.get('theme:' + node.group)?.name, node.category].filter(Boolean).join(' · ');
  const parts = [head, element('span', title, 'detail-category')];
  if (!node.star && node.description) parts.push(element('p', node.description, 'detail-description'));
  const citations = (node.documentIds ?? []).map(id => documents.get(id)).filter(Boolean)
    .sort((a, b) => new Date(b.indexedAt ?? b.mtime) - new Date(a.indexedAt ?? a.mtime));
  if (citations.length) {
    const group = element('div', undefined, 'sources');
    group.append(...citations.slice(0, 5).map(fileChip));
    parts.push(element('p', citations.length > 5 ? `关联资料 · 共 ${citations.length} 份` : '关联资料', 'detail-label'), group);
  }
  const use = button('', () => {
    fold(false);
    $('use-library').checked = true;
    if (!question.value.trim()) question.value = `请围绕「${node.name}」梳理主要观点，标注资料名称与日期。`;
    question.focus();
  }, 'small-button');
  use.append(icon('spark'), document.createTextNode('围绕此主题问 AI'));
  parts.push(use);
  $('details').replaceChildren(...parts);
  $('details').hidden = false;
}

const search = $('node-query');
const results = $('node-results');
function matches() {
  const value = search.value.trim().toLocaleLowerCase();
  if (!value) return [];
  return nodes.filter(node => node.name.toLocaleLowerCase().includes(value)).slice(0, 8);
}

function choose(node) {
  results.hidden = true;
  if (node) { search.value = node.name; focusNode(node); }
}

search.addEventListener('input', () => {
  const list = matches();
  results.replaceChildren(...list.map(node => {
    const item = button('', () => choose(node), '');
    item.append(element('strong', node.name), element('small', node.category));
    return item;
  }));
  if (!list.length) results.append(element('p', '未找到匹配的知识点。'));
  results.hidden = !search.value.trim();
});
$('search-form').addEventListener('submit', event => { event.preventDefault(); choose(matches()[0]); });
search.addEventListener('keydown', event => {
  if (event.key === 'Escape') results.hidden = true;
  if (event.key === 'ArrowDown' && !results.hidden) {
    event.preventDefault();
    results.querySelector('button')?.focus();
  }
});
document.addEventListener('click', event => {
  if (!event.target.closest('.search-wrap')) results.hidden = true;
  if (!event.target.closest('.filter-wrap')) toggleFilters(false);
  if (!event.target.closest('.history-wrap')) toggleHistory(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    if (!$('filter-menu').hidden) { toggleFilters(false); $('filter-toggle').focus(); }
    if (!$('history-menu').hidden) { toggleHistory(false); $('history-toggle').focus(); }
  }
  if (event.key === '/' && !/^(INPUT|TEXTAREA|BUTTON)$/.test(document.activeElement?.tagName)) {
    event.preventDefault();
    search.focus();
  }
});
$('center-focus').onclick = () => {
  const node = nodesById.get(selected);
  if (node) graph.center(node);
  else graph.fit();
};
$('reset').onclick = () => {
  clearFocus();
  search.value = '';
  results.hidden = true;
  for (const category of palette.keys()) showCategory(category);
  graph.refresh();
  graph.fit();
};
$('fit-view').onclick = () => graph.fit();
$('theme').onclick = () => {
  setTheme(document.documentElement.dataset.theme === 'light');
};
function setTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const toggle = $('theme');
  toggle.title = dark ? '切换到浅色' : '切换到深色';
  toggle.setAttribute('aria-label', toggle.title);
  toggle.replaceChildren(icon(dark ? 'sun' : 'moon'));
  graph.theme(dark);
}
setTheme(document.documentElement.dataset.theme === 'dark');
if (!embedded) $('return-guide').onclick = () => {
  $('empty-text').textContent = '请切回 DeepSeek Harness 桌面窗口，在左侧打开「我的资料库」。';
};

$('demo-clear').onclick = () => {
  toggleFilters(false);
  $('demo-error').hidden = true;
  $('demo-confirm').showModal();
};
$('demo-erase').onclick = async () => {
  const erase = $('demo-erase');
  const cancel = $('demo-cancel');
  const notice = $('demo-error');
  erase.disabled = cancel.disabled = true;
  notice.hidden = true;
  try {
    await post('/demo/clear', { confirm: true });
    $('demo-confirm').close();
    clearTimeout(refreshTimer);
    await refresh();
  } catch (error) {
    notice.textContent = error.message;
    notice.hidden = false;
  } finally { erase.disabled = cancel.disabled = false; }
};

const workspace = $('workspace');
const assistant = $('assistant');
const question = $('question');
const starter = $('starter');
const transcript = $('transcript');
const turns = [];
const historyMenu = $('history-menu');
const historyToggle = $('history-toggle');
const storageKey = 'dsh-scholar-studio-conversations-v1';
const deletionsKey = 'dsh-scholar-studio-deletions-v1';
const maxConversations = 24;
const maxTurns = 12;
let currentId;
let running;
let revision = 0;
let remoteOffline = false;
let deletionCandidate;
let syncTail = Promise.resolve();
let records = readConversations();
let deletions = new Set(readLocal(deletionsKey));

function readLocal(key) {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(data) ? data : [];
  } catch { return []; }
}

function writeLocal(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* The private server still retains discussions. */ }
}

function readConversations() {
  return readLocal(storageKey).filter(item => typeof item?.id === 'string' && typeof item.title === 'string'
    && typeof item.updatedAt === 'string' && Array.isArray(item.turns)).slice(0, maxConversations);
}

function toggleHistory(open) {
  historyMenu.hidden = !open;
  historyToggle.setAttribute('aria-expanded', String(open));
}

function populateConversations() {
  $('history-title').textContent = records.find(item => item.id === currentId)?.title ?? '新研读对话';
  historyMenu.replaceChildren();
  for (const entry of records) {
    const row = element('div', undefined, 'history-row');
    const choose = button('', () => openConversation(entry.id), 'history-open');
    if (entry.id === currentId) choose.setAttribute('aria-current', 'true');
    const time = element('time', dateText(entry.updatedAt, true));
    time.dateTime = entry.updatedAt;
    choose.append(element('span', entry.title), time);
    const remove = button('', () => {
      deletionCandidate = entry;
      $('history-delete-title').textContent = entry.title;
      $('history-confirm').showModal();
    }, 'icon-button');
    remove.title = '删除对话';
    remove.setAttribute('aria-label', '删除对话 ' + entry.title);
    remove.append(icon('trash'));
    row.append(choose, remove);
    historyMenu.append(row);
  }
  if (!records.length) historyMenu.append(element('p', '还没有研读记录。'));
  if (remoteOffline) historyMenu.append(element('p', '本机记录已保留，服务恢复后可同步。'));
}

async function post(path, data) {
  const response = await request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || '暂时无法完成操作，请稍后重试。');
  return result;
}

function storeConversations(next) {
  const ordered = next.filter(item => !deletions.has(item.id))
    .sort((a,b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)).slice(0, maxConversations);
  const changed = !sameHistory(records, ordered);
  records = ordered;
  // The server retains all records even when the browser cache needs to keep fewer.
  const cache = records.slice();
  while (cache.length > 1 && JSON.stringify(cache).length > 1_800_000) cache.pop();
  writeLocal(storageKey, cache);
  if (changed || remoteOffline) populateConversations();
}

function sameHistory(before, after) {
  return before.length === after.length && before.every((item, index) =>
    item.id === after[index].id && item.updatedAt === after[index].updatedAt);
}

function synchronizeHistory() {
  syncTail = syncTail.then(async () => {
    const generation = revision;
    const response = await request('/sessions');
    if (!response.ok) throw new Error('History unavailable');
    const remote = new Map((await response.json()).records.map(item => [item.id, item]));
    for (const id of [...deletions]) {
      await post('/sessions/remove', { id });
      deletions.delete(id);
      remote.delete(id);
    }
    writeLocal(deletionsKey, [...deletions]);
    for (const record of records.slice()) {
      if (deletions.has(record.id) || remote.get(record.id)?.updatedAt >= record.updatedAt) continue;
      const saved = (await post('/sessions/save', record)).record;
      if (saved) remote.set(saved.id, saved);
      else remote.delete(record.id);
    }
    const wasOffline = remoteOffline;
    remoteOffline = false;
    if (revision === generation) storeConversations([...remote.values()]);
    if (wasOffline) populateConversations();
  }).catch(() => {
    if (!lifetime.signal.aborted) { remoteOffline = true; populateConversations(); }
  });
}

function saveConversation() {
  if (!currentId) currentId = crypto.randomUUID();
  const title = records.find(entry => entry.id === currentId)?.title ?? turns[0].question.replace(/\s+/g, ' ').slice(0, 32);
  const entry = { id: currentId, title, updatedAt: new Date().toISOString(), turns: turns.slice(-maxTurns) };
  revision++;
  storeConversations([entry, ...records.filter(item => item.id !== currentId)]);
  synchronizeHistory();
}

function openConversation(id) {
  clearConversation();
  if (!id) clearFocus();
  currentId = undefined;
  const entry = records.find(item => item.id === id);
  if (entry) {
    currentId = entry.id;
    for (const record of entry.turns.slice(-maxTurns)) {
      if (typeof record?.question !== 'string' || typeof record.answer !== 'string') continue;
      const { question, questionAt, answerAt } = record;
      addTurn('user', question, questionAt);
      const reply = addTurn('assistant', '', answerAt);
      turns.push(record);
      renderAssistant(reply, record);
    }
    scrollEnd();
  }
  populateConversations();
  toggleHistory(false);
}

populateConversations();
historyToggle.onclick = () => {
  toggleHistory(historyMenu.hidden);
  if (!historyMenu.hidden) synchronizeHistory();
};
$('new-conversation').onclick = () => { openConversation(''); question.focus(); };
$('history-delete').onclick = () => {
  const id = deletionCandidate?.id;
  if (!id) return;
  deletionCandidate = undefined;
  deletions.add(id);
  writeLocal(deletionsKey, [...deletions]);
  revision++;
  storeConversations(records.filter(item => item.id !== id));
  if (id === currentId) openConversation('');
  $('history-confirm').close();
  synchronizeHistory();
};
window.addEventListener('storage', event => {
  if (event.key !== storageKey && event.key !== deletionsKey) return;
  let deletedChanged = false;
  if (event.key === deletionsKey) {
    const updated = new Set(readLocal(deletionsKey));
    deletedChanged = updated.size !== deletions.size || [...updated].some(id => !deletions.has(id));
    deletions = updated;
  }
  const merged = new Map(records.map(item => [item.id, item]));
  for (const item of readConversations()) {
    if (!(merged.get(item.id)?.updatedAt >= item.updatedAt)) merged.set(item.id, item);
  }
  const next = [...merged.values()].filter(item => !deletions.has(item.id))
    .sort((a,b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)).slice(0, maxConversations);
  if (deletedChanged || !sameHistory(records, next)) {
    revision++;
    records = next;
    populateConversations();
    synchronizeHistory();
  }
});

function fold(value) {
  workspace.classList.toggle('folded', value);
  assistant.inert = value;
  assistant.setAttribute('aria-hidden', String(value));
  if (value) { toggleHistory(false); closeFloating(); }
  $('reopen').hidden = !value;
}

$('collapse').onclick = () => { fold(true); $('reopen').focus(); };
$('reopen').onclick = () => { fold(false); question.focus(); };
if (matchMedia('(max-width: 730px)').matches) fold(true);

function inline(container, text, pack) {
  for (const part of text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`|\[W?\d+\])/gi)) {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      container.append(inline(element('strong'), part.slice(2, -2), pack));
    } else if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      container.append(element('code', part.slice(1, -1)));
    } else if (part) {
      const code = /^\[(W?\d+)\]$/i.exec(part)?.[1]?.toUpperCase();
      container.append(code && referenceControl(pack, code, true) || document.createTextNode(part));
    }
  }
  return container;
}

function markdown(text, pack) {
  const fragment = document.createDocumentFragment();
  let block;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { block = undefined; continue; }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    const point = /^([-+*]|\d+[.)])\s+(.+)$/.exec(line);
    if (heading) {
      block = undefined;
      fragment.append(inline(element('h' + Math.min(heading[1].length + 3, 6)), heading[2], pack));
    } else if (point) {
      const type = /^\d/.test(point[1]) ? 'ol' : 'ul';
      if (block?.localName !== type) {
        block = element(type);
        fragment.append(block);
      }
      block.append(inline(element('li'), point[2], pack));
    } else if (line.startsWith('>')) {
      if (block?.localName !== 'blockquote') {
        block = element('blockquote');
        if (/^>\s*\*\*核对提醒\*\*/u.test(line)) block.className = 'timeline-conflict';
        fragment.append(block);
      }
      block.append(inline(element('p'), line.replace(/^>\s*/, ''), pack));
    } else if (block?.localName === 'p') {
      block.append(document.createElement('br'));
      inline(block, line, pack);
    } else {
      block = inline(element('p'), line, pack);
      fragment.append(block);
    }
  }
  return fragment;
}

function addTurn(role, text, timestamp) {
  const now = typeof timestamp === 'string' && Number.isFinite(Date.parse(timestamp)) ? new Date(timestamp) : new Date();
  const item = element('article', undefined, 'turn');
  item.dataset.role = role;
  if (timestamp) item.dataset.saved = 'true';
  const time = element('time', dateText(now, true));
  time.dateTime = now.toISOString();
  time.title = dateText(now, true, true);
  const bubble = element('div', text, 'bubble');
  item.append(time, bubble);
  starter.hidden = true;
  transcript.append(item);
  scrollEnd();
  return { item, bubble, timestamp: now.toISOString() };
}

function nearTranscriptEnd() {
  return transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 120;
}

function scrollEnd() {
  transcript.scrollTop = transcript.scrollHeight;
}

const followUps = [
  ['expand', '展开详述'],
  ['outline', '整理成 3 点汇报提纲'],
  ['timeline', '按时间梳理观点变化'],
];

function reference(pack, code) {
  const web = code.startsWith('W');
  const index = Number(code.replace(/^W/, '')) - 1;
  const source = (web ? pack?.web : pack?.local)?.[index];
  if (!source) return null;
  const date = web ? documentDate({ indexedAt: source.date }) : source.documentDate
    ? source.documentDate.slice(5).split('-').map(Number).join('月') + '日'
    : source.demo ? documentDate(source)
    : source.indexedAt ? '入库 ' + documentDate(source) : '原稿日期未知';
  const title = web ? source.title : `《${source.name}》`;
  const url = web ? URL.parse(source.url) : null;
  if (web && (!url || !/^https?:$/.test(url.protocol) || url.username || url.password)) return null;
  return { web, source, title, date, url,
    label: [title, date].filter(Boolean).join(' · ') };
}

function closeFloating(restoreFocus = false) {
  clearTimeout(hoverTimer);
  clearTimeout(leaveTimer);
  if (!floating) return;
  const { anchor, card } = floating;
  floating = undefined;
  anchor.setAttribute('aria-expanded', 'false');
  anchor.removeAttribute('aria-controls');
  card.inert = true;
  card.classList.add('leaving');
  setTimeout(() => card.remove(), reduced ? 0 : 140);
  if (restoreFocus && anchor.isConnected) anchor.focus({ preventScroll: true });
}

function closeAfterLeave() {
  clearTimeout(leaveTimer);
  leaveTimer = setTimeout(() => {
    if (floating?.kind === 'evidence' && !floating.pinned && !floating.card.matches(':hover, :focus-within')) closeFloating();
  }, 180);
}

function showFloating(anchor, card, kind, pinned) {
  closeFloating();
  floating = { anchor, card, kind, pinned };
  card.id = 'floating-' + crypto.randomUUID();
  anchor.setAttribute('aria-expanded', 'true');
  anchor.setAttribute('aria-controls', card.id);
  document.body.append(card);
  const bounds = anchor.getBoundingClientRect();
  const width = card.offsetWidth;
  const height = card.offsetHeight;
  const left = kind === 'evidence' && bounds.left > width + 22 ? bounds.left - width - 8 : bounds.right - width;
  const top = kind === 'evidence' && bounds.left > width + 22 ? bounds.top - 22
    : bounds.bottom + height + 10 > innerHeight ? bounds.top - height - 6 : bounds.bottom + 6;
  card.style.left = Math.max(10, Math.min(left, innerWidth - width - 10)) + 'px';
  card.style.top = Math.max(10, Math.min(top, innerHeight - height - 10)) + 'px';
  card.addEventListener('pointerenter', () => clearTimeout(leaveTimer));
  card.addEventListener('pointerleave', closeAfterLeave);
}

document.addEventListener('pointerdown', event => {
  clearTimeout(hoverTimer);
  if (floating && !floating.anchor.contains(event.target) && !floating.card.contains(event.target)) closeFloating();
}, { signal: lifetime.signal });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && floating) {
    event.stopPropagation();
    closeFloating(true);
  }
}, { capture: true, signal: lifetime.signal });
window.addEventListener('resize', () => closeFloating(), { signal: lifetime.signal });
transcript.addEventListener('scroll', () => closeFloating(), { signal: lifetime.signal });

function originalExcerpt(source) {
  const text = [...(typeof source.excerpt === 'string' ? source.excerpt : '')];
  const passage = element('p', undefined, 'evidence-excerpt');
  if (!text.length) {
    passage.textContent = '这条历史引用没有保存摘录，可打开原件核对。';
    return passage;
  }
  let end = 0;
  const highlights = Array.isArray(source.highlights) ? source.highlights : [];
  for (const range of highlights) {
    if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isInteger)) continue;
    const [start, stop] = range;
    if (start < end || stop <= start || stop > text.length) continue;
    passage.append(text.slice(end, start).join(''), element('mark', text.slice(start, stop).join('')));
    end = stop;
  }
  passage.append(text.slice(end).join(''));
  return passage;
}

function showEvidence(anchor, entry, pinned) {
  if (!anchor.isConnected) return;
  if (floating?.anchor === anchor) {
    floating.pinned ||= pinned;
    if (pinned) floating.card.focus({ preventScroll: true });
    return;
  }
  focusDocument(entry.source);
  const card = element('section', undefined, 'answer-popover evidence-card glass');
  card.tabIndex = -1;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', '原话证据');
  card.append(element('h3', entry.label), originalExcerpt(entry.source));
  if (embedded) {
    const status = element('span', undefined, 'bridge-status');
    status.setAttribute('role', 'status');
    const open = button('打开原件', async () => {
      open.disabled = true;
      status.textContent = '';
      try { await desktopAction('open', { id: entry.source.id }); }
      catch (error) { status.textContent = error.message; }
      finally { open.disabled = false; }
    }, 'evidence-open');
    open.append(icon('diagonal'));
    const footer = element('div', undefined, 'evidence-action');
    footer.append(open, status);
    card.append(footer);
  }
  showFloating(anchor, card, 'evidence', pinned);
  if (pinned) card.focus({ preventScroll: true });
}

function referenceControl(pack, code, compact) {
  const entry = reference(pack, code);
  if (!entry) return null;
  const { web, source, title, date, url, label } = entry;
  const type = web ? 'web' : 'local';
  const className = compact ? `citation citation--${type}` : `reference-row reference-row--${type}`;
  const control = web ? element('a', undefined, className) : button('', () => showEvidence(control, entry, true), className);
  if (web) {
    control.href = url.href;
    control.target = '_blank';
    control.rel = 'noopener noreferrer';
    control.title = label;
  } else {
    control.setAttribute('aria-haspopup', 'dialog');
    control.setAttribute('aria-expanded', 'false');
    if (compact) {
      control.addEventListener('pointerenter', event => {
        if (event.pointerType === 'touch') return;
        clearTimeout(hoverTimer);
        clearTimeout(leaveTimer);
        hoverTimer = setTimeout(() => showEvidence(control, entry, false), 250);
      });
      control.addEventListener('pointerleave', () => {
        clearTimeout(hoverTimer);
        if (floating?.anchor === control) closeAfterLeave();
      });
    }
  }
  control.setAttribute('aria-label', `${web ? '打开网页' : '查看原话并定位星图'} [${code}] ${label}`);
  if (compact) control.textContent = code;
  else control.append(element('span', code, 'reference-index'), element('span', title, 'reference-title'),
    ...(date ? [element('span', date, 'reference-date')] : []));
  return control;
}

function citedReferences(answer, pack) {
  const explicit = [...answer.matchAll(/\[(W?\d+)\]/gi)].map(match => match[1].toUpperCase());
  const older = (pack?.local ?? []).flatMap((source, index) => answer.includes(source.name) ? [String(index + 1)] : []);
  return [...new Set([...explicit, ...older])].filter(code => reference(pack, code));
}

function copyableAnswer(answer, pack) {
  const citations = citedReferences(answer, pack).flatMap(code => {
    const entry = reference(pack, code);
    return entry ? [`[${code}] ${entry.label}${entry.url ? '\n' + entry.url.href : ''}`] : [];
  });
  const clean = answer.replace(/^#{1,6}\s+/gm, '').replace(/\*\*|\x60/g, '').trim();
  return citations.length ? `${clean}\n\n参考来源\n${citations.join('\n')}` : clean;
}

const writingDestinations = [
  ['scholar-doc', '📄 去写发言稿 / 报告'],
  ['scholar-ppt', '📊 去做汇报 PPT'],
  ['scholar-paper', '✍️ 去写论文 / 改稿'],
];

function transferControl(answer, pack) {
  const trigger = button('带去写稿', () => {
    if (floating?.anchor === trigger) { closeFloating(true); return; }
    const menu = element('div', undefined, 'answer-popover transfer-menu glass');
    menu.setAttribute('role', 'group');
    menu.setAttribute('aria-label', '选择写作任务');
    const status = element('p', undefined, 'bridge-status');
    status.setAttribute('role', 'status');
    const references = citedReferences(answer, pack).map(code => reference(pack, code)).filter(source => source && !source.web);
    const brief = answer.replace(/^\s*(?:#{1,6} |>\s*)/gm, '').replace(/\*\*|\x60|\[W?\d+\]/gi, '').trim();
    const draft = '简报要点\n' + brief.slice(0, 9300)
      + (references.length ? '\n\n引用资料\n' + references.map(source => '- ' + source.label).join('\n') : '');
    const choices = writingDestinations.map(([task, label]) => button(label, async () => {
      for (const choice of choices) choice.disabled = true;
      status.textContent = '正在打开主工作台…';
      try { await desktopAction('transfer', { task, draft: draft.slice(0, 12_000) }); }
      catch (error) {
        status.textContent = error.message;
        for (const choice of choices) choice.disabled = false;
      }
    }, 'transfer-option'));
    menu.append(...choices, status);
    showFloating(trigger, menu, 'transfer', true);
    choices[0].focus({ preventScroll: true });
  }, 'reference-transfer');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.append(icon('diagonal'));
  return trigger;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const active = document.activeElement;
    const field = document.createElement('textarea');
    field.className = 'clipboard-buffer';
    field.value = text;
    document.body.append(field);
    field.select();
    try { return document.execCommand('copy'); }
    catch { return false; }
    finally { field.remove(); active?.focus({ preventScroll: true }); }
  }
}

function renderAssistant(reply, record) {
  const { answer, pack } = record;
  reply.bubble.replaceChildren(markdown(answer, pack));
  const notice = reply.item.querySelector('.scope-notice');
  if (pack?.scopeExpanded && !notice) {
    reply.bubble.before(element('p', '已自动为您扩展至全库检索', 'scope-notice'));
  }
  if (pack?.webRequested && !pack.web?.length) {
    const message = pack.webStatus === 'unavailable' ? '联网搜索暂不可用。' : '本次未检索到高度相关的最新公开网页。';
    reply.item.append(element('p', message, 'web-notice'));
  }

  const cited = citedReferences(answer, pack);
  const codes = cited.length ? cited : [...(pack?.local ?? []).map((_, i) => String(i + 1)),
    ...(pack?.web ?? []).map((_, i) => `W${i + 1}`)].filter(code => reference(pack, code));
  const web = codes.filter(code => code.startsWith('W')).length;
  const local = codes.length - web;
  const counts = [local && `参考 ${local} 份资料`, web && `${web} 条网文`].filter(Boolean);
  const row = element('div', undefined, 'reference-bar glass');
  const drawer = element('div', undefined, 'reference-drawer');
  if (counts.length) {
    const list = element('div', undefined, 'reference-list');
    list.id = 'references-' + crypto.randomUUID();
    list.setAttribute('aria-label', '本轮参考来源');
    list.inert = true;
    const toggle = button('', () => {
      const open = drawer.toggleAttribute('data-open');
      toggle.setAttribute('aria-expanded', String(open));
      list.inert = !open;
    }, 'reference-toggle');
    toggle.setAttribute('aria-controls', list.id);
    toggle.setAttribute('aria-expanded', 'false');
    toggle.append(icon('books'), element('span', counts.join(' · ')), icon('chevron'));
    row.append(toggle);
    list.append(...codes.map(code => referenceControl(pack, code, false)).filter(Boolean));
    drawer.append(list);
  } else {
    const label = element('span', undefined, 'reference-empty');
    label.append(icon('books'), document.createTextNode('本轮暂无参考来源'));
    row.append(label);
  }
  const copy = button('', async () => {
    const ok = await copyText(copyableAnswer(answer, pack));
    copy.replaceChildren(icon(ok ? 'check' : 'copy'));
    copy.title = ok ? '已复制' : '复制失败，可选中正文复制';
    status.textContent = copy.title;
    if (ok) setTimeout(() => {
      copy.replaceChildren(icon('copy'));
      copy.title = '复制';
      status.textContent = '';
    }, 1700);
  }, 'reference-copy');
  copy.title = '复制';
  copy.setAttribute('aria-label', '复制回答');
  copy.append(icon('copy'));
  const status = element('span', undefined, 'clipboard-buffer');
  status.setAttribute('role', 'status');
  row.append(copy, status);
  if (embedded) row.append(transferControl(answer, pack));
  reply.item.append(row, drawer);

  const actions = element('div', undefined, 'follow-ups');
  actions.setAttribute('aria-label', '继续研读');
  for (const [kind, label] of followUps) {
    const shortcut = button(label, () => void sendQuestion({ kind, label, parent: record }), 'follow-up');
    shortcut.title = label;
    shortcut.disabled = Boolean(running);
    actions.append(shortcut);
  }
  reply.item.append(actions);
}

function renderSending(sending) {
  $('send').disabled = sending || lifetime.signal.aborted;
  $('use-web').disabled = sending || lifetime.signal.aborted;
  $('use-library').disabled = sending || lifetime.signal.aborted;
  for (const action of transcript.querySelectorAll('.follow-up')) action.disabled = sending || lifetime.signal.aborted;
  question.disabled = lifetime.signal.aborted;
  transcript.setAttribute('aria-busy', sending);
}

async function sendQuestion(shortcut) {
  const text = shortcut?.label ?? question.value.trim();
  if (!text || running || lifetime.signal.aborted) return;
  if (!shortcut) question.value = '';
  if (shortcut?.kind === 'timeline') $('use-library').checked = true;
  const allowWeb = $('use-web').checked;
  const library = $('use-library').checked;
  const controller = new AbortController();
  running = controller;
  renderSending(true);
  const priorSelection = selected;
  const parent = shortcut?.parent;
  const topic = parent?.topic ?? parent?.question;
  const focusNode = library ? (parent ? parent.focusNode : nodesById.get(selected)?.focus) : undefined;
  const scope = JSON.stringify(focusNode ?? null);
  const parentIndex = parent ? turns.indexOf(parent) : turns.length - 1;
  const history = parentIndex >= 0 ? turns.slice(0, parentIndex + 1) : parent ? [parent] : [];
  const past = history.filter(turn => (allowWeb || !turn.web) && (library || !turn.library)
    && JSON.stringify(turn.focusNode ?? null) === scope).slice(-4)
    .flatMap(turn => [
      { role: 'user', text: turn.question.slice(0, 1800), focusNode: turn.focusNode },
      { role: 'assistant', text: turn.answer.slice(0, 1800), focusNode: turn.focusNode },
    ]);
  const sent = addTurn('user', text);
  const reply = addTurn('assistant', '正在查阅资料…');
  reply.bubble.classList.add('streaming');
  let full = '';
  let sources;
  let done = false;
  const signal = AbortSignal.any([lifetime.signal, controller.signal]);
  try {
    const response = await request('/graph-chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ question: text, library, web: allowWeb, focusNode, history: past, action: shortcut?.kind, topic }),
    });
    for await (const update of events(response)) {
      if (update.kind === 'sources') {
        sources = update;
        if (update.scopeExpanded && !parent && selected === priorSelection) clearFocus();
        if (!full) reply.bubble.textContent = '正在整理回答…';
      } else if (update.kind === 'text') {
        const follow = nearTranscriptEnd();
        full += update.text;
        reply.bubble.textContent = full;
        if (follow) scrollEnd();
      } else if (update.kind === 'done') done = true;
      else if (update.kind === 'disabled') stop();
      else if (update.kind === 'error') throw new Error(update.error);
    }
    signal.throwIfAborted();
    if (!done || !full.trim()) throw new Error('回答中断，请重试。');
    reply.bubble.classList.remove('streaming');
    const record = { question: text, answer: full.slice(0, 15_000), web: allowWeb, library,
      focusNode: sources?.scopeExpanded ? undefined : focusNode, topic,
      questionAt: sent.timestamp, answerAt: reply.timestamp, pack: sources };
    turns.push(record);
    const follow = nearTranscriptEnd();
    renderAssistant(reply, record);
    if (turns.length > maxTurns) turns.shift();
    saveConversation();
    if (follow) scrollEnd();
  } catch (error) {
    if (!signal.aborted) {
      const follow = nearTranscriptEnd();
      reply.bubble.classList.remove('streaming');
      reply.bubble.replaceChildren(...(full.trim() ? [markdown(full, sources)] : []), element('p', error.message, 'notice'));
      if (!shortcut && !question.value) question.value = text;
      if (follow) scrollEnd();
    }
  } finally {
    if (running === controller) {
      running = undefined;
      renderSending(false);
    }
  }
}

function clearConversation() {
  closeFloating();
  running?.abort();
  running = undefined;
  turns.length = 0;
  transcript.replaceChildren(starter);
  starter.hidden = false;
  question.value = '';
  renderSending(false);
}

$('composer').onsubmit = event => { event.preventDefault(); void sendQuestion(); };
question.onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    void sendQuestion();
  }
};
starter.querySelectorAll('button').forEach(preset => preset.addEventListener('click', () => {
  question.value = preset.textContent.trim();
  if (preset.dataset.preset === 'web') $('use-web').checked = true;
  question.focus();
}));

function stop() {
  if (lifetime.signal.aborted) return;
  lifetime.abort();
  clearTimeout(refreshTimer);
  clearConversation();
  toggleHistory(false);
  historyToggle.disabled = true;
  $('history-title').textContent = '星图已关闭';
  $('new-conversation').disabled = true;
  nodes = [];
  nodesById.clear();
  documents.clear();
  neighbors.clear();
  results.replaceChildren();
  results.hidden = true;
  search.disabled = true;
  search.value = '';
  clearFocus();
  $('details').replaceChildren();
  graph.dispose();
  $('totals').textContent = '已断开';
  setEmpty('星图已关闭', '请从桌面资料库重新打开知识星图。', true);
  try { sessionStorage.removeItem('scholar-studio-access'); } catch { /* Storage is optional. */ }
}

async function listen() {
  try {
    for await (const status of events(await request('/status'))) if (status.kind === 'disabled') break;
  } catch { /* The server closes this connection on plugin disposal. */ }
  stop();
}

if (token || embedded) {
  void refresh();
  void listen();
  synchronizeHistory();
} else stop();
window.addEventListener('pagehide', () => {
  lifetime.abort();
  clearTimeout(refreshTimer);
  graph.dispose();
});
