/* Capy Desktop 简体中文运行时（词典注入，不替换业务 bundle）
 * 生成时间见文件头；由 apply.mjs 将词典嵌入 /*__DATA__* / 处。 */
(() => {
  'use strict';
  if (window.__CAPY_ZH__) return;
  const DATA = /*__DATA__*/ { dict: {}, rules: [] };
  const DICT = DATA.dict;
  const RULES = (DATA.rules || []).map(([p, r]) => [new RegExp(p), r]);

  const SKIP = 'pre,code,kbd,textarea,script,style,canvas,.xterm,.text-markdown,.monaco-editor,.cm-editor,[contenteditable=""],[contenteditable="true"],[data-capy-zh-ignore]';
  const HAN = /[㐀-鿿豈-﫿]/;
  const ATTRS = ['placeholder', 'title', 'aria-label', 'aria-description', 'aria-placeholder', 'alt'];
  const misses = new Set();
  const doneText = new WeakSet();
  const doneAttr = new WeakMap();
  let disabled = false;
  try { disabled = localStorage.getItem('capyZhDisabled') === '1'; } catch {}

  const shouldSkip = (node) => {
    const el = node.nodeType === 1 ? node : node.parentElement;
    return !el || !!el.closest(SKIP);
  };

  const translateString = (raw) => {
    const core = raw.trim();
    if (!core || core.length < 2 || HAN.test(core)) return null;
    if (!/[A-Za-z]/.test(core)) return null;
    const hit = DICT[core];
    if (hit !== undefined) return hit;
    for (const [re, rep] of RULES) {
      if (re.test(core)) return core.replace(re, rep);
    }
    if (misses.size < 3000 && core.length >= 3 && !/^[\w.-]+@[\w.-]+$/.test(core)) misses.add(core);
    return null;
  };

  const applyText = (node) => {
    if (disabled || doneText.has(node) || shouldSkip(node)) return;
    const raw = node.nodeValue;
    if (!raw) return;
    const out = translateString(raw);
    if (out === null) return;
    const lead = raw.match(/^\s*/)[0];
    const trail = raw.match(/\s*$/)[0];
    doneText.add(node);
    const next = lead + out + trail;
    if (next !== raw) node.nodeValue = next;
    doneText.add(node);
  };

  const applyAttrs = (el) => {
    if (disabled || shouldSkip(el)) return;
    const prev = doneAttr.get(el) || {};
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (!v || prev[a] === v) continue;
      const out = translateString(v);
      if (out === null) continue;
      doneAttr.set(el, { ...(doneAttr.get(el) || {}), [a]: out });
      el.setAttribute(a, out);
    }
    if (el.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type) && el.value) {
      const out = translateString(el.value);
      if (out !== null) { el.value = out; doneAttr.set(el, { ...(doneAttr.get(el) || {}), value: out }); }
    }
  };

  const walk = (root) => {
    if (root.nodeType === 3) { applyText(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9) return;
    if (root.nodeType === 1) applyAttrs(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = walker.nextNode())) {
      if (n.nodeType === 3) applyText(n);
      else applyAttrs(n);
    }
  };

  const translateTitle = () => {
    if (disabled) return;
    const raw = document.title;
    if (!raw || HAN.test(raw)) return;
    const out = raw.split(' | ').map(part => translateString(part) || part).join(' | ');
    if (out !== raw && out !== null) document.title = out;
  };

  let queued = new Set();
  let scheduled = false;
  const flush = () => {
    scheduled = false;
    const nodes = queued; queued = new Set();
    for (const n of nodes) { try { walk(n); } catch {} }
    translateTitle();
  };
  const schedule = (node) => {
    queued.add(node);
    if (!scheduled) { scheduled = true; requestAnimationFrame(flush); }
  };

  const start = () => {
    document.documentElement.lang = 'zh-CN';
    if (document.body) walk(document.body);
    if (document.head) {
      for (const t of document.querySelectorAll('title')) t.textContent; // no-op keep
    }
    translateTitle();
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'characterData') { doneText.delete(r.target); schedule(r.target); }
        else if (r.type === 'attributes' && r.target) schedule(r.target);
        else for (const n of r.addedNodes) if (n.nodeType === 1 || n.nodeType === 3) schedule(n);
      }
    });
    mo.observe(document.documentElement, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ATTRS
    });
    new MutationObserver(translateTitle).observe(document.head || document.documentElement, { childList: true, subtree: true, characterData: true });
  };

  window.__CAPY_ZH__ = {
    version: '1.0',
    dictSize: Object.keys(DICT).length,
    ruleCount: RULES.length,
    get misses() { return [...misses]; },
    setDisabled(v) { disabled = !!v; try { localStorage.setItem('capyZhDisabled', v ? '1' : '0'); } catch {} },
    retranslate() { if (document.body) walk(document.body); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
