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
