// Walk every static route, capture visible strings and miss deltas.
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';

const routes = readFileSync('work/static-routes.txt', 'utf8').split('\n').filter(Boolean);
const base = 'http://127.0.0.1:9222';
const targets = await (await fetch(base + '/json')).json();
const page = targets.find(t => t.type === 'page');
if (!page) throw new Error('no page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise(r => ws.onopen = r);
const evalJs = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;

mkdirSync('work/audit', { recursive: true });
const grab = `(() => {
  const out = []; const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const t = n.nodeValue.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    const el = n.parentElement;
    if (!el || ['SCRIPT','STYLE'].includes(el.tagName)) continue;
    out.push({ text: t, tag: el.tagName, cls: (typeof el.className === 'string' ? el.className : '').slice(0, 80) });
  }
  const attrs = [];
  for (const el of document.querySelectorAll('[placeholder],[title],[aria-label],[alt]')) {
    for (const a of ['placeholder','title','aria-label','alt']) {
      const v = el.getAttribute(a);
      if (v && v.trim()) attrs.push({ attr: a, text: v.trim() });
    }
  }
  return { url: location.href, title: document.title, texts: out, attrs };
})()`;

for (const r of routes) {
  let ok = true;
  try {
    await evalJs(`window.__TSR_ROUTER__.navigate({ href: ${JSON.stringify(r)} }).catch(() => {})`);
  } catch { ok = false; }
  await new Promise(res => setTimeout(res, 1400));
  const data = ok ? await evalJs(grab) : { url: '', title: '', texts: [], attrs: [] };
  const name = r.replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '') || 'root';
  writeFileSync(`work/audit/${name}.json`, JSON.stringify(data, null, 1), 'utf8');
  console.log(name, data.texts.length, data.url);
}
ws.close();
