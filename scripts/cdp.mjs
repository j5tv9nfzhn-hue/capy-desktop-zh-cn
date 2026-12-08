// Minimal CDP client for inspecting the running Capy renderer.
// Usage: node scripts/cdp.mjs shot <out.png> | text <out.txt> | eval <expr> | texts <out.json>
const [cmd, out] = process.argv.slice(2);
const base = 'http://127.0.0.1:9222';

const targets = await (await fetch(base + '/json')).json();
const page = targets.find(t => t.type === 'page');
if (!page) throw new Error('no page target');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.onmessage = ev => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const i = ++id;
  pending.set(i, { resolve, reject });
  ws.send(JSON.stringify({ id: i, method, params }));
});
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
};

if (cmd === 'nav') {
  await send('Page.enable');
  const r = await send('Page.navigate', { url: out });
  console.log(JSON.stringify(r));
  await new Promise(res => setTimeout(res, 3000));
  console.log(await evalJs('location.href'));
} else if (cmd === 'shot') {
  await send('Page.enable');
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(out, Buffer.from(data, 'base64'));
  console.log('saved', out);
} else if (cmd === 'text') {
  const txt = await evalJs(`document.body.innerText`);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(out, txt, 'utf8');
  console.log(txt.slice(0, 4000));
} else if (cmd === 'texts') {
  const data = await evalJs(`(() => {
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const t = n.nodeValue.trim();
      if (!t) continue;
      const el = n.parentElement;
      if (!el || ['SCRIPT','STYLE','TEXTAREA','CODE','PRE'].includes(el.tagName)) continue;
      out.push({
        text: t,
        tag: el.tagName,
        cls: (el.className && typeof el.className === 'string' ? el.className : '').slice(0, 120),
        role: el.getAttribute('role') || '',
        editable: !!el.closest('[contenteditable="true"]')
      });
    }
    const attrs = [];
    for (const el of document.querySelectorAll('[placeholder],[title],[aria-label],[alt]')) {
      for (const a of ['placeholder','title','aria-label','alt']) {
        const v = el.getAttribute(a);
        if (v && v.trim()) attrs.push({ attr: a, text: v.trim(), tag: el.tagName });
      }
    }
    return { texts: out, attrs };
  })()`);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(out, JSON.stringify(data, null, 1), 'utf8');
  console.log('texts', data.texts.length, 'attrs', data.attrs.length);
} else if (cmd === 'eval') {
  console.log(JSON.stringify(await evalJs(out), null, 2));
}
ws.close();
