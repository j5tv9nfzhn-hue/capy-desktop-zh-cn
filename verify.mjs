// Verify patch installation (files, markers, optional live CDP check).
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { ASAR, SHELL, RUNTIME_ASSET, MARKER, has, info, die, loadDictionary } from './scripts/lib.mjs';

let ok = true;
const check = (name, pass, detail = '') => {
  info(`${pass ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!pass) ok = false;
};

check('运行时资源存在', existsSync(RUNTIME_ASSET), RUNTIME_ASSET);
const runtime = existsSync(RUNTIME_ASSET) ? readFileSync(RUNTIME_ASSET, 'utf8') : '';
check('运行时含词典数据', runtime.includes('const DATA ='), `${(runtime.match(/"dict"/) ? '' : '')}`);

const shell = existsSync(SHELL) ? readFileSync(SHELL, 'utf8') : '';
check('_shell.html 已挂载脚本', /data-capy-zh/.test(shell));
check('html lang=zh-CN', /<html lang="zh-CN"/.test(shell));

// Inspect asar main.js by extracting the archive
let patched = false;
try {
  const asar = await import('@electron/asar');
  const tmp = 'work/verify-asar';
  rmSync(tmp, { recursive: true, force: true });
  asar.extractAll(ASAR, tmp);
  patched = readFileSync(tmp + '/out/main/main.js', 'utf8').includes('disable-auto-update');
} catch (e) {
  info('（无法读取 asar 主进程文件：' + e.message + '）');
}
check('主进程含自动更新开关补丁', patched);
check('自动更新标记状态', true, existsSync(MARKER) ? '已禁用自动更新' : '自动更新启用中');

const { dict } = loadDictionary();
check('词典可加载', Object.keys(dict).length > 0, `${Object.keys(dict).length} 条`);

if (has('live')) {
  try {
    const targets = await (await fetch('http://127.0.0.1:9222/json')).json();
    const page = targets.find(t => t.type === 'page');
    if (!page) throw new Error('无页面目标（需以 --remote-debugging-port=9222 启动）');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const r = await send('Runtime.evaluate', { expression: 'window.__CAPY_ZH__ && {v: __CAPY_ZH__.version, d: __CAPY_ZH__.dictSize, m: __CAPY_ZH__.misses.length}', returnByValue: true });
    const v = r.result?.result?.value;
    check('运行时已加载（live）', !!v, v ? `词典 ${v.d} 条，未命中 ${v.m} 条` : '未加载');
    ws.close();
  } catch (e) {
    check('运行时已加载（live）', false, e.message);
  }
}

process.exit(ok ? 0 : 1);
