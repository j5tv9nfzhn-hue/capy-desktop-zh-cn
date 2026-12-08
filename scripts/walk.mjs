// Walk app routes over CDP, capture visible strings/attrs per page.
// Usage: node scripts/walk.mjs route1 route2 ...
import { writeFileSync, mkdirSync } from 'node:fs';

const routes = process.argv.slice(2);
const base = 'http://127.0.0.1:9222';
const targets = await (await fetch(base + '/json')).json();
const page = targets.find(t => t.type === 'page');
if (!page) throw new Error('no page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise(r => ws.onopen = r);
const evalJs = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;

mkdirSync('work/walk', { recursive: true });

const grab = `(() => {
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const t = n.nodeValue.trim();
    if (!t) continue;
    const el = n.parentElement;
    if (!el || ['SCRIPT','STYLE'].includes(el.tagName)) continue;
    out.push({ text: t, tag: el.tagName, cls: (typeof el.className === 'string' ? el.className : '').slice(0, 100), editable: !!el.closest('[contenteditable="true"]'), code: !!el.closest('pre,code') });
  }
  const attrs = [];
  for (const el of document.querySelectorAll('[placeholder],[title],[aria-label],[alt]')) {
    for (const a of ['placeholder','title','aria-label','alt']) {
      const v = el.getAttribute(a);
      if (v && v.trim()) attrs.push({ attr: a, text: v.trim(), tag: el.tagName });
    }
  }
  const links = [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')).filter(Boolean);
  return { url: location.href, title: document.title, texts: out, attrs, links };
})()`;

for (const raw of routes) {
  // Git Bash may translate /route to E:/Git/route
  const r = raw.replace(/^[A-Za-z]:\//, '/');
  const url = r.startsWith('capy://') ? r : `capy://app${r}`;
  const path = url.replace('capy://app', '') || '/';
  const navRes = await evalJs(`window.__TSR_ROUTER__.navigate({ href: ${JSON.stringify(path)} }).then(()=>'ok', e => 'err ' + e)`).catch(e => 'evalerr ' + e);
  console.log('navigate', path, '=>', navRes, 'now', await evalJs('location.pathname'));
  await new Promise(res => setTimeout(res, 200));
  for (let i = 0; i < 40; i++) {
    const cur = await evalJs('location.pathname');
    if (cur === path || cur.startsWith(path + '/')) break;
    await new Promise(res => setTimeout(res, 250));
  }
  await new Promise(res => setTimeout(res, 400));
  const data = await evalJs(grab);
  const name = path.replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '') || 'root';
  writeFileSync(`work/walk/${name}.json`, JSON.stringify(data, null, 1), 'utf8');
  console.log(name, data?.texts?.length ?? 'FAIL', data?.url ?? '');
}
ws.close();
