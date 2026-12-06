import { createHash, randomBytes } from 'node:crypto';

const endpoint = '/api/dsh-scholar-model-settings';
const namespace = 'llm-pi-ai';
const routes = Object.freeze({ main: 'scholar-office-main', graph: 'scholar-office-graph', vision: 'scholar-office-vision' });
const labels = { main: '办公主模型', graph: '图谱抽取', vision: '视觉识别' };
const roles = Object.keys(routes);
const managedRef = /^DSH_SCHOLAR_MODEL_[A-F0-9]{24}$/u;
const contentType = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const sampleImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR42u3NQQEAMAgEoHO5TW0CS8wfFKDSk0svxwQCgUAgEAgEAsEvC+MgAa53Sx2tAAAAAElFTkSuQmCC';

class ModelSettingsError extends Error {}

function answer(body, status = 200) {
  return Response.json(body, { status, headers: contentType });
}

function normalizedUrl(value) {
  try {
    const url = new URL(value);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((!loopback && url.protocol !== 'https:') || !['https:', 'http:'].includes(url.protocol)
      || url.username || url.password || url.search || url.hash) return '';
    const path = url.pathname.replace(/\/+$/u, '').replace(/\/chat\/completions$/u, '').replace(/\/+$/u, '');
    return url.origin + path;
  } catch { return ''; }
}

function setting(ctx, name = namespace) {
  return ctx.settings.describe({ redactSecrets: true }).find(row => row.ns === name);
}

function nativeProfile(ctx, provider) {
  const entry = ctx.llm.listConfigurableProviders().find(row => row.provider === provider);
  if (!entry) return {};
  let profile = setting(ctx, entry.settingsNs)?.value;
  for (const field of entry.settingsPath) profile = profile?.[field];
  return { ...profile, env: entry.nativeAuth?.env ?? [] };
}

async function describeModel(ctx, selection, profile) {
  if (!selection?.provider || !selection?.model) return { url: '', model: '', hasKey: false, image: false };
  const details = profile ?? nativeProfile(ctx, selection.provider);
  const ref = typeof details.apiKeyEnv === 'string' ? details.apiKeyEnv : details.env?.[0];
  const [key, model] = await Promise.all([
    ref ? ctx.credentials.describe(ref).catch(() => null) : null,
    ctx.llm.resolveModelInfo(selection.provider, selection.model).catch(() => null),
  ]);
  return { url: normalizedUrl(details.baseURL), model: selection.model, hasKey: key?.configured === true,
    image: model?.inputModalities?.includes('image') === true, ref, routable: !!model };
}

async function describe(ctx) {
  const main = ctx.agentDefaultModel.currentSelection();
  const profiles = setting(ctx)?.value?.providers ?? {};
  const [current, graph, vision] = await Promise.all([
    describeModel(ctx, main, profiles[main.provider]),
    describeModel(ctx, roleSelection(profiles, 'graph'), profiles[routes.graph]),
    describeModel(ctx, roleSelection(profiles, 'vision'), profiles[routes.vision]),
  ]);
  const account = main.provider === 'deepseek-account';
  const anonymousLocal = ['http://127.0.0.1', 'http://localhost', 'http://[::1]'].some(url =>
    current.url === url || current.url.startsWith(url + ':') || current.url.startsWith(url + '/'));
  const ready = current.routable === true && (account || anonymousLocal || !current.ref || current.hasKey);
  const view = ({ url, model, hasKey, image }) => ({ url, model, hasKey, image });
  return { ready, account, main: view(current), graph: view(graph), vision: view(vision) };
}

function roleSelection(profiles, role) {
  const provider = routes[role];
  const model = profiles?.[provider]?.models?.[0]?.id;
  return model ? { provider, model } : undefined;
}

