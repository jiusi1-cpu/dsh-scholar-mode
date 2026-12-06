import { compactTopic, containsTerm, topicFor } from './studio-topics.js';

const entities = new Map(Object.entries({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }));
const maximumCandidates = 16;
const maximumSources = 5;
const ministry = new URL('https://zwgk.mct.gov.cn/zfxxgkml/');
const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
const filler = /^(?:请|请问|请帮我|帮我|帮|围绕|梳理|整理|展开|详述|详细|主要|核心|结合|对比|比较|相关|关于|对于|这个|主题|观点|建议|要点|列|汇报|提纲|三个|联网|搜索|核查|核对|最新|我的|旧稿|文稿|资料|有没有|过时|时效|哪些|可以|如何|怎样|什么|一下|目前|本次|现有|the|how|does|what|which|for|and|latest|about|explain)$/iu;
const policyContent = /政策|通知|公告|办法|规定|指南|规划|规劃|意见|意見|方案|试点|試點|立项|立項|公报|公報|报告|報告|调研|調研|统计|統計|研究|数据|數據|标准|標準|行业|行業|产业|產業|发展|發展|治理|论坛|研讨|policy|report|research|review|strategy|published|study|initiative/iu;
const noise = /八卦|热搜|網紅帶貨|带货|票务|购票|抢票|明星同款|恋情|婚变|独家爆料|综艺预告|综艺回顾|全程回放|促销|秒杀|限时优惠|下载全集|剧情介绍|在线观看全集|成人影片|色情|porn|celebrity gossip|buy now|coupon/iu;
const showBusiness = /综艺|綜藝|娱乐|娛樂|真人秀|明星|演出预告/u;
const regulatedIndustry = /政策|监管|規管|研究|统计|统计公报|行业报告|立项通知|发展规划/u;

function decode(text) {
  return text.replace(/&(#(?:x[0-9a-f]+|\d+)|[a-z]+);/gi, (match, name) => {
    if (name[0] !== '#') return entities.get(name.toLowerCase()) ?? match;
    const value = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff)
      ? String.fromCodePoint(value) : '';
  });
}

function field(item, name) {
  const value = item.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'))?.[1] ?? '';
  return decode(value.trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1'));
}

function plain(text) {
  return decode(text).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function publicUrl(value, base) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  const url = URL.parse(value, base);
  return url && /^https?:$/.test(url.protocol) && !url.username && !url.password
    && !/^(?:localhost|\d+\.\d+\.\d+\.\d+|\[.*\])$/i.test(url.hostname) && url.hostname.includes('.') ? url : null;
}

function property(attributes, name) {
  const value = attributes.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(["'])(.*?)\\1`, 'i'))?.[2];
  return value == null ? '' : decode(value);
}

function parseFeed(xml) {
  const results = [];
  const seen = new Set();
  for (const [, item] of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const publication = plain(field(item, 'source')).slice(0, 100);
    const title = plain(field(item, 'title')).slice(0, 220);
    const endLabel = ' - ' + publication;
    const href = publicUrl(field(item, 'link'));
    const publisher = publicUrl(property(item.match(/<source\b([^>]*)>/i)?.[1] ?? '', 'url'));
    if (!title || !href || seen.has(href.href) || seen.has(title)) continue;
    const published = Date.parse(field(item, 'pubDate'));
    results.push({ title: publication && title.endsWith(endLabel) ? title.slice(0, -endLabel.length) : title,
      url: href.href, publication, publisher: publisher?.hostname ?? href.hostname,
      summary: plain(field(item, 'description')).slice(0, 480),
      date: Number.isFinite(published) ? new Date(published).toISOString() : null });
    seen.add(href.href);
    seen.add(title);
    if (results.length === maximumCandidates) break;
  }
  return results;
}

async function readPublicText(url, signal, accept) {
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
    redirect: 'error', headers: { Accept: accept } });
  if (!response.ok || !response.body) return null;
  const decoder = new TextDecoder();
  let xml = '';
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > 800_000) return null;
    xml += decoder.decode(chunk, { stream: true });
  }
  xml += decoder.decode();
  return xml;
}

async function readFeed(url, signal) {
  const xml = await readPublicText(url, signal, 'application/rss+xml, application/xml, text/xml');
  return xml && /<rss[\s>]/i.test(xml) ? parseFeed(xml) : null;
}

function officialSources(value) {
  const results = [];
  const seen = new Set();
  for (const source of Array.isArray(value?.sources) ? value.sources : []) {
    const href = publicUrl(source?.url);
    if (!href || seen.has(href.href)) continue;
    const published = Date.parse(source.publishedAt ?? source.date);
    const title = typeof source.title === 'string' ? plain(source.title).slice(0, 220) : '';
    const summary = source.summary || source.snippet;
    if (!title) continue;
    results.push({ title, url: href.href, publication: href.hostname.slice(0, 100), publisher: href.hostname,
      summary: typeof summary === 'string' ? plain(summary).slice(0, 480) : '',
      date: Number.isFinite(published) ? new Date(published).toISOString() : null });
    seen.add(href.href);
    if (results.length === maximumCandidates) break;
  }
  return results;
}

