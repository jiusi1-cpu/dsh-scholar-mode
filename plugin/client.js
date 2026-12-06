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

    const scholarLibraryZh = {
      libraryReady: '知识大脑已就绪 · 共 {count} 份资料',
      libraryIndexing: '正在学习新资料…',
      libraryStarting: '正在唤醒知识引擎...',
      libraryRetryEngine: '重新唤醒知识引擎',
      librarySearch: '搜索文档名，或直接问资料库里的旧观点...',
      libraryClear: '清空搜索',
      libraryCrossSearch: '让知识大脑在全部资料中查找：“{query}”',
      libraryCrossUnavailable: '资料入库后即可跨文档查找',
      libraryImport: '导入资料',
      libraryImporting: '正在导入资料…',
      libraryGraph: '知识星图',
      libraryDemo: '演示资料',
      libraryGraphHint: '在工作台打开知识星图',
      libraryGraphError: '暂时无法打开知识星图，请稍后重试。',
      libraryRefresh: '扫描本地新资料',
      libraryOpenFolder: '打开本地文件夹',
      libraryAll: '全部',
      libraryPdf: 'PDF 文献',
      libraryWord: 'Word 文稿',
      libraryPpt: 'PPT 演示',
      libraryNotes: '笔记与其他',
      libraryFileType: '按文件类型筛选',
      libraryFilterCount: '{count} 份资料',
      librarySort: '资料排序',
      librarySortLatest: '按时间最新',
      librarySortName: '按名称',
      libraryView: '书架显示方式',
      libraryGallery: '画廊卡片视图',
      libraryList: '紧凑列表视图',
      libraryEmpty: '导入第一份资料',
      libraryEmptyDetail: '把历史论文、发言稿、PPT 或 PDF 拖到这里，AI 会自动记住里面的核心观点',
      libraryNoResults: '没有匹配的文档',
      libraryNoResultsDetail: '您可以清空搜索或调整文件类型，也可以在全部资料中查找相关观点。',
      libraryResetFilters: '查看全部资料',
      libraryDrop: '松手即可加入我的资料库',
      libraryDropTypes: '支持 PDF、Word、PPT、Excel、图片和文本',
      libraryLearned: '已入脑',
      libraryLearning: '学习中...',
      libraryRecognizing: '正在识图入脑…',
      libraryFailed: '失败',
      libraryRetryDocument: '重试学习 {name}',
      libraryRead: '让 AI 精读',
      libraryReadUnavailable: '资料入库后即可让 AI 精读',
      libraryReadPrompt: '请精读《{name}》，提炼核心观点、证据和可引用的原文。注明出处，区分原文和总结。',
      libraryOpen: '打开原件',
      libraryRemove: '移出',
      libraryRemoveTitle: '移出《{name}》？',
      libraryRemoveDetail: '移出后，AI 将不再检索这份资料。原件仍保存在资料库文件夹。',
      libraryRemoveIndex: '移出检索索引',
      libraryCancel: '取消',
      libraryImportSuccess: '已导入 {count} 份资料。',
      libraryImportPartial: '已导入 {count} 份，有 {failed} 份无法导入。',
      libraryBadType: '请选择 PDF、PNG、JPG、DOC、DOCX、PPTX、XLSX、Markdown 或 TXT 文件。',
      libraryError: '暂时无法完成此操作，请稍后重试。',
      libraryRemoved: '已移出资料。',
      libraryDateLocale: 'zh-CN',
      libraryIndexedTime: '{time} 入库',
      libraryModifiedTime: '{time} 文件修改时间',
    };
    
    const scholarLibraryEn = {
      libraryReady: 'Knowledge engine ready · {count} documents',
      libraryIndexing: 'Learning from new documents…',
      libraryStarting: 'Starting the knowledge engine…',
      libraryRetryEngine: 'Retry starting the knowledge engine',
      librarySearch: 'Search by filename or ask about your documents…',
      libraryClear: 'Clear search',
      libraryCrossSearch: 'Search all documents for “{query}”',
      libraryCrossUnavailable: 'Search all documents after at least one has been indexed',
      libraryImport: 'Import documents',
      libraryImporting: 'Importing documents…',
      libraryGraph: 'Knowledge Map',
      libraryDemo: 'Demo document',
      libraryGraphHint: 'Open Knowledge Map in the workspace',
      libraryGraphError: 'Could not open Knowledge Map. Please try again.',
      libraryRefresh: 'Scan for new local documents',
      libraryOpenFolder: 'Open local folder',
      libraryAll: 'All',
      libraryPdf: 'PDF',
      libraryWord: 'Word',
      libraryPpt: 'PowerPoint',
      libraryNotes: 'Notes and other',
      libraryFileType: 'Filter by file type',
      libraryFilterCount: '{count} documents',
      librarySort: 'Sort documents',
      librarySortLatest: 'Newest first',
      librarySortName: 'By name',
      libraryView: 'Library view',
      libraryGallery: 'Gallery view',
      libraryList: 'Compact list view',
      libraryEmpty: 'Import your first document',
      libraryEmptyDetail: 'Drop past papers, speeches, slides, or PDFs here so AI can learn their key ideas.',
      libraryNoResults: 'No matching documents',
      libraryNoResultsDetail: 'Clear your search, change the file type, or search across all your documents.',
      libraryResetFilters: 'Show all documents',
      libraryDrop: 'Drop to add to my library',
      libraryDropTypes: 'PDF, Word, PowerPoint, Excel, images, and text',
      libraryLearned: 'Indexed',
      libraryLearning: 'Learning…',
      libraryRecognizing: 'Reading scanned text…',
      libraryFailed: 'Failed',
      libraryRetryDocument: 'Retry indexing {name}',
      libraryRead: 'Read with AI',
      libraryReadUnavailable: 'Read with AI after this document is indexed',
      libraryReadPrompt: 'Read “{name}” closely and extract its main claims, evidence, and quotable passages. Cite the source and distinguish quotes from summaries.',
      libraryOpen: 'Open original',
      libraryRemove: 'Remove',
      libraryRemoveTitle: 'Remove “{name}”?',
      libraryRemoveDetail: 'AI will stop searching this document. The original remains in the library folder.',
      libraryRemoveIndex: 'Remove from search index',
      libraryCancel: 'Cancel',
      libraryImportSuccess: 'Imported {count} documents.',
      libraryImportPartial: 'Imported {count} documents. Could not import {failed}.',
      libraryBadType: 'Choose PDF, PNG, JPG, DOC, DOCX, PPTX, XLSX, Markdown, or TXT files.',
      libraryError: 'This action could not be completed. Please try again.',
      libraryRemoved: 'Document removed.',
      libraryDateLocale: 'en-US',
      libraryIndexedTime: 'Indexed {time}',
      libraryModifiedTime: 'File modified {time}',
    };
    
    function createScholarLibrary({ React, request, openFile, preview, navigateToQuestion, openGraph, t: translate }) {
      const { createElement: h, useCallback, useEffect, useId, useMemo, useRef, useState } = React;
      const extensions = new Set(['pdf', 'doc', 'docx', 'pptx', 'xlsx', 'md', 'txt', 'png', 'jpg', 'jpeg']);
      const filters = [
        ['all', 'libraryAll'],
        ['pdf', 'libraryPdf'],
        ['docx', 'libraryWord'],
        ['pptx', 'libraryPpt'],
        ['notes', 'libraryNotes'],
      ];
      const icons = {
        search: 'M10.7 17.4a6.7 6.7 0 1 1 0-13.4 6.7 6.7 0 0 1 0 13.4ZM16 16l4 4',
        plus: 'M12 5v14M5 12h14',
        close: 'm6 6 12 12M18 6 6 18',
        chevron: 'm7 10 5 5 5-5',
        calendar: 'M7 3.5v4m10-4v4M4 10h16M5.5 5.5h13A1.5 1.5 0 0 1 20 7v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19V7a1.5 1.5 0 0 1 1.5-1.5z',
        graph: 'm8.5 13.4 6.1-5.2m1.7 8-7.2-1.3M18 9l.7 6.4M9.2 14.2a2.45 2.45 0 1 1-4.9 0 2.45 2.45 0 0 1 4.9 0Zm10.6-7.1a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 0 1 5.4 0Zm1.1 10.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
        folder: 'M3.5 8V6.5A1.5 1.5 0 0 1 5 5h4l2 2h7.5A2 2 0 0 1 20.5 9v8A2 2 0 0 1 18.5 19h-13a2 2 0 0 1-2-2zM4 9h16',
        refresh: 'M19.6 9A7.9 7.9 0 1 0 20 14m0-9v5h-5',
        grid: 'M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z',
        list: 'M8.5 6h11m-11 6h11m-11 6h11M4.5 6h.1m-.1 6h.1m-.1 6h.1',
        arrow: 'M4 12h15m-6-6 6 6-6 6',
        out: 'M11 5H5v14h14v-6m-6-8h6v6m0-6-8 8',
        trash: 'M4.5 7h15m-12 0 .7 12h7.6l.7-12M9 7V4.5h6V7m-4.5 3.5v5m3-5v5',
        sparkle: 'M10 2.5 11.6 8l5.4 1.6-5.4 1.6L10 16.5l-1.6-5.3L3 9.6 8.4 8 10 2.5Zm8 11.5.9 2.1 2.1.9-2.1.9L18 20l-.9-2.1L15 17l2.1-.9.9-2.1Z',
        pdf: 'M6 3.5h8l4 4V20H6zM14 3.5V8h4m-9 8.5c2.3-3.9 2.7-6.5 3.6-5.2.7 1.1-1.6 4.8-2 4-1-2 5.4-.8 4.8.2-.7 1.1-4.2-.2-4.9-1.3',
        docx: 'M6 3.5h8l4 4V20H6zM14 3.5V8h4m-9 4h6m-6 3h6m-6 3h4',
        pptx: 'M3.5 5h17v10.5h-17zM12 15.5V20m-3 0h6M7.5 12.5l3-2.5 2 1.5 3.5-3',
        notes: 'M5.5 4.5h13v15h-13zm3 4h7m-7 3.5h7m-7 3.5h4',
        upload: 'M12 15V4m-4 4 4-4 4 4M5 14v5h14v-5',
      };
    
      function icon(name, size = 20) {
        return h('svg', {
          viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
          strokeWidth: 1.55, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false,
        }, h('path', { d: icons[name] }));
      }
    
      function bookStack() {
        return h('svg', {
          viewBox: '0 0 88 88', width: 88, height: 88, fill: 'none', stroke: 'currentColor',
          strokeWidth: 1.65, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false,
        },
        h('path', { d: 'M23 22.5 45 15l24 6.5v12L45 41l-22-6.5a6.5 6.5 0 0 1 0-12Z', fill: 'currentColor', fillOpacity: 0.07 }),
        h('path', { d: 'M22 26.5 45 33.5 69 26m-48 5L45 38l24-7.2M45 33.5V41' }),
        h('path', { d: 'M25 36.5 18 39a7 7 0 0 0 0 13l25 7.5 25-8v-13L62 36m-44 7 25 8 25-8M19 47.5 43 55l25-8M43 51v8.5', opacity: 0.75 }),
        h('path', { d: 'm26 55-6.5 2.3a7 7 0 0 0 0 13L43 77.5 71 69V55.8l-9.5-2.5m-42 8L43 69l28-8.4m-51.5 5 23.5 7.5 28-8.2M43 69v8.5', opacity: 0.53 }));
      }
    
      function extension(name) {
        const dot = name.lastIndexOf('.');
        return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
      }
    
      function describeSize(bytes) {
        if (!Number.isFinite(bytes) || bytes < 0) return '';
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
        return (bytes / 1024 ** 2).toFixed(1) + ' MB';
      }
    
      function documentKind(name) {
        const kind = extension(name);
        return kind === 'doc' ? 'docx' : ['pdf', 'docx', 'pptx'].includes(kind) ? kind : 'notes';
      }
    
      function dateValue(value) {
        if (typeof value === 'number') return value;
        return typeof value === 'string' ? Date.parse(value) : NaN;
      }
    
      function json(data) {
        return {
          method: 'POST', headers: { 'content-type': 'application/json' },
          ...(data == null ? {} : { body: JSON.stringify(data) }),
        };
      }
    
      function failureMessage(error, fallback) {
        return (typeof error?.message === 'string' && error.message.trim().slice(0, 240)) || fallback;
      }
    
      return function ScholarLibrary({ t = translate } = {}) {
        const [snapshot, setSnapshot] = useState({ state: 'starting', documents: [] });
        const [filter, setFilter] = useState('all');
        const [view, setView] = useState('gallery');
        const [sort, setSort] = useState('latest');
        const [query, setQuery] = useState('');
        const [busy, setBusy] = useState(null);
        const [notice, setNotice] = useState(null);
        const [removeDoc, setRemoveDoc] = useState(null);
        const [removeError, setRemoveError] = useState(null);
        const [dragging, setDragging] = useState(false);
        const picker = useRef(null);
        const search = useRef(null);
        const dialog = useRef(null);
        const lifetime = useRef(null);
        const refreshVersion = useRef(0);
        const mutation = useRef(null);
        const dragDepth = useRef(0);
        const titleId = useId();
        const dialogTitle = useId();
        const dialogDetail = useId();
    
        const refresh = useCallback(async () => {
          const signal = lifetime.current?.signal;
          if (!signal || signal.aborted) return;
          const version = ++refreshVersion.current;
          try {
            const result = await request('/documents', { signal });
            if (!signal.aborted && version === refreshVersion.current) setSnapshot(result);
            return result.state;
          } catch {
            if (!signal.aborted && version === refreshVersion.current) {
              setSnapshot(current => ({ ...current, state: 'offline' }));
            }
            return 'offline';
          }
        }, []);
    
        useEffect(() => {
          const controller = new AbortController();
          lifetime.current = controller;
          let timer;
          const poll = async () => {
            const state = await refresh();
            if (!controller.signal.aborted) {
              timer = setTimeout(poll, state === 'indexing' || state === 'starting' ? 775 : 2800);
            }
          };
          void poll();
          return () => {
            controller.abort();
            clearTimeout(timer);
            dragDepth.current = 0;
          };
        }, [refresh]);
    
        useEffect(() => {
          const element = dialog.current;
          if (!removeDoc || !element) return;
          if (!element.open) element.showModal();
          return () => { if (element.open) element.close(); };
        }, [removeDoc]);
    
        function runAction(action, run, onFailure = message => setNotice({ kind: 'error', message })) {
          const signal = lifetime.current?.signal;
          if (mutation.current || !signal || signal.aborted) return;
          mutation.current = action;
          setBusy(action);
          setNotice(null);
          void (async () => {
            try {
              await run(signal);
            } catch (error) {
              if (!signal.aborted) onFailure(failureMessage(error, t('libraryError')));
            } finally {
              if (!signal.aborted) {
                mutation.current = null;
                setBusy(null);
              }
            }
          })();
        }
    
        function upload(fileList) {
          const files = [...fileList];
          if (!files.length) return;
          runAction('upload', async signal => {
            let imported = 0;
            let firstError = '';
            const valid = files.filter(file => extensions.has(extension(file.name)));
            if (valid.length !== files.length) firstError = t('libraryBadType');
            for (const file of valid) {
              if (signal.aborted) return;
              try {
                await request('/upload', {
                  method: 'POST', signal, body: file,
                  headers: { 'content-type': 'application/octet-stream', 'x-dsh-scholar-file': encodeURIComponent(file.name) },
                });
                imported += 1;
              } catch (error) {
                if (!firstError) firstError = failureMessage(error, t('libraryError'));
              }
            }
            if (signal.aborted) return;
            if (imported) await request('/scan', { ...json(), signal }).catch(() => {});
            await refresh();
            if (signal.aborted) return;
            const failed = files.length - imported;
            const message = failed
              ? [t('libraryImportPartial', { count: imported, failed }), firstError].filter(Boolean).join(' ')
              : t('libraryImportSuccess', { count: imported });
            setNotice({ kind: failed ? 'error' : 'success', message });
          });
        }
    
        function open(path) {
          runAction('open', () => openFile(path));
        }
    
        function showGraph() {
          runAction('graph', async () => {
            if (typeof openGraph !== 'function') throw new Error(t('libraryGraphError'));
            await openGraph();
          });
        }
    
        function ask(text, documentId, send) {
          runAction('ask', () => navigateToQuestion({ query: text, documentId, send }));
        }
    
        function rescan() {
          runAction('scan', async signal => {
            await request('/scan', { ...json(), signal });
            await refresh();
          });
        }
    
        function retryDocument(id) {
          runAction('retry', async signal => {
            await request('/retry', { ...json({ id }), signal });
            await refresh();
          });
        }
    
        function endRemove() {
          setRemoveDoc(null);
          setRemoveError(null);
        }
    
        function remove() {
          if (!removeDoc) return;
          setRemoveError(null);
          runAction('remove', async signal => {
            await request('/remove', { ...json({ id: removeDoc.id }), signal });
            await refresh();
            if (!signal.aborted) {
              endRemove();
              setNotice({ kind: 'success', message: t('libraryRemoved') });
            }
          }, setRemoveError);
        }
    
        function enterDrag(event) {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          dragDepth.current += 1;
          setDragging(true);
        }
    
        function leaveDrag() {
          if (dragDepth.current > 0) dragDepth.current -= 1;
          if (dragDepth.current === 0) setDragging(false);
        }
    
        function overDrag(event) {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = mutation.current ? 'none' : 'copy';
        }
    
        function dropFiles(event) {
          if (!dragDepth.current && !event.dataTransfer.files.length) return;
          event.preventDefault();
          event.stopPropagation();
          dragDepth.current = 0;
          setDragging(false);
          upload(event.dataTransfer.files);
        }
    
        const documents = Array.isArray(snapshot.documents) ? snapshot.documents : [];
        const locale = t('libraryDateLocale');
        const calendar = useMemo(() => ({
          short: new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric' }),
          full: new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' }),
          time: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
          names: new Intl.Collator(locale, { sensitivity: 'base', numeric: true }),
        }), [locale]);
        const currentYear = new Date().getFullYear();
        const counts = { all: documents.length, pdf: 0, docx: 0, pptx: 0, notes: 0 };
        const searchQuery = query.trim();
        const normalizedQuery = searchQuery.normalize('NFKC').toLocaleLowerCase();
        const filtered = [];
        for (const doc of documents) {
          const kind = documentKind(doc.name);
          counts[kind] += 1;
          if (filter !== 'all' && kind !== filter) continue;
          if (!doc.name.normalize('NFKC').toLocaleLowerCase().includes(normalizedQuery)) continue;
          const indexedTime = dateValue(doc.indexedAt);
          const isIndexedDate = Number.isFinite(indexedTime);
          const timestamp = isIndexedDate ? indexedTime : dateValue(doc.mtime);
          const date = new Date(timestamp);
          filtered.push({ doc, kind, date, isIndexedDate });
        }
        filtered.sort((left, right) => {
          const alphabetical = calendar.names.compare(left.doc.name, right.doc.name);
          if (sort === 'name') return alphabetical;
          return ((right.date.getTime() || 0) - (left.date.getTime() || 0)) || alphabetical;
        });
        const indexing = busy === 'upload' || snapshot.state === 'indexing' ||
          documents.some(doc => doc.status === 'indexing' || doc.status === 'pending');
        const online = snapshot.state === 'ready' || snapshot.state === 'indexing';
        const canAsk = online && documents.some(doc => doc.status === 'ready') && !busy;
        const status = indexing ? 'indexing' : online ? 'ready' : 'starting';
        const statusText = status === 'ready' ? t('libraryReady', { count: documents.length }) :
          status === 'indexing' ? t('libraryIndexing') : t('libraryStarting');
    
        function iconButton(symbol, label, action, extra = {}) {
          return h('button', {
            type: 'button', className: 'scholar-library-icon-button', title: label,
            'aria-label': label, onClick: action, ...extra,
          }, icon(symbol));
        }
    
        function importButton() {
          return h('button', {
            type: 'button', className: 'scholar-library-import', disabled: Boolean(busy),
            onClick: () => picker.current?.click(),
          }, icon('plus', 18), t(busy === 'upload' ? 'libraryImporting' : 'libraryImport'));
        }
    
        function documentCard({ doc, kind, date, isIndexedDate }) {
          const rawKind = extension(doc.name);
          const type = { pdf: 'PDF', doc: 'Word 97–2003', docx: 'Word', pptx: 'PPT', xlsx: 'Excel', md: 'Markdown', txt: 'TXT' }[rawKind] ?? rawKind.toUpperCase();
          const meta = [describeSize(doc.size), type, doc.demo && t('libraryDemo')].filter(Boolean).join(' · ');
          const hasDate = Number.isFinite(date.getTime());
          const dateMark = hasDate && h('time', {
            className: 'scholar-library-date',
            dateTime: date.toISOString(),
            title: t(isIndexedDate ? 'libraryIndexedTime' : 'libraryModifiedTime', {
              time: calendar.full.format(date) + ' ' + calendar.time.format(date),
            }),
          }, icon('calendar', 13), (date.getFullYear() === currentYear ? calendar.short : calendar.full).format(date));
          const statusType = doc.status === 'ready' ? 'ready' : doc.status === 'failed' ? 'failed' : 'indexing';
          const pillText = t(statusType === 'ready' ? 'libraryLearned' : statusType === 'failed' ? 'libraryFailed'
            : doc.phase === 'ocr' ? 'libraryRecognizing' : 'libraryLearning');
          const pill = [h('i', { key: 'mark', 'aria-hidden': true }), pillText];
          return h('li', { className: 'scholar-library-card', key: doc.id, 'data-document-id': doc.id },
            h('span', { className: 'scholar-library-file-icon', 'data-type': kind, 'aria-hidden': true }, icon(kind, 27)),
            statusType === 'failed'
              ? h('button', {
                type: 'button', className: 'scholar-library-doc-status', 'data-status': statusType,
                title: doc.error || t('libraryRetryDocument', { name: doc.name }), disabled: Boolean(busy),
                'aria-label': t('libraryRetryDocument', { name: doc.name }), onClick: () => retryDocument(doc.id),
              }, ...pill)
              : h('span', { className: 'scholar-library-doc-status', 'data-status': statusType }, ...pill),
            h('div', { className: 'scholar-library-card-copy' },
              h('h2', { title: doc.name }, doc.name),
              h('p', null, view === 'gallery' && dateMark,
                view === 'gallery' && hasDate && meta && h('span', { 'aria-hidden': true }, '·'),
                h('span', { className: 'scholar-library-file-meta' }, meta))),
            view === 'list' && dateMark,
            h('div', { className: 'scholar-library-card-actions' },
              h('button', {
                type: 'button', className: 'scholar-library-read', disabled: statusType !== 'ready' || Boolean(busy),
                title: statusType !== 'ready' ? t('libraryReadUnavailable') : undefined,
                onClick: () => ask(t('libraryReadPrompt', { name: doc.name }), doc.id, true),
              }, icon('sparkle', 16), t('libraryRead')),
              h('button', { type: 'button', disabled: Boolean(busy), onClick: () => open(doc.id) }, icon('out', 15), t('libraryOpen')),
              canvasTypes.test(doc.name) && h('button', { type: 'button', disabled: Boolean(busy), onClick: () => preview(doc.id) },
                icon(kind, 15), t('canvasPreview')),
              !doc.demo && h('button', {
                type: 'button', disabled: Boolean(busy), onClick: () => setRemoveDoc(doc),
              }, icon('trash', 15), t('libraryRemove'))));
        }
    
        return h('section', {
          className: 'dsh-scholar-library-panel', 'aria-labelledby': titleId,
          onDragEnter: enterDrag, onDragLeave: leaveDrag, onDragOver: overDrag, onDrop: dropFiles,
        },
        h('div', { className: 'scholar-library-scroll' },
          h('header', { className: 'scholar-library-header' },
            h('div', { className: 'scholar-library-inner scholar-library-head-grid' },
              h('div', { className: 'scholar-library-heading' },
                h('h1', { id: titleId }, t('library')),
                h('div', { role: 'status', className: 'scholar-library-status-wrap' },
                  h(status === 'starting' ? 'button' : 'span', {
                    className: 'scholar-library-engine-status', 'data-status': status,
                    ...(status === 'starting' ? {
                      type: 'button', title: snapshot.error || t('libraryRetryEngine'), onClick: rescan, disabled: Boolean(busy),
                    } : {}),
                  }, h('i', { 'aria-hidden': true }), statusText))),
              h('div', { className: 'scholar-library-controls' },
                h('div', { className: 'scholar-library-search-field' },
                  icon('search'),
                  h('input', {
                    ref: search, type: 'search', value: query, spellCheck: false,
                    'aria-label': t('librarySearch'), placeholder: t('librarySearch'),
                    onChange: event => setQuery(event.currentTarget.value),
                    onKeyDown: event => {
                      if (event.key === 'Escape') setQuery('');
                      if (event.key === 'Enter' && !event.nativeEvent.isComposing && searchQuery && canAsk) {
                        event.preventDefault();
                        ask(searchQuery, undefined, true);
                      }
                    },
                  }),
                  query && iconButton('close', t('libraryClear'), () => {
                    setQuery('');
                    search.current?.focus();
                  })),
                importButton(),
                h('button', {
                  type: 'button', className: 'scholar-library-graph', title: t('libraryGraphHint'),
                  onClick: showGraph, disabled: Boolean(busy),
                }, icon('graph', 18), t('libraryGraph')),
                iconButton('folder', t('libraryOpenFolder'), () => open(), { disabled: Boolean(busy) }),
                h('input', {
                  ref: picker, type: 'file', hidden: true, multiple: true,
                  accept: '.pdf,.doc,.docx,.pptx,.xlsx,.md,.txt,.png,.jpg,.jpeg',
                  onChange: event => { upload(event.currentTarget.files); event.currentTarget.value = ''; },
                })),
              searchQuery && h('button', {
                type: 'button', className: 'scholar-library-suggestion', disabled: !canAsk,
                title: canAsk ? undefined : t('libraryCrossUnavailable'),
                onClick: () => ask(searchQuery, undefined, true),
              }, icon('sparkle'), h('span', null, t('libraryCrossSearch', { query: searchQuery })), icon('arrow')))),
          h('div', { className: 'scholar-library-inner scholar-library-content' },
            h('div', { className: 'scholar-library-tool-row' },
              h('div', { className: 'scholar-library-filter-scroll' },
                h('div', {
                  className: 'scholar-library-filter', role: 'group', 'aria-label': t('libraryFileType'),
                  style: { '--library-filter-index': filters.findIndex(([id]) => id === filter) },
                }, h('i', { 'aria-hidden': true }),
                ...filters.map(([value, label]) => h('button', {
                  key: value, type: 'button', 'aria-pressed': filter === value, onClick: () => setFilter(value),
                  'aria-label': t(label), 'aria-description': t('libraryFilterCount', { count: counts[value] }),
                }, t(label), h('span', { 'aria-hidden': true }, counts[value]))))),
              h('div', { className: 'scholar-library-tools' },
                h('label', { className: 'scholar-library-sort' },
                  h('select', { 'aria-label': t('librarySort'), value: sort, onChange: event => setSort(event.currentTarget.value) },
                    h('option', { value: 'latest' }, t('librarySortLatest')),
                    h('option', { value: 'name' }, t('librarySortName'))),
                  icon('chevron', 14)),
                iconButton('refresh', t('libraryRefresh'), rescan, { disabled: Boolean(busy), 'data-refreshing': busy === 'scan' }),
                h('div', { className: 'scholar-library-view', role: 'group', 'aria-label': t('libraryView') },
                  iconButton('grid', t('libraryGallery'), () => setView('gallery'), { 'aria-pressed': view === 'gallery' }),
                  iconButton('list', t('libraryList'), () => setView('list'), { 'aria-pressed': view === 'list' })))),
            notice && h('p', { className: 'scholar-library-notice', 'data-kind': notice.kind, role: notice.kind === 'error' ? 'alert' : 'status' }, notice.message),
            filtered.length > 0
              ? h('ul', { className: 'scholar-library-documents', 'data-view': view }, ...filtered.map(documentCard))
              : h('div', { className: 'scholar-library-empty' },
                h('div', { className: 'scholar-library-empty-mark' }, bookStack()),
                h('h2', null, t(documents.length ? 'libraryNoResults' : 'libraryEmpty')),
                h('p', null, t(documents.length ? 'libraryNoResultsDetail' : 'libraryEmptyDetail')),
                documents.length ? h('button', {
                  type: 'button', className: 'scholar-library-secondary', onClick: () => { setQuery(''); setFilter('all'); },
                }, t('libraryResetFilters')) : importButton()))),
          dragging && h('div', { className: 'scholar-library-drop', role: 'status' },
            h('div', null, icon('upload', 42), h('strong', null, t('libraryDrop')), h('p', null, t('libraryDropTypes')))),
          removeDoc && h('dialog', {
            ref: dialog, className: 'scholar-library-dialog', 'aria-labelledby': dialogTitle, 'aria-describedby': dialogDetail,
            onCancel: event => { event.preventDefault(); if (busy !== 'remove') endRemove(); },
          }, h('h2', { id: dialogTitle }, t('libraryRemoveTitle', { name: removeDoc.name })),
          h('p', { id: dialogDetail }, t('libraryRemoveDetail')),
          removeError && h('p', { role: 'alert', className: 'scholar-library-dialog-error' }, removeError),
          h('div', { className: 'scholar-library-dialog-actions' },
            h('button', { type: 'button', autoFocus: true, className: 'scholar-library-secondary', onClick: endRemove, disabled: busy === 'remove' }, t('libraryCancel')),
            h('button', { type: 'button', className: 'scholar-library-secondary', onClick: remove, disabled: busy === 'remove' }, t('libraryRemoveIndex')))));
      };
    }
    const canvasBase = '/api/dsh-scholar-canvas';
    const canvasTypes = /\.(?:docx?|pptx|xlsx|pdf)$/iu;
    
    function configureCanvas(ctx, signal, prepareSession) {
      const listeners = new Set();
      let documentRef = null;
      let modification = null;
      let widthRatio = .56;
      const revision = () => modification;
      const snapshot = () => documentRef;
      const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
      const notify = () => listeners.forEach(listener => listener());
      const opened = new Set();
      const close = () => { documentRef = null; notify(); };
    
      function open(ref, owner, key = null, sessionId = null, closeSource = null) {
        if (signal.aborted || key && opened.has(key)) return;
        if (key) {
          opened.add(key);
          if (opened.size > 128) opened.delete(opened.values().next().value);
        }
        documentRef = { ref, owner, sessionId, closeSource };
        notify();
      }
    
      function openNative(ref, sessionId, closeSource) {
        if (documentRef?.ref.kind === ref.kind && documentRef.ref.name === ref.name && documentRef.sessionId === sessionId) {
          documentRef.closeSource = closeSource;
        } else open(ref, null, null, sessionId, closeSource);
      }
    
      function CanvasSeat() {
        const current = useSyncExternalStore(subscribe, snapshot);
        const { subscribe: subscribePanel, getSnapshot: currentPanel } = ctx.layout.panelInfo;
        const { activePanelId } = useSyncExternalStore(subscribePanel, currentPanel);
        const marker = useRef(null);
        const connection = useRef(null);
        const newest = useRef(current);
        newest.current = current;
        const shown = Boolean(current) && activePanelId !== graphPanel;
    
        useEffect(() => {
          if (current && activePanelId === graphPanel) close();
        }, [current, activePanelId]);
    
        useEffect(() => {
          if (!shown) return;
          const overlay = marker.current?.closest('[data-shell-overlay]');
          const frame = overlay?.parentElement;
          const rail = frame?.querySelector(':scope > [data-rightbar-col]');
          const leftColumn = rail?.previousElementSibling?.previousElementSibling;
          if (!frame || !rail || !leftColumn) return;
    
          const live = new AbortController();
          const requestSignal = AbortSignal.any([live.signal, signal]);
          const pane = document.createElement('aside');
          pane.className = 'dsh-scholar-canvas-pane';
          pane.setAttribute('aria-label', '文档预览与批注');
          const browser = document.createElement('iframe');
          browser.title = 'Scholar Canvas 文档预览与批注';
          browser.src = canvasBase + '/index.html';
          browser.referrerPolicy = 'no-referrer';
          browser.setAttribute('sandbox', 'allow-scripts allow-same-origin');
          const handle = document.createElement('div');
          handle.className = 'dsh-scholar-canvas-divider';
          handle.tabIndex = 0;
          handle.setAttribute('role', 'separator');
          handle.setAttribute('aria-label', '调整文档画布宽度');
          handle.setAttribute('aria-orientation', 'vertical');
          handle.setAttribute('aria-valuemin', '30');
          handle.setAttribute('aria-valuemax', '72');
          pane.append(handle, browser);
          rail.append(pane);
    
          function resize() {
            const left = frame.hasAttribute('data-sidebar-drawer') ? 0 : leftColumn.offsetWidth;
            const available = Math.max(0, frame.clientWidth - left);
            const width = Math.round(available * widthRatio);
            frame.style.setProperty('--scholar-canvas-left', left + 'px');
            frame.style.setProperty('--scholar-canvas-width', width + 'px');
            handle.setAttribute('aria-valuenow', String(Math.round(widthRatio * 100)));
          }
          resize();
          const geometry = new ResizeObserver(resize);
          geometry.observe(frame);
          geometry.observe(leftColumn);
    
          const send = (type, body = {}) => browser.contentWindow?.postMessage({ source: 'scholar-canvas-parent', type, ...body }, location.origin);
          const theme = () => send('theme', { dark: document.body.hasAttribute('data-ds-dark-theme') });
          const themeChanges = new MutationObserver(theme);
          themeChanges.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] });
          let ready = false;
          const documentMessage = () => { if (ready && newest.current) send('document', { ref: newest.current.ref }); };
          connection.current = documentMessage;
          window.addEventListener('message', event => {
            if (event.source !== browser.contentWindow || event.origin !== location.origin || event.data?.source !== 'scholar-canvas') return;
            const message = event.data;
            if (message.type === 'ready') { ready = true; theme(); documentMessage(); }
            if (message.type === 'close') {
              const dismiss = newest.current?.closeSource;
              close();
              dismiss?.();
            }
            if (message.type === 'session' && typeof message.requestId === 'string' && /^[a-f\d-]{36}$/u.test(message.requestId)) {
              const current = newest.current;
              const { requestId } = message;
              if (!current) return;
              current.sessionRequest ??= prepareSession(current.sessionId, requestSignal, () => newest.current === current).then(sessionId => {
                current.sessionId = sessionId;
                return sessionId;
              }).finally(() => { current.sessionRequest = null; });
              void current.sessionRequest.then(sessionId => {
                if (!requestSignal.aborted && newest.current === current) send('session-result', { requestId, sessionId });
              }).catch(() => {
                if (!requestSignal.aborted && newest.current === current) send('session-result', { requestId, text: '暂时无法连接主工作台对话，请重试。' });
              });
            }
            if (message.type === 'record' && newest.current?.owner) {
              modification = { ...message, owner: newest.current.owner };
              notify();
            }
            if (message.type === 'native' && /^[a-f0-9]{64}$/u.test(message.id ?? '') && Number.isSafeInteger(message.version)) {
              void (async () => {
                const response = await fetch(canvasBase + '/native', { method: 'POST', signal: requestSignal,
                  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
                    id: message.id, version: message.version, folder: message.folder === true,
                  }) });
                if (!response.ok) throw new Error();
                const { path } = await response.json();
                requestSignal.throwIfAborted();
                if (!(await ctx.remote.desktopFiles.open({ path })).ok) throw new Error();
              })().catch(() => { if (!requestSignal.aborted) send('notice', { text: '系统暂时无法打开此文件。' }); });
            }
          }, { signal: requestSignal });
    
          function drag(event) {
            const available = Math.max(1, frame.clientWidth - (frame.hasAttribute('data-sidebar-drawer') ? 0 : leftColumn.offsetWidth));
            widthRatio = Math.max(.3, Math.min(.72, (frame.getBoundingClientRect().right - event.clientX) / available));
            resize();
          }
          handle.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            frame.classList.add('dsh-scholar-canvas-dragging');
            handle.setPointerCapture(event.pointerId);
            event.preventDefault();
          }, { signal: requestSignal });
          handle.addEventListener('pointermove', event => { if (handle.hasPointerCapture(event.pointerId)) drag(event); }, { signal: requestSignal });
          handle.addEventListener('lostpointercapture', () => frame.classList.remove('dsh-scholar-canvas-dragging'), { signal: requestSignal });
          handle.addEventListener('keydown', event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            widthRatio = Math.max(.3, Math.min(.72, widthRatio + (event.key === 'ArrowLeft' ? .025 : -.025)));
            resize();
          }, { signal: requestSignal });
          frame.classList.add('dsh-scholar-canvas-open');
    
          return () => {
            live.abort();
            geometry.disconnect();
            themeChanges.disconnect();
            connection.current = null;
            pane.remove();
            frame.classList.remove('dsh-scholar-canvas-open', 'dsh-scholar-canvas-dragging');
            frame.style.removeProperty('--scholar-canvas-left');
            frame.style.removeProperty('--scholar-canvas-width');
          };
        }, [shown]);
    
        useEffect(() => { if (shown) connection.current?.(); }, [current, shown]);
        return h('span', { ref: marker, hidden: true });
      }
    
      return { open, openNative, close, subscribe, revision, CanvasSeat };
    }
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
    const libraryStyles = ".dsh-scholar-library-panel {\n  --sl-page: light-dark(#f5f8fb, #171a21);\n  --sl-pearl: light-dark(#e6effa, #242d3b);\n  --sl-ink: var(--scholar-fg, light-dark(#1d1d1f, #f5f5f7));\n  --sl-muted: var(--scholar-muted, light-dark(#656870, #aeb4c0));\n  --sl-glass: var(--scholar-glass, light-dark(#ffffffb8, #212732bc));\n  --sl-line: var(--scholar-stroke, light-dark(#20365a1c, #ffffff20));\n  --sl-bright: light-dark(#ffffffe8, #ffffff16);\n  --sl-ambient: light-dark(#2648731c, #090d18b0);\n  --sl-focus: light-dark(#2469d2, #83b9ff);\n  --sl-action: light-dark(#1459c3, #a6caff);\n  --sl-blue-tint: light-dark(#dceaffc7, #2a4f8260);\n  --sl-green-ink: light-dark(#13664f, #97e1c0);\n  --sl-green-tint: light-dark(#d8f2e7bd, #1a58454f);\n  --sl-green-dot: light-dark(#188464, #70cbaa);\n  --sl-amber-ink: light-dark(#805213, #f1c785);\n  --sl-amber-tint: light-dark(#f6e9cfcb, #7954134a);\n  --sl-rose-ink: light-dark(#a93344, #ffaab6);\n  --sl-rose-tint: light-dark(#f9e3e8d1, #8138454e);\n  --sl-segment: light-dark(#fffc, #3a4458);\n  --sl-segment-shadow: light-dark(#2e47722a, #080d1d88);\n  --sl-graph-ink: light-dark(#303f91, #d7e0ff);\n  --sl-graph-line: light-dark(#818de185, #9d9af46e);\n  --sl-graph-start: light-dark(#fcfdff, #333a63);\n  --sl-graph-end: light-dark(#e9edfe, #20283e);\n  --sl-gap: clamp(15px, 2.1cqi, 24px);\n  --sl-gutter: clamp(15px, 2.7cqi, 32px);\n  --sl-ease: var(--scholar-curve, cubic-bezier(.22, 1, .36, 1));\n  container: dsh-scholar-shelf / inline-size;\n  position: relative;\n  display: flex;\n  flex: 1;\n  min-inline-size: 0;\n  min-block-size: 0;\n  overflow: hidden;\n  isolation: isolate;\n  color: var(--sl-ink);\n  background:\n    radial-gradient(ellipse 90% 330px at 82% 0, var(--sl-pearl), transparent 100%),\n    var(--sl-page);\n  font-family: var(--scholar-font, system-ui, sans-serif);\n  animation: scholar-library-arrive 220ms var(--sl-ease) both;\n}\n\nhtml[data-platform=\"darwin\"] .dsh-scholar-library-panel {\n  padding-block-start: var(--dsh-frame-top-clearance, 0px);\n}\n\n.dsh-scholar-library-panel,\n.dsh-scholar-library-panel * { box-sizing: border-box; }\n\n.dsh-scholar-library-panel :where(button, input, select) {\n  color: inherit;\n  font: inherit;\n}\n\n.dsh-scholar-library-panel button {\n  min-inline-size: 0;\n  border: 0;\n  cursor: pointer;\n}\n\n.dsh-scholar-library-panel button:disabled { cursor: default; opacity: .54; }\n\n.dsh-scholar-library-panel :where(button, input, select):focus-visible {\n  outline: 2px solid var(--sl-focus);\n  outline-offset: 3px;\n}\n\n.dsh-scholar-library-panel :where(h1, h2, p, ul) { margin: 0; }\n.dsh-scholar-library-panel svg { display: block; flex: none; }\n.dsh-scholar-library-panel ::selection { color: var(--sl-ink); background: var(--sl-blue-tint); }\n\n.scholar-library-scroll {\n  flex: 1;\n  max-inline-size: 100%;\n  min-inline-size: 0;\n  overflow: auto;\n  scrollbar-gutter: stable;\n  scrollbar-color: var(--sl-line) transparent;\n  overscroll-behavior: contain;\n}\n\n.scholar-library-inner {\n  inline-size: 100%;\n  max-inline-size: 1350px;\n  margin-inline: auto;\n}\n\n.scholar-library-header {\n  position: sticky;\n  z-index: 2;\n  inset-block-start: 0;\n  padding: 20px var(--sl-gutter) 11px;\n  background: linear-gradient(var(--sl-page), color-mix(in srgb, var(--sl-page) 85%, transparent) 82%, transparent);\n}\n\n.scholar-library-head-grid {\n  display: grid;\n  grid-template-columns: minmax(150px, .66fr) minmax(386px, 1.48fr);\n  align-items: center;\n  gap: 12px 20px;\n  padding: clamp(17px, 2.3cqi, 26px);\n  border: 1px solid var(--sl-line);\n  border-radius: 19px;\n  background:\n    linear-gradient(115deg, color-mix(in srgb, var(--sl-glass) 95%, transparent), color-mix(in srgb, var(--sl-pearl) 53%, var(--sl-glass))),\n    var(--sl-glass);\n  box-shadow: inset 0 1px 0 var(--sl-bright), 0 6px 20px -13px var(--sl-ambient);\n  backdrop-filter: blur(21px) saturate(132%);\n}\n\n.scholar-library-heading { min-inline-size: 0; }\n\n.scholar-library-heading h1 {\n  font-size: clamp(27px, 3.15cqi, 36px);\n  font-weight: 730;\n  letter-spacing: -.035em;\n  line-height: 1.15;\n}\n\n.scholar-library-status-wrap { margin-block-start: 9px; }\n\n.scholar-library-engine-status,\n.scholar-library-doc-status {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  min-inline-size: 0;\n  max-inline-size: 100%;\n  border-radius: 999px;\n  font-size: 12px;\n  font-weight: 620;\n  line-height: 1.35;\n}\n\n.scholar-library-engine-status { min-block-size: 23px; padding: 3px 9px 3px 8px; }\n.scholar-library-doc-status {\n  align-self: start;\n  justify-self: end;\n  min-block-size: 22px;\n  padding: 3px 8px 3px 7px;\n  white-space: nowrap;\n}\n\n.scholar-library-engine-status i,\n.scholar-library-doc-status i {\n  flex: none;\n  inline-size: 6px;\n  block-size: 6px;\n  border-radius: 50%;\n  background: currentColor;\n}\n\n.scholar-library-engine-status[data-status=\"ready\"],\n.scholar-library-doc-status[data-status=\"ready\"] {\n  color: var(--sl-green-ink);\n  background: var(--sl-green-tint);\n}\n\n.scholar-library-engine-status[data-status=\"ready\"] i {\n  background: var(--sl-green-dot);\n  animation: scholar-library-breathe 3s ease-in-out infinite;\n}\n\n.scholar-library-doc-status[data-status=\"ready\"] i { background: var(--sl-green-dot); }\n.scholar-library-engine-status[data-status=\"indexing\"],\n.scholar-library-doc-status[data-status=\"indexing\"] { color: var(--sl-action); background: var(--sl-blue-tint); }\n.scholar-library-engine-status[data-status=\"indexing\"] i {\n  inline-size: 9px;\n  block-size: 9px;\n  border: 1.25px solid currentColor;\n  border-inline-end-color: transparent;\n  background: transparent;\n  animation: scholar-library-spin .95s linear infinite;\n}\n.scholar-library-doc-status[data-status=\"indexing\"] {\n  background-image: linear-gradient(110deg, transparent 29%, var(--sl-bright) 49%, transparent 66%);\n  background-size: 215% 100%;\n  animation: scholar-library-shimmer 2.15s ease-in-out infinite;\n}\n\n.scholar-library-engine-status[data-status=\"starting\"] { color: var(--sl-amber-ink); background: var(--sl-amber-tint); }\n.scholar-library-doc-status[data-status=\"failed\"] { color: var(--sl-rose-ink); background: var(--sl-rose-tint); }\n\n.scholar-library-controls {\n  display: grid;\n  grid-template-columns: minmax(108px, 1fr) max-content max-content max-content;\n  align-items: center;\n  gap: 8px;\n  min-inline-size: 0;\n}\n\n.scholar-library-search-field {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  min-inline-size: 0;\n  min-block-size: 42px;\n  padding-inline: 12px 5px;\n  border: 1px solid var(--sl-line);\n  border-radius: 12px;\n  color: var(--sl-muted);\n  background: color-mix(in srgb, var(--sl-glass) 80%, transparent);\n  box-shadow: inset 0 1px 0 var(--sl-bright);\n}\n\n.scholar-library-search-field:focus-within {\n  border-color: color-mix(in srgb, var(--sl-focus) 65%, transparent);\n  box-shadow: 0 0 0 3px var(--sl-blue-tint);\n}\n\n.scholar-library-search-field input {\n  display: block;\n  flex: 1;\n  inline-size: 0;\n  min-inline-size: 0;\n  min-block-size: 38px;\n  padding: 0;\n  border: 0;\n  outline: none;\n  color: var(--sl-ink);\n  background: transparent;\n  font-size: 13px;\n  text-overflow: ellipsis;\n}\n\n.scholar-library-search-field input:focus-visible { outline: none; }\n.scholar-library-search-field input::placeholder { color: var(--sl-muted); opacity: 1; }\n.scholar-library-search-field input::-webkit-search-cancel-button { display: none; }\n\n.scholar-library-icon-button {\n  display: inline-grid;\n  place-items: center;\n  inline-size: 42px;\n  block-size: 42px;\n  padding: 0;\n  border-radius: 12px;\n  color: var(--sl-muted);\n  background: color-mix(in srgb, var(--sl-glass) 82%, transparent);\n  box-shadow: inset 0 0 0 1px var(--sl-line), inset 0 1px 0 var(--sl-bright);\n  transition: background-color 150ms var(--sl-ease), color 150ms var(--sl-ease);\n}\n\n.scholar-library-search-field .scholar-library-icon-button {\n  inline-size: 30px;\n  block-size: 30px;\n  background: transparent;\n  box-shadow: none;\n  border-radius: 7px;\n}\n\n.scholar-library-search-field .scholar-library-icon-button svg { inline-size: 16px; block-size: 16px; }\n\n.scholar-library-import,\n.scholar-library-graph,\n.scholar-library-secondary {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 6px;\n  min-block-size: 40px;\n  padding: 8px 14px;\n  border-radius: 999px;\n  font-size: 13px;\n  font-weight: 670;\n  line-height: 1.3;\n  white-space: nowrap;\n}\n\n.scholar-library-import {\n  min-block-size: 42px;\n  color: #fff;\n  background: linear-gradient(#246ce3, #195bc9);\n  box-shadow: inset 0 1px 0 #ffffff42, 0 4px 10px #12428f2e;\n}\n\n.scholar-library-graph {\n  min-block-size: 42px;\n  color: var(--sl-graph-ink);\n  background: linear-gradient(136deg, var(--sl-graph-start), var(--sl-graph-end));\n  box-shadow: inset 0 0 0 1px var(--sl-graph-line), inset 0 1px 0 var(--sl-bright), 0 4px 13px -7px var(--sl-graph-line);\n  transition: box-shadow 190ms var(--sl-ease), background 190ms var(--sl-ease);\n}\n\n.scholar-library-secondary {\n  color: var(--sl-ink);\n  background: var(--sl-glass);\n  box-shadow: inset 0 0 0 1px var(--sl-line), inset 0 1px 0 var(--sl-bright);\n}\n\n.scholar-library-suggestion {\n  grid-column: 2;\n  display: flex;\n  align-items: center;\n  gap: 9px;\n  min-inline-size: 0;\n  min-block-size: 40px;\n  padding: 8px 12px;\n  border-radius: 11px;\n  color: var(--sl-action);\n  background: var(--sl-glass);\n  box-shadow: inset 0 0 0 1px var(--sl-line), inset 0 1px 0 var(--sl-bright);\n  font-size: 13px;\n  font-weight: 610;\n  text-align: start;\n  animation: scholar-library-appear 180ms var(--sl-ease) both;\n}\n\n.scholar-library-suggestion span {\n  flex: 1;\n  min-inline-size: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.scholar-library-content { padding: 8px var(--sl-gutter) 32px; }\n\n.scholar-library-tool-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 14px;\n  padding-block-end: 15px;\n  border-block-end: 1px solid var(--sl-line);\n}\n\n.scholar-library-filter-scroll {\n  max-inline-size: 100%;\n  min-inline-size: 0;\n  overflow-x: auto;\n  scrollbar-width: thin;\n}\n\n.scholar-library-filter,\n.scholar-library-view {\n  display: grid;\n  padding: 4px;\n  border: 1px solid var(--sl-line);\n  border-radius: 999px;\n  background: color-mix(in srgb, var(--sl-glass) 71%, transparent);\n  box-shadow: inset 0 1px 0 var(--sl-bright);\n}\n\n.scholar-library-filter {\n  position: relative;\n  grid-template-columns: repeat(5, minmax(84px, 1fr));\n  inline-size: max-content;\n  min-inline-size: min(100%, 428px);\n}\n\n.scholar-library-filter i {\n  position: absolute;\n  inset: 4px auto 4px 4px;\n  inline-size: calc((100% - 8px) / 5);\n  border-radius: 999px;\n  background: var(--sl-segment);\n  box-shadow: inset 0 1px 0 var(--sl-bright), 0 2px 5px var(--sl-segment-shadow);\n  transform: translateX(calc(var(--library-filter-index) * 100%));\n  transition: transform 220ms var(--sl-ease);\n  pointer-events: none;\n}\n\n.scholar-library-filter button {\n  position: relative;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  gap: 5px;\n  min-block-size: 33px;\n  padding: 5px 10px;\n  border-radius: 999px;\n  color: var(--sl-muted);\n  background: transparent;\n  font-size: 13px;\n  font-weight: 610;\n  white-space: nowrap;\n}\n\n.scholar-library-filter button[aria-pressed=\"true\"] { color: var(--sl-action); }\n.scholar-library-filter button span { font-size: 11px; font-variant-numeric: tabular-nums; opacity: .84; }\n\n.scholar-library-tools { display: flex; flex: none; align-items: center; gap: 8px; }\n.scholar-library-sort { position: relative; display: inline-flex; align-items: center; }\n.scholar-library-sort select {\n  appearance: none;\n  min-block-size: 38px;\n  padding: 7px 27px 7px 12px;\n  border: 1px solid var(--sl-line);\n  border-radius: 999px;\n  color: var(--sl-ink);\n  background: color-mix(in srgb, var(--sl-glass) 89%, transparent);\n  box-shadow: inset 0 1px 0 var(--sl-bright);\n  cursor: pointer;\n  font-size: 12px;\n  font-weight: 620;\n}\n.scholar-library-sort option { color: var(--sl-ink); background: var(--sl-page); }\n.scholar-library-sort svg { position: absolute; inset-inline-end: 9px; color: var(--sl-muted); pointer-events: none; }\n.scholar-library-tools > .scholar-library-icon-button { inline-size: 38px; block-size: 38px; }\n.scholar-library-view { grid-template-columns: repeat(2, auto); gap: 1px; padding: 3px; }\n\n.scholar-library-view .scholar-library-icon-button {\n  inline-size: 36px;\n  block-size: 32px;\n  border-radius: 999px;\n  background: transparent;\n  box-shadow: none;\n}\n\n.scholar-library-view .scholar-library-icon-button[aria-pressed=\"true\"] {\n  color: var(--sl-action);\n  background: var(--sl-blue-tint);\n  box-shadow: inset 0 1px 0 var(--sl-bright);\n}\n\n.scholar-library-tools [data-refreshing=\"true\"] svg { animation: scholar-library-spin 900ms linear infinite; }\n\n.scholar-library-documents {\n  display: grid;\n  grid-template-columns: repeat(3, minmax(0, 1fr));\n  gap: var(--sl-gap);\n  padding: var(--sl-gap) 0 0;\n  list-style: none;\n}\n\n.scholar-library-documents[data-view=\"list\"] { grid-template-columns: minmax(0, 1fr); gap: 8px; }\n\n.scholar-library-card {\n  display: grid;\n  grid-template:\n    \"type status\" auto\n    \"copy copy\" 1fr\n    \"actions actions\" auto / minmax(0, 1fr) max-content;\n  align-items: start;\n  gap: 12px;\n  min-inline-size: 0;\n  padding: clamp(13px, 1.65cqi, 19px);\n  border: 1px solid var(--sl-line);\n  border-radius: 16px;\n  background: linear-gradient(145deg, var(--sl-glass), color-mix(in srgb, var(--sl-pearl) 34%, var(--sl-glass)));\n  box-shadow: inset 0 1px 0 var(--sl-bright), 0 7px 16px -12px var(--sl-ambient);\n  transition: transform 220ms var(--sl-ease), border-color 180ms var(--sl-ease), box-shadow 180ms var(--sl-ease);\n}\n\n.scholar-library-card:focus-within { border-color: color-mix(in srgb, var(--sl-focus) 67%, transparent); }\n.scholar-library-card .scholar-library-doc-status { grid-area: status; }\n\n.scholar-library-file-icon {\n  --sl-type-ink: light-dark(#565e72, #c4cce0);\n  --sl-type-paint: light-dark(#e4e7f0, #394052);\n  grid-area: type;\n  display: grid;\n  place-items: center;\n  inline-size: 47px;\n  block-size: 49px;\n  border-radius: 13px;\n  color: var(--sl-type-ink);\n  background: linear-gradient(145deg, color-mix(in srgb, var(--sl-type-paint) 63%, var(--sl-glass)), var(--sl-type-paint));\n  box-shadow: inset 0 1px 0 var(--sl-bright), inset 0 0 0 1px color-mix(in srgb, var(--sl-type-ink) 18%, transparent);\n}\n\n.scholar-library-file-icon[data-type=\"pdf\"] {\n  --sl-type-ink: light-dark(#9b414b, #f3aab5);\n  --sl-type-paint: light-dark(#f2dce1, #593c46);\n}\n.scholar-library-file-icon[data-type=\"docx\"] {\n  --sl-type-ink: light-dark(#2c5f9c, #96bded);\n  --sl-type-paint: light-dark(#dbe8f5, #334965);\n}\n.scholar-library-file-icon[data-type=\"pptx\"] {\n  --sl-type-ink: light-dark(#984e2b, #f5b897);\n  --sl-type-paint: light-dark(#f3e0d5, #5c4139);\n}\n\n.scholar-library-card-copy { grid-area: copy; min-inline-size: 0; }\n.scholar-library-card-copy h2 {\n  display: -webkit-box;\n  overflow: hidden;\n  min-block-size: 2.66em;\n  font-size: 16px;\n  font-weight: 680;\n  letter-spacing: -.012em;\n  line-height: 1.33;\n  overflow-wrap: anywhere;\n  -webkit-box-orient: vertical;\n  -webkit-line-clamp: 2;\n}\n\n.scholar-library-card-copy p {\n  display: flex;\n  align-items: center;\n  gap: 5px;\n  margin-block-start: 7px;\n  padding-block-start: 7px;\n  border-block-start: 1px solid var(--sl-line);\n  color: var(--sl-muted);\n  font-size: 12px;\n  font-variant-numeric: tabular-nums;\n  white-space: nowrap;\n}\n\n.scholar-library-file-meta { min-inline-size: 0; overflow: hidden; text-overflow: ellipsis; }\n.scholar-library-date {\n  display: inline-flex;\n  flex: none;\n  align-items: center;\n  gap: 4px;\n  color: var(--sl-muted);\n  font-size: 12px;\n  font-variant-numeric: tabular-nums;\n  white-space: nowrap;\n}\n\n.scholar-library-card-actions {\n  grid-area: actions;\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: flex-start;\n  gap: 2px;\n  min-inline-size: 0;\n  padding: 3px;\n  border-radius: 11px;\n  background: color-mix(in srgb, var(--sl-glass) 93%, transparent);\n  box-shadow: inset 0 0 0 1px var(--sl-line), inset 0 1px 0 var(--sl-bright);\n  backdrop-filter: blur(15px) saturate(117%);\n}\n\n.scholar-library-card-actions button {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 4px;\n  min-inline-size: 0;\n  min-block-size: 31px;\n  padding: 4px 7px;\n  border-radius: 8px;\n  color: var(--sl-ink);\n  background: transparent;\n  font-size: 12px;\n  font-weight: 610;\n  white-space: nowrap;\n}\n\n.scholar-library-card-actions .scholar-library-read { color: var(--sl-action); }\n.scholar-library-card-actions button:last-child { color: var(--sl-muted); }\n\n.scholar-library-documents[data-view=\"list\"] .scholar-library-card {\n  grid-template: \"type copy status actions date\" auto / min-content minmax(0, 1fr) max-content max-content 112px;\n  align-items: center;\n  gap: 12px;\n  padding: 10px 12px;\n  border-radius: 12px;\n}\n\n.scholar-library-documents[data-view=\"list\"] .scholar-library-date {\n  grid-area: date;\n  justify-self: end;\n  text-align: end;\n}\n\n.scholar-library-documents[data-view=\"list\"] .scholar-library-file-icon { inline-size: 36px; block-size: 38px; border-radius: 10px; }\n.scholar-library-documents[data-view=\"list\"] .scholar-library-file-icon svg { inline-size: 21px; block-size: 21px; }\n.scholar-library-documents[data-view=\"list\"] .scholar-library-doc-status { align-self: center; }\n.scholar-library-documents[data-view=\"list\"] .scholar-library-card-copy h2 {\n  display: block;\n  min-block-size: 0;\n  font-size: 14px;\n  white-space: nowrap;\n  text-overflow: ellipsis;\n}\n\n.scholar-library-documents[data-view=\"list\"] .scholar-library-card-copy p {\n  margin-block-start: 3px;\n  padding: 0;\n  border: 0;\n}\n\n.scholar-library-notice {\n  margin-block-start: 13px;\n  padding: 9px 11px;\n  border-radius: 10px;\n  color: var(--sl-green-ink);\n  background: var(--sl-green-tint);\n  font-size: 13px;\n}\n\n.scholar-library-notice[data-kind=\"error\"] { color: var(--sl-rose-ink); background: var(--sl-rose-tint); }\n\n.scholar-library-empty {\n  display: grid;\n  justify-items: center;\n  align-content: center;\n  max-inline-size: 540px;\n  min-block-size: 300px;\n  margin: clamp(23px, 5cqi, 57px) auto 0;\n  padding: 28px;\n  border: 1px solid var(--sl-line);\n  border-radius: 18px;\n  background:\n    radial-gradient(ellipse 180px 135px at 50% 23%, var(--sl-blue-tint), transparent 90%),\n    var(--sl-glass);\n  box-shadow:\n    inset 0 1px 0 light-dark(rgb(255 255 255 / .65), rgb(255 255 255 / .12)),\n    0 3px 10px -5px var(--sl-ambient),\n    0 22px 48px -25px var(--sl-ambient);\n  text-align: center;\n}\n.scholar-library-empty-mark { margin-block-end: 11px; color: var(--sl-action); }\n.scholar-library-empty h2 { font-size: 21px; font-weight: 690; letter-spacing: -.02em; line-height: 1.28; }\n.scholar-library-empty p {\n  max-inline-size: 360px;\n  margin-block: 8px 18px;\n  color: var(--sl-muted);\n  font-size: 14px;\n  line-height: 1.58;\n  text-wrap: balance;\n}\n\n.scholar-library-empty .scholar-library-import {\n  padding-inline: 18px;\n  background:\n    radial-gradient(ellipse 80% 100% at 50% 0, #aad5ff3e, transparent 75%),\n    linear-gradient(#246ce3, #195bc9);\n  box-shadow: inset 0 1px 0 #ffffff58, 0 7px 17px -4px #1356b06e;\n}\n\n.scholar-library-drop {\n  position: absolute;\n  z-index: 6;\n  inset: 0;\n  display: grid;\n  place-items: center;\n  padding: 24px;\n  color: var(--sl-action);\n  background: color-mix(in srgb, var(--sl-blue-tint) 70%, var(--sl-glass));\n  backdrop-filter: blur(24px) saturate(131%);\n  text-align: center;\n  pointer-events: none;\n  animation: scholar-library-appear 220ms var(--sl-ease) both;\n}\n\n.scholar-library-drop::before {\n  position: absolute;\n  inset: 13px;\n  border: 1px dashed color-mix(in srgb, var(--sl-focus) 62%, transparent);\n  border-radius: 16px;\n  box-shadow: inset 0 1px 0 var(--sl-bright);\n  content: \"\";\n}\n\n.scholar-library-drop > div { display: grid; justify-items: center; gap: 10px; }\n.scholar-library-drop strong { color: var(--sl-ink); font-size: clamp(22px, 3.7cqi, 34px); line-height: 1.18; letter-spacing: -.022em; }\n.scholar-library-drop p { color: var(--sl-muted); font-size: 13px; }\n\n.scholar-library-dialog {\n  inline-size: min(510px, calc(100% - 32px));\n  max-block-size: calc(100% - 34px);\n  padding: 22px;\n  overflow: auto;\n  border: 1px solid var(--sl-line);\n  border-radius: 16px;\n  color: var(--sl-ink);\n  background: color-mix(in srgb, var(--sl-glass) 83%, var(--sl-page));\n  box-shadow: inset 0 1px 0 var(--sl-bright), 0 20px 60px #14203740;\n  backdrop-filter: blur(27px) saturate(122%);\n}\n\n.scholar-library-dialog[open] { animation: scholar-library-arrive 200ms var(--sl-ease) both; }\n.scholar-library-dialog::backdrop { background: #131e3252; backdrop-filter: blur(5px); }\n.scholar-library-dialog h2 { font-size: 19px; letter-spacing: -.015em; overflow-wrap: anywhere; }\n.scholar-library-dialog p { margin-block: 9px 15px; color: var(--sl-muted); font-size: 14px; line-height: 1.6; }\n.scholar-library-dialog .scholar-library-dialog-error { color: var(--sl-rose-ink); }\n.scholar-library-dialog-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 7px; }\n\n@media (hover: hover) and (pointer: fine) {\n  .scholar-library-card:hover {\n    z-index: 1;\n    transform: translateY(-2px);\n    border-color: color-mix(in srgb, var(--sl-focus) 46%, transparent);\n    box-shadow: inset 0 1px 0 var(--sl-bright), 0 11px 23px -15px color-mix(in srgb, var(--sl-focus) 45%, var(--sl-ambient));\n  }\n\n  .scholar-library-card-actions {\n    opacity: 0;\n    transform: translateY(4px);\n    pointer-events: none;\n    transition: opacity 170ms var(--sl-ease), transform 185ms var(--sl-ease);\n  }\n\n  .scholar-library-card:hover .scholar-library-card-actions,\n  .scholar-library-card:focus-within .scholar-library-card-actions {\n    opacity: 1;\n    transform: translateY(0);\n    pointer-events: auto;\n  }\n\n  .dsh-scholar-library-panel :is(.scholar-library-icon-button, .scholar-library-secondary, .scholar-library-suggestion, .scholar-library-card-actions button):hover:not(:disabled) {\n    color: var(--sl-action);\n    background-color: var(--sl-blue-tint);\n  }\n  .scholar-library-import:hover:not(:disabled) { background: linear-gradient(#2a73e8, #1a60d0); }\n  .scholar-library-graph:hover:not(:disabled) {\n    box-shadow: inset 0 0 0 1px var(--sl-graph-line), inset 0 1px 0 var(--sl-bright), 0 6px 16px -5px var(--sl-graph-line);\n  }\n  .scholar-library-doc-status[data-status=\"failed\"]:hover:not(:disabled) { filter: brightness(1.08); }\n}\n\n@container dsh-scholar-shelf (max-width: 860px) {\n  .scholar-library-documents[data-view=\"gallery\"] { grid-template-columns: repeat(2, minmax(0, 1fr)); }\n}\n\n@container dsh-scholar-shelf (max-width: 720px) {\n  .scholar-library-head-grid { grid-template-columns: minmax(0, 1fr); }\n  .scholar-library-suggestion { grid-column: 1; }\n  .scholar-library-documents[data-view=\"list\"] .scholar-library-card {\n    grid-template: \"type copy status date\" auto \"actions actions actions actions\" auto / min-content minmax(0, 1fr) max-content 112px;\n    gap: 8px 11px;\n  }\n  .scholar-library-documents[data-view=\"list\"] .scholar-library-card-actions { justify-self: start; }\n}\n\n@container dsh-scholar-shelf (max-width: 555px) {\n  .scholar-library-header { padding-block-start: 12px; }\n  .scholar-library-controls { grid-template-columns: max-content max-content minmax(0, 1fr); }\n  .scholar-library-search-field { grid-column: 1 / -1; }\n  .scholar-library-controls > .scholar-library-icon-button { justify-self: end; }\n  .scholar-library-documents[data-view=\"gallery\"] { grid-template-columns: minmax(0, 1fr); }\n  .scholar-library-tool-row { gap: 9px; align-items: stretch; flex-direction: column; }\n  .scholar-library-tools { align-self: flex-end; }\n  .scholar-library-filter button { padding-inline: 7px; }\n  .scholar-library-tools { gap: 5px; }\n  .scholar-library-tools > .scholar-library-icon-button { inline-size: 31px; block-size: 34px; }\n  .scholar-library-view .scholar-library-icon-button { inline-size: 31px; }\n  .scholar-library-documents[data-view=\"list\"] .scholar-library-card {\n    grid-template: \"type copy status\" auto \"actions actions date\" auto / min-content minmax(0, 1fr) max-content;\n  }\n}\n\n@container dsh-scholar-shelf (max-width: 360px) {\n  .scholar-library-head-grid { padding-inline: 12px; }\n  .scholar-library-controls { gap: 6px; }\n  .scholar-library-controls :is(.scholar-library-import, .scholar-library-graph) { padding-inline: 9px; }\n  .scholar-library-controls > .scholar-library-icon-button { inline-size: 36px; }\n  .scholar-library-documents[data-view=\"list\"] .scholar-library-card {\n    grid-template: \"type copy status\" auto \". date date\" auto \"actions actions actions\" auto / min-content minmax(0, 1fr) max-content;\n  }\n}\n\n@media (prefers-reduced-motion: reduce) {\n  .dsh-scholar-library-panel, .dsh-scholar-library-panel * {\n    animation-duration: .001ms !important;\n    animation-iteration-count: 1 !important;\n    transition-duration: .001ms !important;\n  }\n  .scholar-library-card:hover, .scholar-library-card-actions { transform: none; }\n}\n\n@keyframes scholar-library-arrive {\n  from { opacity: 0; transform: translateY(4px); }\n  to { opacity: 1; transform: translateY(0); }\n}\n@keyframes scholar-library-appear { from { opacity: 0; } to { opacity: 1; } }\n@keyframes scholar-library-breathe { 0%, 100% { opacity: 1; } 50% { opacity: .68; } }\n@keyframes scholar-library-spin { to { transform: rotate(1turn); } }\n@keyframes scholar-library-shimmer { 0% { background-position: 115% 0; } 100% { background-position: -80% 0; } }\n\nhtml.dsh-scholar-active .dsh-scholar-canvas-open {\n  grid-template-columns: var(--scholar-canvas-left, 0px) minmax(0, 1fr) minmax(0, var(--scholar-canvas-width, 0px)) !important;\n  transition: grid-template-columns 260ms cubic-bezier(.22, 1, .36, 1);\n}\nhtml.dsh-scholar-active .dsh-scholar-canvas-open.dsh-scholar-canvas-dragging { transition: none; }\nhtml.dsh-scholar-active .dsh-scholar-canvas-open > [data-rightbar-col] { overflow: visible; }\nhtml.dsh-scholar-active .dsh-scholar-canvas-open > [data-rightbar-col] > :not(.dsh-scholar-canvas-pane),\nhtml.dsh-scholar-active .dsh-scholar-canvas-open > [data-side=\"rightbar\"] { display: none !important; }\nhtml.dsh-scholar-active .dsh-scholar-canvas-pane {\n  position: absolute; inset: 0; z-index: 4; min-width: 0;\n  border-left: 1px solid var(--scholar-stroke);\n  background: var(--scholar-glass);\n  animation: dsh-canvas-arrive 260ms cubic-bezier(.22, 1, .36, 1) both;\n}\nhtml.dsh-scholar-active .dsh-scholar-canvas-pane iframe { width: 100%; height: 100%; display: block; border: none; }\nhtml.dsh-scholar-active .dsh-scholar-canvas-divider {\n  position: absolute; z-index: 2; inset: 0 auto 0 -6px; width: 12px; cursor: col-resize; touch-action: none;\n  display: grid; place-items: center; outline: none;\n}\nhtml.dsh-scholar-active .dsh-scholar-canvas-divider::before {\n  content: ''; width: 4px; height: 32px; border-radius: 999px; background: var(--scholar-blue); opacity: 0;\n  transition: opacity 180ms ease-out;\n}\nhtml.dsh-scholar-active .dsh-scholar-canvas-divider:is(:hover, :focus-visible)::before,\nhtml.dsh-scholar-active .dsh-scholar-canvas-dragging .dsh-scholar-canvas-divider::before { opacity: .7; }\nhtml.dsh-scholar-active .dsh-scholar-canvas-dragging iframe { pointer-events: none; }\nhtml.dsh-scholar-active .dsh-scholar-output { flex-wrap: wrap; }\nhtml.dsh-scholar-active .dsh-scholar-output-preview { max-width: 100%; }\nhtml.dsh-scholar-active .dsh-scholar-output-preview span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\nhtml.dsh-scholar-active .dsh-scholar-presented-canvas:empty { display: none; }\nhtml.dsh-scholar-active .dsh-scholar-presented-canvas { display: inline-flex; align-items: center; gap: 5px; }\nhtml.dsh-scholar-active .dsh-scholar-presented-canvas > button { padding: 4px 7px; min-height: 28px; }\nhtml.dsh-scholar-active .dsh-scholar-presented-record { color: var(--scholar-muted); font-size: 11px; white-space: nowrap; }\nhtml.dsh-scholar-active .dsh-scholar-canvas-record {\n  display: flex; gap: 6px; align-items: baseline; flex: 1 0 100%; min-width: 0; color: var(--scholar-muted);\n  font-size: 12px; line-height: 1.5;\n}\nhtml.dsh-scholar-active .dsh-scholar-canvas-record span {\n  border-radius: 999px; padding: 1px 6px; color: var(--scholar-fg); background: var(--scholar-blue-fill); white-space: nowrap;\n}\n@keyframes dsh-canvas-arrive { from { transform: translateX(12px); opacity: .55; } }\n@media (prefers-reduced-motion: reduce) {\n  html.dsh-scholar-active .dsh-scholar-canvas-open,\n  html.dsh-scholar-active .dsh-scholar-canvas-pane { animation: none; transition: none; }\n}\n.dsh-scholar-active .dsh-scholar-markup-message { display: grid; justify-items: end; gap: 5px; margin-block: 6px; }\n.dsh-scholar-active .dsh-scholar-markup-history {\n  flex: none; align-self: center; inline-size: min(calc(100% - 32px), 48rem);\n  min-block-size: min(88px, 25vh); max-block-size: min(34vh, 250px); margin-inline: auto; overflow-y: auto;\n}\n.dsh-scholar-active .dsh-scholar-markup-bubble { max-width: min(100%, 34rem); padding: 8px 12px;\n  border: 1px solid var(--scholar-stroke); border-radius: 14px; background: var(--scholar-glass); }\n.dsh-scholar-active .dsh-scholar-markup-bubble > span,\n.dsh-scholar-active .dsh-scholar-markup-message > small { color: var(--scholar-muted); font-size: .75rem; }\n.dsh-scholar-active .dsh-scholar-markup-bubble > p { margin: 3px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }\n\n.dsh-scholar-active .dsh-scholar-admin-menu .dsh-scholar-model-admin {\n  background: var(--scholar-blue-fill);\n  color: var(--scholar-fg);\n  font-weight: 650;\n  gap: 7px;\n  white-space: nowrap;\n}\n.dsh-scholar-active .dsh-scholar-admin-menu .dsh-scholar-model-admin svg { color: var(--scholar-blue); }\n.dsh-scholar-active .dsh-scholar-model-banner,\n.dsh-scholar-active .dsh-scholar-model-dialog {\n  --scholar-model-green: #186d51;\n  --scholar-model-red: #aa302e;\n  --scholar-model-tint: rgba(255, 255, 255, .84);\n  --scholar-model-high: rgba(255, 255, 255, .78);\n  color: var(--scholar-fg);\n  font: 400 14px/1.45 var(--scholar-font);\n  border: 1px solid var(--scholar-stroke);\n  background: var(--scholar-model-tint);\n  backdrop-filter: blur(28px) saturate(180%);\n}\n.dsh-scholar-active body[data-ds-dark-theme] :is(.dsh-scholar-model-banner, .dsh-scholar-model-dialog) {\n  --scholar-model-green: #83e4b5;\n  --scholar-model-red: #ffa39c;\n  --scholar-model-tint: rgba(34, 36, 43, .88);\n  --scholar-model-high: rgba(255, 255, 255, .13);\n  color-scheme: dark;\n}\n@media (prefers-color-scheme: dark) {\n  .dsh-scholar-active:not([data-ds-theme-source=\"light\"]):not(:has(body[data-ds-dark-theme])) :is(.dsh-scholar-model-banner, .dsh-scholar-model-dialog) {\n    --scholar-model-green: #83e4b5;\n    --scholar-model-red: #ffa39c;\n    --scholar-model-tint: rgba(34, 36, 43, .88);\n    --scholar-model-high: rgba(255, 255, 255, .13);\n    color-scheme: dark;\n  }\n}\n.dsh-scholar-active .dsh-scholar-model-banner {\n  position: fixed;\n  inset-block-start: 58px;\n  inset-inline-start: 50%;\n  transform: translateX(-50%);\n  z-index: 30;\n  inline-size: max-content;\n  max-inline-size: calc(100vw - 32px);\n  box-sizing: border-box;\n  border-radius: 999px;\n  box-shadow: var(--scholar-shadow);\n  display: flex;\n  align-items: center;\n  gap: 9px;\n  padding: 5px 5px 5px 12px;\n  font-size: 13px;\n  pointer-events: auto;\n}\n.dsh-scholar-model-banner svg { flex: none; color: var(--scholar-blue); width: 15px; height: 15px; }\n.dsh-scholar-model-dialog {\n  inline-size: min(520px, calc(100vw - 32px));\n  max-inline-size: 520px;\n  max-block-size: calc(100dvh - 48px);\n  box-sizing: border-box;\n  border-radius: 20px;\n  margin: auto;\n  padding: 0;\n  overflow: hidden;\n  box-shadow: 0 20px 72px rgba(8, 15, 30, .27), inset 0 1px var(--scholar-model-high);\n  pointer-events: auto;\n}\n.dsh-scholar-model-dialog[open] { animation: dsh-scholar-model-enter 220ms var(--scholar-curve) both; }\n.dsh-scholar-model-dialog::backdrop { background: rgba(14, 20, 32, .24); backdrop-filter: blur(4px); }\n@keyframes dsh-scholar-model-enter { from { opacity: 0; transform: translateY(7px) scale(.985); } }\n.dsh-scholar-model-form {\n  max-block-size: calc(100dvh - 50px);\n  display: flex;\n  flex-direction: column;\n  min-block-size: 0;\n}\n.dsh-scholar-model-form > header,\n.dsh-scholar-model-footer { padding: 19px 22px; }\n.dsh-scholar-model-heading { display: grid; grid-template-columns: 38px minmax(0, 1fr) 30px; align-items: center; gap: 11px; }\n.dsh-scholar-model-glyph {\n  width: 38px; height: 38px; display: grid; place-items: center;\n  background: var(--scholar-blue-fill); color: var(--scholar-blue); border-radius: 12px;\n}\n.dsh-scholar-model-heading h2 { margin: 0; font-size: 20px; font-weight: 680; letter-spacing: -.014em; }\n.dsh-scholar-model-heading p { margin: 3px 0 0; color: var(--scholar-muted); font-size: 13px; }\n.dsh-scholar-model-scroll { padding: 2px 22px 5px; overflow: auto; scrollbar-width: thin; scrollbar-color: var(--scholar-switch-off) transparent; }\n.dsh-scholar-model-presets { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0 0 15px; }\n:is(.dsh-scholar-model-dialog, .dsh-scholar-model-banner) button {\n  border-radius: 999px;\n  border: 1px solid var(--scholar-stroke);\n  background: var(--scholar-card);\n  color: var(--scholar-fg);\n  font: inherit;\n  cursor: pointer;\n  transition: background-color 160ms var(--scholar-curve), border-color 160ms var(--scholar-curve), transform 160ms var(--scholar-curve);\n}\n:is(.dsh-scholar-model-dialog, .dsh-scholar-model-banner) button:hover:enabled { background: var(--scholar-hover); border-color: var(--scholar-focus-stroke); }\n:is(.dsh-scholar-model-dialog, .dsh-scholar-model-banner) button:active:enabled { transform: scale(.97); }\n:is(.dsh-scholar-model-dialog, .dsh-scholar-model-banner) button:disabled { cursor: wait; opacity: .68; }\n:is(.dsh-scholar-model-dialog, .dsh-scholar-model-banner) :focus-visible { outline: 2px solid var(--scholar-blue); outline-offset: 2px; }\n:is(.dsh-scholar-model-presets, .dsh-scholar-model-banner) button { padding: 4px 9px; min-height: 30px; font-size: 12px; }\n:is(.dsh-scholar-model-presets, .dsh-scholar-model-banner) button[aria-pressed=\"true\"],\n.dsh-scholar-model-banner button { border-color: var(--scholar-focus-stroke); background: var(--scholar-blue-fill); font-weight: 650; }\n.dsh-scholar-model-heading button,\n.dsh-scholar-model-input button { width: 30px; height: 30px; display: grid; flex: none; padding: 0; place-items: center; }\n.dsh-scholar-model-heading button { color: var(--scholar-muted); }\n.dsh-scholar-model-fields { display: grid; gap: 5px; }\n.dsh-scholar-model-fields > label { font-size: 13px; font-weight: 630; }\n.dsh-scholar-model-fields > label:not(:first-child) { margin-block-start: 7px; }\n.dsh-scholar-model-fields > label span { font-size: 11px; color: var(--scholar-muted); font-weight: 450; }\n.dsh-scholar-model-input {\n  display: flex; align-items: center; gap: 3px;\n  padding: 3px 5px;\n  background: var(--scholar-card);\n  border: 1px solid var(--scholar-stroke);\n  border-radius: 11px;\n}\n.dsh-scholar-model-input:focus-within { border-color: var(--scholar-focus-stroke); box-shadow: 0 0 0 2px var(--scholar-blue-fill); }\n.dsh-scholar-model-input:has([aria-invalid=\"true\"]) { border-color: var(--scholar-model-red); }\n.dsh-scholar-model-input input {\n  min-width: 0; min-height: 29px; flex: 1;\n  padding: 1px 6px; margin: 0;\n  border: 0; background: transparent; color: var(--scholar-fg); font: inherit; caret-color: var(--scholar-blue);\n}\n.dsh-scholar-model-input input:focus-visible { outline: 0; }\n.dsh-scholar-model-input input::placeholder { opacity: 1; color: var(--scholar-muted); }\n.dsh-scholar-model-input input::selection { background: var(--scholar-blue-fill); }\n.dsh-scholar-model-input button { border-color: transparent; color: var(--scholar-muted); background: transparent; }\n.dsh-scholar-model-input button svg { width: 16px; height: 16px; }\n.dsh-scholar-model-error { font-size: 12px; color: var(--scholar-model-red); }\n.dsh-scholar-model-note { margin: 5px 0 12px; color: var(--scholar-muted); font-size: 12px; }\n.dsh-scholar-model-advanced { margin-block-start: 16px; border-block-start: 1px solid var(--scholar-stroke); }\n.dsh-scholar-model-advanced summary { list-style: none; display: flex; align-items: center; justify-content: space-between; padding-block: 9px; cursor: pointer; font-size: 13px; font-weight: 610; }\n.dsh-scholar-model-advanced summary::-webkit-details-marker { display: none; }\n.dsh-scholar-model-advanced summary svg { transition: transform 160ms var(--scholar-curve); color: var(--scholar-muted); }\n.dsh-scholar-model-advanced[open] summary svg { transform: rotate(180deg); }\n.dsh-scholar-model-role { padding-block-end: 7px; }\n.dsh-scholar-model-role .dsh-scholar-model-fields { margin: 7px 0 5px 26px; }\n.dsh-scholar-model-toggle { display: flex; align-items: center; gap: 8px; margin-block-end: 5px; font-size: 13px; cursor: pointer; }\n.dsh-scholar-model-toggle input { margin: 0; width: 16px; height: 16px; accent-color: var(--scholar-blue); }\n.dsh-scholar-model-form .dsh-scholar-model-footer { border-block-start: 1px solid var(--scholar-stroke); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding: 13px 22px; }\n.dsh-scholar-model-feedback:empty { display: none; }\n.dsh-scholar-model-success {\n  display: flex; align-items: center; gap: 4px;\n  width: fit-content; padding: 3px 8px; border-radius: 999px;\n  background: color-mix(in srgb, var(--scholar-model-green) 12%, transparent);\n  color: var(--scholar-model-green); font-size: 12px; font-variant-numeric: tabular-nums;\n}\n.dsh-scholar-model-success svg { width: 14px; height: 14px; }\n.dsh-scholar-model-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 7px; margin-inline-start: auto; }\n.dsh-scholar-model-actions button { padding: 6px 11px; min-block-size: 35px; font-size: 13px; font-weight: 600; }\n.dsh-scholar-model-actions button[type=\"submit\"] { background: #065ecb; color: #fff; border-color: #065ecb; }\n.dsh-scholar-model-actions button[type=\"submit\"]:hover:enabled { background: #0755b5; border-color: #0755b5; }\n@media (prefers-reduced-motion: reduce) {\n  .dsh-scholar-model-dialog[open] { animation: none; }\n  .dsh-scholar-model-dialog :is(button, summary svg) { transition: none; }\n}\n";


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
