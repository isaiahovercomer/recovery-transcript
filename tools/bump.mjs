// 升版號：node tools/bump.mjs 0.49.0 1.40.0 [2026-12-25]
// 版本只在這裏改一次；version.json 是唯一來源，其他檔由這支程式寫入，測試也讀 version.json 比對。
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const at = f => fileURLToPath(new URL('../' + f, import.meta.url));
const [front, api, day] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(front || '') || !/^\d+\.\d+\.\d+$/.test(api || '')) { console.error('用法：node tools/bump.mjs 前台版本 後端版本 [日期]'); process.exit(1); }
const date = day || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
const put = (f, re, to) => {
  const s = readFileSync(at(f), 'utf8');
  if (!re.test(s)) throw new Error(`${f} 找不到版本號的位置`);
  writeFileSync(at(f), s.replace(re, to));
};
writeFileSync(at('version.json'), JSON.stringify({ version: front, date, api }) + '\n');
put('js/version.js', /VERSION = '[^']+'/, `VERSION = '${front}'`);
put('sw.js', /const VERSION = '[^']+'/, `const VERSION = '${front}'`);
for (const f of ['index.html', 'page.html']) put(f, /<b id="ver">v[^<]*<\/b>（[^）]*）/, `<b id="ver">v${front}</b>（${date.replace(/-/g, '/')}）`);
put('worker/src/index.js', /export const VERSION = '[^']+'/, `export const VERSION = '${api}'`);
console.log(`前台 ${front}、後端 ${api}（${date}）`);
