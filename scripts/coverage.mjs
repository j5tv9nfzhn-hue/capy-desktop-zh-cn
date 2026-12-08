// Offline coverage: how many extracted UI candidates are covered by the dictionary?
// Usage: node scripts/coverage.mjs [--missing] ; writes work/uncovered.tsv
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadDictionary, PROJECT } from './lib.mjs';

const { dict, rules } = loadDictionary();
const compiled = rules.map(([p, r]) => [new RegExp(p), r]);
const rows = readFileSync(join(PROJECT, 'work', 'candidates.tsv'), 'utf8').split('\n').filter(Boolean)
  .map(l => l.split('\t'));
const uniq = new Map();
for (const r of rows) {
  const s = r[4];
  if (!s || uniq.has(s)) continue;
  uniq.set(s, { kind: r[0], conf: Number(r[1]), count: Number(r[2]), file: r[3] });
}
let covered = 0;
const missing = [];
for (const [s, v] of uniq) {
  if (s in dict || compiled.some(([re]) => re.test(s))) covered++;
  else missing.push([s, v]);
}
const pct = ((covered / uniq.size) * 100).toFixed(1);
console.log(`候选 ${uniq.size} 条，覆盖 ${covered} 条（${pct}%）`);
missing.sort((a, b) => b[1].conf - a[1].conf || b[1].count - a[1].count);
writeFileSync(join(PROJECT, 'work', 'uncovered.tsv'),
  missing.map(([s, v]) => `${v.kind}\t${v.conf}\t${v.count}\t${v.file}\t${s}`).join('\n'), 'utf8');
if (process.argv.includes('--missing')) {
  for (const [s, v] of missing.slice(0, 150)) console.log(`${v.conf}\t${v.count}\t${v.file}\t${s}`);
}
