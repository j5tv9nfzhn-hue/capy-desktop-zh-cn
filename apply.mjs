// Apply the zh-CN patch to a Capy Desktop installation.
// Usage: node apply.mjs [--dry-run] [--kill] [--disable-updates|--enable-updates] [--app DIR]
import * as asar from '@electron/asar';
import { existsSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  APP, ASAR, SHELL, RUNTIME_ASSET, MARKER, RUNTIME_ASSET_NAME, WORK_DIR, PROJECT,
  arg, has, die, info, appVersion, isRunning, killApp, sha256, stamp, ensureDir,
  backupFile, writeManifest, loadDictionary, buildRuntime, injectShell, mainPatch, atomicCopy, atomicWrite, ensureOriginals
} from './scripts/lib.mjs';

const dry = has('dry-run');
const reportOnly = has('report-only');
const ver = appVersion();
info(`Capy 目录：${APP}`);
info(`应用版本：${ver}`);

for (const f of [ASAR, SHELL]) if (!existsSync(f)) die(`未找到 ${f}`);
info(`安装包签名存在性检查：${existsSync(join(APP, 'Capy.exe')) ? 'ok' : '缺少 Capy.exe'}`);

const { dict, rules } = loadDictionary();
info(`词典条目：${Object.keys(dict).length}，动态规则：${rules.length}`);

if (reportOnly) process.exit(0);

if (dry) {
  info('[dry-run] 将执行：');
  info('  1) 备份 app.asar / _shell.html');
  info('  2) 解包 app.asar，在主进程写入「自动更新开关」补丁，回打包');
  info('  3) 注入 runtime 资源并在 _shell.html 挂载');
  if (has('disable-updates')) info('  4) 创建禁用自动更新标记');
  if (has('enable-updates')) info('  4) 移除禁用自动更新标记');
  process.exit(0);
}

if (isRunning()) {
  if (has('kill')) { info('正在结束 Capy.exe…'); killApp(); }
  else die('Capy 正在运行。请先退出应用，或加 --kill 让脚本代为结束。');
}

const st = stamp();
info(`备份标签：${st}`);
ensureOriginals();

const mf = { stamp: st, appVersion: ver, createdAt: new Date().toISOString(), entries: [], actions: [] };
mf.entries.push(backupFile(st, ASAR));
mf.entries.push(backupFile(st, SHELL));
info('已备份 app.asar 与 _shell.html');

// --- patch main process inside app.asar ---
const workDir = join(WORK_DIR, `apply-${st}`);
rmSync(workDir, { recursive: true, force: true });
ensureDir(workDir);
info('解包 app.asar…');
asar.extractAll(ASAR, workDir);

const mainFile = join(workDir, 'out', 'main', 'main.js');
let mainSrc = readFileSync(mainFile, 'utf8');
const { src: patchedMain, patched } = mainPatch(mainSrc);
mainSrc = patchedMain;
if (patched) {
  mf.actions.push('patched main.js (auto-update toggle)');
  info('已写入自动更新开关补丁');
} else {
  info('自动更新开关补丁已存在，跳过');
}

// main-process UI strings (menus, tray, dialogs, notifications)
const mainDictPath = join(PROJECT, 'dictionary/main.json');
if (existsSync(mainDictPath)) {
  const pairs = JSON.parse(readFileSync(mainDictPath, 'utf8'));
  let applied = 0, already = 0; const missing = [];
  for (const [find, rep] of pairs) {
    if (!find) continue;
    if (!mainSrc.includes(find)) {
      if (rep && mainSrc.includes(rep) && rep !== find) already++;
      else missing.push(find);
      continue;
    }
    mainSrc = mainSrc.split(find).join(rep);
    applied++;
  }
  writeFileSync(mainFile, mainSrc);
  mf.actions.push(`translated ${applied}/${pairs.length} main-process strings`);
  info(`主进程字符串替换：新译 ${applied}，已译 ${already}，共 ${pairs.length}`);
  if (missing.length) info(`  注意：${missing.length} 条未命中（可能是版本差异）：\n  - ${missing.slice(0, 5).join('\n  - ')}`);
} else {
  writeFileSync(mainFile, mainSrc);
}

info('重新打包 app.asar…');
const tmpAsar = join(WORK_DIR, `app-${st}.asar`);
await asar.createPackageWithOptions(workDir, tmpAsar, {});
atomicCopy(tmpAsar, ASAR);
mf.actions.push('replaced app.asar');
info(`app.asar 已更新（${sha256(ASAR).slice(0, 16)}…）`);

// --- inject renderer runtime ---
const runtime = buildRuntime(dict, rules);
atomicWrite(RUNTIME_ASSET, runtime);
mf.actions.push(`installed assets/${RUNTIME_ASSET_NAME}`);
info(`已注入运行时资源 assets/${RUNTIME_ASSET_NAME}（${runtime.length} 字节）`);

const shell = readFileSync(SHELL, 'utf8');
const nextShell = injectShell(shell, sha256(RUNTIME_ASSET).slice(0, 10));
if (nextShell !== shell) {
  atomicWrite(SHELL, nextShell);
  mf.actions.push('injected script tag into _shell.html');
  info('已修改 _shell.html 挂载运行时');
} else {
  info('_shell.html 已挂载，跳过');
}

// --- Chromium locale pak (date/number formatting) ---
const pakSrc = join(PROJECT, 'runtime', 'zh-CN.pak');
const pakDst = join(APP, 'locales', 'zh-CN.pak');
if (existsSync(pakSrc) && !existsSync(pakDst)) {
  ensureDir(join(APP, 'locales'));
  copyFileSync(pakSrc, pakDst);
  mf.actions.push('installed locales/zh-CN.pak');
  info('已安装 zh-CN 语言包');
}

// --- update toggle marker ---
if (has('disable-updates')) {
  writeFileSync(MARKER, JSON.stringify({ disabledAt: new Date().toISOString(), note: 'Capy 汉化项目：存在此文件即禁用自动更新' }, null, 2));
  mf.actions.push('created disable-auto-update marker');
  info('已禁用自动更新（删除 resources/disable-auto-update 即恢复）');
}
if (has('enable-updates') && existsSync(MARKER)) {
  rmSync(MARKER, { force: true });
  mf.actions.push('removed disable-auto-update marker');
  info('已恢复自动更新');
}

writeManifest(st, mf);
info(`\n完成。词典 ${Object.keys(dict).length} 条。启动 Capy 即可看到中文界面。`);
info(`如需回滚：node restore.mjs --stamp ${st}`);
