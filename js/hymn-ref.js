// 0.46.9：翻譯時，講者念到詩歌首數／唸詩歌歌詞：找出本段提到的詩歌，附上「首數對照＋中文（或英文）歌詞原文」給模型，
// 譯文才能寫對首數、歌詞直接取詩歌原文，不是模型自己意譯。資料：js/hymn-map.js（hymnal.net）；歌詞：hymn-translation 站的 data/hymn/<代號>.json。
import { EN_TO_ZH, ZH_TO_EN } from './hymn-map.js';

export const HYMN_LYRICS_BASE = 'https://hymn-translation.pages.dev/data/hymn/';
const MAX_HYMNS = 6;          // 一小段最多附幾首
const MAX_STANZAS = 12;       // 每首最多附幾節

/** "724 and 725"、"724, 725"、"724-725" → [724, 725]（連號範圍最多展開 4 首） */
function numbersIn(s) {
  const out = [];
  const re = /(\d{1,4})(?:\s*[-–~～到至]\s*(\d{1,4}))?/g;
  let m;
  while ((m = re.exec(s))) {
    const a = +m[1], b = m[2] ? +m[2] : 0;
    if (b > a && b - a <= 3) for (let n = a; n <= b; n++) out.push(n); else out.push(a);
    if (b && !(b > a && b - a <= 3)) out.push(b);
  }
  return out;
}

/**
 * 找出文字裏提到的詩歌首數。
 * en2zh：Hymns 724、hymn number 724 and 725、New Songs 526 → [{ kind:'h'|'ns', n }]
 * zh2en：詩歌第524首、詩歌五二四首（只認阿拉伯數字）、補充本235首 → [{ kind:'ch'|'ts', n }]
 */