/** Every new extraction or edit reads the live route. An optional vision route is used only with image evidence. */
export function scholarModel(ctx, role, hasImages = false) {
  const main = ctx.agentDefaultModel.currentSelection();
  if (role !== 'graph' && !(role === 'canvas' && hasImages)) return main;
  const profiles = ctx.get('settings') ? setting(ctx)?.value?.providers : undefined;
  return roleSelection(profiles, role === 'graph' ? 'graph' : 'vision') ?? main;
}

async function prepare(ctx, choices) {
  const selection = ctx.agentDefaultModel.currentSelection();
  const providers = setting(ctx)?.value?.providers ?? {};
  const main = providers[selection.provider] ?? nativeProfile(ctx, selection.provider);
  const candidate = {};
  for (const role of roles) {
    if (role !== 'main' && choices?.[role]?.enabled !== true) continue;
    const draft = choices?.[role];
    const url = typeof draft?.url === 'string' && draft.url.length <= 2048 ? normalizedUrl(draft.url.trim()) : '';
    const model = typeof draft?.model === 'string' ? draft.model.trim() : '';
    if (!url) throw new ModelSettingsError(`${labels[role]}的接口地址无效。请填写完整的 HTTPS 地址，本机服务可使用 HTTP。`);
    if (!model || model.length > 160 || /[\s\u0000-\u001f\u007f]/u.test(model)) {
      throw new ModelSettingsError(`请填写有效的${labels[role]}名称。`);
    }
    const old = role === 'main' ? main : providers[routes[role]];
    const oldUrl = normalizedUrl(old?.baseURL);
    const reference = oldUrl === url ? old?.apiKeyEnv ?? old?.env?.[0] : undefined;
    const keyInput = typeof draft?.key === 'string' ? draft.key.trim() : '';
    if (keyInput.length > 2048 || (keyInput && !/^[\x21-\x7E]+$/u.test(keyInput))) {
      throw new ModelSettingsError(`${labels[role]}的密钥格式不正确，请检查复制时是否混入空格或换行。`);
    }
    const saved = !keyInput && reference ? (await ctx.credentials.resolve(reference))?.value : undefined;
    const borrowed = role !== 'main' && candidate.main.url === url ? candidate.main.key : undefined;
    const key = keyInput || saved || borrowed || '';
    const host = new URL(url).hostname;
    if (!key && !['localhost', '127.0.0.1', '[::1]'].includes(host)) {
      throw new ModelSettingsError(`请填写${labels[role]}的 API 密钥。`);
    }
    const previous = oldUrl === url && old.api === 'openai-completions' ? old : undefined;
    const previousModel = previous?.models?.find(item => item.id === model);
    const maxTokensField = previousModel?.compat?.maxTokensField ?? previous?.compat?.maxTokensField
      ?? (/(?:^|\/)(?:gpt-5|o[1-9])(?:[-.]|$)/iu.test(model) ? 'max_completion_tokens' : 'max_tokens');
    candidate[role] = { url, model, key, maxTokensField, previous, previousModel,
      reasoningEffort: role === 'main' && selection.model === model && previous ? selection.reasoningEffort : undefined,
      image: role === 'vision' || (role === 'main' && draft?.image === true) };
  }
  return candidate;
}

