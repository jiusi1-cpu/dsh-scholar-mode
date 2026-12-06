const modelSettingsEndpoint = '/api/dsh-scholar-model-settings';
const modelPresets = [
  { id: 'deepseek', label: 'DeepSeek 官方', url: 'https://api.deepseek.com', models: ['deepseek-flash', 'deepseek-v4-pro'], images: ['deepseek-flash'] },
  { id: 'openai', label: 'OpenAI 兼容', url: 'https://api.openai.com/v1', models: ['gpt-5-mini', 'gpt-5-nano'], images: ['gpt-5-mini', 'gpt-5-nano'] },
  { id: 'minimax', label: 'MiniMax', url: 'https://api.minimax.cn/v1', models: ['MiniMax-M3.1-Flash', 'MiniMax-M4'], images: ['MiniMax-M3.1-Flash', 'MiniMax-M4'] },
  { id: 'silicon', label: '硅基流动', url: 'https://api.siliconflow.cn/v1', models: ['deepseek-ai/DeepSeek-V4-Flash', 'moonshotai/Kimi-K2.7-Code'], images: ['moonshotai/Kimi-K2.7-Code'] },
  { id: 'custom', label: '自定义', url: '', models: [], images: [] },
];

function modelIcon(name) {
  const icons = {
    link: 'M10 6l2-2a4.25 4.25 0 0 1 6 6l-3 3a4.25 4.25 0 0 1-6 0m2 1-2 2a4.25 4.25 0 0 1-6-6l3-3a4.25 4.25 0 0 1 6 0',
    eye: 'M1.5 10s3-5.5 8.5-5.5 8.5 5.5 8.5 5.5-3 5.5-8.5 5.5S1.5 10 1.5 10Zm11.2 0a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 0 1 5.4 0Z',
    hidden: 'm3 3 14 14M6.2 6.2A9.1 9.1 0 0 1 10 4.5c5.5 0 8.5 5.5 8.5 5.5a12.9 12.9 0 0 1-3 3.3M12.5 15a8.2 8.2 0 0 1-2.5.5C4.5 15.5 1.5 10 1.5 10a11 11 0 0 1 1.6-2.1',
    close: 'm5 5 10 10M15 5 5 15',
    check: 'm4.5 10 3.5 3.5L15.5 6',
    chevron: 'm5.5 8 4.5 4.5L14.5 8',
  };
  return h('svg', { viewBox: '0 0 20 20', width: 18, height: 18, fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.45, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: icons[name] }));
}

function presetFor(url) {
  try {
    const host = new URL(url).hostname;
    if (host === 'api.minimax.io' || host === 'api.minimaxi.com') return modelPresets[2];
    return modelPresets.find(preset => preset.url && new URL(preset.url).hostname === host) ?? modelPresets[4];
  } catch { return modelPresets[4]; }
}

function settingDraft(settings) {
  const entry = value => ({ url: value?.url ?? '', model: value?.model ?? '', key: '', image: value?.image === true });
  return { main: entry(settings?.main), graph: { ...entry(settings?.graph), enabled: !!settings?.graph?.model },
    vision: { ...entry(settings?.vision), enabled: !!settings?.vision?.model } };
}

function isModelUrl(value) {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
      && !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}

async function modelSettingsRequest(signal, json) {
  const response = await fetch(modelSettingsEndpoint, { signal, cache: 'no-store',
    ...(json ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(json) } : {}) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || '暂时无法连接设置服务，请稍后重试。');
  return result;
}

function ModelFields({ role, value, previous, edit, disabled, preset }) {
  const [visible, setVisible] = useState(false);
  const isMain = role === 'main';
  const validUrl = !value.url || isModelUrl(value.url);
  const prefix = `scholar-model-${role}`;
  const retain = previous?.hasKey && previous.url === value.url;
  const suggestions = preset.models;
  return h('div', { className: 'dsh-scholar-model-fields' },
    h('label', { htmlFor: prefix + '-url' }, '接口地址 ', h('span', null, 'Base URL')),
    h('div', { className: 'dsh-scholar-model-input' }, h('input', {
      id: prefix + '-url', value: value.url, placeholder: 'https://服务商地址/v1', spellCheck: false,
      onChange: event => edit({ url: event.target.value }), disabled, autoComplete: 'off',
      'aria-invalid': !validUrl || undefined, 'aria-describedby': !validUrl ? prefix + '-url-error' : undefined,
    }), value.url && h('button', { type: 'button', title: '清空接口地址', 'aria-label': '清空接口地址',
      disabled, onClick: () => edit({ url: '' }) }, modelIcon('close'))),
    !validUrl && h('span', { className: 'dsh-scholar-model-error', id: prefix + '-url-error' }, '请填写完整的 HTTPS 地址。'),
    h('label', { htmlFor: prefix + '-key' }, 'API 密钥'),
    h('div', { className: 'dsh-scholar-model-input' }, h('input', {
      id: prefix + '-key', value: value.key, type: visible ? 'text' : 'password', placeholder: retain ? '留空保留已保存的密钥' : '粘贴服务商提供的密钥',
      onChange: event => edit({ key: event.target.value }), disabled, autoComplete: 'new-password', spellCheck: false,
    }), h('button', { type: 'button', title: visible ? '隐藏密钥' : '显示密钥', 'aria-label': visible ? '隐藏密钥' : '显示密钥',
      'aria-pressed': visible, disabled, onClick: () => setVisible(!visible) }, modelIcon(visible ? 'hidden' : 'eye'))),
    h('label', { htmlFor: prefix + '-id' }, isMain ? '默认模型名称' : '模型名称'),
    h('div', { className: 'dsh-scholar-model-input' }, h('input', {
      id: prefix + '-id', list: suggestions.length ? prefix + '-suggestions' : undefined, value: value.model,
      placeholder: suggestions[0] || '填写服务商给出的模型编号', disabled, spellCheck: false, autoComplete: 'off',
      onChange: event => {
        const model = event.target.value;
        edit({ model, ...(isMain && suggestions.includes(model) ? { image: preset.images.includes(model) } : {}) });
      },
    })), suggestions.length > 0 && h('datalist', { id: prefix + '-suggestions' }, suggestions.map(model => h('option', { key: model, value: model }))));
}

