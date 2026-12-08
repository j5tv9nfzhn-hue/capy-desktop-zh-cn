// Extract UI-string candidates from Capy renderer bundles, ranked by confidence.
// Output: work/candidates.tsv (kind \t confidence \t count \t file \t string)
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.argv[2] || 'E:/Capy';
const OUT = process.argv[3] || 'work/candidates.tsv';
mkdirSync('work', { recursive: true });

const assetsDir = join(ROOT, 'resources/renderer/assets');
const files = readdirSync(assetsDir).filter(n => n.endsWith('.js')).map(n => join(assetsDir, n));

// JSX/props contexts are the strongest signal
const KW = String.raw`(?:children|placeholder|title|label|description|heading|subtitle|message|aria-label|alt|tooltip|emptyText|confirmText|cancelText|text|summary|hint|helperText|errorText|successText|displayName|buttonText|dialogTitle|confirmLabel|cancelLabel|sectionTitle)`;
const kwProps = new RegExp(String.raw`${KW}\s*:\s*"((?:[^"\\\n]|\\.){2,200})"`, 'g');
const kwProps2 = new RegExp(String.raw`${KW}\s*:\s*'((?:[^'\\\n]|\\.){2,200})'`, 'g');
const anyDq = /"((?:[^"\\\n]|\\.){2,200})"/g;
const anyBt = /`((?:[^`\\\n]|\\.){2,200})`/g;

const COMMON_UI = new Set(`Save Cancel Delete Remove Add Create Edit Update Close Open Copy Paste Cut Undo Redo Search Settings Preferences Profile Account General Appearance Notifications Language Theme Themes Done Back Next Previous Continue Confirm Apply Reset Retry Refresh Reload Download Upload Import Export Share Invite Members Usage Billing Plans Upgrade Downgrade Sign in Sign out Log in Log out Login Logout Help About Support Docs Documentation Feedback Preview Publish Unpublish Archive Unarchive Pin Unpin Star Unstar Rename Move Duplicate Enable Disable Enabled Disabled On Off Yes No OK Okay None All Any More Less Show Hide Expand Collapse Select Clear Filter Sort New Recent Name Status Version Description Details Loading Retry Error Warning Success Failed Pending Running Stopped Paused Resume Start Stop Restart Install Uninstall Build Deploy Release Branch Commit Merge Pull Requests Issues Threads Automations Explore Drive Home Dashboard Admin Projects Project Files Folders Volume Volumes Device Devices Integrations Models Memory Skills Shortcuts Security Review Referrals Experiments Imported Importing Today Yesterday Tomorrow Minutes Hours Days Weeks Months Last First Copy link Copied Share link Signup Sign-up Continue with Google Continue with GitHub Email Password Username Name First name Last name Organization Org Team Workspace Personal Private Public Read-only Read only Write Owner Admin Member Guest Editor Viewer Comments Files Changes History Activity Audit Analytics Reports`.split(/\s+/).filter(Boolean));

const EXCLUDE_RES = [
  /^https?:\/\//, /^\/\//, /^[.#@%][\w-]/, /^[a-z0-9_-]+\.(png|svg|jpg|jpeg|webp|ico|gif|woff2?|ttf|wasm|js|css|json|mp4|webm)$/i,
  /^[A-Za-z0-9_-]+\.[a-zA-Z]+$/, /^\d+(\.\d+)?(px|rem|em|%|ms|s)?$/, /^#[0-9a-fA-F]{3,8}$/,
  /^--/, /^application\//, /^audio\//, /^image\//, /^M ?\d+ \d+L/,
  /^[A-Z_]{2,}$/, /^[a-f0-9]{6,}$/i, /^\d{4}-\d{2}-\d{2}/,
  /^[a-z0-9]+(\.[a-z0-9_+-]+)+$/, // textmate scope chain
  /^(source|string|meta|markup|keyword|comment|constant|entity|support|punctuation|variable|storage|text|tag)\./,
];

const STOP = new Set(['the','a','an','to','of','in','on','for','with','your','you','and','or','is','are','from','by','at','as','this','that','these','those','it','its','be','will','can','not','all','any','no','up','into','when','while','if','then','than','so','via','use','using','get','set','new']);

const sentenceLike = (s) => {
  const words = s.trim().split(/\s+/);
  if (words.length < 2) return false;
  if (words.length > 20) return false;
  if (!/^[A-Z0-9"'“]/.test(s)) return false;
  if (/[<>{}`\\]/.test(s)) return false;
  const stops = words.filter(w => STOP.has(w.toLowerCase().replace(/[^a-z]/g, ''))).length;
  return stops >= 1 || words.length >= 4 || /[.!?:]$/.test(s);
};

