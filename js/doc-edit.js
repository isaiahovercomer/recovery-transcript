// 第 4／5 步合併稿的手動編輯：標記文字 ⇄ blocks，並把修改寫進聚會資料
import { mergeInputSig } from './merge-persist.js';

const COLORS = { verse: '#8B1E1E', transcript: '#1F3A68' };

export function cloneBlocks(blocks) {
  try { return JSON.parse(JSON.stringify(blocks || [])); }
  catch { return []; }
}

export function blockText(b) {
  if (!b) return '';
  if (b.k === 'table') return (b.runs || []).map(r => r.t).join('') || (b.rows || []).map(r => (r || []).map(c => (c || []).map(x => x.t).join('')).join('｜')).join('\n');
  return (b.runs || []).map(r => r.t).join('');
}

function pointLine(b) {
  const t = blockText(b);
  const label = b.label || '';
  const gap = /、$/.test(label) ? '' : /[A-Za-z(]/.test(label) ? ' ' : '　';
  return '　'.repeat(Math.max(0, (b.level || 1) - 1)) + label + (label ? gap : '') + t;
}

/** 合併稿 → 可在文字框裏直接改的標記文字（不含附圖） */
export function blocksToMarkup(blocks) {
  const lines = [];
  for (const b of (blocks || [])) {
    if (!b || b.k === 'image' || b.photo) continue;
    const t = blockText(b);
    if (b.k === 'doctitle') lines.push('# ' + t);
    else if (b.k === 'msgtitle') lines.push('## ' + t);
    else if (b.k === 'heading') lines.push('### ' + t);
    else if (b.k === 'point') lines.push(pointLine(b));
    else if (b.k === 'verses') {
      const indent = '　'.repeat(b.level || 0);
      const body = t.split('\n');
      if (!body.length) lines.push('~~ ');
      else body.forEach(row => lines.push('~~ ' + indent + row.replace(/^[　 ]+/, '')));
    }
    else if (b.k === 'verse') lines.push('~ ' + t);
    else if (b.k === 'quote') lines.push('> ' + t);
    else if (b.k === 'speaker') lines.push('@' + t.replace(/^@/, ''));
    else if (b.k === 'table') t.split('\n').forEach(row => lines.push(row));
    else lines.push(t); // subject、msgno、reading、p、text
    lines.push('');
  }
  return (lines.join('\n').trim() + '\n').replace(/^\n+/, '');
}

function indentLevel(spaces) {
  const n = String(spaces || '').replace(/ {2}/g, '　').replace(/ /g, '').length;
  return n;
}

export function parseMarkupItems(markup) {
  const items = [];
  const rawLines = String(markup || '').replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  while (i < rawLines.length) {
    const raw = rawLines[i];
    if (!raw.trim()) { i++; continue; }
    if (raw.startsWith('# ')) { items.push({ k: 'doctitle', text: raw.slice(2).trim() }); i++; continue; }
    if (raw.startsWith('## ')) { items.push({ k: 'msgtitle', text: raw.slice(3).trim() }); i++; continue; }
    if (raw.startsWith('### ')) { items.push({ k: 'heading', text: raw.slice(4).trim() }); i++; continue; }
    if (raw.startsWith('~~ ')) {
      const rows = [];
      let level = 0;
      while (i < rawLines.length && rawLines[i].startsWith('~~ ')) {
        const body = rawLines[i].slice(3);
        const m = body.match(/^[　 ]*/);
        if (!rows.length) level = indentLevel(m && m[0]);
        rows.push(body.replace(/^[　 ]+/, ''));
        i++;
      }
      items.push({ k: 'verses', level, text: rows.join('\n') });
      continue;
    }
    if (raw.startsWith('~ ')) { items.push({ k: 'verse', text: raw.slice(2) }); i++; continue; }
    if (raw.startsWith('> ')) { items.push({ k: 'quote', text: raw.slice(2) }); i++; continue; }
    if (/^@[^：:\n]{1,20}[：:]/.test(raw)) { items.push({ k: 'speaker', text: raw.replace(/^@/, '') }); i++; continue; }
    if (/^(總題|GENERAL SUBJECT)[：:]/i.test(raw.trim())) { items.push({ k: 'subject', text: raw.trim() }); i++; continue; }
    if (/^第[一二三四五六七八九十百零〇○兩\d]+篇$|^Message\s+/i.test(raw.trim())) { items.push({ k: 'msgno', text: raw.trim() }); i++; continue; }
    if (/^(讀經|Scripture Reading)[：:]/i.test(raw.trim())) { items.push({ k: 'reading', text: raw.trim() }); i++; continue; }
    if (raw.includes('｜')) {
      const rows = [raw.trim()];
      i++;
      while (i < rawLines.length && rawLines[i].includes('｜')) { rows.push(rawLines[i].trim()); i++; }
      items.push({ k: 'table', text: rows.join('\n') });
      continue;
    }
    const trimmedStart = raw.replace(/^[　 ]+/, '');
    const pm = trimmedStart.match(/^(拾?[壹貳參叁参叄叅貳贰貮肆伍陸陆柒捌玖拾])(?:[、,，][ 　]*|[ 　]+)/)
      || trimmedStart.match(/^([IVXL]+)\.\s+/)
      || trimmedStart.match(/^([一二三四五六七八九十]{1,3})[、 　]+/)
      || trimmedStart.match(/^([A-Z])\.\s+/)
      || trimmedStart.match(/^(\d{1,2})\.\s+/)
      || trimmedStart.match(/^([a-z])\.\s+/)
      || trimmedStart.match(/^(\d{1,2})[ 　]+/)
      || trimmedStart.match(/^([a-zａ-ｚ])[ 　]+/);
    // 僅在「整段只有一行、且像綱目點」時當點；多行當逐字稿
    const para = [raw];
    let j = i + 1;
    while (j < rawLines.length && rawLines[j].trim()) { para.push(rawLines[j]); j++; }
    if (para.length === 1 && pm) {
      const indent = indentLevel(raw.match(/^[　 ]*/)[0]);
      let level = indent + 1;
      let label = pm[1];
      if (/^[壹貳參叁参叄叅貳贰貮肆伍陸陆柒捌玖拾]/.test(label)) { level = 1; if (!/、$/.test(pm[0])) label = label; }
      else if (/^[IVXL]+$/.test(label)) { level = 1; label = label + '.'; }
      else if (/^[一二三四五六七八九十]+$/.test(label) && /[、 　]/.test(pm[0])) level = Math.max(2, indent + 1);
      else if (/^[A-Z]$/.test(label)) { level = 2; label = label + '.'; }
      else if (/^\d+$/.test(label) && /\.\s+/.test(pm[0])) { level = 3; label = label + '.'; }
      else if (/^[a-z]$/.test(label) && /\.\s+/.test(pm[0])) { level = 4; label = label + '.'; }
      else if (/^\d+$/.test(label)) level = 3;
      else if (/^[a-zａ-ｚ]$/.test(label)) { level = 4; label = label.replace(/[ａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)); }
      const text = trimmedStart.slice(pm[0].length);
      items.push({ k: 'point', level, label, text });
      i = j;
      continue;
    }
    items.push({ k: 'p', text: para.map(x => x.trim()).join('') });
    i = j;
  }
  return items;
}

function defaultColor(k, colors) {
  const c = colors || COLORS;
  if (k === 'verse' || k === 'verses' || k === 'reading') return c.verse;
  if (k === 'p' || k === 'quote' || k === 'speaker') return c.transcript;
  return undefined;
}

function itemsToBlocks(items, colors) {
  return items.map(it => {
    const color = defaultColor(it.k, colors);
    if (it.k === 'table') {
      const rows = String(it.text || '').split('\n').map(line => line.replace(/^｜|｜$/g, '').split('｜').map(c => [{ t: c.trim() }]));
      return { k: 'table', head: null, rows, runs: [{ t: it.text || '' }], cols: rows.reduce((n, r) => Math.max(n, r.length), 0) };
    }
    const runs = [{ t: it.text || '', ...(color ? { color } : {}) }];
    if (it.k === 'heading') runs[0].bold = true;
    if (it.k === 'quote') runs[0].italic = true;
    const b = { k: it.k, runs };
    if (it.level) b.level = it.level;
    if (it.label) b.label = it.label;
    return b;
  });
}

function structureKey(b) {
  return (b.k || '') + '|' + (b.label || '') + '|' + (b.level || 0);
}

function replaceBlockText(b, text, colors) {
  const old = blockText(b);
  if (old === text) return cloneBlocks([b])[0];
  const color = (b.runs && b.runs.find(r => r.color) || {}).color || defaultColor(b.k, colors);
  const next = cloneBlocks([b])[0];
  const run = { t: text || '' };
  if (color) run.color = color;
  if (b.runs && b.runs.some(r => r.bold) && b.k !== 'p') run.bold = true;
  if (b.runs && b.runs.some(r => r.italic)) run.italic = true;
  next.runs = [run];
  return next;
}

/**
 * 把文字框的內容套回原先的 blocks：結構相同時只改文字（標註底色盡量保留），
 * 結構變了就依新標記重建，並把文字完全相同的舊區塊樣式帶過去。
 */
export function applyEditedMarkup(prevBlocks, markup, colors) {
  const items = parseMarkupItems(markup);
  const prev = (prevBlocks || []).filter(b => b && b.k !== 'image' && !b.photo);
  const same = prev.length === items.length && prev.every((b, i) => b.k === items[i].k && (b.label || '') === (items[i].label || ''));
  if (same) return prev.map((b, i) => replaceBlockText(b, items[i].text, colors));
  const fresh = itemsToBlocks(items, colors);
  const used = new Set();
  return fresh.map(b => {
    const t = blockText(b);
    const idx = prev.findIndex((p, i) => !used.has(i) && p.k === b.k && (p.label || '') === (b.label || '') && blockText(p) === t);
    if (idx >= 0) { used.add(idx); return cloneBlocks([prev[idx]])[0]; }
    return b;
  });
}

function editSigs(p, originalText) {
  const sigs = mergeInputSig(p, originalText);
  return {
    ...sigs,
    mergeAt: p && p.merge && p.merge.result && p.merge.result.at || null,
  };
}

export function hasEditedDoc(p) {
  const e = p && p.merge && p.merge.edited;
  return !!(e && Array.isArray(e.blocks));
}

/** 已存的手動修改仍對應目前的綱要、合併來源與對齊結果 */
export function editedDocMatches(p, originalText) {
  if (!hasEditedDoc(p)) return false;
  const e = p.merge.edited;
  const cur = editSigs(p, originalText);
  if (e.source !== cur.source || e.sourceSig !== cur.sourceSig || e.outlineSig !== cur.outlineSig) return false;
  if (cur.mergeAt && e.mergeAt && e.mergeAt !== cur.mergeAt) return false;
  return true;
}

export function persistEditedDoc(p, originalText, blocks) {
  if (!p) return null;
  p.merge = p.merge || { overrides: {} };
  p.merge.edited = {
    ...editSigs(p, originalText),
    blocks: cloneBlocks(blocks).filter(b => b && b.k !== 'image' && !b.photo),
    at: Date.now(),
  };
  return p.merge.edited;
}

export function clearEditedDoc(p) {
  if (p && p.merge) p.merge.edited = null;
}

/** 有相符的手動修改就用它，否則用對齊產生的 blocks */
export function resolveDocBlocks(p, originalText, generated) {
  if (editedDocMatches(p, originalText)) return cloneBlocks(p.merge.edited.blocks);
  return generated || [];
}

export { COLORS as EDIT_COLORS };

/** 把來源 blocks 裏的螢光底色，依相同句子文字套到目標 blocks（手動修改後仍保留標註） */
export function transferHighlights(fromBlocks, toBlocks) {
  const hits = [];
  for (const b of fromBlocks || []) {
    for (const r of b.runs || []) if (r && r.bg && r.t) hits.push({ t: r.t, bg: r.bg, bgDocx: r.bgDocx });
  }
  const out = cloneBlocks(toBlocks);
  if (!hits.length) return out;
  return out.map(b => {
    if (!b.runs) return b;
    let runs = b.runs;
    for (const hit of hits) runs = applyBgToRuns(runs, hit.t, hit);
    return { ...b, runs };
  });
}

function applyBgToRuns(runs, needle, style) {
  if (!needle) return runs;
  const out = [];
  for (const r of runs) {
    const t = r.t || '';
    let i = 0, k;
    let any = false;
    while ((k = t.indexOf(needle, i)) >= 0) {
      any = true;
      if (k > i) out.push({ ...r, t: t.slice(i, k) });
      const hit = { ...r, t: needle, bg: style.bg };
      if (style.bgDocx) hit.bgDocx = style.bgDocx;
      out.push(hit);
      i = k + needle.length;
    }
    if (!any) out.push(r);
    else if (i < t.length) out.push({ ...r, t: t.slice(i) });
  }
  return out.filter(r => r.t);
}

/** 去掉所有螢光底色（清除標註時用，避免舊底色被 transferHighlights 送回） */
export function stripHighlights(blocks) {
  return cloneBlocks(blocks).map(b => {
    if (!b.runs) return b;
    return { ...b, runs: b.runs.map(r => {
      const n = { ...r };
      delete n.bg;
      delete n.bgDocx;
      return n;
    }) };
  });
}

const TRANSCRIPT_KS = new Set(['p', 'speaker', 'quote', 'verse', 'heading']);

export function blocksPlainText(blocks) {
  return (blocks || []).map(blockText).filter(t => String(t).trim()).join('\n\n');
}

/** 修改稿裏的逐字稿正文（不含綱目標題、經文附列） */
export function blocksTranscriptText(blocks) {
  return (blocks || []).filter(b => TRANSCRIPT_KS.has(b.k)).map(blockText).filter(t => String(t).trim()).join('\n\n');
}

/**
 * 重點分析與過期檢查要用的正文：
 * 若有仍有效的手動修改稿，對準修改稿裏的逐字稿；否則用合併來源。
 */
export function analysisText(p, originalText, mergeText) {
  if (editedDocMatches(p, originalText)) {
    const spoken = blocksTranscriptText(p.merge.edited.blocks);
    if (spoken.trim()) return spoken;
    const all = blocksPlainText(p.merge.edited.blocks);
    if (all.trim()) return all;
  }
  return mergeText || '';
}

/** 把分析標註套到修改稿：先清掉舊底色，沒有分析時保持乾淨。 */
export function applyAnalysisToEdited(taggedBlocks, editedBlocks, hasAnalysis) {
  const cleaned = stripHighlights(editedBlocks);
  if (!hasAnalysis) return cleaned;
  return transferHighlights(taggedBlocks, cleaned);
}

export const UNSAVED_EDIT_TITLE = '目前尚有未儲存的修改';
export const UNSAVED_EDIT_BODY = '請先儲存或放棄這次修改，再匯出、重新對齊、切換來源或離開此步。';
