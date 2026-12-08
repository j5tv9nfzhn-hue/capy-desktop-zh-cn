// Build dictionary/zh-CN.json from dictionary/source.tsv (English<TAB>Chinese, \n escapes).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT, die } from './lib.mjs';

const src = join(PROJECT, 'dictionary', 'source.tsv');
if (!existsSync(src)) die('缺少 dictionary/source.tsv');
const unesc = s => s.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\\\/g, '\\');
const dict = {};
let dup = 0;
for (const line of readFileSync(src, 'utf8').split('\n')) {
  if (!line || line.startsWith('#')) continue;
  const i = line.indexOf('\t');
  if (i === -1) continue;
  const k = unesc(line.slice(0, i));
  const v = unesc(line.slice(i + 1));
  if (!k) continue;
  if (k in dict && dict[k] !== v) dup++;
  dict[k] = v;
}
writeFileSync(join(PROJECT, 'dictionary', 'zh-CN.json'), JSON.stringify(dict, null, 2) + '\n', 'utf8');
console.log(`词条 ${Object.keys(dict).length} 条（冲突覆盖 ${dup}）`);