async function probe(role, route, signal) {
  const start = performance.now();
  const timeout = AbortSignal.timeout(18_000);
  const label = `${labels[role]}：`;
  const image = role === 'vision';
  let response;
  try {
    response = await fetch(route.url + '/chat/completions', {
      method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, timeout]),
      headers: { 'content-type': 'application/json', ...(route.key ? { authorization: 'Bearer ' + route.key } : {}) },
      body: JSON.stringify({ model: route.model, stream: true, [route.maxTokensField]: image ? 128 : 64, messages: [{ role: 'user',
        content: image ? [{ type: 'text', text: 'Reply OK if you received the image.' },
          { type: 'image_url', image_url: { url: sampleImage } }] : 'Reply OK.' }] }),
    });
  } catch {
    throw new ModelSettingsError(label + (timeout.aborted ? '接口响应超时，请稍后重试。' : '接口地址无法访问，请检查地址与网络。'));
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    const message = { 400: '模型未接受测试请求，请核对模型名称和它是否支持所选的文字或图片功能。',
      401: '密钥无效，请检查是否复制完整。', 402: '该账号余额不足或需要开通服务。',
      403: '当前密钥无权使用此模型。', 404: '找不到接口或模型，请核对地址和模型名称。',
      429: '服务正在限流，请稍后重试或检查额度。' }[response.status];
    throw new ModelSettingsError(label + (message ?? '模型服务暂时不可用，请稍后重试。'));
  }
  let responded = false;
  try {
    if (response.headers.get('content-type')?.includes('text/event-stream')) responded = await readProbeEvents(response);
    else {
      const result = await readSmallJson(response, 128 * 1024);
      responded = !result?.error && result?.choices?.[0]?.message?.role === 'assistant';
    }
  } catch {
    if (timeout.aborted) throw new ModelSettingsError(label + '接口响应超时，请稍后重试。');
  }
  if (!responded) {
    throw new ModelSettingsError(label + '接口没有返回可识别的对话结果。');
  }
  return Math.round(performance.now() - start);
}

async function readProbeEvents(response) {
  const reader = response.body?.getReader();
  if (!reader) return false;
  const decoder = new TextDecoder();
  let pending = '';
  let length = 0;
  let assistant = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return false;
      length += value.byteLength;
      if (length > 128 * 1024) return false;
      const lines = (pending + decoder.decode(value, { stream: true })).split('\n');
      pending = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return false;
        if (!data) continue;
        const message = JSON.parse(data);
        if (message.error) return false;
        for (const choice of message.choices ?? []) {
          const delta = choice.delta;
          if (delta?.role === 'assistant') assistant = true;
          if (typeof delta?.content === 'string' && delta.content.trim()) return true;
          if (assistant && (choice.finish_reason === 'stop' || choice.finish_reason === 'length')) return true;
        }
      }
    }
  } finally { await reader.cancel().catch(() => {}); }
}

async function readSmallJson(message, limit) {
  const reader = message.body?.getReader();
  if (!reader) throw new Error('Missing JSON body');
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) throw new Error('Body exceeds limit');
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks, length).toString('utf8'));
  } finally { await reader.cancel().catch(() => {}); }
}

async function save(ctx, candidate, signal) {
  const current = setting(ctx);
  if (!current) throw new ModelSettingsError('当前版本的模型配置服务不可用。');
  const previous = current.value?.providers ?? {};
  const previousSelection = ctx.agentDefaultModel.currentSelection();
  const added = [];
  const updates = [];
  const restore = [];
  const retired = [];
  let updated = false;
  try {
    for (const role of roles) {
      const provider = routes[role];
      const before = previous[provider];
      const next = candidate[role];
      if (!before && !next) continue;
      const path = ['providers', provider];
      restore.push(before ? { op: 'set', path, value: before } : { op: 'unset', path });
      if (managedRef.test(before?.apiKeyEnv ?? '')) retired.push(before.apiKeyEnv);
      if (!next) { updates.push({ op: 'unset', path }); continue; }
      const ref = next.key ? 'DSH_SCHOLAR_MODEL_' + randomBytes(12).toString('hex').toUpperCase() : '';
      if (ref) {
        await ctx.credentials.set(ref, next.key);
        added.push(ref);
      }
      const previousFields = next.previous ? { ...next.previous } : {};
      delete previousFields.apiKeyEnv;
      updates.push({ op: 'set', path, value: { ...previousFields, displayName: labels[role], api: 'openai-completions', baseURL: next.url,
        ...(ref ? { apiKeyEnv: ref } : {}), compat: { ...previousFields.compat, maxTokensField: next.maxTokensField },
        models: [{ ...next.previousModel, id: next.model, input: next.image ? ['text', 'image'] : ['text'] }] } });
    }
    signal.throwIfAborted();
    await ctx.settings.mutate(namespace, updates, current.revision);
    updated = true;
    await Promise.all(roles.filter(role => candidate[role]).map(role =>
      ctx.llm.resolveModelInfo(routes[role], candidate[role].model, signal)));
    signal.throwIfAborted();
    await ctx.agentDefaultModel.saveSelection({ provider: routes.main, model: candidate.main.model,
      ...(candidate.main.reasoningEffort === undefined ? {} : { reasoningEffort: candidate.main.reasoningEffort }) });
    const selected = ctx.agentDefaultModel.currentSelection();
    if (selected.provider !== routes.main || selected.model !== candidate.main.model) throw new Error('Default model was not updated');
  } catch (error) {
    if (updated) {
      try {
        await ctx.settings.mutate(namespace, restore, setting(ctx)?.revision);
        await ctx.agentDefaultModel.saveSelection(previousSelection);
      } catch { throw new ModelSettingsError('设置未能完整同步，请打开原生模型设置核对当前连接。'); }
    }
    await Promise.allSettled(added.map(ref => ctx.credentials.unset(ref)));
    if (/overridden by a home patch or command-line overlay/u.test(error?.message ?? '')) {
      throw new ModelSettingsError('当前模型由启动配置固定。请将本实例的模型配置迁移到桌面配置后重试。现有连接已保留。');
    }
    throw error;
  }
  const retained = Object.values(setting(ctx)?.value?.providers ?? {}).map(profile => profile.apiKeyEnv);
  await Promise.allSettled(retired.filter(ref => !retained.includes(ref)).map(ref => ctx.credentials.unset(ref)));
}

