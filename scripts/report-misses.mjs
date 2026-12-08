// Pull runtime translation misses from the live app (CDP) and optionally walk routes.
// Usage: node scripts/report-misses.mjs [--walk]
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadDictionary, WORK_DIR } from './lib.mjs';

const routes = ['/new', '/threads', '/issues', '/pulls', '/automations', '/explore', '/drive', '/projects',
  '/settings/general', '/settings/appearance', '/settings/notifications', '/settings/models', '/settings/shortcuts',
  '/settings/security', '/settings/integrations', '/settings/cloud-credentials', '/settings/api', '/settings/devices'];

const targets = await (await fetch('http://127.0.0.1:9222/json')).json();
const page = targets.find(t => t.type === 'page');
if (!page) { console.error('无 CDP 页面，请以 --remote-debugging-port=9222 启动 Capy'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
const evalJs = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;

if (process.argv.includes('--walk')) {
  for (const r of routes) {
    await evalJs(`window.__TSR_ROUTER__.navigate({ href: ${JSON.stringify(r)} }).catch(() => {})`);
    await new Promise(res => setTimeout(res, 2200));
    await evalJs('1');
  }
}

const misses = await evalJs('(window.__CAPY_ZH__ ? __CAPY_ZH__.misses : ["运行时未加载"])');
mkdirSync(WORK_DIR, { recursive: true });
const file = join(WORK_DIR, 'misses.txt');
writeFileSync(file, (misses || []).join('\n'), 'utf8');

const { dict } = loadDictionary();
const uncovered = [...new Set(misses || [])].filter(m => !(m in dict));
console.log(`未命中 ${misses?.length ?? 0} 条，其中不在词典 ${uncovered.length} 条；已写入 ${file}`);
console.log('若运行时未加载，先运行 node apply.mjs 并重启应用。');
ws.close();
