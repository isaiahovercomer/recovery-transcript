// 產生 index.html 的 <link rel="modulepreload"> 清單（js/app.js 的靜態 import 圖，由淺到深）。
// 用法：node worker/scripts/gen-modulepreload.mjs        → 印出清單
//       node worker/scripts/gen-modulepreload.mjs --write → 直接改寫 index.html 裏標記之間的內容
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BEGIN = '<!-- modulepreload:begin -->', END = '<!-- modulepreload:end -->';
export function staticGraph(entry = 'js/app.js') {
  const seen = new Map(); const queue = [entry]; seen.set(entry, 0);
  while (queue.length) {
    const f = queue.shift();
    const src = readFileSync(join(ROOT, f), 'utf8');
    const found = new Set();
    for (const m of src.matchAll(/(?:^|\n)\s*(?:import|export)\s[^;'"]*?from\s*['"]([^'"]+)['"]/g)) found.add(m[1]);
    for (const m of src.matchAll(/(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g)) found.add(m[1]);
    for (const p of found) {
      if (!p.startsWith('.')) continue;
      const r = relative(ROOT, resolve(ROOT, dirname(f), p)).split('\\').join('/');
      if (!seen.has(r)) { seen.set(r, seen.get(f) + 1); queue.push(r); }
    }
  }
  return [...seen.keys()];
}
// 靜態寫 <link rel="modulepreload"> 會和 css/app.css 搶頻寬，第一次繪出（FCP）反而變晚（行動網路實測 1.0 秒 → 3.7 秒）；
// 所以等第一次繪出之後才由這段小程式加上去。
export const block = list => [BEGIN, '<script>', '(function () {', `  var L = ${JSON.stringify(list)};`,
  '  function go() { for (var i = 0; i < L.length; i++) { var l = document.createElement(\'link\'); l.rel = \'modulepreload\'; l.href = L[i]; document.head.appendChild(l); } }',
  '  requestAnimationFrame(function () { setTimeout(go, 0); });', '})();', '</script>', END].join('\n');
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const list = staticGraph();
  if (process.argv.includes('--write')) {
    const p = join(ROOT, 'index.html'); let s = readFileSync(p, 'utf8');
    const a = s.indexOf(BEGIN), b = s.indexOf(END);
    if (a < 0 || b < 0) throw new Error('index.html 沒有 modulepreload 標記');
    s = s.slice(0, a) + block(list) + s.slice(b + END.length);
    writeFileSync(p, s); console.log('已寫入', list.length, '個模組');
  } else console.log(block(list));
}
