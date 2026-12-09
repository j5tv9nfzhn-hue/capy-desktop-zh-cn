// Open common transient surfaces (menus/dialogs) and capture their strings.
import { writeFileSync, mkdirSync } from 'node:fs';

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
const sleep = ms => new Promise(r => setTimeout(r, ms));
await send('Page.enable');
const shot = async name => { const { result } = await send('Page.captureScreenshot', { format: 'png' }); const data = result.data; const { writeFileSync } = await import('node:fs'); writeFileSync(`work/dialogs/${name}.png`, Buffer.from(data,'base64')); };

mkdirSync('work/dialogs', { recursive: true });
const grab = `(() => {
  const out = []; const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const t = n.nodeValue.trim();
    if (!t || seen.has(t)) continue; seen.add(t);
    const el = n.parentElement;
    if (!el || ['SCRIPT','STYLE'].includes(el.tagName)) continue;
    out.push(t);
  }
  const attrs = [];
  for (const el of document.querySelectorAll('[placeholder],[title],[aria-label],[alt]')) {
    for (const a of ['placeholder','title','aria-label','alt']) {
      const v = el.getAttribute(a); if (v && v.trim()) attrs.push(v.trim());
    }
  }
  return { url: location.href, texts: out, attrs };
})()`;

const click = async (sel) => evalJs(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);
const pressEsc = async () => send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
const ctrlK = async () => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 2 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 2 });
};
const nav = async (href) => evalJs(`window.__TSR_ROUTER__.navigate({href:${JSON.stringify(href)}}).catch(()=>{})`);

const steps = [
  { name: 'command-menu', run: async () => { await nav('/issues'); await sleep(900); await evalJs(`(() => { const b=[...document.querySelectorAll('button[aria-label="搜索"]')]; b.at(-1)?.click(); })()`); } },
  { name: 'command-menu-folder', run: async () => { await sleep(500); await evalJs(`(() => { const i=document.querySelector('input[placeholder]'); if(i){ i.value='pro'; i.dispatchEvent(new Event('input',{bubbles:true})); } })()`); } },
  { name: 'new-issue', run: async () => { await pressEsc(); await nav('/issues'); await sleep(900); await click('[aria-label="新建问题"]') || await click('[aria-label="New issue"]'); } },
  { name: 'new-captain', run: async () => { await pressEsc(); await nav('/threads'); await sleep(800); await click('[aria-label="新建队长"]') || await click('[aria-label="New Captain"]'); } },
  { name: 'captain-menu', run: async () => { await pressEsc(); await click('[aria-label="队长选项"]') || await click('[aria-label="Captain options"]'); } },
  { name: 'thread-menu', run: async () => { await pressEsc(); await nav('/thread/jam_01M9B8EADF0WWQ57YFJ64XYXJZ'); await sleep(1200); await click('[aria-label="线程选项"]') || await click('[aria-label="Thread options"]'); } },
  { name: 'tab-context', run: async () => { await pressEsc(); const ok = await evalJs(`(() => { const tab=document.querySelector('[role="tab"]'); if(!tab) return false; const r=tab.getBoundingClientRect(); tab.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:r.x+30,clientY:r.y+10})); return true; })()`); } },
  { name: 'model-picker', run: async () => { await pressEsc(); const ok = await click('button:has(> span) '); await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>/DeepSeek|Claude|GPT/.test(x.innerText)); if(b){ b.click(); return true; } return false; })()`); } },
  { name: 'user-menu', run: async () => { await pressEsc(); await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.getAttribute('aria-label') && x.getAttribute('aria-label').includes('Shizuku')); if(b){ b.click(); return true; } return false; })()`); } },
  { name: 'notifications', run: async () => { await pressEsc(); await evalJs(`(() => { const b=[...document.querySelectorAll('button,section')].find(x=>(x.getAttribute('aria-label')||'').startsWith('通知')); if(b){ b.click(); return true; } return false; })()`); } },
  { name: 'invites', run: async () => { await pressEsc(); await nav('/invites'); await sleep(1100); } },
];

for (const s of steps) {
  let ok = true;
  try { await s.run(); } catch { ok = false; }
  await sleep(900);
  await shot(s.name);
  const data = await evalJs(grab);
  writeFileSync(`work/dialogs/${s.name}.json`, JSON.stringify({ ...data, ok }, null, 1), 'utf8');
  console.log(s.name, ok, data.texts.length);
}
await pressEsc();
ws.close();
