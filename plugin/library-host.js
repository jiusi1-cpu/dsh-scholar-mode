import { spawn } from 'node:child_process';
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { createWriteStream, constants } from 'node:fs';
import { access, copyFile, link, lstat, mkdir, open, readFile, realpath, unlink } from 'node:fs/promises';
import { createServer, request as sendHttp } from 'node:http';
import { basename, extname, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { fastModel, installStudio } from './studio-host.js';
import { scholarModel } from './model-settings-host.js';
import { atDeadline } from './studio-search.js';

const worker = fileURLToPath(new URL('./rag/service.py', import.meta.url));
const bootstrap = fileURLToPath(new URL('./rag/bootstrap.cjs', import.meta.url));
const requirements = new URL('./rag/requirements.txt', import.meta.url);
export const libraryApi = '/api/dsh-scholar-library';
const maxFileBytes = 100 * 1024 * 1024;
const maxRelayBytes = 1_000_000;
const fileTypes = new Set(['.pdf', '.doc', '.docx', '.pptx', '.xlsx', '.md', '.txt', '.png', '.jpg', '.jpeg']);
const wordOleHeader = Buffer.from('d0cf11e0a1b11ae1', 'hex');

function json(value, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function canonicalFolder(path, create = false) {
  if (create) await mkdir(path, { recursive: true });
  const stat = await lstat(path);
  const target = await realpath(path);
  if (!stat.isDirectory() || stat.isSymbolicLink() || relative(path, target) !== '') {
    throw new Error('Unsafe library directory');
  }
  return target;
}

function validName(name) {
  return typeof name === 'string' && !!name && name.length <= 220 && !name.startsWith('.')
    && !/[<>:"/\\|?*\u0000-\u001f]/u.test(name) && basename(name) === name
    && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(name)
    && fileTypes.has(extname(name).toLowerCase());
}

async function openDocument(library, name) {
  if (!validName(name)) return null;
  const path = join(library, name);
  const entry = await lstat(path).catch(() => null);
  if (!entry?.isFile() || entry.isSymbolicLink()) return null;
  const canonical = await realpath(path);
  return relative(path, canonical) === '' ? canonical : null;
}

async function openLibraryEntry(library, item) {
  if (!item?.relativePath) return item ? openDocument(library, item.name) : null;
  const [category, name, ...rest] = item.relativePath.split('/');
  if (rest.length || name !== item.name || !category || category.startsWith('.') ||
      /[<>:"\\|?*\u0000-\u001f]/u.test(category)) return null;
  return openDocument(await canonicalFolder(join(library, category)), name);
}

async function importFile(library, request, lifetime) {
  const name = decodeURIComponent(request.headers.get('x-dsh-scholar-file') ?? '');
  if (!validName(name) || !request.body) return json({ error: '请选择支持格式的资料，文件名不能包含路径。' }, 400);
  if (Number(request.headers.get('content-length')) > maxFileBytes) return json({ error: '单个文件不能超过 100 MB。' }, 413);
  await canonicalFolder(library);
  const index = await canonicalFolder(join(library, '.lightrag_index'), true);
  const staging = await canonicalFolder(join(index, '.incoming'), true);
  if (process.platform === 'win32') {
    // The leading dot hides this directory elsewhere; Windows uses a separate attribute.
    hideWindowsDirectory(index);
  }
  const pending = join(staging, randomUUID() + '.part');
  const target = join(library, name);
  const signal = AbortSignal.any([lifetime, request.signal]);
  let bytes = 0;
  const counter = new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.byteLength;
      if (bytes > maxFileBytes) callback(Object.assign(new Error('File too large'), { code: 'LIMIT' }));
      else callback(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(request.body), counter, createWriteStream(pending, { flags: 'wx', mode: 0o600 }), { signal });
    if (!bytes) return json({ error: '空文件无法加入资料库。' }, 400);
    if (extname(name).toLowerCase() === '.doc') {
      const staged = await open(pending, 'r');
      try {
        const header = Buffer.alloc(wordOleHeader.length);
        const { bytesRead } = await staged.read(header, 0, header.length, 0);
        if (bytesRead !== header.length || !header.equals(wordOleHeader)) {
          return json({ error: '这个文件不是 Word 97–2003 文档。请核对原件或另存为 DOCX。' }, 400);
        }
      } finally { await staged.close(); }
    }
    await canonicalFolder(library);
    signal.throwIfAborted();
    try {
      await link(pending, target);
    } catch (error) {
      if (!['ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'EXDEV'].includes(error.code)) throw error;
      await copyFile(pending, target, constants.COPYFILE_EXCL);
    }
    return json({ name }, 201);
  } catch (error) {
    if (error.code === 'EEXIST') return json({ error: '资料库已有同名文档，原件已保留。请给新文件换个名字。' }, 409);
    if (error.code === 'LIMIT') return json({ error: '单个文件不能超过 100 MB。' }, 413);
    throw error;
  } finally {
    await unlink(pending).catch(() => {});
  }
}

function hideWindowsDirectory(path) {
  const root = process.env.SystemRoot;
  if (!root) return;
  const child = spawn(join(root, 'System32', 'attrib.exe'), ['+h', path], { stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
}

async function relayBody(request) {
  const pieces = [];
  let size = 0;
  for await (const part of request) {
    size += part.byteLength;
    if (size > maxRelayBytes) throw new Error('Request too large');
    pieces.push(part);
  }
  return JSON.parse(Buffer.concat(pieces).toString('utf8'));
}

function modelMessages(messages, selection) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 64) throw new Error('Invalid messages');
  const system = [];
  const history = [];
  for (const item of messages) {
    if (typeof item?.content !== 'string') throw new Error('Only text messages are supported');
    if (item.role === 'system' || item.role === 'developer') {
      system.push(item.content);
    } else if (item.role === 'user') {
      history.push({ role: 'user', content: [{ type: 'text', text: item.content }] });
    } else if (item.role === 'assistant') {
      history.push({ id: randomUUID(), role: 'assistant', source: { kind: 'model',
        provider: selection.provider, model: selection.model }, content: [{ type: 'text', text: item.content }] });
    } else {
      throw new Error('Invalid message role');
    }
  }
  if (history.length === 0) throw new Error('A user message is required');
  return { history, system: system.join('\n\n') };
}

async function modelRelay(ctx, token, lifetime) {
  const server = createServer(async (request, response) => {
    response.setHeader('content-type', 'application/json');
    if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
      response.writeHead(404).end();
      return;
    }
    if (request.headers.authorization !== 'Bearer ' + token) {
      response.writeHead(401).end();
      return;
    }
    const disconnected = new AbortController();
    response.once('close', () => {
      if (!response.writableEnded) disconnected.abort();
    });
    const signal = AbortSignal.any([lifetime, disconnected.signal, AbortSignal.timeout(120_000)]);
    try {
      const body = await relayBody(request);
      const current = scholarModel(ctx, 'graph');
      const selection = await atDeadline(deadline => fastModel(ctx, current, deadline), signal, 1000)
        .catch(() => current);
      const { history, system } = modelMessages(body.messages, selection);
      const maxTokens = Number.isInteger(body.max_tokens) ? Math.min(Math.max(body.max_tokens, 1), 12_000) : undefined;
      let text = '';
      let finish;
      for await (const chunk of ctx.llm.stream({
        ...selection, system, messages: history, maxTokens, signal,
      })) {
        if (chunk.type === 'text-delta') text += chunk.text;
        if (chunk.type === 'finish') finish = chunk.reason;
      }
      if (!text.trim() || finish === 'error') throw new Error('Model did not return text');
      response.end(JSON.stringify({
        id: randomUUID(), object: 'chat.completion', created: Math.floor(Date.now() / 1000), model: selection.model,
        choices: [{ index: 0, message: { role: 'assistant', content: text },
          finish_reason: finish === 'length' ? 'length' : 'stop' }],
      }));
    } catch {
      if (!response.destroyed) response.writeHead(502).end(JSON.stringify({
        error: { message: '当前模型未能提取资料内容。请检查模型连接后重试。' },
      }));
    }
  });
  server.requestTimeout = 125_000;
  await new Promise((ready, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', ready);
  });
  return {
    base: 'http://127.0.0.1:' + server.address().port + '/v1',
    close() {
      server.closeAllConnections();
      return new Promise(done => server.close(done));
    },
  };
}

function waitExit(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(child.exitCode);
  return new Promise(resolveExit => {
    child.once('exit', resolveExit);
    child.once('error', () => resolveExit(1));
  });
}

function localRequest(port, token, path, { method = 'GET', body, signal } = {}) {
  return new Promise((complete, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const outgoing = sendHttp({
      hostname: '127.0.0.1', port, path, method, signal, agent: false,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
        ...(payload === undefined ? {} : { 'Content-Length': Buffer.byteLength(payload) }) },
    }, async incoming => {
      try {
        const pieces = [];
        let size = 0;
        for await (const part of incoming) {
          size += part.byteLength;
          if (size > 4_000_000) throw new Error('Library response too large');
          pieces.push(part);
        }
        complete({ status: incoming.statusCode, data: JSON.parse(Buffer.concat(pieces).toString('utf8')) });
      } catch (error) {
        reject(error);
      }
    });
    outgoing.once('error', reject);
    outgoing.end(payload);
  });
}

async function readyPort(child) {
  const lines = createInterface({ input: child.stdout });
  let deadline;
  try {
    return await new Promise((ready, fail) => {
      const leave = () => fail(new Error('Knowledge engine exited before startup'));
      child.once('exit', leave);
      child.once('error', leave);
      deadline = setTimeout(leave, 25_000);
      deadline.unref();
      lines.on('line', line => {
        try {
          const message = JSON.parse(line);
          if (message.type === 'scholar-rag-ready' && Number.isInteger(message.port)
            && message.port > 0 && message.port < 65536) ready(message.port);
        } catch { /* Only the structured readiness message is observed. */ }
      });
    });
  } finally {
    clearTimeout(deadline);
    lines.close();
    child.stdout.resume();
  }
}

function privateEnvironment() {
  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (/API[_-]?KEY|TOKEN|PASSWORD|CREDENTIAL|^PYTHONPATH$/iu.test(name)) delete env[name];
  }
  return env;
}

class Engine {
  #ctx;
  #library;
  #runtime;
  #demo;
  #token = randomBytes(32).toString('hex');
  #lifetime = new AbortController();
  #starting;
  #restarting;
  #preparing;
  #worker;
  #relay;
  #port;
  #offline = false;

  constructor(ctx, library, home) {
    this.#ctx = ctx;
    this.#library = library;
    this.#runtime = resolve(process.env.SCHOLAR_RAG_RUNTIME || join(home, 'scholar-rag'));
    this.#demo = join(home, 'scholar-demo');
  }

  get signal() { return this.#lifetime.signal; }

  get unavailable() {
    return { state: this.#offline ? 'offline' : 'starting', documents: [],
      ...(this.#offline ? { error: '知识引擎暂未就绪，请点击状态重试。' } : {}) };
  }

  start() {
    if (this.signal.aborted || this.#starting || this.#port) return;
    this.#offline = false;
    this.#starting = this.#launch().catch(async () => {
      this.#offline = true;
      this.#worker?.kill();
      if (this.#relay) await this.#relay.close();
      this.#relay = undefined;
    }).finally(() => { this.#starting = undefined; });
  }

  async #launch() {
    await canonicalFolder(this.#library);
    const index = await canonicalFolder(join(this.#library, '.lightrag_index'), true);
    if (process.platform === 'win32') hideWindowsDirectory(index);
    await canonicalFolder(this.#runtime, true);
    const python = join(this.#runtime, 'venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
    const marker = join(this.#runtime, 'ready.json');
    const fingerprint = createHash('sha256').update(await readFile(requirements)).digest('hex');
    const installed = await readFile(marker, 'utf8').then(text => {
      const ready = JSON.parse(text);
      return ready.version === 1 && ready.fingerprint === fingerprint;
    }).catch(() => false);
    if (!installed || !await access(python).then(() => true, () => false)) {
      const env = privateEnvironment();
      const primary = env.DSH_PRIMARY_RUNTIME || env.DSH_DESKTOP_PRIMARY_RUNTIME_DIR;
      if (!env.SCHOLAR_PYTHON && primary) {
        const bundled = join(primary, 'dependencies', 'python', process.platform === 'win32' ? 'python.exe' : 'bin/python3');
        if (await access(bundled).then(() => true, () => false)) env.SCHOLAR_PYTHON = bundled;
      }
      this.signal.throwIfAborted();
      this.#preparing = spawn(process.execPath, [bootstrap, this.#runtime], {
        windowsHide: true, stdio: 'ignore', env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
      });
      const status = await waitExit(this.#preparing);
      this.#preparing = undefined;
      if (status !== 0) throw new Error('RAG provisioning failed');
    }
    this.signal.throwIfAborted();
    // The worker calls the relay. Its wire model name does not route an extraction.
    const model = 'scholar-graph';
    this.#relay = await modelRelay(this.#ctx, this.#token, this.signal);
    this.signal.throwIfAborted();
    const workerEnv = privateEnvironment();
    delete workerEnv.ELECTRON_RUN_AS_NODE;
    workerEnv.NO_PROXY = workerEnv.no_proxy = '127.0.0.1,localhost';
    const child = spawn(python, ['-B', '-u', worker], {
      cwd: this.#runtime, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...workerEnv, PYTHONUTF8: '1', SCHOLAR_RAG_LIBRARY: this.#library, SCHOLAR_RAG_DEMO: this.#demo,
        SCHOLAR_RAG_TOKEN: this.#token,
        SCHOLAR_RAG_LLM_BASE_URL: this.#relay.base, SCHOLAR_RAG_LLM_MODEL: model,
        SCHOLAR_RAG_LLM_API_KEY: this.#token, SCHOLAR_RAG_MODEL_CACHE: join(this.#runtime, 'model-cache') },
    });
    this.#worker = child;
    child.stderr.resume();
    child.once('exit', () => {
      if (this.#worker !== child) return;
      this.#worker = undefined;
      this.#port = undefined;
      this.#offline = true;
      const relay = this.#relay;
      this.#relay = undefined;
      void relay?.close();
    });
    this.#port = await readyPort(child);
  }

  async request(path, { method = 'GET', body, signal } = {}, timeout = 5000) {
    if (!this.#port) return null;
    const signals = [this.signal, AbortSignal.timeout(timeout)];
    if (signal) signals.push(signal);
    try {
      return await localRequest(this.#port, this.#token, path, { method, body, signal: AbortSignal.any(signals) });
    } catch {
      return null;
    }
  }

  restart() {
    if (this.signal.aborted || this.#restarting) return;
    this.#restarting = this.#closeWorker().finally(() => {
      this.#restarting = undefined;
      this.start();
    });
  }

  async #closeWorker() {
    const child = this.#worker;
    const port = this.#port;
    if (child) {
      if (port) {
        await localRequest(port, this.#token, '/shutdown', { method: 'POST', signal: AbortSignal.timeout(900) }).catch(() => {});
      } else {
        child.kill();
      }
      const force = setTimeout(() => child.kill(), 7000);
      force.unref();
      await waitExit(child);
      clearTimeout(force);
    }
  }

  async stop() {
    this.#lifetime.abort();
    this.#preparing?.kill();
    await (this.#restarting ?? this.#closeWorker());
    await this.#starting;
    const relay = this.#relay;
    this.#relay = undefined;
    if (relay) await relay.close();
  }
}

export function installLibrary(ctx, library, home) {
  const engine = new Engine(ctx, library, home);
  async function resolveDocument(id, signal) {
    const list = await engine.request('/documents', { signal });
    const item = list?.data?.documents?.find(document => document.id === id);
    const folder = item?.demo === true ? await canonicalFolder(join(home, 'scholar-demo', '01_演示资料')) : library;
    return folder && await openLibraryEntry(folder, item);
  }
  ctx.effect(() => {
    engine.start();
    return () => engine.stop();
  }, 'Scholar library engine');
  installStudio(ctx, {
    async graph(signal) {
      const result = await engine.request('/graph', { signal });
      return result?.status === 200 ? result.data : { ...engine.unavailable, nodes: [], links: [] };
    },
    async context(query, signal, focusNode, timeline = false) {
      const body = { query, focusNode, timeline };
      const result = await engine.request('/context', { method: 'POST', body, signal }, focusNode || timeline ? 8500 : 3500);
      if (result?.status === 409) return { staleFocus: true };
      return result?.status === 200 ? result.data : null;
    },
    async clearDemo(signal) {
      return await engine.request('/demo/clear', { method: 'POST', body: {}, signal }, 20_000);
    },
  }, home);
  for (const [path, method] of [
    ['/health', 'GET'], ['/documents', 'GET'], ['/open', 'POST'], ['/upload', 'POST'],
    ['/scan', 'POST'], ['/retry', 'POST'], ['/remove', 'POST'],
  ]) {
    ctx.connection.fetch.register({
      path: libraryApi + path, methods: [method], requestBody: path === '/upload' ? 'streaming' : 'buffered',
      async fetch(request) {
        try {
          if (path === '/upload') {
            const result = await importFile(library, request, engine.signal);
            if (result.ok) {
              void engine.request('/scan', { method: 'POST', body: {} }).then(response => {
                if (!response) engine.start();
              });
            }
            return result;
          }
          const body = method === 'POST' ? await request.json().catch(() => ({})) : undefined;
          if (path === '/open') {
            if (!body.id) return json({ path: await canonicalFolder(library) });
            const target = await resolveDocument(body.id, request.signal);
            return target ? json({ path: target }) : json({ error: '原件已移动或暂时无法打开。' }, 404);
          }
          const result = await engine.request(path, { method, body, signal: request.signal }, path === '/remove' ? 30_000 : 5000);
          if (path === '/scan' && result?.data?.state === 'offline') {
            engine.restart();
            return json({ state: 'starting' }, 202);
          }
          if (result) {
            const data = typeof result.data?.detail === 'string' ? { error: result.data.detail } : result.data;
            return json(data, result.status);
          }
          if (path === '/scan') {
            engine.start();
            return json({ state: 'starting' }, 202);
          }
          if (method === 'GET') return json(engine.unavailable);
          return json({ error: '知识引擎正在启动，请稍后重试。' }, 503);
        } catch {
          return json({ error: '暂时无法访问资料库，请检查办公目录后重试。' }, 409);
        }
      },
    });
  }
  async function retrieve(query, documentId, signal, timeline = false) {
    if (!query.trim()) return null;
    const result = await engine.request('/context', {
      method: 'POST', body: { query: query.slice(0, 2400), timeline, ...(documentId ? { documentId } : {}) }, signal,
    }, timeline ? 8500 : 2200);
    return result?.status === 200 ? result.data : null;
  }
  return { retrieve, resolveDocument, async scan(signal) {
    const scanned = await engine.request('/scan', { method: 'POST', body: {}, signal });
    if (!scanned) engine.start();
    return !!scanned && !['offline', 'starting'].includes(scanned.data?.state);
  } };
}
