import { spawn } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const scripts = fileURLToPath(new URL('./scripts', import.meta.url));
const outputFile = /^04_AI成品输出\/[^/\\<>:"|?*\u0000-\u001f]+_\d{8}\.(?:docx|pptx|xlsx|pdf|md)$/u;
const maximum = 1_000_000;
const names = {
  scholar_ppt: ['build_scholar_ppt.py', '生成带讲稿备注及版面自检的学术汇报 PPTX。先按 scholar-ppt 技能确认分页大纲，明确要求直接生成时可直接调用。'],
  scholar_academic: ['build_academic_docx.py', '生成中文期刊风格的论文定稿、润色对照稿或四遍审稿 Word 文档。使用 scholar-paper 技能中的 JSON 字段。'],
  scholar_gongwen: ['build_gongwen_docx.py', '生成学者工作台的发言、政策建言、调研或院务 Word 文档。使用 scholar-doc 技能中的 JSON 字段。'],
};

function inWorkspace(root, path) {
  if (!path || !isAbsolute(path)) return false;
  const item = relative(root, path);
  return !isAbsolute(item) && item !== '..' && !item.startsWith('..' + sep);
}

async function runBuilder(runtime, root, script, input, signal) {
  signal.throwIfAborted();
  const payload = JSON.stringify(input);
  if (Buffer.byteLength(payload) > maximum) throw new Error('本次成品数据超过 1 MB，请分批处理。');
  const windows = process.platform === 'win32';
  const python = join(runtime, 'venv', windows ? 'Scripts/python.exe' : 'bin/python');
  if (!(await stat(python).catch(() => null))?.isFile()) {
    throw new Error('隔离的成品运行环境尚未就绪。请等待资料库初始化完成后重试。');
  }
  signal.throwIfAborted();
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/API[_-]?KEY|TOKEN|PASSWORD|CREDENTIAL|^PYTHONPATH$|^PYTHONHOME$/iu.test(key)));
  return new Promise((done, fail) => {
    const child = spawn(python, ['-B', '-s', join(scripts, script), '--workspace', root, '--input', '-'], {
      cwd: root, env: { ...env, PYTHONUTF8: '1', PYTHONNOUSERSITE: '1', HF_HUB_OFFLINE: '1' },
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
    const parts = [];
    let size = 0;
    let overflow = false;
    let error;
    const stop = () => {
      if (child.exitCode !== null || !child.pid) return;
      if (windows) {
        const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        killer.once('error', () => child.kill());
      } else child.kill();
    };
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
    child.stdout.on('data', chunk => {
      size += chunk.length;
      if (size <= maximum) parts.push(chunk);
      else if (!overflow) { overflow = true; stop(); }
    });
    child.stderr.resume();
    child.stdin.on('error', () => {});
    child.once('error', reason => { error = reason; });
    child.once('close', code => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted) return fail(signal.reason);
      let value;
      try { value = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch {}
      if (error || overflow || code !== 0 || !value || typeof value !== 'object') {
        return fail(new Error(typeof value?.error === 'string' ? value.error.slice(0, 300) : '本地执行未完成。请检查输入和隔离运行环境。'));
      }
      return done(value);
    });
    child.stdin.end(payload, 'utf8');
  });
}

function checkSpec(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new Error('请按对应技能提供 JSON 对象。');
  }
}

