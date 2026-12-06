import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const MAX_SESSIONS = 24;
const MAX_TURNS = 12;
const MAX_DELETIONS = 2048;
const MAX_FILE_BYTES = 64_000_000;
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SOURCE_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const GRAPH_NODE_ID = /^(?:doc-|(?:demo-)?ent-)[a-f0-9]{64}$/;
const SOURCE_STATUS = new Set(['off', 'ready', 'empty', 'unavailable']);
const queues = new Map();

function requiredText(value, limit) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    throw new TypeError('Invalid session text');
  }
  return value;
}

function checkedId(id) {
  if (typeof id !== 'string' || !SESSION_ID.test(id)) throw new TypeError('Invalid session ID');
  return id;
}

function timestamp(value) {
  const time = typeof value === 'string' && value.length <= 40 ? Date.parse(value) : NaN;
  if (!Number.isFinite(time)) throw new TypeError('Invalid session timestamp');
  return new Date(time).toISOString();
}

function optionalTimestamp(value) {
  return value == null ? null : timestamp(value);
}

export function selectedNode(value) {
  if (value == null) return null;
  if (typeof value?.id === 'string' && GRAPH_NODE_ID.test(value.id) && value.cluster == null) return { id: value.id };
  if (typeof value?.cluster === 'string' && value.cluster.trim() === value.cluster && value.cluster.length > 0
      && value.cluster.length <= 160 && !/[\u0000-\u001f]/u.test(value.cluster) && value.id == null) {
    return { cluster: value.cluster };
  }
  throw new TypeError('Invalid focus');
}

function documentSource(source) {
  if (typeof source?.id !== 'string' || !SOURCE_ID.test(source.id)) throw new TypeError('Invalid document source');
  const excerpt = typeof source.excerpt === 'string' ? [...source.excerpt].slice(0, 180).join('') : '';
  const length = [...excerpt].length;
  const highlights = Array.isArray(source.highlights) ? source.highlights.slice(0, 10).filter(range =>
    Array.isArray(range) && range.length === 2 && range.every(Number.isInteger)
    && range[0] >= 0 && range[1] > range[0] && range[1] <= length) : [];
  return {
    id: source.id, name: requiredText(source.name, 512), indexedAt: optionalTimestamp(source.indexedAt),
    mtime: Number.isFinite(source.mtime) ? source.mtime : optionalTimestamp(source.mtime),
    ...(Number.isInteger(source.hits) && source.hits >= 0 ? { hits: source.hits } : {}),
    ...(source.demo === true ? { demo: true } : {}),
    ...(typeof source.documentDate === 'string' && /^20\d\d-\d\d-\d\d$/.test(source.documentDate)
        && Number.isFinite(Date.parse(source.documentDate)) ? { documentDate: source.documentDate } : {}),
    ...(excerpt ? { excerpt, highlights } : {}),
  };
}

function webSource(source) {
  const url = URL.parse(requiredText(source?.url, 4096));
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new TypeError('Invalid web source');
  }
  return {
    url: url.href, title: requiredText(source.title, 512), date: optionalTimestamp(source.date),
    publication: typeof source.publication === 'string' ? source.publication.slice(0, 128) : '',
    summary: typeof source.summary === 'string' ? source.summary.slice(0, 512) : '',
  };
}

function sourcePack(pack) {
  if (pack == null) return undefined;
  if (!Array.isArray(pack.local) || !Array.isArray(pack.web) || pack.local.length > 16 || pack.web.length > 5) {
    throw new TypeError('Invalid session sources');
  }
  const focus = selectedNode(pack.focus);
  return {
    local: pack.local.map(documentSource), web: pack.web.map(webSource), webRequested: pack.webRequested === true,
    ...(SOURCE_STATUS.has(pack.localStatus) ? { localStatus: pack.localStatus } : {}),
    ...(SOURCE_STATUS.has(pack.webStatus) ? { webStatus: pack.webStatus } : {}),
    ...(pack.scopeExpanded === true ? { scopeExpanded: true } : {}),
    ...(focus ? { focus: { ...focus, name: requiredText(pack.focus.name, 512) } } : {}),
  };
}