function publicQuestion(question) {
  return question.normalize('NFKC').replace(/《[^》]*》|\bhttps?:\/\/\S+|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, ' ')
    .replace(/[^\s，。！？；、："'“”「」]+\.(?:docx?|md|pdf|pptx?|txt|xlsx?)\b/gi, ' ')
    .replace(/\b\d{7,}\b/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 310);
}

function keywords(text) {
  return [...new Set([...segmenter.segment(text)].filter(unit => unit.isWordLike && unit.segment.length >= 2
    && !filler.test(unit.segment) && !/^\d+$/.test(unit.segment)).map(unit => unit.segment))];
}

export function atDeadline(operation, signal, timeout) {
  const limit = AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
  limit.throwIfAborted();
  return new Promise((resolve, reject) => {
    const cancel = () => reject(limit.reason);
    limit.addEventListener('abort', cancel, { once: true });
    Promise.resolve().then(() => operation(limit)).then(resolve, reject)
      .finally(() => limit.removeEventListener('abort', cancel));
  });
}

function modelQueries(answer, originalTerms, profile) {
  const json = answer.match(/\[[\s\S]*\]/)?.[0];
  if (!json) return [];
  const parsed = JSON.parse(json);
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap(value => {
    if (typeof value !== 'string' || value.length > 84 || !/^[\p{L}\p{N} -]+$/u.test(value)) return [];
    const cleanTokens = value.trim().split(/\s+/).filter(token => token.length > 1 && !filler.test(token));
    if (cleanTokens.length < 2) return [];
    const phrase = [...new Set(cleanTokens)].join(' ');
    const matches = profile ? topicFor(phrase) === profile : originalTerms.some(term => containsTerm(phrase, term));
    return matches && keywords(phrase).length > 1 && !noise.test(phrase) ? [phrase] : [];
  }).slice(0, 2);
}

export async function rewriteSearch(question, focusTopic, signal, rewrite) {
  const clean = publicQuestion(question);
  const terms = keywords(clean);
  const genericCheck = /核查|核对|过时|旧稿/u.test(clean) && !terms.some(term => !/^(?:数据|内容|没有|还有|有无|是否)$/u.test(term));
  const profile = topicFor(clean) ?? focusTopic ?? (genericCheck ? topicFor('公共文化服务') : null);
  if (!profile && !terms.length) return { queries: [], groups: [], official: null };
  const fallback = profile ? profile.queries : [terms.slice(0, 6).join(' ')];
  const cleanedRewrite = rewrite ? await atDeadline(
    deadline => rewrite(clean || profile.name, deadline), signal, 3000,
  ).then(value => modelQueries(value, terms, profile)).catch(() => []) : [];
  signal.throwIfAborted();
  const queries = profile ? [profile.queries[1], cleanedRewrite[0] ?? profile.queries[0]]
    : [...cleanedRewrite, ...fallback];
  return { queries: [...new Set(queries.map(query => query.slice(0, 84)))].slice(0, 2),
    groups: profile?.groups ?? terms.map(term => [term]), official: profile?.official, customTopic: !profile };
}

function authority(host) {
  if (host === 'gov.cn' || host.endsWith('.gov.cn')) return 4;
  if (/\.(?:edu|ac)\.cn$|\.edu$/.test(host)) return 2.6;
  return /(?:^|\.)(?:people\.com\.cn|news\.cn|xinhuanet\.com|cctv\.com|cctv\.cn|chinanews\.com\.cn|ctnews\.com\.cn|cnr\.cn)$/.test(host) ? 2 : 0;
}

function score(source, plan) {
  const { title, summary, publisher } = source;
  const combined = `${title} ${summary}`;
  const matches = (text, group) => group.some(term => containsTerm(text, term));
  const overlap = plan.groups.filter(group => matches(combined, group)).length;
  const anchors = plan.groups.filter(group => matches(title, group)).length;
  const threshold = plan.customTopic ? Math.min(3, plan.groups.length) : plan.groups.length;
  const trusted = authority(publisher);
  if (!anchors || overlap < threshold || noise.test(title) || /(?:^|\.)(?:zhidao\.baidu\.com|baike\.baidu\.com|wikipedia\.org)$/.test(publisher)) return null;
  if (showBusiness.test(title) && !regulatedIndustry.test(title)) return null;
  if (!plan.customTopic && !trusted && !policyContent.test(combined)) return null;
  const titlePolicy = Number(policyContent.test(title));
  const age = source.date ? (Date.now() - Date.parse(source.date)) / 86_400_000 : Infinity;
  const recent = age >= 0 && age < 540 ? 1 - age / 540 : 0;
  return overlap + anchors * 1.4 + trusted * 1.25 + titlePolicy * .75 + recent;
}

export function relevantWebSources(candidates, plan) {
  const best = new Map();
  for (const source of candidates) {
    const relevance = score(source, plan);
    if (relevance == null) continue;
    const key = compactTopic(source.title);
    if (!(best.get(key)?.relevance >= relevance)) best.set(key, { source, relevance });
  }
  const used = new Set();
  return [...best.values()].sort((left, right) => right.relevance - left.relevance).flatMap(({ source }) => {
    if (used.has(source.url)) return [];
    used.add(source.url);
    return [source];
  }).slice(0, maximumSources);
}

function newsUrl(query) {
  const zh = /\p{Script=Han}/u.test(query);
  const news = new URL('https://news.google.com/rss/search');
  news.search = new URLSearchParams({ q: query, hl: zh ? 'zh-CN' : 'en-SG', gl: zh ? 'CN' : 'SG', ceid: zh ? 'CN:zh-Hans' : 'SG:en' });
  return news;
}

function bingUrl(query) {
  const bing = new URL('https://www.bing.com/search');
  bing.search = new URLSearchParams({ q: query, format: 'rss', setlang: /\p{Script=Han}/u.test(query) ? 'zh-hans' : 'en' });
  return bing;
}

async function ministrySources(url, signal) {
  const text = await readPublicText(url, signal, 'text/html');
  if (!text || text.length < 1000) return null;
  const entries = [];
  for (const [, attrs] of text.matchAll(/<a\b([^>]+)>/gi)) {
    const href = publicUrl(property(attrs, 'href'), url);
    const title = plain(property(attrs, 'title')).slice(0, 220);
    const date = href?.pathname.match(/\/t(20\d\d)(\d\d)(\d\d)_\d+\.s?html?$/);
    if (!title || !date || href.origin !== ministry.origin) continue;
    const published = `${date[1]}-${date[2]}-${date[3]}T00:00:00.000Z`;
    if (!Number.isFinite(Date.parse(published))) continue;
    entries.push({ title, url: href.href, publication: '文化和旅游部', publisher: href.hostname,
      summary: '', date: published });
  }
  return entries;
}

async function readMinistryAbstract(source, signal) {
  const link = new URL(source.url);
  if (source.publisher !== ministry.hostname || link.origin !== ministry.origin || !link.pathname.startsWith(ministry.pathname)) return source;
  const page = await readPublicText(source.url, signal, 'text/html').catch(() => null);
  const paragraphs = page?.match(/<div[^>]*class=["'][^"']*(?:TRS_Editor|gsj_htmlcon_bot)[^"']*["'][^>]*>[\s\S]*?(?=<\/(?:td|article)>|<script|$)/i)?.[0];
  const summary = paragraphs ? plain(paragraphs).slice(0, 400) : '';
  return { ...source, summary };
}

export async function searchWeb(question, signal, { official, provider, focusTopic, rewrite } = {}) {
  const plan = await rewriteSearch(question, focusTopic, signal, rewrite);
  if (!plan.queries.length) return { status: 'empty', sources: [] };

  // Search providers receive only rewritten phrases. The public catalog uses a fixed URL.
  const searches = plan.queries.map(query => readFeed(newsUrl(query), signal));
  if (official?.search) {
    searches.push(atDeadline(deadline => official.search({ query: plan.queries[0], maxResults: 12, llmProvider: provider }, deadline),
      signal, 5000).then(officialSources));
  }
  if (plan.official) {
    searches.push(ministrySources(ministry, signal), ministrySources(new URL(`447/${plan.official}/index_3081.html`, ministry), signal));
  }
  let responded = false;
  let candidates = (await Promise.all(searches.map(job => job.catch(() => null)))).flatMap(result => {
    responded ||= result !== null;
    return result ?? [];
  });
  signal.throwIfAborted();
  let sources = relevantWebSources(candidates, plan);
  if (!sources.length) {
    candidates = await readFeed(bingUrl(plan.queries[0]), signal).catch(() => null);
    responded ||= candidates !== null;
    sources = relevantWebSources(candidates ?? [], plan);
  }
  if (sources.length) {
    const hydrated = await Promise.all(sources.map(source => readMinistryAbstract(source, signal)));
    signal.throwIfAborted();
    return { status: 'ready', sources: hydrated.map(({ publisher, ...source }) => source) };
  }
  signal.throwIfAborted();
  return { status: responded ? 'empty' : 'unavailable', sources: [] };
}