export function installOfficeTools(ctx, root, home, library) {
  const runtime = resolve(process.env.SCHOLAR_RAG_RUNTIME || join(home || homedir(), 'scholar-rag'));
  const lifetime = new AbortController();
  const turns = new Map();
  const plans = new Map();

  async function scoped(exec) {
    const header = exec.agent?.session.header;
    const cwd = header?.cwd && await realpath(header.cwd).catch(() => null);
    if (exec.environment || header?.parentSession || !inWorkspace(root, cwd)) {
      throw new Error('请在日常办公工作台的本机主会话使用此工具。');
    }
    const signal = AbortSignal.any([exec.signal, lifetime.signal]);
    signal.throwIfAborted();
    return { signal, id: String(exec.agent.id) };
  }

  function register() {
    const disposers = [];
    const add = definition => disposers.push(ctx.tools.register({
      ...definition, timeoutMs: 180_000,
      output: {
        schema: { type: 'object', additionalProperties: true },
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
        presentationMeta: (_args, value) => outputFile.test(value.path ?? '') ? { scholarOutput: value.path } : null,
      },
    }));
    const spec = { type: 'object', required: ['spec'], additionalProperties: false, properties: {
      spec: { type: 'object', additionalProperties: true, description: '对应 SKILL.md 定义的结构化 JSON。' },
    } };
    for (const [name, [script, description]] of Object.entries(names)) {
      add({ name, description, parameters: spec, async execute(args, exec) {
        checkSpec(args.spec);
        const { signal } = await scoped(exec);
        const value = await runBuilder(runtime, root, script, args.spec, signal);
        if (!outputFile.test(value.path ?? '') || value.path.split('/').at(-1) !== value.name) throw new Error('成品回执无效。');
        return value;
      } });
    }
    add({
      name: 'scholar_organize',
      description: '只读地预览归档、在用户明确确认后复制归档、或撤销插件创建的归档副本。也可按原稿日期检索旧观点。',
      parameters: {
        type: 'object', additionalProperties: false, required: ['action'], properties: {
          action: { type: 'string', enum: ['preview', 'apply', 'undo', 'lookup'] },
          folder: { type: 'string', description: '预览目录。默认 03_待处理文件，其他目录须由用户明确给出。' },
          names: { type: 'array', items: { type: 'string' }, description: '可选的文件名列表，每批最多 24 份。' },
          batchId: { type: 'string', description: '可选的撤销批次。用户未指定时省略。' },
          query: { type: 'string', description: '查旧观点时使用的主题、关键词或年份。' },
        },
      },
      async execute(args, exec) {
        const { signal, id } = await scoped(exec);
        const turn = turns.get(id);
        if (!turn) throw new Error('请先在当前工作台发出整理需求。');
        const script = 'organize_scholar_files.py';
        if (args.action === 'lookup') {
          if (!turn.reference && !/资料库|查(?:找)?旧|翻旧|旧稿/u.test(turn.text)) {
            throw new Error('请开启资料库参考，或明确要求查询旧资料。');
          }
          if (typeof args.query !== 'string' || !args.query.trim()) throw new Error('请提供检索主题。');
          const found = await library?.retrieve(args.query, undefined, signal, true);
          if (!found) throw new Error('资料库检索暂未就绪。');
          const sources = [...found.citations].sort((a, b) =>
            (a.documentDate ?? '9999').localeCompare(b.documentDate ?? '9999'));
          return { status: 'lookup', sources: sources.map(({ name, documentDate, excerpt, demo }) =>
            ({ name, date: documentDate ?? '', excerpt: excerpt ?? '', ...(demo ? { demo: true } : {}) })) };
        }
        if (args.action === 'preview') {
          if (args.folder && args.folder !== '03_待处理文件' &&
              (typeof args.folder !== 'string' || !turn.text.includes(args.folder))) {
            throw new Error('请使用待处理目录，或请用户在本轮消息中明示要扫描的文件夹路径。');
          }
          const value = await runBuilder(runtime, root, script, { action: 'preview', folder: args.folder, names: args.names }, signal);
          const { plan, planDigest, ...visible } = value;
          if (turn === turns.get(id)) {
            plans.delete(id);
            if (visible.count > 0 && plan && planDigest) plans.set(id, { plan, planDigest, turn: turn.id });
          }
          return { ...visible, ...(plan ? { batchId: plan.batchId } : {}) };
        }
        if (turn.used) throw new Error('本轮确认已经使用。');
        if (args.action === 'apply') {
          const proposal = plans.get(id);
          if (!/^确认整理[。！!]?$/u.test(turn.text) || !proposal || proposal.turn === turn.id) {
            throw new Error('先向用户展示预览，并等待用户单独回复「确认整理」。');
          }
          turn.used = true;
          const value = await runBuilder(runtime, root, script, { action: 'apply', confirmation: '确认整理',
            plan: proposal.plan, planDigest: proposal.planDigest }, signal);
          plans.delete(id);
          return { ...value, files: value.files.map(name => '01_个人资料库/' + name), scanQueued: await library?.scan(signal) === true };
        }
        if (args.action !== 'undo') throw new Error('无法识别整理操作。');
        const match = /^撤销整理(?:\s+([a-f0-9]{32}))?[。！!]?$/u.exec(turn.text);
        if (!match || (args.batchId && args.batchId !== match[1])) throw new Error('请由用户明确回复「撤销整理」或指定批次。');
        turn.used = true;
        const value = await runBuilder(runtime, root, script, { action: 'undo', confirmation: '撤销整理', batchId: match[1] }, signal);
        return { ...value, scanQueued: await library?.scan(signal) === true };
      },
    });
    return disposers;
  }
  ctx.effect(() => {
    const dispose = register();
    return () => {
      lifetime.abort();
      turns.clear();
      plans.clear();
      for (const release of dispose.reverse()) release();
    };
  }, 'Scholar office builders and filing');

  return {
    turn(id, userMessage, reference) {
      const blocks = userMessage.content.filter(block => block.type === 'text');
      if (turns.get(id)?.id === userMessage.id) return;
      turns.set(id, { id: userMessage.id, text: blocks.map(block => block.text).join('\n').trim(), reference, used: false });
    },
    release(id) { turns.delete(id); plans.delete(id); },
  };
}