function turn(record) {
  return {
    question: requiredText(record?.question, 2400), answer: requiredText(record.answer, 15_000),
    questionAt: timestamp(record.questionAt), answerAt: timestamp(record.answerAt),
    library: record.library === true, web: record.web === true,
    pack: sourcePack(record.pack),
    ...(record.focusNode ? { focusNode: selectedNode(record.focusNode) } : {}),
    ...(record.topic ? { topic: requiredText(record.topic, 2400) } : {}),
  };
}

function session(record) {
  if (!Array.isArray(record?.turns) || !record.turns.length || record.turns.length > MAX_TURNS) {
    throw new TypeError('Invalid session turns');
  }
  return {
    id: checkedId(record.id), title: requiredText(record.title, 128).trim(),
    updatedAt: timestamp(record.updatedAt), turns: record.turns.map(turn),
  };
}

function ordered(records) {
  return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
}

async function privateDirectory(home, create) {
  const directory = join(await realpath(home), 'scholar-studio');
  if (create) {
    await mkdir(directory, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
  }
  const info = await lstat(directory).catch(error => {
    if (error.code === 'ENOENT' && !create) return null;
    throw error;
  });
  if (!info) return null;
  if (!info.isDirectory() || info.isSymbolicLink() || await realpath(directory) !== directory) {
    throw new Error('Unsafe studio session directory');
  }
  return directory;
}

async function stateAt(directory) {
  if (!directory) return { sessions: [], deleted: [] };
  const path = join(directory, 'sessions.json');
  const info = await lstat(path).catch(error => { if (error.code !== 'ENOENT') throw error; });
  if (!info) return { sessions: [], deleted: [] };
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || await realpath(path) !== path) {
    throw new Error('Unsafe studio session file');
  }
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  let state;
  try {
    const opened = await file.stat();
    if (!opened.isFile() || opened.ino !== info.ino || opened.dev !== info.dev || opened.size > MAX_FILE_BYTES) {
      throw new Error('Invalid studio session file');
    }
    state = JSON.parse(await file.readFile('utf8'));
  } finally {
    await file.close();
  }
  if (state?.version !== 1 || !Array.isArray(state.sessions) || state.sessions.length > MAX_SESSIONS
    || !Array.isArray(state.deleted) || state.deleted.length > MAX_DELETIONS) {
    throw new Error('Invalid studio session data');
  }
  return { sessions: ordered(state.sessions.map(session)), deleted: state.deleted.map(checkedId) };
}

async function persist(directory, state) {
  const temporary = join(directory, `.sessions-${randomUUID()}.tmp`);
  const data = JSON.stringify({ version: 1, ...state });
  if (Buffer.byteLength(data) > MAX_FILE_BYTES) throw new Error('Studio session storage limit exceeded');
  const file = await open(temporary, 'wx', 0o600);
  try {
    try {
      await file.writeFile(data, 'utf8');
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, join(directory, 'sessions.json'));
  } finally {
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

function serialize(home, operation) {
  const pending = (queues.get(home) ?? Promise.resolve()).then(operation);
  const settled = pending.then(() => {}, () => {});
  queues.set(home, settled);
  void settled.then(() => { if (queues.get(home) === settled) queues.delete(home); });
  return pending;
}

export function createStudioSessions(home) {
  const scope = resolve(home);
  return {
    list() {
      return serialize(scope, async () => (await stateAt(await privateDirectory(scope, false))).sessions);
    },
    async save(record) {
      const next = session(record);
      return serialize(scope, async () => {
        const directory = await privateDirectory(scope, true);
        const state = await stateAt(directory);
        if (state.deleted.includes(next.id)) return null;
        const previous = state.sessions.find(item => item.id === next.id);
        if (previous && previous.updatedAt >= next.updatedAt) return previous;
        state.sessions = ordered([next, ...state.sessions.filter(item => item.id !== next.id)]).slice(0, MAX_SESSIONS);
        if (!state.sessions.includes(next)) return null;
        await persist(directory, state);
        return next;
      });
    },
    async remove(value) {
      const id = checkedId(value);
      return serialize(scope, async () => {
        const directory = await privateDirectory(scope, true);
        const state = await stateAt(directory);
        const existed = state.sessions.some(item => item.id === id);
        if (state.deleted.includes(id)) return false;
        state.sessions = state.sessions.filter(item => item.id !== id);
        state.deleted = [...state.deleted, id].slice(-MAX_DELETIONS);
        await persist(directory, state);
        return existed;
      });
    },
  };
}