const isUi = (s) => {
  if (s.length < 2 || s.length > 200) return false;
  if (EXCLUDE_RES.some(r => r.test(s))) return false;
  if (!/[A-Za-z]/.test(s)) return false;
  if (s.includes('  ') && s.length > 120) return false;
  if (!isNaN(Number(s))) return false;
  return true;
};

const rows = [];
const fileStats = new Map();

for (const f of files) {
  const src = readFileSync(f, 'utf8');
  const base = f.split(/[\\/]/).pop();
  const found = new Map(); // s -> {kind, conf}
  const add = (s, kind, conf) => {
    if (!isUi(s)) return;
    const cur = found.get(s);
    if (!cur || cur.conf < conf) found.set(s, { kind, conf });
  };
  let m;
  while ((m = kwProps.exec(src))) add(m[1], 'jsx', 3);
  while ((m = kwProps2.exec(src))) add(m[1], 'jsx', 3);
  while ((m = anyDq.exec(src))) {
    const s = m[1];
    if (!isUi(s)) continue;
    if (COMMON_UI.has(s)) add(s, 'word', 2);
    else if (sentenceLike(s)) add(s, 'sentence', 1);
  }
  while ((m = anyBt.exec(src))) {
    const s = m[1];
    if (!isUi(s) || s.includes('${') && s.length > 120) continue;
    if (COMMON_UI.has(s)) add(s, 'word', 2);
    else if (sentenceLike(s)) add(s, s.includes('${') ? 'tpl' : 'sentence', 2);
  }
  // file scope density for classification
  const total = [...found.keys()].length;
  const scopeish = [...found.keys()].filter(s => /^[a-z0-9]+(\.[a-z0-9_+-]+)+$/.test(s) || /^(source|string|meta|markup|keyword|comment|constant|entity|support|punctuation|variable|storage|text|tag)\./.test(s)).length;
  fileStats.set(base, { total, scopeish });

  for (const [s, v] of found) rows.push({ s, ...v, base });
}

// Drop grammar/theme chunks: high scope density and many total strings, few jsx
const isGrammar = (base) => {
  const st = fileStats.get(base);
  if (!st) return false;
  return st.total > 25 && st.scopeish / st.total > 0.35;
};

const counts = new Map();
for (const r of rows) {
  if (isGrammar(r.base)) continue;
  const cur = counts.get(r.s) || { kind: r.kind, conf: r.conf, count: 0, file: r.base };
  cur.count++;
  if (r.conf > cur.conf) { cur.conf = r.conf; cur.kind = r.kind; }
  counts.set(r.s, cur);
}

const sorted = [...counts.entries()]
  .sort((a, b) => (b[1].conf - a[1].conf) || (b[1].count - a[1].count) || (b[0].length - a[0].length));

writeFileSync(OUT, sorted.map(([s, v]) => `${v.kind}\t${v.conf}\t${v.count}\t${v.file}\t${s.replace(/\t/g, ' ')}`).join('\n'), 'utf8');
const byConf = { 3: 0, 2: 0, 1: 0 };
for (const [, v] of sorted) byConf[v.conf]++;
console.log('files:', files.length, 'unique:', sorted.length, JSON.stringify(byConf));
