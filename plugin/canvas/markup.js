import { getStroke } from './vendor/perfect-freehand.mjs';
import { boxOnScreen, normalizedPoint } from './region-text.js';

const svgNS = 'http://www.w3.org/2000/svg';
const clamp = value => Math.min(1, Math.max(0, value));
const brush = { size: 5, thinning: .45, smoothing: .6, streamline: .55 };

function svg(tag, attributes) {
  const element = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function strokeBounds(stroke, element) {
  const { points } = stroke;
  const { width, height } = element.getBoundingClientRect();
  const expand = stroke.mode === 'ink' ? [2 / width, 2 / height] : [0, 0];
  return [clamp(Math.min(...points.map(p => p[0])) - expand[0]), clamp(Math.min(...points.map(p => p[1])) - expand[1]),
    clamp(Math.max(...points.map(p => p[0])) + expand[0]), clamp(Math.max(...points.map(p => p[1])) + expand[1])];
}

export function clusterStrokes(rectangles) {
  const near = (a, b) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3])) <= .025;
  const clusters = [];
  for (const rect of rectangles) {
    const connected = clusters.filter(cluster => cluster.some(other => near(rect, other)));
    const remaining = clusters.filter(cluster => !connected.includes(cluster));
    clusters.splice(0, clusters.length, ...remaining, [...connected.flat(), rect]);
  }
  return clusters.map(rects => [Math.min(...rects.map(r => r[0])), Math.min(...rects.map(r => r[1])),
    Math.max(...rects.map(r => r[2])), Math.max(...rects.map(r => r[3]))]);
}

function screenRect(box, width, height) {
  return { x: box[0] * width, y: box[1] * height, width: (box[2] - box[0]) * width, height: (box[3] - box[1]) * height };
}

