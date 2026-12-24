// 產生 js/hymn-map.js：英文詩歌首數 ↔ 中文詩歌首數對照（資料來自 hymn-translation 站的 data/hymns.json，原始來源 hymnal.net）
// 用法：node worker/scripts/build-hymn-map.mjs <hymn-translation 專案資料夾>
import fs from 'node:fs';
import path from 'node:path';
const dir = process.argv[2];
if (!dir) { console.error('請給 hymn-translation 專案資料夾'); process.exit(1); }
const d = JSON.parse(fs.readFileSync(path.join(dir, 'data/hymns.json'), 'utf8'));
const f = Object.fromEntries(d.fields.map((k, i) => [k, i]));
const en = { h: {}, ns: {} }, zh = { ch: {}, ts: {} };
for (const r of d.rows) {
  const [ek, en_n] = String(r[f.en_id]).split('/'), [zk, zh_n] = String(r[f.zh_id]).split('/');
  if (!en[ek] || !zh[zk]) continue;
  const rec = [zk + '/' + zh_n, r[f.zh_title], r[f.en_title], r[f.key]];
  en[ek][en_n] = rec;
  zh[zk][zh_n] = [ek + '/' + en_n, r[f.en_title], r[f.zh_title], r[f.key]];
}
const out = `// 自動產生（worker/scripts/build-hymn-map.mjs），不要手改。資料：hymnal.net（經 hymn-translation 站整理），共 ${d.rows.length} 首
// 格式：英文首數 → [中文代號, 中文名, 英文名, 歌詞檔代號]；h＝英文詩歌（Hymns）、ns＝英文新歌（New Songs）；ch＝中文《詩歌》、ts＝中文《補充本》
export const EN_TO_ZH = ${JSON.stringify(en)};
export const ZH_TO_EN = ${JSON.stringify(zh)};
`;
fs.writeFileSync(new URL('../../js/hymn-map.js', import.meta.url), out);
console.log('rows', d.rows.length, 'bytes', out.length);
