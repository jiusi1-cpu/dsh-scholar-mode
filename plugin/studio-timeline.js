import { redactInternal } from './studio-brief.js';

export const timelineInstruction = `根据按日期从旧到新提供的库内原文，核查同一个主题的观点演变。只输出一个 JSON 对象。
{"early":{"ref":"1","text":"早期观点及具体数据"},"recent":{"ref":"2","text":"近期观点及具体变化"},"conflict":"需核对的数据或口径"}
选择两个确实可比较的来源，early 的日期必须早于 recent。每段最多 58 字，只写原文支持的内容。只在两份资料出现数值不一致、统计范围不同或表述彼此冲突时填写 conflict，最多 49 字，直接指出需核对哪两处。统计口径不同不能当作真实增减。正文不写文件名、日期、角标或推测出的事实。只有转载同一版材料、两份资料无法比较、搜索结果换了话题时，输出 {"comparable":false}。`;

const requestPattern = /按时间(?:梳理|整理|对比)|(?:新旧|前后|不同时期).{0,12}(?:差异|不同|变化|对比|口径|冲突)|(?:观点|口径|数据|政策|结论).{0,6}(?:演变|变迁|冲突)|(?:早期|此前|过去).{0,32}(?:近期|现在|如今|后来)/u;
const generic = /^(?:请|帮我|请帮我)?[\s，、]*(?:按时间梳理观点变化|新旧观点(?:有什么|有何)?差异|早期和近期(?:有什么|有何)?区别|观点如何演变)[？?。！\s]*$/u;

export function timelineQuery(question, action, topic, history) {
  if (action === 'timeline') return topic;
  if (action || !requestPattern.test(question)) return null;
  return generic.test(question)
    ? history.findLast(turn => turn.role === 'user' && !generic.test(turn.text))?.text ?? question
    : question;
}

export function chronologicalEvidence(evidence) {
  const local = [...(evidence?.citations ?? [])].filter(row => /^20\d\d-\d\d-\d\d$/.test(row.documentDate ?? ''))
    .sort((a, b) => a.documentDate.localeCompare(b.documentDate));
  const texts = new Map();
  for (const passage of evidence?.passages ?? []) {
    const parts = texts.get(passage.id) ?? [];
    if (parts.length < 2) parts.push(redactInternal(passage.text));
    texts.set(passage.id, parts);
  }
  return {
    local,
    evidence: local.map((item, index) => ({
      ref: String(index + 1), date: item.documentDate, excerpt: texts.get(item.id)?.join('\n') || redactInternal(item.excerpt ?? ''),
    })),
    comparable: new Set(local.map(source => source.documentDate)).size >= 2,
  };
}

export function timelineAnswer(raw, local) {
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  try {
    if (first < 0 || last <= first) return null;
    const result = JSON.parse(raw.slice(first, last + 1));
    if (result.comparable === false) return '找到的资料日期不同，原文涉及的内容或统计口径还不足以比较。可指定想核对的指标或观点。';
    const clean = (value, limit) => {
      if (typeof value !== 'string') return '';
      const chars = [...redactInternal(value).replace(/\[[^\]]*\]|《[^》]*》|[*#`>]|\s+/gu, '').trim()];
      return chars.length <= limit ? chars.join('') : chars.slice(0, limit - 1).join('') + '…';
    };
    const point = (entry, label) => {
      const ref = Number(entry?.ref);
      const source = Number.isInteger(ref) && local[ref - 1];
      const text = clean(entry?.text, 58);
      if (!source || !text) return null;
      const [year, month, day] = source.documentDate.split('-').map(Number);
      return { date: source.documentDate, ref, text: `**${label}（${year}年${month}月${day}日）** ${text} [${ref}]` };
    };
    const early = point(result.early, '早期');
    const recent = point(result.recent, '近期');
    if (!early || !recent || early.date >= recent.date) return null;
    const conflict = clean(result.conflict, 49);
    return `${early.text}\n\n→ ${recent.text}${conflict ? `\n\n> **核对提醒** ${conflict} [${early.ref}][${recent.ref}]` : ''}`;
  } catch {
    return null;
  }
}
