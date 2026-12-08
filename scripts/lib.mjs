// Shared helpers for the Capy zh-CN patch tooling.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

export const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DICT_DIR = join(PROJECT, 'dictionary');
export const BACKUP_DIR = join(PROJECT, 'backups');
export const WORK_DIR = join(PROJECT, 'work');
export const RUNTIME_ENGINE = join(PROJECT, 'runtime', 'engine.js');
export const RUNTIME_ASSET_NAME = 'capy-zh-cn.js';
export const MARKER_NAME = 'disable-auto-update';
export const SHELL_MARKER = 'data-capy-zh';

export const argv = process.argv.slice(2);
export function arg(name, fallback = undefined) {
  const i = argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
}
export const has = (name) => argv.includes(`--${name}`);

export const APP = resolve((arg('app') || process.env.CAPY_APP || 'E:\\Capy'));
export const RES = join(APP, 'resources');
export const ASAR = join(RES, 'app.asar');
export const RENDERER = join(RES, 'renderer');
export const SHELL = join(RENDERER, '_shell.html');
export const RUNTIME_ASSET = join(RENDERER, 'assets', RUNTIME_ASSET_NAME);
export const MARKER = join(RES, MARKER_NAME);

export function die(msg, code = 1) {
  console.error(`\n[错误] ${msg}`);
  process.exit(code);
}
export function info(msg) { console.log(msg); }

export function appVersion() {
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command',
      `(Get-Item -LiteralPath '${APP.replace(/'/g, "''")}\\Capy.exe').VersionInfo.ProductVersion`], { encoding: 'utf8' });
    return out.trim();
  } catch { return 'unknown'; }
}

export function isRunning() {
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq Capy.exe', '/NH'], { encoding: 'utf8' });
    return /Capy\.exe/i.test(out);
  } catch { return false; }
}

export function killApp() {
  try { execFileSync('taskkill', ['/IM', 'Capy.exe', '/F'], { stdio: 'ignore' }); } catch {}
}

export function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

export function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function ensureDir(p) { mkdirSync(p, { recursive: true }); return p; }

export function backupDir(name) {
  return join(ensureDir(BACKUP_DIR), name);
}

// Copy a file into backups/<tag>/<relpath> and return manifest entry.
export function backupFile(tag, file, root = APP) {
  const rel = relative(root, file);
  const dest = join(backupDir(tag), rel);
  ensureDir(dirname(dest));
  copyFileSync(file, dest);
  return { path: rel, sha256: sha256(file), size: statSync(file).size };
}

export function manifestPath(tag) { return join(backupDir(tag), 'manifest.json'); }
export function writeManifest(tag, data) { writeFileSync(manifestPath(tag), JSON.stringify(data, null, 2)); }
export function readManifest(tag) { return JSON.parse(readFileSync(manifestPath(tag), 'utf8')); }
export function listBackups() {
  if (!existsSync(BACKUP_DIR)) return [];
  return readdirSync(BACKUP_DIR).filter(n => /^\d{14}$/.test(n)).sort();
}
export function latestBackup() { return listBackups().at(-1); }

// Store pristine copies once per app version; reset if the app was updated.
export function ensureOriginals() {
  const ver = appVersion();
  const mf = manifestPath('_origin');
  if (existsSync(mf)) {
    const m = readManifest('_origin');
    if (m.appVersion === ver) return m;
  }
  rmSync(backupDir('_origin'), { recursive: true, force: true });
  const entries = [backupFile('_origin', ASAR), backupFile('_origin', SHELL)];
  const m = { appVersion: ver, createdAt: new Date().toISOString(), entries };
  writeManifest('_origin', m);
  return m;
}

export function atomicWrite(target, data) {
  const tmp = `${target}.capy-zh.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  try {
    renameSync(target, `${tmp}.old`);
  } catch {}
  renameSync(tmp, target);
  try { rmSync(`${tmp}.old`, { force: true }); } catch {}
}

export function atomicCopy(src, target) {
  const tmp = `${target}.capy-zh.${process.pid}.tmp`;
  copyFileSync(src, tmp);
  try { renameSync(target, `${tmp}.old`); } catch {}
  renameSync(tmp, target);
  try { rmSync(`${tmp}.old`, { force: true }); } catch {}
}

export function loadDictionary() {
  const dictPath = join(DICT_DIR, 'zh-CN.json');
  const rulesPath = join(DICT_DIR, 'rules.json');
  if (!existsSync(dictPath)) die(`缺少词典文件：${dictPath}`);
  const dict = JSON.parse(readFileSync(dictPath, 'utf8'));
  const rules = existsSync(rulesPath) ? JSON.parse(readFileSync(rulesPath, 'utf8')) : [];
  const data = { dict, rules };
  return data;
}

export function buildRuntime(dict, rules) {
  const engine = readFileSync(RUNTIME_ENGINE, 'utf8');
  const MARK = '/*__DATA__*/ { dict: {}, rules: [] }';
  if (!engine.includes(MARK)) die('runtime/engine.js 缺少数据占位符');
  const payload = JSON.stringify({ dict, rules }).replace(/</g, '\\u003c');
  return engine.replace(MARK, payload);
}

export function injectShell(html, ver = '1') {
  let out = html.replace(/<script[^>]*data-capy-zh[^>]*><\/script>/g, '');
  const tag = `<script src="/assets/${RUNTIME_ASSET_NAME}?v=${ver}" defer ${SHELL_MARKER}="1"></script>`;
  out = out.replace(/<html lang="[^"]*"/, '<html lang="zh-CN"');
  out = out.replace('</body>', `${tag}</body>`);
  return out;
}

export const MAIN_PATCH_ANCHOR = 'feedUrl: "https://d1lfowv2t69uz0.cloudfront.net/stable/",';
export const MAIN_PATCH_NEEDLE = 'disable-auto-update';
export function mainPatch(src) {
  if (src.includes(MAIN_PATCH_NEEDLE)) return { src, patched: false };
  if (!src.includes(MAIN_PATCH_ANCHOR)) die('主进程 main.js 中未找到 feedUrl 锚点（版本可能变化）');
  const replacement = 'feedUrl: globalThis.process.getBuiltinModule?.("node:fs").existsSync(require_path_join(process.resourcesPath, "disable-auto-update")) ? "" : "https://d1lfowv2t69uz0.cloudfront.net/stable/",'
    .replace('require_path_join', 'Vt.join');
  return { src: src.replace(MAIN_PATCH_ANCHOR, replacement), patched: true };
}

export function tryExec(cmd, args, opts = {}) { return execFileSync(cmd, args, opts); }

export function restoreFiles(from, to) {
  copyFileSync(from, to);
}
