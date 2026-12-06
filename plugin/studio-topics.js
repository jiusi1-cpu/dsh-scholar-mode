const topics = [
  {
    name: '人工智能与文化产业',
    groups: [
      ['人工智能', '人工智慧', '生成式写作', '大模型', 'AIGC', 'AI'],
      ['文化产业', '文化產業', '文化创意', '文化創意', '文化和旅游', '文化和旅遊', '文化旅游', '文化旅遊',
        '文旅', '文创', '文創', '数字文化', '文化生产', '文化生產'],
    ],
    queries: ['人工智能 文化产业 政策', '人工智能 文化和旅游 应用试点'],
    official: '490',
  },
  {
    name: '数字文旅',
    groups: [['数字', '數字', '智慧', '数智', '數智', '在线'], ['文旅', '旅游', '旅遊', '景区']],
    queries: ['数字文旅 智慧旅游 政策', '文化和旅游 数智化 转型'],
    official: '490',
  },
  {
    name: '非遗活化',
    groups: [['非遗', '非遺', '非物质文化遗产', '非物質文化遺產']],
    queries: ['非物质文化遗产 活态传承 政策', '非遗保护 生产性保护 数字化'],
    official: '491',
  },
  {
    name: '历史街区微更新',
    groups: [['历史街区', '历史文化街区', '历史城区', '传统街区', '歷史街區', '歷史文化街區']],
    queries: ['历史文化街区 微更新 政策', '历史文化街区 保护更新 社区'],
  },
  {
    name: '浙江县域文创调研',
    groups: [['浙江'], ['县域', '縣域', '乡村', '鄉村'], ['文创', '文創', '创意', '文化', '文旅']],
    queries: ['浙江 县域 文创 调研 政策', '浙江 乡村 文化创意 产业'],
  },
  {
    name: '博物馆数字化',
    groups: [['博物馆', '博物館', '馆藏', '館藏'], ['数字', '數字', '数智', '智慧', '线上', '数字化']],
    queries: ['博物馆 馆藏 数字化 政策', '智慧博物馆 藏品 数字化 标准'],
  },
  {
    name: '公共文化服务',
    groups: [['公共文化', '文化惠民', '公共图书馆', '公共圖書館']],
    queries: ['公共文化服务 文化和旅游 统计公报', '公共文化服务体系 政策'],
    official: '489',
  },
  {
    name: '乡村文化振兴',
    groups: [['乡村', '鄉村'], ['文化振兴', '文化振興', '文化建设', '文化建設', '文化赋能']],
    queries: ['乡村文化振兴 文化赋能 政策', '文化产业赋能乡村振兴 政策'],
    official: '494',
  },
];

function normalized(text) {
  return String(text ?? '').normalize('NFKC').toLocaleLowerCase('zh-CN');
}

export function compactTopic(text) {
  return normalized(text).replace(/[\p{P}\p{Z}\p{S}\s]/gu, '');
}

export function containsTerm(text, term) {
  if (/^[\w-]+$/.test(term)) return normalized(text).split(/[^a-z\d-]+/).includes(term.toLowerCase());
  return compactTopic(text).includes(compactTopic(term));
}

export function matchingTopics(text) {
  return topics.filter(topic => containsTerm(text, topic.name)
    || topic.groups.every(group => group.some(term => containsTerm(text, term))));
}

export function topicFor(text) {
  return matchingTopics(text)[0] ?? null;
}

export function filterFocus(question, focusNode, graph) {
  const selected = focusNode.cluster ? null : graph?.nodes?.find(node => node.id === focusNode.id);
  const cluster = focusNode.cluster ?? selected?.cluster;
  const name = cluster || selected?.name || '';
  const current = topicFor(name);
  const alternatives = new Set((graph?.nodes ?? []).map(node => node.cluster).filter(Boolean));
  const explicit = [...alternatives].filter(topic => topic !== cluster && containsTerm(question, topic));
  const requested = matchingTopics(question);
  if (!name || !explicit.length && !requested.length) return { focusNode, focusTopic: current, expanded: false };
  const mentionsCurrent = containsTerm(question, name) || requested.includes(current);
  const different = explicit.length || (current && requested.some(topic => topic !== current));
  const comparison = /对比|比较|区别|改谈|换个话题|切换到|另一个主题/u.test(question);
  const strict = /只(?:核对|看|用|查|基于|依据|参考)(?:当前|这个|已选|这份|本)/u.test(question);
  if (different && (!mentionsCurrent || comparison || explicit.length && !strict)) {
    return { focusNode: null, focusTopic: null, expanded: true };
  }
  return { focusNode, focusTopic: current, expanded: false };
}
