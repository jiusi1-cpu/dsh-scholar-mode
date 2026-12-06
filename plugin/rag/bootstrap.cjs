const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { closeSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

const requirements = join(__dirname, 'requirements.txt');
const schema = 1;
const fingerprint = createHash('sha256').update(readFileSync(requirements)).digest('hex');

function run(command, arguments_, env, quietly = false) {
  return spawnSync(command, arguments_, {
    windowsHide: true,
    stdio: quietly ? 'ignore' : 'inherit',
    env,
  }).status === 0;
}

function runtimeEnvironment(root) {
  return {
    ...process.env,
    UV_CACHE_DIR: join(root, 'uv-cache'),
    UV_PYTHON_INSTALL_DIR: join(root, 'managed-python'),
    UV_NATIVE_TLS: 'true',
    PIP_CACHE_DIR: join(root, 'pip-cache'),
    PIP_DISABLE_PIP_VERSION_CHECK: '1',
    PYTHONNOUSERSITE: '1',
    PYTHONDONTWRITEBYTECODE: '1',
    HF_HOME: join(root, 'huggingface'),
    HF_HUB_DISABLE_TELEMETRY: '1',
    HF_HUB_DISABLE_IMPLICIT_TOKEN: '1',
    HF_HUB_DISABLE_SYMLINKS_WARNING: '1',
    HF_HUB_DOWNLOAD_TIMEOUT: '30',
    TIKTOKEN_CACHE_DIR: join(root, 'tokenizers'),
  };
}

function withSetupLock(root, callback) {
  const path = join(root, 'setup.lock');
  const lock = acquireSetupLock(path);
  try {
    writeFileSync(lock, String(process.pid));
    return callback();
  } finally {
    closeSync(lock);
    unlinkSync(path);
  }
}

function acquireSetupLock(path) {
  try {
    return openSync(path, 'wx');
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const pid = Number(readFileSync(path, 'utf8').trim());
    if (Number.isInteger(pid) && pid > 0) {
      try {
        process.kill(pid, 0);
      } catch (signalError) {
        if (signalError.code !== 'ESRCH') throw signalError;
        unlinkSync(path);
        return openSync(path, 'wx');
      }
    }
    throw new Error('Another scholarship runtime setup is already running.');
  }
}

function prepare(directory) {
  mkdirSync(directory, { recursive: true });
  const root = realpathSync(directory);
  const venv = join(root, 'venv');
  const python = process.platform === 'win32' ? join(venv, 'Scripts', 'python.exe') : join(venv, 'bin', 'python');
  const modelCache = join(root, 'model-cache');
  const marker = join(root, 'ready.json');
  const env = { ...runtimeEnvironment(root), SCHOLAR_RAG_MODEL_CACHE: modelCache };
  const warmup = join(__dirname, 'embeddings.py');
  const ocrProbe = join(__dirname, 'local_ocr.py');
  const wheelhouse = process.env.SCHOLAR_WHEELHOUSE;
  const installSource = wheelhouse ? ['--no-index', '--find-links', resolve(wheelhouse)] : [];
  if (wheelhouse) env.UV_OFFLINE = 'true';
  const pythonProbe = ['-c', 'import sys; assert sys.version_info >= (3, 11)'];
  try {
    const ready = JSON.parse(readFileSync(marker, 'utf8'));
    if (ready.version === schema && ready.fingerprint === fingerprint && ready.python === python
        && ready.modelCache === modelCache && run(python, ['-B', ocrProbe], env, true)
        && run(python, ['-B', warmup, '--local-only'], env, true)) return;
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }

  withSetupLock(root, () => {
    const uv = process.env.SCHOLAR_UV || 'uv';
    const preferred = process.env.SCHOLAR_PYTHON;
    if (run(uv, ['--version'], env, true)) {
      if (!run(python, pythonProbe, env, true)
          && !run(uv, ['venv', '--python', preferred || '>=3.11,<3.15', venv], env)) {
        throw new Error('uv could not create the private Python environment.');
      }
      if (!run(uv, ['pip', 'install', '--python', python, ...installSource, '--requirement', requirements], env)) {
        throw new Error('uv could not resolve the private Python dependencies.');
      }
    } else {
      const candidates = preferred ? [[preferred]] : [['python3'], ['python'], ['py', '-3']];
      const candidate = candidates.find(([command, ...flags]) => run(command, [...flags, ...pythonProbe], env, true));
      if (!candidate) throw new Error('Install Python 3.11 or later, or make uv available, then retry.');
      const [command, ...flags] = candidate;
      if (!run(python, pythonProbe, env, true) && !run(command, [...flags, '-m', 'venv', venv], env)) {
        throw new Error('Python could not create the private environment.');
      }
      if (!run(python, ['-m', 'pip', 'install', ...installSource, '--requirement', requirements], env)) {
        throw new Error('pip could not resolve the private Python dependencies.');
      }
    }
    if (!run(python, ['-B', ocrProbe], env)) throw new Error('The private CPU OCR runtime is incomplete.');
    const configuredEndpoint = env.HF_ENDPOINT;
    const officialEnv = { ...env, HF_ENDPOINT: configuredEndpoint || 'https://huggingface.co' };
    if (!run(python, ['-B', warmup, '--local-only'], env, true)
        && (wheelhouse || (!run(python, ['-B', warmup], officialEnv)
        && (configuredEndpoint || !run(python, ['-B', warmup], { ...env, HF_ENDPOINT: 'https://hf-mirror.com' }))))) {
      throw new Error('The Chinese embedding model could not be prepared from the available endpoints.');
    }
    const temporary = join(root, `ready.${process.pid}.tmp`);
    writeFileSync(temporary, JSON.stringify({ version: schema, fingerprint, python, modelCache }) + '\n', { mode: 0o600 });
    renameSync(temporary, marker);
  });
}

try {
  if (process.argv.length !== 3) throw new Error('Usage: node bootstrap.cjs <private-rag-runtime-directory>');
  prepare(resolve(process.argv[2]));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