export function createMarkup({ viewport, onDraft, onViewport, signal }) {
  const surfaces = new Map();
  let enabled = false;
  let mode = 'box';
  let draft = null;
  let pointer = null;
  let effect = null;
  let frame = 0;
  let finishTimeout = 0;

  function paint() {
    frame = 0;
    for (const [element, surface] of surfaces) {
      if (!surface.overlay.isConnected) continue;
      const { width, height } = element.getBoundingClientRect();
      if (!width || !height) continue;
      const { overlay, ink, glow, number } = surface;
      overlay.setAttribute('viewBox', `0 0 ${width} ${height}`);
      overlay.dataset.drawing = String(enabled && !['pending', 'preview'].includes(effect?.status));
      ink.replaceChildren();
      const state = effect?.number === number ? effect : null;
      const visualState = state && state.status !== 'preview' ? state : null;
      glow.replaceChildren();
      if (visualState) {
        for (const box of state.regions) {
          const rect = screenRect(box, width, height);
          const region = document.createElement('div');
          region.className = 'markup-feedback';
          Object.assign(region.style, { left: rect.x / width * 100 + '%', top: rect.y / height * 100 + '%',
            width: rect.width / width * 100 + '%', height: rect.height / height * 100 + '%' });
          region.dataset.state = state.status;
          glow.append(region);
        }
        if (state.status === 'pending') continue;
      }
      const active = draft?.number === number ? draft.strokes : [];
      const strokes = enabled && pointer?.surface === surface ? [...active, pointer.stroke] : enabled ? active : [];
      for (const stroke of strokes) {
        if (stroke.mode === 'box') {
          const [a, b = a] = stroke.points;
          const box = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
          ink.append(svg('rect', { ...screenRect(box, width, height), rx: 8, class: 'markup-rectangle' }));
        } else {
          const outline = getStroke(stroke.points.map(([x, y, pressure]) => [x * width, y * height, pressure]),
            { ...brush, simulatePressure: !stroke.realPressure, last: pointer?.stroke !== stroke });
          if (outline.length) ink.append(svg('path', {
            d: `M${outline.map(point => point.map(value => value.toFixed(2)).join(' ')).join('L')}Z`, class: 'markup-freehand',
          }));
        }
      }
    }
    onViewport();
  }

  function queue() {
    if (!frame && !signal.aborted) frame = requestAnimationFrame(paint);
  }

  const sizes = new ResizeObserver(queue);

  function attach({ element, number, extract }, owner) {
    if (owner.aborted || signal.aborted) return;
    const old = surfaces.get(element);
    if (old?.overlay.isConnected && old.number === number) return;
    old?.dispose();
    const lifetime = new AbortController();
    const overlay = svg('svg', { class: 'markup-overlay', 'aria-hidden': 'true', 'data-markup-page': number });
    overlay.dataset.drawing = String(enabled && !['pending', 'preview'].includes(effect?.status));
    const hit = svg('rect', { class: 'markup-hit', width: '100%', height: '100%', fill: 'transparent' });
    const ink = svg('g', { class: 'markup-ink' });
    const glow = document.createElement('div');
    glow.className = 'markup-feedback-layer';
    glow.setAttribute('aria-hidden', 'true');
    overlay.append(hit, ink);
    element.append(glow, overlay);
    if (getComputedStyle(element).position === 'static') element.classList.add('markup-positioned');
    const surface = { number, extract, overlay, ink, glow, dispose };
    surfaces.set(element, surface);
    sizes.observe(element);
    owner.addEventListener('abort', dispose, { once: true });

    function dispose() {
      if (pointer?.surface === surface) pointer = null;
      owner.removeEventListener('abort', dispose);
      if (surfaces.get(element) === surface) {
        surfaces.delete(element);
        sizes.unobserve(element);
        element.classList.remove('markup-positioned');
      }
      lifetime.abort();
      overlay.remove();
      glow.remove();
    }

    function point(event) {
      return [...normalizedPoint(element.getBoundingClientRect(), event), event.pointerType === 'pen' ? event.pressure || .5 : .5];
    }

    overlay.addEventListener('pointerdown', event => {
      if (!enabled || ['pending', 'preview'].includes(effect?.status) || pointer || event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      document.getSelection()?.removeAllRanges();
      if (draft?.number !== number || mode === 'box' || draft?.mode !== mode) draft = null;
      pointer = { id: event.pointerId, surface, stroke: { mode, points: [point(event)], realPressure: event.pointerType === 'pen' } };
      overlay.setPointerCapture(event.pointerId);
      queue();
    }, { capture: true, signal: lifetime.signal });

    function add(event) {
      if (mode === 'box') pointer.stroke.points[1] = point(event);
      else if (pointer.stroke.points.length < 1000) pointer.stroke.points.push(point(event));
    }

    overlay.addEventListener('pointermove', event => {
      if (pointer?.id !== event.pointerId) return;
      event.stopImmediatePropagation();
      const points = event.getCoalescedEvents?.();
      for (const sample of (points?.length && mode === 'ink' ? points : [event])) add(sample);
      queue();
    }, { capture: true, signal: lifetime.signal });

    overlay.addEventListener('pointerup', event => {
      if (pointer?.id !== event.pointerId) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      add(event);
      const { stroke } = pointer;
      pointer = null;
      const box = strokeBounds(stroke, element);
      const rect = boxOnScreen(element, box);
      if ((mode === 'box' && rect.width >= 6 && rect.height >= 6) ||
          (mode === 'ink' && stroke.points.length >= 3 && (rect.width >= 10 || rect.height >= 10))) {
        const strokes = [...(draft?.strokes ?? []).slice(-15), stroke];
        const fresh = !draft;
        const regions = clusterStrokes(strokes.map(item => strokeBounds(item, element)));
        draft = { number, mode, regions, strokes };
        onDraft(draft, fresh);
      } else if (!draft) onDraft(null, false);
      queue();
    }, { capture: true, signal: lifetime.signal });

    for (const name of ['pointercancel', 'lostpointercapture']) overlay.addEventListener(name, () => {
      if (pointer?.surface === surface) { pointer = null; queue(); }
    }, { signal: lifetime.signal });
    queue();
    return dispose;
  }

  function elementAt(number) {
    return [...surfaces].find(([element, surface]) => surface.number === number && element.isConnected);
  }

  function locate() {
    if (!draft) return null;
    const found = elementAt(draft.number);
    return found ? boxOnScreen(found[0], draft.regions.at(-1)) : null;
  }

  function activePage() {
    const viewportRect = viewport.getBoundingClientRect();
    const middle = viewportRect.top + viewportRect.height / 2;
    let nearest = null;
    let distance = Infinity;
    for (const [element, { number }] of surfaces) {
      const rect = element.getBoundingClientRect();
      if (rect.bottom <= viewportRect.top || rect.top >= viewportRect.bottom || !rect.height) continue;
      const candidate = Math.abs(rect.top + rect.height / 2 - middle);
      if (candidate < distance) { nearest = number; distance = candidate; }
    }
    return nearest;
  }

  function clear() {
    draft = null;
    pointer = null;
    onDraft(null, false);
    queue();
  }

  function setMode(next) {
    if (!pointer) { mode = next; queue(); }
  }

  function setEnabled(value) {
    enabled = value;
    if (!value) pointer = null;
    queue();
  }

  function feedback(selection, status) {
    clearTimeout(finishTimeout);
    effect = selection && { number: selection.number, regions: selection.regions, status };
    if (effect && status === 'saved') finishTimeout = setTimeout(() => { effect = null; queue(); }, 1500);
    queue();
  }

  async function extract(selection = draft) {
    const found = selection && elementAt(selection.number);
    if (!found) throw new Error('请翻回有标注的原页再提交。');
    const regions = await Promise.all(selection.regions.map(box => found[1].extract(box)));
    const anchors = regions.map(({ anchor }, index) => ({ ...anchor, region: index + 1 }));
    const first = anchors[0];
    let anchor;
    if (first.kind === 'pdf') {
      anchor = { kind: 'pdf', page: first.page, regions: anchors.map(({ rect, text }) => ({ rect, ...(text ? { text } : {}) })) };
    } else if (first.kind === 'slide') {
      anchor = { kind: 'slide', page: first.page, ranges: anchors.flatMap(item => item.ranges.map(range => ({ ...range, region: item.region }))) };
    } else if (anchors.length === 1) anchor = first;
    else anchor = { kind: 'word-region', ranges: anchors.flatMap(item => (item.ranges ?? [item]).map(range => ({ ...range, region: item.region }))) };
    const visuals = regions.flatMap(({ visual }, index) => visual ? [{ ...visual, region: index + 1 }] : []);
    return { anchor, visuals };
  }

  document.addEventListener('scroll', queue, { capture: true, passive: true, signal });
  window.addEventListener('resize', queue, { passive: true, signal });
  signal.addEventListener('abort', () => {
    cancelAnimationFrame(frame);
    clearTimeout(finishTimeout);
    for (const surface of surfaces.values()) surface.dispose();
    sizes.disconnect();
  }, { once: true });
  return { attach, locate, activePage, setEnabled, setMode, extract, clear, feedback, queue };
}
