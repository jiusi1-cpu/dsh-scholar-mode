(() => {
  const categories = new Map([
    ['原始文档', '#93c5fd'], ['核心概念', '#38bdf8'], ['机构与政策', '#a78bfa'],
    ['案例与地点', '#22d3ee'], ['人物与观点', '#c084fc'], ['其他关联', '#cbdcff'],
  ]);
  const stars = [
    { outer: '#2563eb', light: '#38bdf8', day: '#2563b0' },
    { outer: '#7c3aed', light: '#c084fc', day: '#6749b2' },
    { outer: '#0891b2', light: '#22d3ee', day: '#167d98' },
    { outer: '#93c5fd', light: '#e0f2fe', day: '#426996' },
  ];
  const themeColors = [0, 1, 2, 1, 0, 2];
  const placements = [[-280, -151], [2, -184], [285, -98], [-290, 115], [-22, 169], [269, 133]];
  const docCategory = '原始文档';
  const tau = Math.PI * 2;
  const glyphFont = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Microsoft YaHei UI", sans-serif';
  const keyOf = node => typeof node === 'object' ? node.id : node;
  const valid = node => Number.isFinite(node?.x) && Number.isFinite(node?.y);

  function backbone(trails, hubs) {
    const strongest = [...trails].sort((a, b) => b.weight - a.weight);
    const parents = new Map(hubs.map(hub => [hub.id, hub.id]));
    const root = id => {
      while (parents.get(id) !== id) id = parents.get(id);
      return id;
    };
    let count = 0;
    for (const link of strongest) {
      const left = root(link.source);
      const right = root(link.target);
      if (left === right) continue;
      parents.set(left, right);
      link.primary = true;
      count++;
    }
    for (const link of strongest) {
      if (count >= hubs.length + 1) break;
      if (!link.primary) { link.primary = true; count++; }
    }
  }

  function fraction(value) {
    let hash = 2166136261;
    for (const ch of value) hash = Math.imul(hash ^ ch.codePointAt(0), 16777619);
    return (hash >>> 0) / 4294967296;
  }

  function organize(rawNodes, rawLinks) {
    const nodes = rawNodes.map(node => ({ ...node, group: node.cluster || '' }));
    const byId = new Map(nodes.map(node => [node.id, node]));
    const adjacency = new Map(nodes.map(node => [node.id, new Set()]));
    for (const { source, target } of rawLinks) {
      adjacency.get(source)?.add(target);
      adjacency.get(target)?.add(source);
    }
    const groups = new Map();
    const explicit = [...new Set(nodes.map(node => node.group).filter(Boolean))].slice(0, 6);
    for (const name of explicit) groups.set(name, { name, focus: { cluster: name } });
    const ungrouped = nodes.filter(node => !groups.has(node.group));
    if (groups.size < 6 && ungrouped.length) {
      const roots = ungrouped.filter(node => node.category !== docCategory).sort((a, b) => (b.degree ?? 0) - (a.degree ?? 0));
      const hubsNeeded = Math.min(6 - groups.size, Math.max(1, Math.round(ungrouped.length / 22)));
      const seeds = [];
      for (const node of roots) {
        if (seeds.some(seed => adjacency.get(seed.id)?.has(node.id))) continue;
        seeds.push(node);
        if (seeds.length === hubsNeeded) break;
      }
      if (!seeds.length) seeds.push(ungrouped[0]);
      const queue = [];
      for (const seed of seeds) {
        const key = seed.id;
        groups.set(key, { name: seed.name, focus: { id: seed.id } });
        seed.group = key;
        queue.push(seed);
      }
      for (const current of queue) {
        for (const id of adjacency.get(current.id)) {
          const node = byId.get(id);
          if (node && !groups.has(node.group)) {
            node.group = current.group;
            queue.push(node);
          }
        }
      }
    }
    for (const node of nodes) if (!groups.has(node.group)) node.group = '';

    const hubs = [];
    for (const [key, group] of groups) {
      const members = nodes.filter(node => node.group === key);
      const hub = {
        id: 'theme:' + key, name: group.name, cluster: group.focus.cluster, group: key, category: '主题星系',
        focus: group.focus, star: true, tone: themeColors[hubs.length], documentIds: [...new Set(members.flatMap(node =>
          node.category === docCategory ? [node.id] : node.documentIds ?? []))],
      };
      hubs.push(hub);
    }
    const hubByGroup = new Map(hubs.map(hub => [hub.group, hub]));
    const links = [];
    const crossings = new Map();
    for (const link of rawLinks) {
      const from = byId.get(link.source);
      const to = byId.get(link.target);
      if (!from || !to || from.id === to.id) continue;
      links.push({ ...link, kind: 'relation' });
      if (!hubByGroup.has(from.group) || !hubByGroup.has(to.group) || from.group === to.group) continue;
      const pair = [from.group, to.group].sort();
      const id = JSON.stringify(pair);
      if (!crossings.has(id)) crossings.set(id, {
        source: hubByGroup.get(pair[0]).id, target: hubByGroup.get(pair[1]).id, kind: 'trunk', weight: 0,
      });
      crossings.get(id).weight += link.description === '来源文档' ? .15 : 1 + .1 * (link.documentIds?.length ?? 0);
    }
    backbone(crossings.values(), hubs);
    links.push(...crossings.values());
    for (const node of nodes) {
      const hub = hubByGroup.get(node.group);
      node.tone = hub?.tone ?? 3;
      node.focus = { id: node.id };
      if (hub) links.push({ source: hub.id, target: node.id, kind: 'filament' });
    }
    for (const hub of hubs) {
      adjacency.set(hub.id, new Set(nodes.filter(node => node.group === hub.group).map(node => node.id)));
    }
    for (const { source, target } of crossings.values()) {
      adjacency.get(source)?.add(target);
      adjacency.get(target)?.add(source);
    }
    return { nodes: [...hubs, ...nodes], links, adjacency };
  }

  function position(nodes, previous) {
    const hubs = nodes.filter(node => node.star);
    const anchors = new Map();
    for (const [i, hub] of hubs.entries()) {
      const slot = hubs.length === 1 ? [0, 0] : hubs.length === 2 ? [i ? 146 : -146, i ? 38 : -38]
        : hubs.length === 3 ? [[-237, -70], [0, 110], [245, -86]][i] : placements[i];
      hub.anchorX = slot[0];
      hub.anchorY = slot[1];
      anchors.set(hub.group, hub);
    }
    const members = new Map();
    for (const node of nodes) {
      if (node.star) continue;
      if (!members.has(node.group)) members.set(node.group, []);
      members.get(node.group).push(node);
    }
    for (const [group, set] of members) {
      const hub = anchors.get(group);
      const phase = fraction(group) * tau;
      set.sort((a, b) => fraction(a.id) - fraction(b.id));
      for (const [index, node] of set.entries()) {
        const angle = phase + index * 2.39996322973;
        const distance = 40 + 55 * Math.sqrt((index + .5) / set.length);
        node.armX = Math.cos(angle) * distance * 1.18;
        node.armY = Math.sin(angle) * distance * .92;
        node.home = hub;
        node.anchorX = hub ? hub.anchorX + node.armX : Math.cos(angle) * (105 + distance * 1.8);
        node.anchorY = hub ? hub.anchorY + node.armY : Math.sin(angle) * (65 + distance * 1.25);
      }
    }
    for (const node of nodes) {
      const prior = previous.get(node.id);
      node.x = prior?.x ?? node.anchorX;
      node.y = prior?.y ?? node.anchorY;
    }
  }

  function circle(ctx, x, y, radius) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, tau);
  }

  function createNebula(mount, options) {
    const { shown, onSelect, onBackground, date, reduced } = options;
    const engine = new window.ForceGraph(mount);
    const sprites = new Map();
    const backdrop = Array.from({ length: 105 }, (_, index) => ({
      x: fraction('location-x/' + index), y: fraction('location-y/' + index),
      alpha: .07 + fraction('intensity/' + index) * .24, r: .25 + fraction('radius/' + index) * .5,
    }));
    let nodes = [];
    let active;
    let hovered;
    let hoverLeaving;
    let group = new Set();
    let light = false;
    let targetDim = false;
    let shade = 0;
    let selectedAt = 0;
    let fitTimer;
    let disposed = false;
    const duration = reduced ? 0 : 600;

    function sprite(node) {
      const cacheKey = `${node.star}/${node.tone}/${light}`;
      if (sprites.has(cacheKey)) return sprites.get(cacheKey);
      const tint = stars[node.tone];
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 168;
      const ctx = canvas.getContext('2d');
      const layers = node.star ? [[83, tint.outer, '51'], [49, tint.outer, '8c'], [25, tint.light, '7e']]
        : [[83, tint.light, '52']];
      ctx.globalCompositeOperation = 'lighter';
      for (const [r, color, alpha] of layers) {
        const gradient = ctx.createRadialGradient(84, 84, 0, 84, 84, r);
        gradient.addColorStop(0, color + (light ? '28' : alpha));
        gradient.addColorStop(.36, color + (light ? '12' : '27'));
        gradient.addColorStop(1, color + '00');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 168, 168);
      }
      sprites.set(cacheKey, canvas);
      return canvas;
    }

    function nodeOpacity(node) {
      return group.has(node.id) ? 1 : 1 - shade * .85;
    }

    function paintNode(node, ctx, scale) {
      if (!valid(node)) return;
      const selected = node.id === active?.id;
      const over = node.id === hovered?.id;
      const to = over ? 1.18 : 1;
      node.magnify = reduced ? to : (node.magnify ?? 1) + (to - (node.magnify ?? 1)) * .24;
      const tint = stars[node.tone];
      const core = (node.star ? 5.1 + node.tone * .17 : 1.5 + Math.min(1.1, Math.log1p(node.degree ?? 0) * .26)) * node.magnify / scale;
      const halo = (node.star ? 35 + node.tone * 2 : 8.1 + Math.min(3, Math.log1p(node.degree ?? 0))) * node.magnify / scale;
      ctx.save();
      ctx.globalAlpha = nodeOpacity(node);
      ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
      ctx.drawImage(sprite(node), node.x - halo, node.y - halo, halo * 2, halo * 2);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = light ? tint.day : node.star ? '#fff' : tint.light;
      circle(ctx, node.x, node.y, core);
      ctx.fill();
      if (!light && !node.star) {
        ctx.fillStyle = 'rgba(250,253,255,.86)';
        circle(ctx, node.x, node.y, core * .49);
        ctx.fill();
      }
      if (selected) {
        const phase = ((performance.now() - selectedAt) % 2450) / 2450;
        ctx.strokeStyle = light ? tint.day : tint.light;
        ctx.lineWidth = .9 / scale;
        ctx.globalAlpha = .54;
        circle(ctx, node.x, node.y, core + 5 / scale);
        ctx.stroke();
        if (!reduced) {
          ctx.globalAlpha = (1 - phase) * .52;
          circle(ctx, node.x, node.y, core + (7 + phase * 25) / scale);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    function linkIsActive(link) {
      if (!active) return false;
      const from = keyOf(link.source);
      const to = keyOf(link.target);
      if (from === active.id || to === active.id) return true;
      if (link.kind === 'trunk') return false;
      return group.has(from) && group.has(to) && link.kind === 'filament';
    }

    function curvature(link) {
      const noise = fraction(keyOf(link.source) + '/' + keyOf(link.target));
      return (noise < .5 ? -1 : 1) * (link.kind === 'trunk' ? .22 + noise * .10 : .12 + noise * .08);
    }

    function paintLink(link, ctx, scale) {
      const { source, target, kind } = link;
      if (!valid(source) || !valid(target)) return;
      const hot = linkIsActive(link);
      if ((kind === 'relation' || kind === 'trunk' && !link.primary) && !hot) return;
      const backbone = kind === 'trunk';
      const bend = curvature(link);
      const dx = target.x - source.x;
      const dy = target.y - source.y;
      if (!dx && !dy) return;
      const tone = light ? '48,91,170' : backbone ? '125,211,252' : '96,165,250';
      const opacity = hot ? (backbone ? .72 : .50) : (backbone ? .37 : .20) * (1 - shade * .85);
      const line = ctx.createLinearGradient(source.x, source.y, target.x, target.y);
      line.addColorStop(0, `rgba(${tone},${opacity})`);
      line.addColorStop(.58, `rgba(${tone},${opacity * .69})`);
      line.addColorStop(1, `rgba(${tone},${opacity * (backbone ? .82 : .19)})`);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(source.x, source.y);
      ctx.quadraticCurveTo((source.x + target.x) / 2 + dy * bend,
        (source.y + target.y) / 2 - dx * bend, target.x, target.y);
      if (backbone && !light) {
        ctx.lineWidth = 3.9 / scale;
        ctx.strokeStyle = `rgba(70,133,255,${opacity * .14})`;
        ctx.stroke();
      }
      ctx.lineWidth = (backbone ? 1.2 : hot ? .83 : .6) / scale;
      ctx.strokeStyle = line;
      ctx.stroke();
      ctx.restore();
    }

    function labelFor(node) {
      const dated = date(node);
      return node.category === docCategory ? `《${node.name}》${dated ? ' · ' + dated : ''}`
        : node.name + (dated && !node.star ? ' · ' + dated : '');
    }

    function label(ctx, node, scale, boxes, alpha = 1, prominent = false) {
      if (!valid(node) || !shown(node) || alpha < .025) return;
      const px = node.star ? 13 : 12;
      const baseline = node.y + (node.star ? 24 : 17) / scale;
      const text = labelFor(node);
      ctx.font = `${node.star || prominent ? 540 : 440} ${px / scale}px ${glyphFont}`;
      const width = ctx.measureText(text).width;
      const left = node.x - width / 2 - 4 / scale;
      const b = { x: left, y: baseline - (px + 2) / scale, w: width + 8 / scale, h: (px + 6) / scale };
      if (!node.star && !prominent && boxes.some(a => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y)) return;
      boxes.push(b);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2.7 / scale;
      ctx.strokeStyle = light ? '#edf1fa' : '#070c1d';
      ctx.fillStyle = light ? '#203252' : node.star ? '#fff' : '#ebf4ff';
      ctx.strokeText(text, node.x, baseline);
      ctx.fillText(text, node.x, baseline);
      ctx.restore();
    }

    function before(ctx) {
      shade = reduced ? Number(targetDim) : shade + (Number(targetDim) - shade) * .14;
      ctx.save();
      const scale = devicePixelRatio || 1;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.fillStyle = light ? '#396da6' : '#a5caff';
      for (const point of backdrop) {
        ctx.globalAlpha = point.alpha * (light ? .38 : 1);
        circle(ctx, point.x * mount.clientWidth, point.y * mount.clientHeight, point.r);
        ctx.fill();
      }
      ctx.restore();
    }

    function after(ctx, scale) {
      const boxes = [];
      for (const node of nodes) if (node.star && node !== active && node !== hovered) label(ctx, node, scale, boxes, nodeOpacity(node));
      const max = Math.min(1, Math.max(0, (scale - 2.1) * 1.5));
      if (max) for (const node of nodes) {
        if (!node.star && node !== active && node !== hovered && node !== hoverLeaving)
          label(ctx, node, scale, boxes, max * nodeOpacity(node));
      }
      if (hoverLeaving && hoverLeaving !== active && hoverLeaving !== hovered && hoverLeaving.magnify > 1.008) {
        label(ctx, hoverLeaving, scale, boxes, Math.min(1, (hoverLeaving.magnify - 1) / .18), true);
      }
      if (active) label(ctx, active, scale, boxes, 1, true);
      if (hovered && hovered !== active) label(ctx, hovered, scale, boxes, reduced ? 1 : Math.min(1, (hovered.magnify - 1) / .13), true);
    }

    engine.backgroundColor('rgba(0,0,0,0)').minZoom(.17).maxZoom(8)
      .cooldownTicks(125).warmupTicks(55).d3VelocityDecay(.52)
      .nodeLabel(() => '').nodeCanvasObject(paintNode)
      .nodePointerAreaPaint((node, color, ctx, scale) => {
        if (!valid(node)) return;
        ctx.fillStyle = color;
        circle(ctx, node.x, node.y, (node.star ? 15 : 8) / scale);
        ctx.fill();
      })
      .linkCurvature(curvature).linkCanvasObjectMode(() => 'replace').linkCanvasObject(paintLink)
      .linkHoverPrecision(0).linkDirectionalParticleSpeed(.003)
      .linkDirectionalParticleWidth(link => link.kind === 'trunk' ? 1.55 : 1.16)
      .linkDirectionalParticleColor(() => light ? 'rgba(55,106,177,.70)' : 'rgba(194,230,255,.82)')
      .onRenderFramePre(before).onRenderFramePost(after)
      .onNodeHover(node => { if (hovered !== node) hoverLeaving = hovered; hovered = node; })
      .onNodeClick(onSelect).onBackgroundClick(onBackground)
      .autoPauseRedraw(reduced);
    engine.d3Force('center', null);
    engine.d3Force('charge').strength(node => node.star ? -180 : -23);
    engine.d3Force('link')
      .distance(link => link.kind === 'trunk' ? 180 + fraction(keyOf(link.source) + keyOf(link.target)) * 60
        : link.kind === 'filament' ? 40 + fraction(keyOf(link.target)) * 55 : 83)
      .strength(link => link.kind === 'trunk' ? .044 : link.kind === 'filament' ? .086 : .013);
    engine.d3Force('constellations', alpha => {
      for (const node of nodes) {
        const center = node.home;
        const x = center ? center.x + node.armX : node.anchorX;
        const y = center ? center.y + node.armY : node.anchorY;
        const pull = (node.star ? .52 : center ? .24 : .14) * alpha;
        node.vx += (x - node.x) * pull;
        node.vy += (y - node.y) * pull;
      }
    });

    function appearances() {
      engine.nodeVisibility(shown).linkVisibility(link => shown(link.source) && shown(link.target)
        && (link.kind === 'filament' || link.primary || linkIsActive(link)))
        .linkDirectionalParticles(link => reduced ? 0 : link.kind === 'trunk' ? (!active && link.primary || linkIsActive(link) ? 2 : 0)
          : linkIsActive(link) && (keyOf(link.source) === active?.id || keyOf(link.target) === active?.id) ? 1 : 0);
    }

    function fit(ms = duration) {
      const side = Math.min(mount.clientWidth, mount.clientHeight);
      if (side < 32 || !nodes.some(shown)) return;
      engine.zoomToFit(ms, Math.max(25, Math.min(63, side * .10)), shown);
    }

    function size() {
      if (disposed || !mount.clientWidth || !mount.clientHeight) return;
      engine.width(mount.clientWidth).height(mount.clientHeight);
      clearTimeout(fitTimer);
      if (!active) fitTimer = setTimeout(() => fit(), 140);
    }
    const observer = new ResizeObserver(size);
    observer.observe(mount);
    size();

    return {
      organize,
      load(model) {
        position(model.nodes, new Map(nodes.map(node => [node.id, node])));
        const first = !nodes.length;
        nodes = model.nodes;
        const validActive = nodes.find(node => node.id === active?.id);
        active = validActive;
        hovered = hoverLeaving = undefined;
        engine.graphData({ nodes, links: model.links });
        appearances();
        if (first || !active) requestAnimationFrame(() => { if (!disposed) fit(first ? 0 : duration); });
      },
      center(node) {
        if (!valid(node)) return;
        engine.centerAt(node.x, node.y, duration).zoom(Math.min(2.6, Math.max(1.28, engine.zoom() * 1.13)), duration);
      },
      spotlight(node, ids = []) {
        active = node;
        group = new Set(ids);
        targetDim = !!node;
        selectedAt = performance.now();
        appearances();
      },
      fit,
      refresh: appearances,
      theme(dark) { light = !dark; appearances(); },
      dispose() {
        if (disposed) return;
        disposed = true;
        observer.disconnect();
        clearTimeout(fitTimer);
        engine.pauseAnimation();
        mount.replaceChildren();
      },
    };
  }

  window.ScholarNebula = { create: createNebula, categories, stars };
})();