export function installModelSettings(ctx) {
  const lifetime = new AbortController();
  let recent;
  let checking = false;
  ctx.effect(() => () => { lifetime.abort(); recent = undefined; }, '学者模式：清理模型连通测试');
  // The official Connection host restricts registered fetch routes to an owner peer.
  ctx.connection.fetch.register({ path: endpoint, methods: ['GET', 'POST'], requestBody: 'buffered', async fetch(request) {
    if (lifetime.signal.aborted) return answer({ error: '学者办公模式已关闭。' }, 410);
    if (request.headers.get('sec-fetch-site') === 'cross-site') return answer({ error: '请在学者工作台中打开此设置。' }, 403);
    if (request.method === 'GET') {
      try { return answer(await describe(ctx)); }
      catch { return answer({ error: '暂时无法读取模型设置，请稍后重试。' }, 503); }
    }
    if (request.headers.get('content-type')?.split(';', 1)[0] !== 'application/json') {
      return answer({ error: '无法读取本次设置。' }, 415);
    }
    if (checking) return answer({ error: '正在处理上一次设置，请稍候。' }, 409);
    const signal = AbortSignal.any([lifetime.signal, request.signal]);
    checking = true;
    try {
      const body = await readSmallJson(request, 32 * 1024);
      if (!['test', 'save'].includes(body?.action)) return answer({ error: '无法识别本次操作。' }, 400);
      const candidate = await prepare(ctx, body.choices);
      const fingerprint = createHash('sha256').update(JSON.stringify(candidate)).digest('hex');
      const reusable = body.action === 'save' && recent?.fingerprint === fingerprint && recent.until > Date.now();
      const latency = reusable ? recent.latency : Object.fromEntries(await Promise.all(Object.entries(candidate)
        .map(async ([role, route]) => [role, await probe(role, route, signal)])));
      signal.throwIfAborted();
      if (body.action === 'test') {
        recent = { fingerprint, latency, until: Date.now() + 120_000 };
        return answer({ latency });
      }
      await save(ctx, candidate, signal);
      recent = undefined;
      return answer({ latency, saved: true, settings: await describe(ctx) });
    } catch (error) {
      return error instanceof ModelSettingsError ? answer({ error: error.message }, 422)
        : answer({ error: '模型设置未更新，请检查填写内容后再试。' }, 409);
    } finally { checking = false; }
  } });
}