function configureModelSettings(lifetime) {
  const listeners = new Set();
  let opens = 0;
  const open = () => { opens++; listeners.forEach(listener => listener()); };
  const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };

  function Seat() {
    const opening = useSyncExternalStore(subscribe, () => opens);
    const [settings, setSettings] = useState(null);
    const [loaded, setLoaded] = useState(false);
    const [draft, setDraft] = useState(() => settingDraft());
    const [provider, setProvider] = useState('custom');
    const [notice, setNotice] = useState(null);
    const [busy, setBusy] = useState('');
    const [visible, setVisible] = useState(false);
    const dialog = useRef(null);
    const busyRef = useRef(false);
    const controller = useRef(null);
    const confirmed = useRef(null);
    const draftChanges = useRef(0);
    const trigger = useRef(null);
    const read = signal => modelSettingsRequest(signal).then(result => {
      if (signal.aborted) return;
      confirmed.current = result;
      setSettings(result);
      setLoaded(true);
      return result;
    });

    useEffect(() => {
      const abort = new AbortController();
      const signal = AbortSignal.any([lifetime, abort.signal]);
      let retry;
      function refresh(retries = 2) {
        void read(signal).catch(() => {
          if (!signal.aborted && retries > 0) retry = setTimeout(() => refresh(retries - 1), 600);
          else if (!signal.aborted) setLoaded(true);
        });
      }
      refresh();
      return () => { abort.abort(); clearTimeout(retry); };
    }, []);

    function loadForms(data) {
      const next = settingDraft(data);
      if (!next.main.url && data?.ready !== true) {
        next.main = { url: modelPresets[0].url, model: modelPresets[0].models[0], key: '', image: true };
      }
      setDraft(next);
      setProvider(presetFor(next.main.url).id);
    }

    useEffect(() => {
      if (!opening || !dialog.current) return;
      const abort = new AbortController();
      const signal = AbortSignal.any([lifetime, abort.signal]);
      const root = dialog.current;
      trigger.current = document.activeElement;
      if (!root.open) root.showModal();
      loadForms(confirmed.current);
      setNotice(null);
      setVisible(true);
      const version = draftChanges.current;
      void read(signal).then(result => {
        if (result && version === draftChanges.current && !busyRef.current) loadForms(result);
      }).catch(() => {});
      return () => { abort.abort(); if (root.open) root.close(); };
    }, [opening]);

    function close() {
      if (busyRef.current) return;
      setDraft(settingDraft(confirmed.current));
      setNotice(null);
      setVisible(false);
      dialog.current?.close();
      const opener = trigger.current;
      if (opener instanceof HTMLElement && opener.isConnected && opener !== document.body) opener.focus();
      else document.querySelector('.dsh-scholar-admin summary')?.focus();
    }

    function edit(role, changes) {
      draftChanges.current++;
      setDraft(current => ({ ...current, [role]: { ...current[role], ...changes } }));
      setNotice(null);
    }

    function choose(preset) {
      setProvider(preset.id);
      edit('main', { url: preset.url, model: preset.models[0] || '', key: '', image: preset.images.includes(preset.models[0]) });
    }

    function toggleSeparate(role, enabled) {
      edit(role, enabled && !draft[role].url ? { enabled, url: draft.main.url } : { enabled });
    }

    useEffect(() => () => controller.current?.abort(), []);

    async function run(action) {
      if (busyRef.current) return;
      if (!isModelUrl(draft.main.url) || !draft.main.model.trim()) {
        setNotice({ error: '请先填写有效的接口地址和默认模型名称。' });
        return;
      }
      busyRef.current = true;
      const abort = new AbortController();
      controller.current = abort;
      const signal = AbortSignal.any([lifetime, abort.signal]);
      setBusy(action);
      setNotice(null);
      try {
        const result = await modelSettingsRequest(signal, { action, choices: draft });
        if (signal.aborted) return;
        if (result.saved) {
          confirmed.current = result.settings;
          setSettings(result.settings);
          loadForms(result.settings);
        }
        setNotice({ saved: result.saved === true, latency: result.latency });
      } catch (error) {
        if (!signal.aborted) setNotice({ error: error.message });
      } finally {
        busyRef.current = false;
        if (!signal.aborted) setBusy('');
      }
    }

    const preset = modelPresets.find(option => option.id === provider) ?? modelPresets[4];
    return h(React.Fragment, null,
      loaded && settings?.ready === false && !visible && h('div', { className: 'dsh-scholar-model-banner' },
        modelIcon('link'), h('span', null, '先连接模型，就可以开始办公。'),
        h('button', { type: 'button', onClick: open }, '配置模型')),
      h('dialog', { ref: dialog, className: 'dsh-scholar-model-dialog', 'aria-labelledby': 'scholar-model-title',
        onCancel: event => { event.preventDefault(); close(); }, onClick: event => { if (event.target === dialog.current) close(); } },
      visible && h('form', { className: 'dsh-scholar-model-form', onSubmit: event => { event.preventDefault(); void run('save'); } },
        h('header', { className: 'dsh-scholar-model-heading' }, h('span', { className: 'dsh-scholar-model-glyph' }, modelIcon('link')),
          h('div', null, h('h2', { id: 'scholar-model-title' }, '模型与接口配置'),
            h('p', null, '主对话、知识星图和文档圈改共享这份设置。')),
          h('button', { type: 'button', autoFocus: true, title: '关闭设置', 'aria-label': '关闭设置', disabled: !!busy, onClick: close }, modelIcon('close'))),
        h('div', { className: 'dsh-scholar-model-scroll' },
          h('div', { className: 'dsh-scholar-model-presets', role: 'group', 'aria-label': '选择模型服务商' }, modelPresets.map(option =>
            h('button', { type: 'button', key: option.id, 'aria-pressed': provider === option.id, disabled: !!busy,
              onClick: () => choose(option) }, option.label))),
          settings?.account && h('p', { className: 'dsh-scholar-model-note' }, '当前使用 DeepSeek 账号。保存新的接口设置后，工作台会采用新模型。'),
          h(ModelFields, { role: 'main', value: draft.main, previous: settings?.main,
            edit: change => edit('main', change), disabled: !!busy, preset }),
          h('details', { className: 'dsh-scholar-model-advanced' },
            h('summary', null, '高级选项', modelIcon('chevron')),
            h('p', { className: 'dsh-scholar-model-note' }, '图谱抽取和视觉识别默认沿用主模型。您可以按需单独配置。'),
            h('label', { className: 'dsh-scholar-model-toggle' }, h('input', { type: 'checkbox', checked: draft.main.image, disabled: !!busy,
              onChange: event => edit('main', { image: event.target.checked }) }), '主模型支持识图'),
            [['graph', '独立图谱抽取模型'], ['vision', '独立视觉多模态模型']].map(([role, title]) =>
              h('div', { key: role, className: 'dsh-scholar-model-role' },
                h('label', { className: 'dsh-scholar-model-toggle' }, h('input', { type: 'checkbox', checked: draft[role].enabled,
                  onChange: event => toggleSeparate(role, event.target.checked), disabled: !!busy }), title),
                draft[role].enabled && h(ModelFields, { role, value: draft[role], previous: settings?.[role],
                  edit: change => edit(role, change), disabled: !!busy, preset: presetFor(draft[role].url) }))))),
        h('footer', { className: 'dsh-scholar-model-footer' },
          h('div', { className: 'dsh-scholar-model-feedback', 'aria-live': 'polite' },
            notice?.error && h('span', { className: 'dsh-scholar-model-error' }, notice.error),
            notice?.latency && h('span', { className: 'dsh-scholar-model-success', title: Object.entries(notice.latency).map(([role, ms]) =>
              ({ main: '主模型', graph: '图谱抽取', vision: '视觉识别' }[role]) + ` ${ms} ms`).join(' · ') },
              modelIcon('check'), notice.saved ? '已保存 · 三处同步' : `连通正常 · 耗时 ${notice.latency.main} ms`))),
          h('div', { className: 'dsh-scholar-model-actions' },
            h('button', { type: 'button', disabled: !!busy, onClick: () => { void run('test'); } }, busy === 'test' ? '测试中…' : '测试连通性'),
            h('button', { type: 'submit', disabled: !!busy }, busy === 'save' ? '同步中…' : '保存并全局同步')))));
  }

  return { open, Seat };
}
