import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { scholarModel } from './model-settings-host.js';
import { atDeadline, searchWeb } from './studio-search.js';
import { briefInstruction, extendedInstruction, followUpActions, formatBrief, longAnswer,
  redactInternal, studioRole } from './studio-brief.js';
import { createStudioSessions, selectedNode } from './studio-sessions.js';
import { filterFocus } from './studio-topics.js';
import { chronologicalEvidence, timelineAnswer, timelineInstruction, timelineQuery } from './studio-timeline.js';

const root = '/graph-studio';
const api = root + '/api';
const nativeRoot = '/api/dsh-scholar-studio';
const maxSessionBody = 2_000_000;
const questionPaths = new Set([api + '/graph-chat', '/api/graph-chat', api + '/ask']);
const staticFiles = new Map([
  [root, ['index.html', 'text/html; charset=utf-8']],
  [root + '/studio.css', ['studio.css', 'text/css; charset=utf-8']],
  [root + '/studio.js', ['studio.js', 'text/javascript; charset=utf-8']],
  [root + '/nebula.js', ['nebula.js', 'text/javascript; charset=utf-8']],
  [root + '/force-graph.min.js', ['force-graph.min.js', 'text/javascript; charset=utf-8']],
]);
const headers = {
  'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin', 'Cross-Origin-Opener-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

const rewriteInstruction = `将用户的问题改写成 1～2 个公共网页搜索短语，优先政府、文旅主管部门、权威媒体和学术来源。使用空格分隔专业词，中文话题优先用中文。如用户给出年份或地区，请保留。省略人名以外的个人信息、资料标题、内部内容和口语。只返回 JSON 字符串数组，每项 3～8 个关键词，不写解释、网址或搜索运算符。`;

function send(response, status, body) {
  response.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

async function readJson(request, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.byteLength;
    if (size > limit) throw new Error('Body exceeds limit');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function input(request) {
  const value = await readJson(request, 62_000);
  const question = typeof value?.question === 'string' ? value.question.trim() : '';
  if (!question || question.length > 2400 || typeof value.library !== 'boolean' || typeof value.web !== 'boolean') {
    throw new Error('Invalid question');
  }
  const history = Array.isArray(value.history) ? value.history.slice(-8).filter(turn =>
    ['user', 'assistant'].includes(turn?.role) && typeof turn.text === 'string') : [];
  const focusNode = selectedNode(value.focusNode);
  const action = value.action ?? null;
  const related = typeof value.topic === 'string' ? value.topic.trim() : '';
  if (action !== null && (followUpActions.get(action) !== question || !related || related.length > 2400)) {
    throw new Error('Invalid follow-up question');
  }
  const chronologicalTopic = timelineQuery(question, action, related, history);
  const topic = chronologicalTopic ?? (action ? related : question);
  return { question, topic, action, timeline: chronologicalTopic !== null, library: value.library, web: value.web || action === 'verify', history,
    focusNode: value.library ? focusNode : null };
}

function dateLabel(source) {
  const value = source.documentDate ?? (source.demo ? source.indexedAt : null);
  const date = new Date(typeof value === 'number' && value < 10_000_000_000 ? value * 1000 : value ?? NaN);
  if (!Number.isFinite(date.getTime())) return '原稿日期未知';
  return new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', timeZone: 'Asia/Singapore' }).format(date);
}

function inScope(turn, focusNode) {
  if (!focusNode) return true;
  return (focusNode.id && turn.focusNode?.id === focusNode.id)
    || (focusNode.cluster && turn.focusNode?.cluster === focusNode.cluster);
}

function messageList(selection, query, focus, evidence, local, web) {
  const sources = local.map((source, i) => `[${i + 1}] 《${source.name}》 · ${dateLabel(source)}${source.demo ? '（资料性质：示例）' : ''}`).join('\n');
  const external = web.map((item, i) => `[W${i + 1}] ${item.title}\n${item.publication} ${item.date?.slice(0, 10) ?? ''}\n${item.summary}\n${item.url}`).join('\n\n');
  const scope = focus ? `聚焦 ${focus.name}。只用选中星点的本轮资料作为库内依据。`
    : query.library ? '全库研读。' : '本轮关闭资料库。';
  const webDetails = !query.web ? '本轮未开启联网搜索。'
    : web.length ? external : '没有通过相关性筛选的网页。';
  const request = query.action ? `${query.question}\n续问主题：${query.topic}` : query.question;
  const actionHint = query.action === 'outline' ? '\n按口头汇报顺序写三条，先讲判断，再讲依据和下一步。'
    : query.action === 'verify' ? '\n用公开政策核查这个主题的已有观点，指出可核实的变化和留待核对之处。' : '';
  const latest = `【教授本轮问题】\n${request}${actionHint}\n\n【本轮只读范围】\n${scope}\n\n【库内来源及原文】\n${sources || '本轮无可引用证据'}\n${redactInternal(evidence?.context || '')}\n\n【联网公开证据】\n${webDetails}`;
  const history = query.scopeExpanded ? [] : query.history.filter(turn => inScope(turn, query.focusNode));
  return [...history.map(turn => ({ role: turn.role,
    ...(turn.role === 'assistant' ? { id: randomUUID(), source: { kind: 'model', provider: selection.provider, model: selection.model } } : {}),
    content: [{ type: 'text', text: redactInternal(turn.text.slice(0, 1800)).replace(/\[W?\d+\]/gi, '') }] })),
  { role: 'user', content: [{ type: 'text', text: latest }] }];
}

export async function fastModel(ctx, selection, signal) {
  const meta = await ctx.llm.resolveModelInfo?.(selection.provider, selection.model, signal);
  const off = meta?.reasoning?.efforts?.find(effort => /^(off|none)$/i.test(effort.id));
  return off ? { ...selection, reasoningEffort: off.id } : selection;
}

async function collectText(ctx, options, onText) {
  let text = '';
  for await (const chunk of ctx.llm.stream(options)) {
    options.signal.throwIfAborted();
    if (chunk.type === 'text-delta') {
      const delta = chunk.text.slice(0, 15_000 - text.length);
      text += delta;
      onText?.(delta);
      if (text.length >= 15_000) break;
    }
    if (chunk.type === 'finish' && chunk.reason === 'error') throw new Error('Model failed');
  }
  return text.slice(0, 15_000);
}

async function briefReply(ctx, selection, messages, local, web, webCheck, signal) {
  const webRequirement = web.length ? '\n已有通过筛选的网页。至少单列一条由网页直接支持的要点，refs 中必须标明对应的 W 编号；该条不混用本地编号。还有库内资料时，另列一条库内观点并给本地编号。' : '';
  const options = { ...selection, system: studioRole + '\n' + briefInstruction + webRequirement, messages,
    maxTokens: 890, temperature: .25, signal };
  const raw = await collectText(ctx, options);
  const primary = formatBrief(raw, local, web, webCheck);
  if (primary.meetsTarget) return primary.text;

  const revision = { role: 'user', content: [{ type: 'text',
    text: `请把上一稿重排为约 170～190 字的有效 JSON 简报。核心结论 55～73 字，三条要点每条 32～38 字，保留有依据的角标。只写现有证据能支持的内容，禁止复述内部记号或全文文件名。待修订草稿如下：\n${raw.slice(0, 1400)}` }] };
  const repairedRaw = await atDeadline(deadline => collectText(ctx, {
    ...options, messages: [...messages, revision], signal: deadline,
  }), signal, 12_000).catch(() => '');
  signal.throwIfAborted();
  const repaired = formatBrief(repairedRaw, local, web, webCheck);
  if (repaired.usable) return repaired.text;
  if (primary.usable) return primary.text;
  if (web.length) {
    for (const attempt of [repairedRaw, raw]) {
      const verified = formatBrief(attempt, local, web, webCheck, true);
      if (verified.usable) return verified.text;
    }
  }
  return '';
}

function startEvents(response) {
  response.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' });
  response.flushHeaders();
}

function event(response, kind, data = {}) {
  if (!response.destroyed && !response.writableEnded) response.write(`data: ${JSON.stringify({ kind, ...data })}\n\n`);
}

function authorized(request, token, address) {
  const { origin, authorization, 'sec-fetch-site': site } = request.headers;
  if ((origin && origin !== address) || (site && !['same-origin', 'none'].includes(site))) return false;
  if (typeof authorization !== 'string' || !/^Bearer [a-f0-9]{64}$/.test(authorization)) return false;
  return timingSafeEqual(Buffer.from(authorization.slice(7), 'hex'), token);
}

export function installStudio(ctx, read, home) {
  const lifetime = new AbortController();
  const token = randomBytes(32);
  const watchers = new Set();
  const sessions = home ? createStudioSessions(home) : null;
  let address;
  let inFlight = 0;

  async function studioData(request, response) {
    const path = request.url.slice(api.length);
    if (request.method === 'GET' && path === '/sessions') {
      return send(response, 200, { records: await sessions?.list() ?? [] });
    }
    if (request.method !== 'POST') return send(response, 404, { error: '接口不可用。' });
    if (request.headers['content-type']?.split(';', 1)[0] !== 'application/json') {
      return send(response, 415, { error: '请求格式有误。' });
    }
    let body;
    try { body = await readJson(request, path === '/sessions/save' ? maxSessionBody : 2048); }
    catch { return send(response, 400, { error: '请求内容有误。' }); }
    if (path === '/demo/clear') {
      if (body?.confirm !== true) return send(response, 400, { error: '请先确认清空演示资料。' });
      const result = await read.clearDemo?.(lifetime.signal);
      return result?.status === 200 ? send(response, 200, result.data)
        : send(response, result?.status ?? 503, { error: result?.data?.detail ?? '暂时无法清空演示资料，请稍后重试。' });
    }
    if (!sessions) return send(response, 503, { error: '历史记录暂时不可用。' });
    try {
      if (path === '/sessions/remove') return send(response, 200, { removed: await sessions.remove(body?.id) });
      return send(response, 200, { record: await sessions.save(body) });
    } catch (error) {
      if (error instanceof TypeError) return send(response, 400, { error: '会话数据格式有误。' });
      throw error;
    }
  }

  async function ask(request, response) {
    const type = request.headers['content-type']?.split(';', 1)[0];
    if (type !== 'application/json') return send(response, 415, { error: '请求格式有误。' });
    if (inFlight >= 3) return send(response, 429, { error: '助手正忙，请等当前回答完成。' });
    const disconnected = new AbortController();
    response.once('close', () => disconnected.abort());
    const signal = AbortSignal.any([lifetime.signal, disconnected.signal, AbortSignal.timeout(120_000)]);
    inFlight++;
    try {
      const requestData = await input(request).catch(() => null);
      if (!requestData) return send(response, 400, { error: '请输入 2400 字以内的问题，并确认选中的星点有效。' });
      startEvents(response);
      const selection = scholarModel(ctx, 'research');
      const expandedAnswer = !requestData.timeline && longAnswer(requestData.question, requestData.action);
      const quick = expandedAnswer && !requestData.web ? null
        : atDeadline(deadline => fastModel(ctx, selection, deadline), signal, 1000).catch(() => selection);
      const topicScope = requestData.focusNode
        ? filterFocus(requestData.topic, requestData.focusNode,
          await atDeadline(deadline => read.graph(deadline), signal, 1500).catch(() => null))
        : { focusNode: null, focusTopic: null, expanded: false };
      const query = { ...requestData, focusNode: topicScope.focusNode, scopeExpanded: topicScope.expanded };
      const [evidence, search] = await Promise.all([
        query.library ? read.context(query.topic, signal, query.focusNode, query.timeline).catch(() => null) : null,
        query.web ? searchWeb(query.topic, signal, {
          official: ctx.get?.('web'), provider: selection.provider, focusTopic: topicScope.focusTopic,
          rewrite: async (question, deadline) => collectText(ctx, {
            ...await quick, signal: deadline, maxTokens: 180, temperature: .1, system: rewriteInstruction,
            messages: [{ role: 'user', content: [{ type: 'text', text: question }] }],
          }),
        })
          .catch(() => ({ status: 'unavailable', sources: [] })) : { status: 'off', sources: [] },
      ]);
      signal.throwIfAborted();
      if (query.focusNode && !evidence?.focus) {
        event(response, 'error', { error: evidence?.staleFocus
          ? '当前星点已不在星图中，请重新选择。' : '暂时无法读取当前星系资料，请稍后重试。' });
        return;
      }
      const chronology = query.timeline ? chronologicalEvidence(evidence) : null;
      const local = chronology?.local ?? evidence?.citations ?? [];
      const focus = evidence?.focus ?? null;
      const localStatus = !query.library ? 'off' : !evidence ? 'unavailable' : local.length ? 'ready' : 'empty';
      event(response, 'sources', { local, web: search.sources, webRequested: query.web, focus, localStatus,
        webStatus: search.status, scopeExpanded: query.scopeExpanded, mode: chronology ? 'timeline' : expandedAnswer ? 'expanded' : 'brief' });
      if (chronology) {
        let text = !query.library ? '开启「基于星图资料」即可按原稿日期核查观点变化。'
          : '当前范围缺少至少两份日期不同且相关的资料，暂时无法比较早期和近期观点。';
        if (chronology.comparable) {
          const result = await collectText(ctx, {
            ...await quick, system: studioRole + '\n' + timelineInstruction, maxTokens: 980, temperature: .15, signal,
            messages: [{ role: 'user', content: [{ type: 'text', text: JSON.stringify({
              question: query.question, topic: query.topic, sourcePassages: chronology.evidence,
            }) }] }],
          });
          text = timelineAnswer(result, local) ?? '本轮资料未形成可核实的早期与近期对比。可指定一个指标或一组旧稿再问。';
        }
        event(response, 'text', { text });
      } else if (expandedAnswer) {
        const messages = messageList(selection, query, focus, evidence, local, search.sources);
        const text = await collectText(ctx, { ...selection, system: studioRole + '\n' + extendedInstruction, messages,
          maxTokens: 3500, signal }, delta => event(response, 'text', { text: delta }));
        if (!text.trim()) throw new Error('Empty answer');
      } else {
        const messages = messageList(selection, query, focus, evidence, local, search.sources);
        const text = await briefReply(ctx, await quick, messages, local, search.sources, query.web, signal);
        if (!text) return event(response, 'error', { error: '这一轮未能形成完整简报，可重试或缩小研读范围。' });
        event(response, 'text', { text });
      }
      event(response, 'done');
    } catch {
      if (!response.headersSent) send(response, 503, { error: '研读助手暂时不可用。' });
      else event(response, lifetime.signal.aborted ? 'disabled' : 'error', { error: '回答暂时中断，请稍后重试。' });
    } finally {
      if (!response.writableEnded) response.end();
      inFlight--;
    }
  }

  ctx.connection.fetch.register({ path: '/api/dsh-scholar-library/studio', methods: ['GET'],
    fetch() {
      if (!address || lifetime.signal.aborted) return Response.json({ error: '星图正在准备，请稍后重试。' }, { status: 503 });
      return Response.json({ url: address + root + '#' + token.toString('hex') }, { headers: { 'Cache-Control': 'no-store' } });
    } });

  const embeddedPages = [...staticFiles.keys()].map(path => [path === root ? nativeRoot + root : nativeRoot + path.slice(root.length), 'GET', path]);
  const embeddedApi = [['/graph', 'GET'], ['/status', 'GET'], ['/ask', 'POST'], ['/graph-chat', 'POST'], ['/sessions', 'GET'],
    ['/sessions/save', 'POST'], ['/sessions/remove', 'POST'], ['/demo/clear', 'POST']].map(([path, method]) =>
    [nativeRoot + '/api' + path, method, api + path]);
  for (const [path, method, target] of [...embeddedPages, ...embeddedApi]) {
    ctx.connection.fetch.register({ path, methods: [method], requestBody: 'buffered', async fetch(request) {
      if (!address || lifetime.signal.aborted) return Response.json({ error: '星图正在准备，请稍后重试。' }, { status: 503 });
      const contentType = request.headers.get('content-type');
      if (method === 'POST' && contentType?.split(';', 1)[0] !== 'application/json') {
        return Response.json({ error: '请求格式有误。' }, { status: 415 });
      }
      const body = method === 'POST' ? await request.text() : undefined;
      const limit = target === api + '/sessions/save' ? maxSessionBody : 62_000;
      if (body !== undefined && Buffer.byteLength(body) > limit) return new Response(null, { status: 413 });
      try {
        const response = await fetch(address + target, { method, body,
          signal: AbortSignal.any([lifetime.signal, request.signal]),
          headers: { Authorization: 'Bearer ' + token.toString('hex'), ...(contentType ? { 'Content-Type': contentType } : {}) } });
        const responseHeaders = new Headers(response.headers);
        for (const name of ['connection', 'keep-alive', 'transfer-encoding', 'content-length']) responseHeaders.delete(name);
        if (target === root) {
          responseHeaders.set('Content-Security-Policy', headers['Content-Security-Policy'].replace("frame-ancestors 'none'", "frame-ancestors 'self'"));
          responseHeaders.set('X-Frame-Options', 'SAMEORIGIN');
          responseHeaders.delete('Cross-Origin-Opener-Policy');
          const html = (await response.text()).replaceAll(root + '/', nativeRoot + '/');
          return new Response(html, { status: response.status, headers: responseHeaders });
        }
        return new Response(response.body, { status: response.status, headers: responseHeaders });
      } catch {
        return Response.json({ error: '星图暂时不可用，请返回后重试。' }, { status: 503 });
      }
    } });
  }

  ctx.effect(() => {
    const assets = new Map([...staticFiles].map(([path, [file, type]]) => [path, {
      type, body: readFile(new URL('./studio/' + file, import.meta.url)).catch(() => null),
    }]));
    const server = createServer(async (request, response) => {
      try {
        if (!address || request.headers.host !== new URL(address).host || lifetime.signal.aborted) {
          return send(response, 403, { error: '星图已关闭。' });
        }
        const asset = assets.get(request.url);
        if (request.method === 'GET' && asset) {
          const body = await asset.body;
          if (!body) return send(response, 404, { error: '页面资源暂不可用。' });
          response.writeHead(200, { ...headers, 'Content-Type': asset.type });
          return response.end(body);
        }
        if (!authorized(request, token, address)) return send(response, 401, { error: '请从桌面资料库重新打开星图。' });
        if (request.method === 'GET' && request.url === api + '/graph') {
          const graph = await read.graph(lifetime.signal);
          return send(response, 200, graph);
        }
        if (request.method === 'GET' && request.url === api + '/status' && watchers.size < 20) {
          startEvents(response);
          event(response, 'active');
          watchers.add(response);
          response.once('close', () => watchers.delete(response));
          return;
        }
        if (request.method === 'POST' && questionPaths.has(request.url)) return await ask(request, response);
        if ((request.method === 'GET' && request.url === api + '/sessions') || (request.method === 'POST'
          && [api + '/sessions/save', api + '/sessions/remove', api + '/demo/clear'].includes(request.url))) {
          return await studioData(request, response);
        }
        return send(response, 404, { error: '星图仅提供读取和研读接口。' });
      } catch {
        if (!response.headersSent) send(response, 503, { error: '星图暂时不可用。' });
        else if (!response.writableEnded) response.end();
      }
    });
    server.requestTimeout = 15_000;
    server.headersTimeout = 12_000;
    server.maxHeadersCount = 32;
    server.on('error', () => { address = undefined; });
    server.listen(0, '127.0.0.1', () => {
      if (!lifetime.signal.aborted) address = 'http://127.0.0.1:' + server.address().port;
    });
    return () => {
      lifetime.abort();
      address = undefined;
      for (const response of watchers) {
        event(response, 'disabled');
        response.end();
      }
      watchers.clear();
      server.close();
      const deadline = setTimeout(() => server.closeAllConnections(), 500);
      deadline.unref();
    };
  }, 'Scholar read-only graph studio');
}
