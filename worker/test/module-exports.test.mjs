// 靜態檢查：js/*.js 的 named import 必須在對應模組有真實 export。
// node --check 不會抓這種錯誤，缺 export 會讓整棵模組樹掛掉、畫面卡在「載入中…」。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const JS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../js');

/** 去掉註解，但保留字串內容（import 路徑在字串裏）。掃描時跳過字串，免得 'audio/*' 被當成區塊註解。 */
function codeOnly(src) {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      out += src[i] === '\n' ? '\n' : '';
      continue;
    }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i++;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const q = c;
      out += q;
      i++;
      while (i < src.length) {
        out += src[i];
        if (src[i] === '\\') { out += src[i + 1] || ''; i += 2; continue; }
        if (q === '`' && src[i] === '$' && src[i + 1] === '{') {
          // 模板插值裏可能再有註解或字串，用遞迴處理到對應的 }
          i++;
          out += '{';
          i++;
          let depth = 1, start = i;
          while (i < src.length && depth) {
            if (src[i] === "'" || src[i] === '"' || src[i] === '`') {
              const iq = src[i]; i++;
              while (i < src.length) {
                if (src[i] === '\\') { i += 2; continue; }
                if (src[i] === iq) { i++; break; }
                i++;
              }
              continue;
            }
            if (src[i] === '{') depth++;
            else if (src[i] === '}') { depth--; if (!depth) break; }
            i++;
          }
          out += codeOnly(src.slice(start, i));
          if (src[i] === '}') out += '}';
          continue;
        }
        if (src[i] === q) break;
        i++;
      }
      continue;
    }
    out += c;
  }
  return out;
}

function exportedNames(src) {
  const text = codeOnly(src);
  const names = new Set();
  for (const m of text.matchAll(/^export\s+(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) {
    names.add(m[1]);
  }
  for (const m of text.matchAll(/export\s*\{([^}]+)\}(?:\s*from\s*['"][^'"]+['"])?/g)) {
    for (const part of m[1].split(',')) {
      const bit = part.trim();
      if (!bit) continue;
      const [left, right] = bit.split(/\s+as\s+/);
      names.add((right || left).trim());
    }
  }
  return names;
}

function namedImports(src) {
  const text = codeOnly(src);
  const out = [];
  for (const m of text.matchAll(/(?:^|\n)\s*import\s+([\s\S]*?)\s+from\s*['"]([^'"]+)['"]/g)) {
    const clause = m[1], spec = m[2];
    const brace = clause.match(/\{([^}]*)\}/);
    if (!brace) continue;
    for (const part of brace[1].split(',')) {
      const bit = part.trim();
      if (!bit) continue;
      const [left] = bit.split(/\s+as\s+/);
      out.push({ name: left.trim(), spec });
    }
  }
  return out;
}

describe('ES module named import 必須對得到 export', () => {
  const files = readdirSync(JS_DIR).filter(f => f.endsWith('.js')).sort();
  const sources = Object.fromEntries(files.map(f => [f, readFileSync(join(JS_DIR, f), 'utf8')]));
  const exportsOf = Object.fromEntries(files.map(f => [f, exportedNames(sources[f])]));

  it('每個指向 js/ 的 named import 都在目標模組裏有對應 export', () => {
    const missing = [];
    for (const file of files) {
      for (const { name, spec } of namedImports(sources[file])) {
        if (!spec.startsWith('.')) continue;
        const target = resolve(JS_DIR, spec);
        if (!target.startsWith(JS_DIR + '/') || !target.endsWith('.js')) continue;
        const key = target.slice(JS_DIR.length + 1);
        const exported = exportsOf[key];
        if (!exported) {
          missing.push(`${file} 匯入 ${spec}，但找不到檔案`);
          continue;
        }
        if (!exported.has(name)) {
          missing.push(`${file} 從 ${spec} 匯入 ${name}，但該模組沒有 export ${name}`);
        }
      }
    }
    assert.equal(missing.join('\n'), '', missing.join('\n') || undefined);
  });

  it('會抓到從 rec-file.js 誤匯入 audioDuration 這種錯誤（回歸）', () => {
    // audioDuration 在 audio.js，不在 rec-file.js；v0.23.3 曾誤寫而讓整站卡在「載入中…」
    assert.equal(exportsOf['rec-file.js'].has('audioDuration'), false);
    assert.equal(exportsOf['audio.js'].has('audioDuration'), true);
    const recImports = Object.entries(sources).filter(([f]) => f === 'app.js' || /^feature-.*\.js$/.test(f)).flatMap(([, src]) => namedImports(src)).filter(x => x.spec.includes('rec-file') && x.name === 'audioDuration');
    assert.equal(recImports.length, 0);
    const audioImports = Object.entries(sources).filter(([f]) => f === 'app.js' || /^feature-.*\.js$/.test(f)).flatMap(([, src]) => namedImports(src)).filter(x => x.spec.includes('audio.js') && x.name === 'audioDuration');
    assert.ok(audioImports.length >= 1);
  });
});