export function findHymnRefs(text, dir) {
  const t = String(text || '');
  const refs = [];
  const add = (kind, nums) => { for (const n of nums) if (n > 0 && !refs.some(r => r.kind === kind && r.n === n)) refs.push({ kind, n }); };
  if (dir === 'zh2en') {
    for (const m of t.matchAll(/(補充本|補充|詩歌)[^\d\n]{0,6}((?:\d{1,4}\s*(?:[、,，和及與到至~～-]\s*)?)+)\s*首?/g)) {
      add(/補充/.test(m[1]) ? 'ts' : 'ch', numbersIn(m[2]));
    }
  } else {
    // 0.46.9：講到 hymn(s)／hymnal／hymnbook／new songs 之後，同一句（最多 90 字）裏第一串首數都算（例：in our hymnbook, in numbers 724 and 725）
    for (const m of t.matchAll(/\b(new\s+songs?|hymns?|hymnals?|hymn\s?books?)\b/gi)) {
      const win = t.slice(m.index + m[0].length, m.index + m[0].length + 90).split(/[.!?]\s|\n/)[0];
      const nm = win.match(/\d{1,4}(?:\s*(?:,|and|&|or|to|through|-|–)\s*(?:hymns?\s*)?(?:numbers?\s*|nos?\.?\s*|#)?\d{1,4})*/i);
      if (nm) add(/new\s+song/i.test(m[1]) ? 'ns' : 'h', numbersIn(nm[0]));
    }
  }
  return refs.slice(0, MAX_HYMNS);
}

/** 查對照；查不到回傳 null */
export function lookupHymn(ref, dir) {
  const rec = dir === 'zh2en' ? (ZH_TO_EN[ref.kind] || {})[ref.n] : (EN_TO_ZH[ref.kind] || {})[ref.n];
  if (!rec) return null;
  const [otherId, otherTitle, thisTitle, file] = rec;
  const [otherKind, otherNum] = otherId.split('/');
  return { ref, otherKind, otherNum, otherTitle, thisTitle, file };
}

const KIND_EN = { h: 'Hymns', ns: 'New Songs' };
const KIND_ZH = { ch: '詩歌', ts: '補充本' };
const refLabel = (ref, dir) => dir === 'zh2en' ? `中文${KIND_ZH[ref.kind]}第 ${ref.n} 首` : `英文 ${KIND_EN[ref.kind]} ${ref.n}`;
const otherLabel = (h, dir) => dir === 'zh2en' ? `英文 ${KIND_EN[h.otherKind]} ${h.otherNum}「${h.otherTitle}」` : `中文《${KIND_ZH[h.otherKind]}》第 ${h.otherNum} 首「${h.otherTitle}」`;

/** 比對用的小單位：英文取連續 3 個字、中文取連續 3 個字元（忽略標點與大小寫，講者唸得和詩歌本有小出入也對得上） */
function grams(text, dir) {
  if (dir === 'zh2en') {
    const c = String(text || '').replace(/[^\u3400-\u9fff]/g, '');
    const out = new Set(); for (let i = 0; i + 3 <= c.length; i++) out.add(c.slice(i, i + 3)); return out;
  }
  const w = String(text || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  const out = new Set(); for (let i = 0; i + 3 <= w.length; i++) out.add(w[i] + ' ' + w[i + 1] + ' ' + w[i + 2]); return out;
}

/**
 * 講者唸了詩歌的哪幾節：每一節的「講者原文那一側」（en2zh 取英文、zh2en 取中文）和這段原文比，
 * 一半以上的 3 字詞組出現就算唸了這一節。回傳節的陣列（保持詩歌本的順序）。
 */
export function spokenStanzas(piece, data, dir) {
  const have = grams(piece, dir);
  const side = dir === 'zh2en' ? 'zh' : 'en';
  return (data && Array.isArray(data.stanzas) ? data.stanzas : []).filter(st => {
    const g = [...grams((st[side] || []).join(' '), dir)];
    if (g.length < 2) return false;
    return g.filter(x => have.has(x)).length / g.length >= 0.5;
  });
}

/** 把歌詞檔（{stanzas:[{s,en:[],zh:[]}]}）排成「1　第一行／第二行…」 */
export function lyricsText(data, dir, only = null) {
  const side = dir === 'zh2en' ? 'en' : 'zh';
  const st = (only || (data && Array.isArray(data.stanzas) ? data.stanzas : [])).slice(0, MAX_STANZAS);
  return st.map(s => `${s.s || ''}　${(s[side] || []).join(dir === 'zh2en' ? ' ' : '')}`.trim()).filter(l => l.replace(/^\S*　?/, '')).join('\n');
}

/**
 * 給這一小段原文附上詩歌對照（附在 system 提示後面）。沒有提到詩歌就回傳空字串。
 * fetchFn：取歌詞檔用（Worker 的 fetch）；取不到歌詞就只附首數對照，並要求歌詞不要自己翻。
 */
export async function hymnNotesFor(text, dir, fetchFn = (typeof fetch === 'function' ? fetch : null), cache = new Map()) {
  const hits = findHymnRefs(text, dir);
  if (!hits.length) return '';
  const lines = [];
  for (const ref of hits) {
    const h = lookupHymn(ref, dir);
    if (!h) continue;   // 查不到（可能不是詩歌首數，例如「hymns 3 times」）：不附，照規則 8 不猜
    let body = '', matched = false;
    if (fetchFn) {
      try {
        if (!cache.has(h.file)) {
          const ctl = typeof AbortController === 'function' ? new AbortController() : null;
          const to = ctl ? setTimeout(() => ctl.abort(), 6000) : null;
          try { const r = await fetchFn(HYMN_LYRICS_BASE + h.file + '.json', ctl ? { signal: ctl.signal } : undefined); cache.set(h.file, r.ok ? await r.json() : null); }
          finally { if (to) clearTimeout(to); }
        }
        const data = cache.get(h.file);
        const spoken = spokenStanzas(text, data, dir);
        if (spoken.length) {
          matched = true;
          body = lyricsText(data, dir, spoken);
        } else body = lyricsText(data, dir);
      } catch { /* 歌詞取不到：只附首數 */ }
    }
    lines.push(`・${refLabel(ref, dir)} ＝ ${otherLabel(h, dir)}（原文名「${h.thisTitle}」）`);
    const lang = dir === 'zh2en' ? '英文' : '中文';
    if (body && matched) lines.push(`講者在這段唸了這首的下面幾節（已比對出來）。他唸的歌詞，譯文一律換成下面的${lang}詩歌原文，一字不差，節與節之間保持講者唸的順序；講者唸的字和詩歌本有小出入（如 Naught／Nought、soul／heart）不必理會，以詩歌本為準；講者說「Stanza 4」就寫成「第四節」，唸完的 Amen 照常譯成「阿們」：\n${body}`);
    else if (body) lines.push(`${lang}詩歌原文（講者唸到這首的歌詞時，譯文只取這裏對應的節和字句，一字不差，不要自己翻）：\n${body}`);
    else lines.push('（這首的歌詞原文這次沒取到：講者若唸歌詞，照意思翻並在該段後加「（詩歌原文待核對）」。）');
  }
  return `\n\n【本段提到的詩歌對照（資料來自 hymnal.net，已核對，照這裏的首數寫）】\n${lines.join('\n')}`;
}
