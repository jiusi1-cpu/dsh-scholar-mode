window.__ModuleLoader__.load({
  id: 'dsh-scholar-mode',
  factory(require) {
    const React = require('react');
    const { createElement: h, useEffect, useRef, useState, useSyncExternalStore } = React;
    const namespace = 'scholarMode';
    const endpoint = '/api/dsh-scholar-mode';
    const libraryPanel = 'dsh-scholar-library';
    const graphPanel = 'dsh-scholar-graph';
    const libraryEndpoint = '/api/dsh-scholar-library';
    const initial = Object.freeze({ task: null, reference: true, notice: null });
    const tasks = [
      ['scholar-paper', 'paper'],
      ['scholar-ppt', 'ppt'],
      ['scholar-doc', 'doc'],
      ['scholar-kb', 'folder'],
    ];
    const writingTasks = new Set(['scholar-doc', 'scholar-ppt', 'scholar-paper']);
    const zh = {
      prompt: '直接输入您想办的事，或先点下方功能开始...',
      'scholar-paper': '写论文 / 改稿',
      'scholar-paper-detail': '润色 · 提纲 · 审稿建议',
      'scholar-paper-prompt': '把草稿、选题或审稿意见发给我，也可以点击左下角传文件...',
      'scholar-ppt': '做汇报 PPT',
      'scholar-ppt-detail': '先定大纲 · 自动成稿',
      'scholar-ppt-prompt': '告诉我汇报主题、面向谁、大约几页，我先列提纲请您确认...',
      'scholar-doc': '写发言稿 / 报告',
      'scholar-doc-detail': '致辞 · 申报书 · 政策建议',
      'scholar-doc-prompt': '告诉我活动主题、受众和大致字数，也可直接拖入参考材料...',
      'scholar-kb': '整理 / 翻旧资料',
      'scholar-kb-detail': '分类归档 · 检索旧观点',
      'scholar-kb-prompt': '告诉我您想找什么历史观点，或把杂乱文件丢进来帮您分类归档...',
      file: '传文件',
      library: '我的资料库',
      workbench: '日常办公工作台',
      reference: '参考我的资料库',
      cancel: '取消',
      admin: '管理员设置',
      plugins: '插件管理',
      schedules: '自动化任务',
      settings: '高级设置',
      output: '打开成品文件夹',
      canvasPreview: '右侧预览与批注',
      syncing: '正在应用办公选项…',
      syncFailed: '未能应用办公选项，请再试一次。',
      fileUnavailable: '暂时不能添加文件，请等当前操作结束再试。',
      folderUnavailable: '无法打开文件夹，请稍后再试。',
    };
    const en = {
      prompt: 'Describe what you need, or choose a task below…',
      'scholar-paper': 'Write or edit a paper',
      'scholar-paper-detail': 'Polish · Outline · Review',
      'scholar-paper-prompt': 'Share a draft, a topic, or reviewer comments. You can attach files below…',
      'scholar-ppt': 'Make a presentation',
      'scholar-ppt-detail': 'Outline · Draft slides',
      'scholar-ppt-prompt': 'Share the topic, audience, and slide count. I’ll propose an outline first…',
      'scholar-doc': 'Write a speech or report',
      'scholar-doc-detail': 'Remarks · Proposals · Policy',
      'scholar-doc-prompt': 'Share the occasion, audience, and target length. You can also drop in reference materials…',
      'scholar-kb': 'Find or organize files',
      'scholar-kb-detail': 'Archive · Find past work',
      'scholar-kb-prompt': 'Describe what you want to find, or drop in files you want to organize…',
      file: 'Attach files',
      library: 'My library',
      workbench: 'Office workspace',
      reference: 'Use my library',
      cancel: 'Clear',
      admin: 'Administrator settings',
      plugins: 'Manage plugins',
      schedules: 'Scheduled tasks',
      settings: 'Advanced settings',
      output: 'Open output folder',
      canvasPreview: 'Preview and annotate',
      syncing: 'Applying office options…',
      syncFailed: 'Could not apply office options. Please try again.',
      fileUnavailable: 'Wait for the current action to finish before adding files.',
      folderUnavailable: 'Could not open the folder. Please try again.',
    };
    const paths = {
      paper: 'M6 18.5 7 14l9.1-9a2.1 2.1 0 0 1 3 3L10 17.2 6 18.5ZM14.6 6.6l3 3M4 21h16',
      ppt: 'M3.5 4.5h17v11h-17zM12 15.5V20m-3 0h6m-8-7.4 3-3 2.6 1.6 3.6-4',
      doc: 'M6 3.5h8l4 4V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20zM14 3.5V8h4M9 11.5h6m-6 3h6m-6 3h4',
      folder: 'M3.5 8V6.5A1.5 1.5 0 0 1 5 5h4l2 2h7.5A2 2 0 0 1 20.5 9v8A2 2 0 0 1 18.5 19h-13a2 2 0 0 1-2-2zM4 9h16',
      library: 'M4.5 4.5h4v14h-4zm4 0h4v14h-4zm5 2 3.8-1.3 4.2 12.5-3.8 1.3z',
      clip: 'm8 13 5.8-5.8a2 2 0 1 1 2.8 2.8l-7.2 7.2a3.5 3.5 0 0 1-5-5l7.8-7.8a5 5 0 0 1 7.1 7.1l-6.7 6.7',
      close: 'm7 7 10 10M17 7 7 17',
      controls: 'M4 7h6m4 0h6M4 17h10m4 0h2M10 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0m4 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
    };
    function glyph(name) {
      return h('svg', {
        viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: false,
      }, h('path', { d: paths[name] }));
    }

    async function request(body, signal) {
      const response = await fetch(endpoint, body === undefined ? { signal } : {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
      if (!response.ok) throw new Error('Scholar request failed');
      return response.json();
    }

    function focusEditor(anchor) {
      anchor?.closest('[data-conversation-content]')
        ?.querySelector('[data-composer-input][contenteditable="true"]')
        ?.focus({ preventScroll: true });
    }

    // @dsh-scholar-library

    function apply(ctx) {
      const lifetime = new AbortController();
      const listeners = new Set();
      const state = new Map();
      const saving = new Map();
      let office;
      let canOpen = false;
      let activeSession;
      const activatedAt = Date.now();
      const canvas = configureCanvas(ctx, lifetime.signal, prepareMarkupSession);
      const modelSettings = configureModelSettings(lifetime.signal);
      const publish = () => listeners.forEach(listener => listener());
      const subscribe = listener => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      };
      const read = id => state.get(id) ?? initial;
      const useOptions = id => useSyncExternalStore(subscribe, () => read(id));
      const useOffice = () => useSyncExternalStore(subscribe, () => office);
      const useCanOpen = () => useSyncExternalStore(subscribe, () => canOpen);
      const blocks = ctx.conversation.blocks;

      function releaseBlock(sessionId, block) {
        if (blocks.storeFor(sessionId).getSnapshot() === block) blocks.set(sessionId, undefined);
      }

      function update(sessionId, patch, t, initialize = false) {
        if (lifetime.signal.aborted || saving.has(sessionId)) return;
        const previous = read(sessionId);
        const next = { ...previous, ...patch, notice: null };
        if (!initialize && previous.task === next.task && previous.reference === next.reference && !previous.notice) return;
        const block = { reason: t('syncing') };
        saving.set(sessionId, block);
        if (blocks.storeFor(sessionId).getSnapshot() === undefined) blocks.set(sessionId, block);
        state.set(sessionId, next);
        publish();
        void request({
          action: 'options', sessionId, task: next.task, reference: next.reference,
        }, lifetime.signal).then(result => {
          if (result.ready !== true) throw new Error('Scholar options were not acknowledged');
        }).catch(() => {
          if (!lifetime.signal.aborted) state.set(sessionId, { ...previous, notice: 'syncFailed' });
        }).finally(() => {
          if (lifetime.signal.aborted) return;
          releaseBlock(sessionId, block);
          saving.delete(sessionId);
          publish();
        });
      }

      ctx.effect(() => ctx.locale.register(namespace, { zh: { ...zh, ...scholarLibraryZh }, en: { ...en, ...scholarLibraryEn } }));
      ctx.effect(() => {
        const sheet = document.createElement('style');
        sheet.dataset.dshScholarStyle = '';
        sheet.textContent = styles + libraryStyles;
        document.head.append(sheet);
        document.documentElement.classList.add('dsh-scholar-active');
        let retryTimer;
        let tries = 0;
        function readOffice() {
          void request(undefined, lifetime.signal).then(result => {
            if (lifetime.signal.aborted) return;
            office = result;
            publish();
          }).catch(() => {
            if (!lifetime.signal.aborted && tries < 6) {
              retryTimer = setTimeout(readOffice, 150 * 2 ** tries++);
            }
          });
        }
        retryTimer = setTimeout(readOffice, 300);
        void Promise.resolve().then(() => ctx.remote.desktopFiles.canOpen()).then(result => {
          if (!lifetime.signal.aborted) {
            canOpen = result?.ok === true && result.value === true;
            publish();
          }
        }).catch(() => {});
        return () => {
          if ([libraryPanel, graphPanel].includes(ctx.layout.panelInfo.getSnapshot().activePanelId)) ctx.layout.selectPanel(null);
          lifetime.abort();
          clearTimeout(retryTimer);
          for (const [id, block] of saving) releaseBlock(id, block);
          saving.clear();
          state.clear();
          listeners.clear();
          sheet.remove();
          document.documentElement.classList.remove('dsh-scholar-active');
        };
      }, 'Scholar mode styles and pending requests');

      async function openFolder(path, setError) {
        setError(false);
        try {
          if (!path || !(await ctx.remote.desktopFiles.open({ path })).ok) throw new Error('Cannot open folder');
        } catch {
          if (!lifetime.signal.aborted) setError(true);
        }
      }

      async function libraryRequest(path, init = {}) {
        const signal = init.signal ? AbortSignal.any([init.signal, lifetime.signal]) : lifetime.signal;
        const response = await fetch(libraryEndpoint + path, { ...init, signal });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || '资料库暂时无法访问。');
        return data;
      }

      async function openLibraryFile(id) {
        const { path } = await libraryRequest('/open', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
        });
        const opened = await ctx.remote.desktopFiles.open({ path });
        if (!opened.ok) throw new Error('无法打开本地原件。');
      }

      async function prepareMarkupSession(id, signal, isCurrent) {
        if (!office) throw new Error('日常办公工作台暂时无法使用。');
        const inOffice = id && ctx.workspaces.list.getSnapshot().items.some(item =>
          item.workspaceId === office.workspaceId && item.sessionIds.includes(id));
        const sessionId = inOffice ? id : await ctx.sessions.create({ workspaceId: office.workspaceId });
        signal.throwIfAborted();
        if (!isCurrent()) throw new Error('已打开另一份文档。');
        ctx.uiWorkspace.openSession(sessionId);
        return sessionId;
      }

      async function navigateToQuestion({ query, documentId }) {
        if (!office) throw new Error('日常办公工作台暂时无法使用。');
        const navigation = ctx.layout.beginNavigation();
        const signal = AbortSignal.any([navigation, lifetime.signal]);
        const sessionId = await ctx.sessions.create({ workspaceId: office.workspaceId });
        signal.throwIfAborted();
        const acknowledgement = await request({ action: 'options', sessionId,
          task: null, reference: true, documentId }, signal);
        if (acknowledgement.ready !== true) throw new Error('无法启用资料库参考，请稍后再试。');
        signal.throwIfAborted();
        state.set(sessionId, initial);
        ctx.uiWorkspace.openSession(sessionId);
        const sent = await ctx.remote.session.prompt({
          sessionId, requestId: crypto.randomUUID(), mode: 'queue', content: [{ type: 'text', text: query }],
        });
        if (!sent.ok || !sent.value?.accepted) throw new Error('问题暂未发送，请在对话中重试。');
      }

      async function transferDraft(task, draft, frameSignal) {
        if (!office) throw new Error('日常办公工作台暂时无法使用。');
        const signal = AbortSignal.any([ctx.layout.beginNavigation(), lifetime.signal, frameSignal]);
        const sessionId = await ctx.sessions.create({ workspaceId: office.workspaceId });
        signal.throwIfAborted();
        const acknowledgement = await request({ action: 'options', sessionId, task, reference: true }, signal);
        if (acknowledgement.ready !== true) throw new Error('无法启用当前写作任务。');
        await ctx.sessions.using(sessionId, { source: 'scholarDraftTransfer', connection: false, signal }, reference => {
          signal.throwIfAborted();
          const applied = ctx.conversation.input.requestDraftInitialization(reference.binding, {
            prompt: draft, whenDraftExists: 'keep',
          });
          if (applied !== 'applied') throw new Error('写作草稿暂时无法带入主工作台。');
          state.set(sessionId, { ...initial, task });
          publish();
          ctx.uiWorkspace.openSession(sessionId);
        });
      }

      async function openGraph() {
        ctx.layout.selectPanel(graphPanel);
      }

      const Library = createScholarLibrary({ React, request: libraryRequest, openFile: openLibraryFile, navigateToQuestion, openGraph,
        preview: id => canvas.open({ kind: 'library', id }) });

      function GraphOverlay() {
        const { subscribe, getSnapshot } = ctx.layout.panelInfo;
        const { activePanelId } = useSyncExternalStore(subscribe, getSnapshot);
        return activePanelId === graphPanel ? h(GraphStudio) : null;
      }

      function GraphStudio() {
        const frame = useRef(null);
        useEffect(() => {
          const view = new AbortController();
          let transferring = false;
          function onMessage(event) {
            if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return;
            const message = event.data;
            if (message?.type === 'dsh-scholar-studio-return') {
              ctx.layout.selectPanel(libraryPanel);
              return;
            }
            if (message?.type !== 'dsh-scholar-studio-action' || !/^[a-f0-9-]{36}$/.test(message.requestId ?? '')) return;
            const finish = error => {
              if (!view.signal.aborted) event.source.postMessage({
                type: 'dsh-scholar-studio-action-result', requestId: message.requestId, error,
              }, location.origin);
            };
            if (message.action === 'open' && /^doc-[a-f0-9]{64}$/.test(message.id ?? '')) {
              void openLibraryFile(message.id).then(() => finish(), () => finish('无法打开原件，文件可能已移走。'));
            } else if (message.action === 'transfer' && writingTasks.has(message.task) &&
                typeof message.draft === 'string' && message.draft.trim() && message.draft.length <= 12_000 && !transferring) {
              transferring = true;
              void transferDraft(message.task, message.draft, view.signal).then(() => finish(),
                () => finish('暂时无法带去写稿，请重试。')).finally(() => { transferring = false; });
            }
          }
          window.addEventListener('message', onMessage);
          return () => { view.abort(); window.removeEventListener('message', onMessage); };
        }, []);
        return h('iframe', { ref: frame, title: '知识星图', className: 'dsh-scholar-graph-frame',
          src: '/api/dsh-scholar-studio/graph-studio', referrerPolicy: 'no-referrer' });
      }

      function Sidebar({ children, wide, t, useWorkspaces, usePanelInfo }) {
        const info = useOffice();
        const hasWorkbench = useWorkspaces(snapshot => snapshot.items.some(item => item.workspaceId === info?.workspaceId));
        const selected = usePanelInfo(snapshot => [libraryPanel, graphPanel].includes(snapshot.activePanelId));
        return h('div', {
          className: 'dsh-scholar-sidebar', 'data-wide': wide,
          onClickCapture(event) {
            if (activeSession && event.target.closest('button')?.closest('[data-slot-children="sidebar.session.action"]')) {
              update(activeSession, { task: null, reference: true }, t);
            }
          },
        }, children,
        h('button', {
          type: 'button', className: 'dsh-scholar-library', title: t('library'), 'aria-label': t('library'),
          'aria-current': selected ? 'page' : undefined, onClick: () => ctx.layout.selectPanel(libraryPanel),
        }, glyph('library'), wide && h('span', null, t('library'))),
        h('button', {
          type: 'button', className: 'dsh-scholar-library dsh-scholar-workbench', title: t('workbench'), 'aria-label': t('workbench'),
          disabled: !hasWorkbench, onClick: () => { void ctx.uiWorkspace.openWorkspace(info.workspaceId).catch(() => {}); },
        }, glyph('folder'), wide && h('span', null, t('workbench'))));
      }

      function Administration({ wide, t, openSettings }) {
        const ref = useRef(null);
        const [expanded, setExpanded] = useState(false);
        const close = () => { if (ref.current) ref.current.open = false; };
        const entries = expanded ? [...ctx.slots.entriesOfSlot('sidebar.panellist')].sort((a, b) =>
          (a.options.order ?? 0) - (b.options.order ?? 0)) : [];
        function showPlugins() {
          close();
          const navigation = ctx.get('pluginNavigation');
          if (navigation !== undefined) navigation.openBundle('dsh-scholar-mode');
          else ctx.layout.selectPanel('plugins');
        }
        return h('details', {
          ref, className: 'dsh-scholar-admin', 'data-wide': wide,
          onToggle: event => setExpanded(event.currentTarget.open),
          onKeyDown: event => { if (event.key === 'Escape') close(); },
        },
        h('summary', { title: t('admin'), 'aria-label': t('admin') }, glyph('controls'), wide && t('admin')),
        expanded && h('div', { className: 'dsh-scholar-admin-menu' },
          h('button', { type: 'button', className: 'dsh-scholar-model-admin',
            onClick: () => { close(); modelSettings.open(); } }, modelIcon('link'), '模型与接口配置'),
          h('button', { type: 'button', onClick: showPlugins }, t('plugins')),
          entries.filter(({ options }) => options.id !== 'plugins').map(({ options }) =>
            h('button', {
              key: options.id, type: 'button',
              onClick: () => { close(); ctx.layout.selectPanel(options.id); },
            }, options.id === 'schedules' ? t('schedules') :
              (typeof options.label === 'function' ? options.label() : options.label) ?? options.id)),
          h('button', { type: 'button', onClick: () => { close(); openSettings(); } }, t('settings'))));
      }

      function useWorkbenchSession(sessionId, useWorkspaces) {
        const info = useOffice();
        return useWorkspaces(snapshot => !!info && snapshot.items.some(item =>
          item.workspaceId === info.workspaceId && item.sessionIds.includes(sessionId)));
      }

      function Toolbar({ sessionId, useSession, useWorkspaces, t }) {
        const options = useOptions(sessionId);
        const workbenchSession = useWorkbenchSession(sessionId, useWorkspaces);
        const isSubagent = useSession(session => session.subagent != null);
        const anchor = useRef(null);
        const [fileError, setFileError] = useState(false);
        useEffect(() => {
          if (!anchor.current?.closest('[data-conversation-variant="main"]')) return;
          activeSession = sessionId;
          if (!state.has(sessionId)) update(sessionId, initial, t, true);
          return () => { if (activeSession === sessionId) activeSession = undefined; };
        }, [sessionId, workbenchSession]);
        if (isSubagent || !workbenchSession) return null;
        function pickFile() {
          const input = anchor.current?.closest('[data-composer-card]')?.querySelector('input[type="file"][hidden]');
          try {
            if (!input || input.disabled) throw new Error('File input is unavailable');
            if (typeof input.showPicker === 'function') input.showPicker();
            else input.click();
            setFileError(false);
          } catch {
            setFileError(true);
          }
        }
        return h('div', { className: 'dsh-scholar-toolbar', ref: anchor },
          h('button', { type: 'button', className: 'dsh-scholar-pill', onClick: pickFile }, glyph('clip'), t('file')),
          h('button', {
            type: 'button', role: 'switch', className: 'dsh-scholar-pill dsh-scholar-switch',
            'aria-checked': options.reference,
            onClick: () => update(sessionId, { reference: !options.reference }, t),
          }, h('span', { className: 'dsh-scholar-switch-track', 'aria-hidden': true }), t('reference')),
          (fileError || options.notice) && h('span', { className: 'dsh-scholar-notice', role: 'alert' },
            t(fileError ? 'fileUnavailable' : options.notice)));
      }

      function Placeholder({ sessionId, t }) {
        const { task } = useOptions(sessionId);
        return h('span', { className: 'dsh-scholar-placeholder' }, t(task ? task + '-prompt' : 'prompt'));
      }

      function Chip({ sessionId, useSession, useWorkspaces, t }) {
        const { task } = useOptions(sessionId);
        const workbenchSession = useWorkbenchSession(sessionId, useWorkspaces);
        const isSubagent = useSession(session => session.subagent != null);
        const lastTask = useRef(null);
        const anchor = useRef(null);
        useEffect(() => { if (task) lastTask.current = task; }, [task]);
        const activeTask = task ?? lastTask.current;
        if (isSubagent || !workbenchSession) return null;
        return h('div', {
          className: 'dsh-scholar-chip-track', 'data-selected': Boolean(task),
          inert: !task, 'aria-hidden': !task, ref: anchor,
        }, h('div', { className: 'dsh-scholar-chip-clip' }, activeTask &&
          h('span', { className: 'dsh-scholar-chip' }, glyph(tasks.find(([id]) => id === activeTask)[1]), t(activeTask),
            h('button', {
              type: 'button', 'aria-label': t('cancel') + ' ' + t(activeTask),
              onClick: () => { update(sessionId, { task: null }, t); focusEditor(anchor.current); },
            }, glyph('close')))));
      }

      function TaskRail({ sessionId, useSession, useWorkspaces, t }) {
        const { task } = useOptions(sessionId);
        const workbenchSession = useWorkbenchSession(sessionId, useWorkspaces);
        const isSubagent = useSession(session => session.subagent != null);
        const anchor = useRef(null);
        if (isSubagent || !workbenchSession) return null;
        return h('div', {
          ref: anchor, className: 'dsh-scholar-task-track', 'data-selected': Boolean(task),
          inert: Boolean(task), 'aria-hidden': Boolean(task),
        }, h('div', { className: 'dsh-scholar-task-clip' },
          h('div', { className: 'dsh-scholar-task-grid' },
            tasks.map(([id, icon]) => h('button', {
              key: id, 'data-dsh-scholar-task': id, type: 'button',
              onClick: () => { update(sessionId, { task: id }, t); focusEditor(anchor.current); },
            }, glyph(icon), h('span', { className: 'dsh-scholar-task-title' }, t(id)),
            h('span', { className: 'dsh-scholar-task-detail' }, t(id + '-detail')))))));
      }

      function OutputAction({ turn, seq, sessionId, t, useChat }) {
        const info = useOffice();
        const supported = useCanOpen();
        const [confirmed, setConfirmed] = useState(null);
        const [error, setError] = useState(false);
        const owner = useRef({});
        const record = useSyncExternalStore(canvas.subscribe, canvas.revision);
        const presented = (turn.data.get('deliverables')?.presented ?? [])
          .flatMap(file => outputName(file.path) ? [outputName(file.path)] : []);
        const presentedKey = JSON.stringify(presented);
        const candidates = useChat(snapshot => {
          const keys = snapshot.locations.getTurn(turn.turn);
          const entries = keys.map(key => snapshot.nodes.get(key));
          const reply = entries.find(node =>
            node?.kind === 'assistant-step' && node.data.finalNode?.seq === seq);
          const receipts = entries.map(node => node?.data?.root ?? node).filter(node =>
            node?.kind === 'tool-result' && !node.isError && typeof node.meta?.scholarOutput === 'string');
          const prose = reply?.data.blocks.filter(block => block.kind === 'text').map(block => block.text) ?? [];
          return JSON.stringify({ text: [...prose, ...receipts.map(node => node.meta.scholarOutput)].join('\n'),
            automatic: receipts.filter(node => node.time >= activatedAt).map(node => [node.seq, node.meta.scholarOutput]),
            time: reply?.data?.time ?? 0, latest: snapshot.timeline.turnOrder.at(-1) === turn.turn });
        });
        useEffect(() => {
          const { text, automatic, time, latest } = JSON.parse(candidates);
          if (!text && presentedKey === '[]') return;
          const controller = new AbortController();
          const names = [...new Set([...JSON.parse(presentedKey), ...[...text.matchAll(/04_AI成品输出[/\\]([^\r\n/\\`"'<>|]+?\.[a-z0-9]{1,10})(?=$|[\s`"'）)\]，。；])/giu)]
            .map(match => match[1].trim())])].slice(0, 20);
          if (!names.length) return;
          void request({ action: 'confirmed-output', names }, controller.signal).then(result => {
            if (controller.signal.aborted || !result.found) return;
            setConfirmed({ candidates, names: result.names });
            if (!latest) return;
            const receipt = automatic.reverse().find(([, path]) => canvasTypes.test(path) && result.names.includes(path.split('/').at(-1)));
            const file = receipt?.[1].split('/').at(-1) ?? (time >= activatedAt ? result.names.find(name => canvasTypes.test(name)) : null);
            if (file) canvas.open({ kind: 'output', name: file }, owner.current, sessionId + ':' + file + ':' + (receipt?.[0] ?? seq), sessionId);
          }).catch(() => {});
          return () => controller.abort();
        }, [candidates, presentedKey, seq, sessionId]);
        if (!info || confirmed?.candidates !== candidates) return null;
        const files = confirmed.names.filter(name => canvasTypes.test(name));
        return h('div', { className: 'dsh-scholar-output' },
          ...files.filter(file => !presented.includes(file)).map(file => h('button', {
            key: file, type: 'button', className: 'dsh-scholar-pill dsh-scholar-output-preview', title: file,
            onClick: () => canvas.open({ kind: 'output', name: file }, owner.current, null, sessionId),
          }, glyph('doc'), h('span', null, t('canvasPreview'), files.length > 1 ? ' · ' + file : ''))),
          supported && h('button', {
            type: 'button', className: 'dsh-scholar-pill',
            onClick: () => openFolder(info.outputPath, setError),
          }, glyph('folder'), t('output')),
          record?.owner === owner.current && h('div', { className: 'dsh-scholar-canvas-record', role: 'status' },
            h('span', null, '局部修改'), record.error ? '暂未完成' : record.pending ? '正在处理所选内容…' : `第 ${record.version} 版 · ${record.label || ''}`),
          error && h('span', { role: 'alert' }, t('folderUnavailable')));
      }

      function outputName(path) {
        const segments = typeof path === 'string' ? path.replaceAll('\\', '/').split('/') : [];
        return segments.at(-2) === '04_AI成品输出' && canvasTypes.test(segments.at(-1)) ? segments.at(-1) : null;
      }

      const normalizePath = value => value.replaceAll('\\', '/').replace(/^\/+|\/+$/gu, '').toLowerCase();

      function nativeFileAddress(contentId, sessionId) {
        if (!contentId?.startsWith('dsh-resource://file/')) return null;
        try {
          const [scope, ...parts] = new URL(contentId).pathname.slice(1).split('/').map(decodeURIComponent);
          return scope === 'session' && parts[0] === sessionId ? parts.slice(1).join('/')
            : scope === 'absolute' ? parts.join('/') : null;
        } catch { return null; }
      }

      function NativeOutputCanvas({ absolutePath, sessionId, t }) {
        const info = useOffice();
        const { subscribe, getSnapshot } = ctx.sidebarRight.mounted;
        const mountedSession = useSyncExternalStore(subscribe, getSnapshot);
        const name = outputName(absolutePath);
        const eligible = name && info?.outputPath && normalizePath(absolutePath) === normalizePath(info.outputPath + '/' + name);
        const attempted = useRef(null);
        function activeSource() {
          if (ctx.sidebarRight.mounted.getSnapshot() !== sessionId || !ctx.sidebarRight.isExpanded()) return null;
          const tab = ctx.sidebarRight.active();
          const path = nativeFileAddress(tab?.contentId, sessionId);
          return path && normalizePath(path) === normalizePath(absolutePath) ? tab : null;
        }
        function openSource(tab) {
          canvas.openNative({ kind: 'output', name }, sessionId, () => {
            if (ctx.sidebarRight.mounted.getSnapshot() !== sessionId) return;
            ctx.sidebarRight.close(tab.id);
            if (ctx.sidebarRight.isExpanded()) ctx.sidebarRight.toggleExpanded();
          });
        }
        useEffect(() => {
          if (!eligible || mountedSession !== sessionId) return;
          const tab = activeSource();
          if (!tab || attempted.current === tab.id) return;
          const controller = new AbortController();
          void request({ action: 'confirmed-output', names: [name] }, controller.signal).then(data => {
            if (controller.signal.aborted || !data.names?.includes(name) || activeSource()?.id !== tab.id) return;
            attempted.current = tab.id;
            openSource(tab);
          }).catch(() => {});
          return () => controller.abort();
        }, [eligible, mountedSession, name, sessionId, absolutePath]);
        if (!eligible) return null;
        return h('button', {
          type: 'button', className: 'dsh-scholar-pill', title: t('canvasPreview'), 'aria-label': t('canvasPreview'),
          onClick: () => { const tab = activeSource(); if (tab) openSource(tab); },
        }, glyph('doc'));
      }

      function PresentedCanvasAction({ actionUrl, sessionId, t }) {
        const anchor = useRef(null);
        const owner = useRef({});
        const [file, setFile] = useState(null);
        const record = useSyncExternalStore(canvas.subscribe, canvas.revision);
        const info = useOffice();
        useEffect(() => {
          const card = anchor.current?.closest('[data-presented-file]');
          const path = card?.querySelector('button[title]')?.title;
          const name = outputName(path);
          if (!name || !info?.outputPath) return;
          const normalize = value => value.replaceAll('\\', '/').toLowerCase();
          if (normalize(path) !== normalize(info.outputPath + '/' + name)) return;
          const controller = new AbortController();
          void request({ action: 'confirmed-output', names: [name] }, controller.signal).then(data => {
            if (!controller.signal.aborted && data.found) setFile({ name, actionUrl });
          }).catch(() => {});
          return () => controller.abort();
        }, [actionUrl, info]);
        const localRecord = record?.owner === owner.current ? record : null;
        return h('span', { ref: anchor, className: 'dsh-scholar-presented-canvas' },
          file?.actionUrl === actionUrl && h('button', {
            type: 'button', className: 'dsh-scholar-pill', title: t('canvasPreview'),
            'aria-label': t('canvasPreview'), onClick: () => canvas.open({ kind: 'output', name: file.name }, owner.current, null, sessionId),
          }, glyph('doc')),
          localRecord && h('span', { role: 'status', className: 'dsh-scholar-presented-record' },
            localRecord.pending ? '局部修改中' : localRecord.error ? '局部修改未完成' : `局部修改 · 第 ${localRecord.version} 版`));
      }

      function MarkupMessage({ node }) {
        const args = String(node.args ?? '').trimStart();
        const newline = args.indexOf('\n');
        const label = newline > 0 ? args.slice(0, newline) : '';
        const caption = (node.outcome?.text || (node.outcome ? '局部修改结束' : '正在处理这一处…'));
        return h('div', { className: 'dsh-scholar-markup-message' },
          h('div', { className: 'dsh-scholar-markup-bubble' },
            h('span', null, /^\[ 第 \d+ 页 · 圈选修改 \]$/u.test(label) ? label : '文档局部修改'),
            h('p', null, label ? args.slice(newline + 1) : args)),
          h('small', { role: 'status' }, caption));
      }

      function FirstMarkupMessages({ useSession, useConversation, useChat }) {
        // The native chat view is hidden on an empty session until its first model turn.
        const blank = useSession(session => session.blank && !session.running && !session.promptAttempted);
        const hasActiveTarget = useConversation(conversation => conversation.activeTargets.size > 0);
        const records = useChat(snapshot => !blank || hasActiveTarget ? '' : JSON.stringify(snapshot.nodes.values()
          .filter(node => node.kind === 'command' && node.data.name === 'scholar-markup')
          .map(node => node.data).sort((left, right) => left.seq - right.seq)));
        const history = useRef(null);
        useEffect(() => {
          if (history.current) history.current.scrollTop = history.current.scrollHeight;
        }, [records]);
        const messages = records ? JSON.parse(records) : [];
        return messages.length > 0 && h('div', { ref: history, className: 'dsh-scholar-markup-history', 'aria-label': '文档修改记录' },
          ...messages.map(node => h(MarkupMessage, { key: node.commandId, node })));
      }

      const register = (name, options, component) => ctx.slots.inject(name, () =>
        ctx.slots.register({ name, locale: namespace, ...options }, component));
      register('sidebar.session.action', { id: 'scholar-library' }, Sidebar);
      register('main', { key: libraryPanel }, Library);
      register('main', { key: graphPanel }, () => null);
      register('shell.overlay', { id: 'scholar-graph' }, GraphOverlay);
      register('shell.overlay', { id: 'scholar-canvas' }, canvas.CanvasSeat);
      register('shell.overlay', { id: 'scholar-model-settings' }, modelSettings.Seat);
      register('settings.launcher', { priority: -100 }, Administration);
      register('conversation.input.left', { id: 'scholar-toolbar', order: -100 }, Toolbar);
      register('conversation.input.placeholder', {
        priority: -100,
        select: ({ sessionId }) => ctx.workspaces.list.getSnapshot().items.some(item =>
          item.workspaceId === office?.workspaceId && item.sessionIds.includes(sessionId)) ? sessionId : null,
      }, Placeholder);
      register('conversation.input.overlay', { id: 'scholar-selection', order: -100 }, Chip);
      register('conversation.input.dock', { id: 'scholar-first-markup', order: -10 }, FirstMarkupMessages);
      register('conversation.input.dock', { id: 'scholar-tasks', order: 100 }, TaskRail);
      register('conversation.chat.commandview', { key: 'scholar-markup' }, MarkupMessage);
      register('conversation.chat.turnTail', { id: 'scholar-output', order: 100 }, OutputAction);
      register('deliverables.file.actions', { id: 'scholar-canvas-preview', order: -100 }, PresentedCanvasAction);
      register('sidebar.right.tab.document.actions', { id: 'scholar-native-output-preview', order: -100 }, NativeOutputCanvas);
    }

    const styles = String.raw`
html.dsh-scholar-active {
  --scholar-font: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "PingFang SC", "Microsoft YaHei UI", sans-serif;
  --scholar-curve: cubic-bezier(0.22, 1, 0.36, 1);
  --scholar-duration: 200ms;
  --scholar-glass: rgba(255, 255, 255, .72);
  --scholar-card: rgba(255, 255, 255, .82);
  --scholar-hover: rgba(255, 255, 255, .96);
  --scholar-stroke: rgba(15, 23, 42, .08);
  --scholar-focus-stroke: rgba(0, 122, 255, .28);
  --scholar-shadow: 0 1px 2px rgba(15, 23, 42, .04), 0 6px 18px rgba(15, 23, 42, .05);
  --scholar-blue: #007AFF;
  --scholar-blue-fill: rgba(0, 122, 255, .10);
  --scholar-fg: #1D1D1F;
  --scholar-muted: #6E6E73;
  --scholar-switch-off: rgba(110, 110, 115, .28);
}
html.dsh-scholar-active body[data-ds-dark-theme] {
  --scholar-glass: rgba(30, 32, 38, .72);
  --scholar-card: rgba(42, 45, 54, .65);
  --scholar-hover: rgba(56, 60, 72, .85);
  --scholar-stroke: rgba(255, 255, 255, .10);
  --scholar-focus-stroke: rgba(10, 132, 255, .42);
  --scholar-shadow: 0 2px 10px rgba(0, 0, 0, .28), inset 0 1px 0 rgba(255, 255, 255, .06);
  --scholar-blue: #0A84FF;
  --scholar-blue-fill: rgba(10, 132, 255, .18);
  --scholar-fg: #F5F5F7;
  --scholar-muted: #A1A1A6;
  --scholar-switch-off: rgba(161, 161, 166, .30);
}
@media (prefers-color-scheme: dark) {
  html.dsh-scholar-active:not(:has(body[data-ds-dark-theme])):not([data-ds-theme-source="light"]) {
    --scholar-glass: rgba(30, 32, 38, .72);
    --scholar-card: rgba(42, 45, 54, .65);
    --scholar-hover: rgba(56, 60, 72, .85);
    --scholar-stroke: rgba(255, 255, 255, .10);
    --scholar-focus-stroke: rgba(10, 132, 255, .42);
    --scholar-shadow: 0 2px 10px rgba(0, 0, 0, .28), inset 0 1px 0 rgba(255, 255, 255, .06);
    --scholar-blue: #0A84FF;
    --scholar-blue-fill: rgba(10, 132, 255, .18);
    --scholar-fg: #F5F5F7;
    --scholar-muted: #A1A1A6;
    --scholar-switch-off: rgba(161, 161, 166, .30);
  }
}
.dsh-scholar-active :has(> [data-shell-overlay] .dsh-scholar-graph-frame) > :is(
  :has([data-slot="sidebar"]), :has([data-global-panel]),
  [data-sidebar-mask], [data-rightbar-col], [data-shell-bottom],
  [data-side="sidebar"], [data-side="rightbar"]
):not([data-shell-overlay]) {
  display: none;
}
.dsh-scholar-active .dsh-scholar-graph-frame {
  --scholar-graph-top: var(--dsh-frame-chrome-top, var(--dsh-frame-top-clearance, 0px));
  display: block;
  position: absolute;
  inset: var(--scholar-graph-top) 0 0;
  width: 100%;
  height: calc(100% - var(--scholar-graph-top));
  border: 0;
  pointer-events: auto;
  background: var(--dsw-alias-bg-base);
}
.dsh-scholar-active [data-composer-seat]:has(.dsh-scholar-toolbar) div:has(> [data-slot="conversation.hero.agentPreset"]),
.dsh-scholar-active [data-composer-card]:has(.dsh-scholar-toolbar) :is(
  button[aria-haspopup="listbox"], [data-slot="conversation.input.permission"],
  [data-slot="conversation.input.plan"], [data-slot="conversation.input.model"]
),
.dsh-scholar-active [data-slot="sidebar"]:has(.dsh-scholar-admin) nav:has([data-slot-factory="sidebar.panel.icon"]) {
  display: none !important;
}
.dsh-scholar-active [data-composer-card]:has(.dsh-scholar-toolbar) { border-radius: 19px; }
.dsh-scholar-active [data-composer-overlay]:has(.dsh-scholar-chip-track) { position: static; block-size: auto; }
.dsh-scholar-active [data-composer-seat]:has(.dsh-scholar-task-track) [data-composer-dock] > :not([data-slot="conversation.composer.dock"]) { display: none; }
.dsh-scholar-active [data-composer-seat]:has(.dsh-scholar-task-track) [data-composer-dock]:not(:has([data-slot-item])) { display: none; }
.dsh-scholar-active :is(.dsh-scholar-task-grid, .dsh-scholar-toolbar, .dsh-scholar-chip, .dsh-scholar-admin, .dsh-scholar-output) {
  font-family: var(--scholar-font);
  -webkit-font-smoothing: antialiased;
}
.dsh-scholar-active :is(.dsh-scholar-toolbar, .dsh-scholar-task-grid, .dsh-scholar-chip, .dsh-scholar-sidebar, .dsh-scholar-admin, .dsh-scholar-output) svg {
  flex: 0 0 auto;
}
.dsh-scholar-active :is(.dsh-scholar-task-track, .dsh-scholar-chip-track) {
  display: grid;
  transition: grid-template-rows var(--scholar-duration) var(--scholar-curve),
    opacity var(--scholar-duration) var(--scholar-curve), transform var(--scholar-duration) var(--scholar-curve);
  transform-origin: 50% 0;
}
.dsh-scholar-active .dsh-scholar-task-track {
  order: 10; margin-inline: auto;
  inline-size: min(calc(100% - 2 * var(--dsh-composer-side-clearance)), var(--dsh-composer-card-max-width));
  min-inline-size: 0; grid-template-rows: 1fr; opacity: 1; transform: scale(1);
}
.dsh-scholar-active .dsh-scholar-task-track[data-selected="true"],
.dsh-scholar-active .dsh-scholar-chip-track[data-selected="false"] { grid-template-rows: 0fr; opacity: 0; transform: scale(.985); }
.dsh-scholar-active .dsh-scholar-chip-track[data-selected="true"] { grid-template-rows: 1fr; opacity: 1; transform: scale(1); }
.dsh-scholar-active :is(.dsh-scholar-task-clip, .dsh-scholar-chip-clip) { min-block-size: 0; overflow: clip; }
.dsh-scholar-active .dsh-scholar-task-grid {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px;
  padding: 6px 1px 12px;
}
.dsh-scholar-active .dsh-scholar-task-grid button {
  min-inline-size: 0; min-block-size: 82px; padding: 11px 12px;
  display: flex; flex-direction: column; align-items: flex-start; gap: 3px;
  font: inherit; color: var(--scholar-fg); text-align: start;
  background: var(--scholar-card); backdrop-filter: blur(20px) saturate(180%);
  border: 1px solid var(--scholar-stroke); border-radius: 14px; box-shadow: var(--scholar-shadow);
  cursor: pointer;
  transition: transform var(--scholar-duration) var(--scholar-curve), background var(--scholar-duration) var(--scholar-curve), border-color var(--scholar-duration) var(--scholar-curve);
}
.dsh-scholar-active .dsh-scholar-task-grid svg { color: var(--scholar-blue); margin-block-end: 3px; }
.dsh-scholar-active .dsh-scholar-task-title { font-size: .92rem; font-weight: 650; line-height: 1.3; }
.dsh-scholar-active .dsh-scholar-task-detail {
  max-inline-size: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: .75rem; line-height: 1.35; color: var(--scholar-muted);
}
.dsh-scholar-active .dsh-scholar-placeholder { color: var(--scholar-muted); }
@media (hover: hover) {
  .dsh-scholar-active .dsh-scholar-task-grid button:hover { transform: translateY(-1.5px); background: var(--scholar-hover); border-color: var(--scholar-focus-stroke); }
  .dsh-scholar-active :is(.dsh-scholar-pill, .dsh-scholar-chip button):hover { background: var(--scholar-hover); border-color: var(--scholar-focus-stroke); }
}
.dsh-scholar-active :is(.dsh-scholar-task-grid, .dsh-scholar-toolbar, .dsh-scholar-chip, .dsh-scholar-sidebar, .dsh-scholar-admin, .dsh-scholar-output) :focus-visible {
  outline: 2px solid var(--scholar-blue); outline-offset: 1px;
}
.dsh-scholar-active .dsh-scholar-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; position: relative; }
.dsh-scholar-active .dsh-scholar-pill {
  display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
  min-block-size: 32px; padding: 4px 10px;
  font: inherit; font-size: .86rem; font-weight: 550; line-height: 1.25;
  color: var(--scholar-fg); background: var(--scholar-card);
  border: 1px solid var(--scholar-stroke); border-radius: 999px; cursor: pointer;
}
.dsh-scholar-active .dsh-scholar-pill svg { width: 16px; height: 16px; }
.dsh-scholar-active .dsh-scholar-switch[aria-checked="true"] { background: var(--scholar-blue-fill); border-color: var(--scholar-focus-stroke); }
.dsh-scholar-active .dsh-scholar-switch-track {
  position: relative; flex: 0 0 23px; block-size: 14px; border-radius: 999px; background: var(--scholar-switch-off);
  transition: background var(--scholar-duration) var(--scholar-curve);
}
.dsh-scholar-active .dsh-scholar-switch-track::before {
  content: ''; display: block; position: absolute; inset: 2px auto auto 2px;
  inline-size: 10px; block-size: 10px; border-radius: 50%; background: #fff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, .18);
  transition: transform var(--scholar-duration) var(--scholar-curve);
}
.dsh-scholar-active [aria-checked="true"] > .dsh-scholar-switch-track { background: var(--scholar-blue); }
.dsh-scholar-active [aria-checked="true"] > .dsh-scholar-switch-track::before { transform: translateX(9px); }
.dsh-scholar-active .dsh-scholar-notice {
  position: absolute; z-index: 2; inset: auto auto calc(100% + 6px) 0; inline-size: max-content;
  max-inline-size: min(74vw, 300px); padding: 8px 11px; font-size: .84rem;
  color: var(--scholar-fg); background: var(--scholar-hover); border: 1px solid var(--scholar-stroke); border-radius: 10px;
  box-shadow: var(--scholar-shadow);
}
.dsh-scholar-active .dsh-scholar-chip {
  display: inline-flex; align-items: center; gap: 6px; margin: 7px 12px 2px;
  padding: 2px 3px 2px 9px; font-size: .86rem; font-weight: 620;
  color: var(--scholar-fg); background: var(--scholar-blue-fill);
  border: 1px solid var(--scholar-focus-stroke); border-radius: 999px;
}
.dsh-scholar-active .dsh-scholar-chip > svg { color: var(--scholar-blue); width: 16px; height: 16px; }
.dsh-scholar-active .dsh-scholar-chip button {
  display: grid; place-items: center; inline-size: 25px; block-size: 25px;
  border: 1px solid transparent; border-radius: 999px; background: transparent; color: inherit; cursor: pointer;
}
.dsh-scholar-active .dsh-scholar-chip button svg { width: 15px; height: 15px; }
.dsh-scholar-active .dsh-scholar-sidebar { display: grid; gap: 3px; inline-size: 100%; }
.dsh-scholar-active :is(.dsh-scholar-library, .dsh-scholar-admin summary, .dsh-scholar-admin-menu button) {
  display: flex; align-items: center; gap: 8px; min-block-size: 34px;
  padding: 5px 9px; color: inherit; font: inherit; text-align: start;
  border: 0; border-radius: 8px; background: transparent; cursor: pointer;
}
.dsh-scholar-active .dsh-scholar-sidebar[data-wide="false"] .dsh-scholar-library,
.dsh-scholar-active .dsh-scholar-admin[data-wide="false"] summary { justify-content: center; padding-inline: 0; }
.dsh-scholar-active .dsh-scholar-library:disabled { opacity: .52; cursor: default; }
.dsh-scholar-active :is(.dsh-scholar-library:enabled, .dsh-scholar-admin summary, .dsh-scholar-admin-menu button):hover { background: var(--scholar-stroke); }
.dsh-scholar-active .dsh-scholar-admin { position: relative; color: var(--scholar-muted); font-size: .82rem; }
.dsh-scholar-active .dsh-scholar-admin summary { list-style: none; }
.dsh-scholar-active .dsh-scholar-admin summary::-webkit-details-marker { display: none; }
.dsh-scholar-active .dsh-scholar-admin-menu {
  display: grid; gap: 1px; padding: 5px;
  color: var(--scholar-fg); background: var(--scholar-glass);
  backdrop-filter: blur(20px) saturate(180%);
  border: 1px solid var(--scholar-stroke); border-radius: 12px; box-shadow: var(--scholar-shadow);
}
.dsh-scholar-active .dsh-scholar-admin[data-wide="false"] .dsh-scholar-admin-menu {
  position: absolute; z-index: 5; inset: auto auto 0 calc(100% + 3px); inline-size: max-content; min-inline-size: 146px;
}
.dsh-scholar-active .dsh-scholar-sidebar-error { color: var(--scholar-muted); font-size: .78rem; }
.dsh-scholar-active .dsh-scholar-output { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-block: 6px; }
@media (max-width: 900px) {
  .dsh-scholar-active .dsh-scholar-task-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-scholar-active { --scholar-duration: 0ms; }
  .dsh-scholar-active .dsh-scholar-task-grid button:hover { transform: none; }
}
`;

    return { inject: ['slots', 'locale', 'layout', 'conversation', 'remote', 'remote.desktopFiles',
      'remote.session', 'sessions', 'workspaces', 'uiWorkspace', 'sidebarRight'], apply };
  },
});
