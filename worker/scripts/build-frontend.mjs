// 0.43.1：前台打包壓縮（esbuild）。原始碼照舊放在 js/（不打包也能直接跑），這支把要上傳 Pages 的內容產生到 dist/：
//   1. 複製網站檔案（排除 worker/、.git、docs、HANDOFF.md、README.md、.nojekyll、DEPLOY-LOG.md、dist；vendor/ 原封不動）
//   2. js/app.js、js/page.js、js/admin.js 打包＋壓縮成 js/b-*.js（共用部分拆成 js/b-chunk-*.js；動態 import 的模組各自一塊），附 .map 方便除錯
//   3. css/app.css 壓縮成 css/app-<hash>.css
//   4. 三個 HTML 改指向打包後的檔名；sw.js 的預先快取清單改成打包後的檔案，快取名稱加上這次打包的指紋
// 原始 js/*.js 仍一起上傳（Web Worker 腳本 sha256-worker／dfn-worker 用原始檔；也是除錯用的可讀版本）。
// 用法：cd worker && npm run build          → 產生 ../dist
//       node scripts/build-frontend.mjs --out <資料夾>   （測試用）
import { build, transform } from 'esbuild';
import { cpSync, readdirSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXCLUDE = new Set(['worker', '.git', 'docs', 'HANDOFF.md', 'README.md', '.nojekyll', 'DEPLOY-LOG.md', 'dist', 'node_modules', 'data', 'tools', '.gitignore', '.gitleaksignore']);
const ENTRIES = { 'index.html': 'js/app.js', 'page.html': 'js/page.js', 'admin.html': 'js/admin.js' };
// Web Worker 用 new URL('./x.js', import.meta.url) 載入原始檔，連同它們 import 的原始檔一起預先快取（離線可用）
const WORKER_FILES = ['js/sha256-worker.js', 'js/sha256-stream.js', 'js/dfn-worker.js'];

export async function buildSite(outDir = join(ROOT, 'dist'), { quiet = false, preload = process.env.RT_PRELOAD === '1' } = {}) {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const name of readdirSync(ROOT)) {
    if (EXCLUDE.has(name) || join(ROOT, name) === outDir) continue;
    cpSync(join(ROOT, name), join(outDir, name), { recursive: true });
  }

  const r = await build({
    absWorkingDir: ROOT,
    entryPoints: Object.values(ENTRIES),
    outdir: join(outDir, 'js'),
    outbase: 'js',
    bundle: true, splitting: true, format: 'esm', minify: true, keepNames: true,
    sourcemap: process.env.RT_MAPS === '1' ? 'linked' : false,   // 0.49.0：對照檔不上線；本機除錯才用 RT_MAPS=1
    legalComments: 'none', charset: 'utf8', // 中文字照原樣（不轉成 \u 跳脫），檔案較小也看得懂
    entryNames: 'b-[name]-[hash]', chunkNames: 'b-chunk-[hash]',
    external: ['../vendor/*'],
    metafile: true, logLevel: quiet ? 'silent' : 'warning',
  });
  const outputs = Object.keys(r.metafile.outputs).map(p => relative(outDir, join(ROOT, p)).split(sep).join('/'));
  const js = outputs.filter(p => p.endsWith('.js'));
  const rel = p => relative(outDir, join(ROOT, p)).split(sep).join('/');
  const entryOut = {}, staticDeps = {};
  for (const [p, o] of Object.entries(r.metafile.outputs)) {
    if (!o.entryPoint || !Object.values(ENTRIES).includes(o.entryPoint)) continue;
    entryOut[o.entryPoint] = rel(p);
    staticDeps[o.entryPoint] = o.imports.filter(x => x.kind === 'import-statement' && !x.external).map(x => rel(x.path));
  }

  const css = readFileSync(join(ROOT, 'css/app.css'), 'utf8');
  const cssMin = (await transform(css, { loader: 'css', minify: true, legalComments: 'none', charset: 'utf8' })).code;
  const cssName = `css/app-${createHash('sha256').update(cssMin).digest('hex').slice(0, 8)}.css`;
  writeFileSync(join(outDir, cssName), cssMin);

  for (const [html, entry] of Object.entries(ENTRIES)) {
    const p = join(outDir, html); let s = readFileSync(p, 'utf8');
    const tag = `<script type="module" src="${entry}"></script>`;
    if (!s.includes(tag) || !entryOut[entry]) throw new Error(`${html}：找不到 ${tag}`);
    // RT_PRELOAD=1 才加 modulepreload：實測（行動 1.6Mbps）會和 CSS 搶頻寬，第一次繪出從 0.65 秒變 1.4 秒，轉圈只早 0.15 秒，預設不加
    const pre = preload ? staticDeps[entry].map(f => `<link rel="modulepreload" href="${f}">\n`).join('') : '';
    // 打包檔載不到（例如剛部署那幾秒網站還找不到新檔、回了 HTML）就改載原始檔，不會停在空白頁
    const fb = `var s=document.createElement('script');s.type='module';s.src='${entry}';document.head.appendChild(s)`;
    s = s.replace(tag, `${pre}<script type="module" src="${entryOut[entry]}" onerror="${fb}"></script>`);
    if (!s.includes('href="css/app.css"')) throw new Error(`${html}：找不到 css/app.css`);
    s = s.replace('href="css/app.css"', `href="${cssName}" onerror="this.onerror=null;this.href='css/app.css'"`);
    writeFileSync(p, s);
  }

  const fp = createHash('sha256').update(js.concat(cssName).sort().join('|')).digest('hex').slice(0, 10);
  const swp = join(outDir, 'sw.js'); let sw = readFileSync(swp, 'utf8');
  const m = sw.match(/const FILES = \[([\s\S]*?)\];/);
  if (!m) throw new Error('sw.js：找不到 FILES');
  const old = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
  const keep = old.filter(f => !/^js\/.*\.js$/.test(f) && f !== 'css/app.css');
  for (const f of WORKER_FILES) if (!old.includes(f) && f !== 'js/sha256-stream.js') throw new Error('sw.js 少了 ' + f);
  const files = [...keep.slice(0, 2), cssName, ...keep.slice(2), ...js, ...WORKER_FILES];
  sw = sw.replace(m[0], `const FILES = ${JSON.stringify(files)};`);
  const shellDecl = 'const SHELL = `shell-${VERSION}`';
  if (!sw.includes(shellDecl)) throw new Error('sw.js：找不到 SHELL');
  sw = sw.replace(shellDecl, 'const SHELL = `shell-${VERSION}-' + fp + '`');
  writeFileSync(swp, sw);

  const info = { outDir, entries: entryOut, preload: preload ? staticDeps : null, css: cssName, js, fingerprint: fp, shellFiles: files.length };
  writeFileSync(join(outDir, 'build-info.json'), JSON.stringify(info, null, 2));
  if (!quiet) console.log(`打包完成 → ${outDir}\n  入口：${Object.values(entryOut).join('、')}\n  共 ${js.length} 個 js、${cssName}、SW 預先快取 ${files.length} 個檔、指紋 ${fp}`);
  return info;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const i = process.argv.indexOf('--out');
  await buildSite(i > 0 ? process.argv[i + 1] : undefined);
}
