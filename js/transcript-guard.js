// 逐字稿異常偵測：捕捉「阿們。」之類的重複迴圈、語速爆量、亂碼洗版。
// 純邏輯，供前台完整度檢查與辨識後處理使用（不依賴 DOM）。

/** 這些詞不應放進 ASR 提示／詞彙：短、極常見，容易誘發重複幻覺。 */
const ASR_GLOSSARY_SKIP = /^(阿們|阿门|amen|哈利路亞|哈利路亚|hallelu(?:jah|ia)|讚美主|赞美主)$/i;

export function filterAsrGlossary(words) {
  return (words || []).map(w => String(w || '').trim()).filter(w => w && !ASR_GLOSSARY_SKIP.test(w));
}

export function transcriptUnits(text) {
  const t = String(text || '');
  const han = (t.match(/[\u3400-\u9fff]/g) || []).length;
  const latin = (t.replace(/[\u3400-\u9fff]/g, ' ').match(/[A-Za-z0-9']+/g) || []).length;
  return han + latin;
}

function normPhrase(s) {
  return String(s || '').replace(/[\s　]+/g, '').replace(/[。．.！!？?，,、；;：:「」『』“”"']/g, '');
}

function splitSentences(text) {
  const parts = String(text || '').split(/(?<=[。．.！!？?；;\n])/);
  return parts.map(s => s.trim()).filter(Boolean);
}

/** 連續相同短句，或單一短語佔比過高。 */
export function findRepeatLoop(text) {
  const t = String(text || '');
  if (t.length < 12) return null;
  const sents = splitSentences(t);
  let run = 1, best = { run: 1, phrase: '', share: 0 };
  for (let i = 1; i < sents.length; i++) {
    const a = normPhrase(sents[i - 1]), b = normPhrase(sents[i]);
    if (a && a.length <= 20 && a === b) run++;
    else run = 1;
    if (run > best.run) best = { run, phrase: sents[i].replace(/\s+/g, '').slice(0, 24), share: 0 };
  }
  if (best.run >= 6 && best.phrase) {
    const n = normPhrase(best.phrase);
    const occ = sents.filter(s => normPhrase(s) === n).length;
    best.share = t.length ? (n.length * occ) / t.replace(/\s+/g, '').length : 0;
    return best;
  }
  // 沒有標點時：找連續重複的短 n-gram（2～8 字）
  const compact = t.replace(/[\s　]+/g, '');
  if (compact.length < 24) return best.run >= 6 ? best : null;
  for (let n = 2; n <= 8; n++) {
    let i = 0;
    while (i + n * 6 <= compact.length) {
      const unit = compact.slice(i, i + n);
      if (!unit.trim()) { i++; continue; }
      let k = 1;
      while (compact.slice(i + k * n, i + (k + 1) * n) === unit) k++;
      if (k >= 6 && k > best.run) {
        const share = (unit.length * k) / compact.length;
        best = { run: k, phrase: unit, share };
      }
      i += Math.max(1, k * n);
    }
  }
  if (best.run >= 6) return best;
  return null;
}

function garbageRatio(text) {
  // 0.36.1：交通會議的發言者標記「@spk_1：」不是亂碼（以前 @ 和 _ 被算成異常符號，發言短的會議會誤報）
  const t = String(text || '').replace(/^@(spk_?\d+|speaker_?\d+)[：:]/gim, '').replace(/\s+/g, '');
  if (!t.length) return 0;
  const bad = (t.match(/[^\u3400-\u9fffA-Za-z0-9'’.,，。、；;：:！!？?「」『』“”（）()\-—…·]/g) || []).length;
  return bad / t.length;
}

/**
 * 若偵測到異常，回傳 { reasons, rate, summary }，否則回傳 null。
 * durationSec：該段錄音秒數，用來算每分鐘字數。
 */
export function detectTranscriptAnomaly(text, durationSec = 0) {
  const t = String(text || '');
  const reasons = [];
  const units = transcriptUnits(t);
  const minutes = Math.max(0, Number(durationSec) || 0) / 60;
  const rate = minutes > 0 ? units / minutes : 0;
  if (minutes >= 0.5 && units < 10) reasons.push({ type: 'empty', detail: '幾乎沒有字', rate });
  if (minutes >= 1 && rate > 450) reasons.push({ type: 'tooFast', detail: `每分鐘約 ${Math.round(rate)} 字，遠高於一般講速`, rate });
  if (minutes >= 2 && units >= 10 && rate < 60) reasons.push({ type: 'thin', detail: `每分鐘約 ${Math.round(rate)} 字，可能沒聽寫完整`, rate });
  const loop = findRepeatLoop(t);
  if (loop && (loop.run >= 6 || loop.share > 0.25)) {
    const shown = (loop.phrase || '').slice(0, 16);
    reasons.push({ type: 'loop', detail: `「${shown}」重複約 ${loop.run} 次` + (loop.share > 0.25 ? `，約佔全文 ${Math.round(loop.share * 100)}%` : ''), ...loop });
  }
  const noise = garbageRatio(t);
  if (t.replace(/\s+/g, '').length >= 80 && noise >= 0.08) {
    reasons.push({ type: 'garbage', detail: `異常符號比例約 ${Math.round(noise * 100)}%` });
  }
  if (!reasons.length) return null;
  return { reasons, rate, summary: reasons.map(r => r.detail).join('；') };
}

/** 把連續重複 ≥ 6 次的短句收成 2 次，避免後面步驟被數萬字洗版；不改變其他內容。 */
export function collapseRepeatLoops(text) {
  let t = String(text || '');
  if (!t) return t;
  // 0.37.1：保留原本的換行與空白（以前一律去掉，交通會議的「@spk_N：」整篇併成一行，發言者對應與分段都壞掉）；
  // 只有真的收掉重複句時才改寫。只有空白的片段併進前一句，連續重複中間夾着換行也認得出來。
  const pieces = [];
  for (const part of t.split(/(?<=[。．.！!？?；;\n])/)) {
    if (!part) continue;
    if (!part.trim() && pieces.length) pieces[pieces.length - 1] += part; else pieces.push(part);
  }
  if (pieces.filter(x => x.trim()).length >= 6) {
    const out = [];
    let i = 0, changed = false;
    while (i < pieces.length) {
      const n = normPhrase(pieces[i]);
      let j = i + 1;
      if (n && n.length <= 20) {
        while (j < pieces.length && normPhrase(pieces[j]) === n) j++;
      }
      const run = j - i;
      if (run >= 6) { out.push(pieces[i], pieces[j - 1]); changed = true; }
      else for (let k = i; k < j; k++) out.push(pieces[k]);
      i = j;
    }
    if (changed) t = out.join('').replace(/[ \t]+\n/g, '\n').trim();
  }
  const compact = t.replace(/[\s　]+/g, '');
  t = t.replace(/((?:[\u3400-\u9fff]{1,8}))\1{5,}/g, (_, p) => p + p);
  if (compact.length > 24 && t === String(text || '')) {
    // 若上面的字元迴圈沒配到（中間有標點已在句子層處理），維持原文
  }
  return t;
}

export function sanitizeTranscript(text, durationSec = 0) {
  const collapsed = collapseRepeatLoops(text);
  const anomaly = detectTranscriptAnomaly(collapsed, durationSec) || detectTranscriptAnomaly(text, durationSec);
  return { text: collapsed, anomaly, summary: anomaly ? anomaly.summary : '' };
}

/** 依各段逐字稿做完整度／異常審查（不依賴專案其他模組） */
export function auditRawChunks(chunks, rawList) {
  const thin = [], anomalies = [];
  for (const c of chunks || []) {
    const txt = (rawList || [])[c.i];
    if (txt == null) continue;
    const found = detectTranscriptAnomaly(txt, c.dur);
    if (found) {
      // 0.30.36：只有「字數偏少」不算嚴重異常（長時間唱詩、禱告也會偏少），只放進 thin，畫面用黃色提示；
      // 有重複迴圈、亂碼、太快、幾乎沒字時才列為異常（紅色「建議重跑」）
      const serious = found.reasons.filter(r => r.type !== 'thin');
      if (serious.length) anomalies.push({ i: c.i, rate: Math.round(found.rate || 0), summary: serious.map(r => r.detail).join('；'), reasons: serious });
      if (found.reasons.some(r => r.type === 'thin')) thin.push({ i: c.i, rate: Math.round(found.rate || 0) });
    } else if (c.dur >= 120) {
      const units = transcriptUnits(txt);
      const rate = units / (c.dur / 60);
      if (rate < 60) thin.push({ i: c.i, rate: Math.round(rate) });
    }
  }
  return { thin, anomalies, ok: !thin.length && !anomalies.length };
}

/** 從 Whisper verbose_json 段資訊過濾高幻覺／無語音段落（若沒有段資訊就退回全文） */
export function groqTextFromResult(d) {
  if (!d || typeof d !== 'object') return '';
  const segs = Array.isArray(d.segments) ? d.segments : [];
  if (!segs.length) return String(d.text || '').trim();
  const kept = segs.filter(s => {
    const cr = Number(s.compression_ratio);
    const ns = Number(s.no_speech_prob);
    const lp = Number(s.avg_logprob);
    if (Number.isFinite(cr) && cr > 2.4) return false;
    if (Number.isFinite(ns) && ns > 0.6 && (!Number.isFinite(lp) || lp < -0.8)) return false;
    return true;
  });
  if (!kept.length) return String(d.text || '').trim();
  return kept.map(s => s.text || '').join('').trim() || String(d.text || '').trim();
}

