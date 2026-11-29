// 管理後台「辨識引擎小實驗」結果表的純資料判斷（不依賴畫面層，可供 Node 測試）。
// 後端 1.15.1 起每一次聽法多了 total（總字數）與 lang（主要語言）；更早的紀錄沒有，顯示「—」。

// 表格裏用短的寫法（手機上七欄才排得下）；「英文等」＝英文等拉丁字母。
export const LAB_LANG = { none: '沒有字', zh: '中文', latin: '英文等', other: '其他文字', mixed: '夾雜' };

/** 「總字數」欄：中文字一個算一個、英文等一個詞算一個（算法在後端 textStats）。 */
export function labTotalText(x) {
  return x && Number.isFinite(x.total) ? String(x.total) : '—';
}

/** 「語言」欄：後端回的代碼換成中文；沒看過的代碼照原樣顯示。 */
export function labLangText(x) {
  const k = x && x.lang;
  if (!k) return '—';
  return LAB_LANG[k] || String(k);
}

/**
 * 三種聽法的中文字數都是 0 時，用一句話說是哪一種情況（照 HANDOFF「重跑之後怎麼看」那張表）。
 * 有任何一次聽到中文、或還沒做完、或是舊紀錄（沒有總字數）就回空字串，不多說。
 */
export function labZeroNote(r) {
  const xs = [r && r.a1, r && r.a2, r && r.a3].filter(x => x && x.ok);
  if (xs.length < 2 || xs.some(x => x.chars > 0) || xs.some(x => !Number.isFinite(x.total))) return '';
  if (xs.every(x => x.total === 0)) return '三種聽法都沒有聽到任何字：這一段沒有聲音，或切出來的小段是壞的。請換一個確定有人講話的起點再跑一次。';
  if (xs.every(x => x.total > 0 && x.lang !== 'zh')) return '這一段有人講話，但不是中文（中文字數 0）。切段本身沒有問題；要比中文準確度，請換一段中文錄音或換起點再跑一次。';
  return '';
}
