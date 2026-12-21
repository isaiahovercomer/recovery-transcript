// 雙引擎辨識比對（0.45.0）：同一份掃描檔讓兩個 AI 各讀一次，以第一份（主）為準；
// 兩邊讀法不同的地方在主稿該處後面標〔?〕，並列在 diffs 裏，使用者只要核對那幾處。純函式，不碰瀏覽器。
export const MARK = '〔?〕';
const norm = s => String(s || '').replace(/[\s　]+/g, '').replace(/[，,]/g, '，').replace(/[：:]/g, '：').replace(/[（(]/g, '（').replace(/[）)]/g, '）').replace(/[；;]/g, '；').replace(/[！!]/g, '！').replace(/[？?]/g, '？');
const linesOf = t => String(t || '').replace(/\r/g, '').split('\n').map(x => x.trimEnd()).filter(x => x.trim());

/** 兩串字元的最長共同子序列，回傳主稿 a 中「不在共同部分」的區段 [[start,end),…] 與 b 對應的文字 */
export function charDiff(a, b) {
  const n = a.length, m = b.length;
  const w = m + 1, L = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    L[i * w + j] = a[i] === b[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
  const spans = []; let i = 0, j = 0, si = -1, sj = -1;
  const close = () => { if (si >= 0) { spans.push({ a0: si, a1: i, b: b.slice(sj, j) }); si = -1; } };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { close(); i++; j++; }
    else if (j < m && (i >= n || L[i * w + j + 1] >= L[(i + 1) * w + j])) { if (si < 0) { si = i; sj = j; } j++; }
    else { if (si < 0) { si = i; sj = j; } i++; }
  }
  close();
  return spans;
}

/** 回傳 { text, diffs:[{main, other}], same } */
export function compareOcr(main, other) {
  const A = linesOf(main), B = linesOf(other);
  if (!B.length) return { text: A.join('\n'), diffs: [], same: false, single: true };
  const An = A.map(norm), Bn = B.map(norm);
  const n = A.length, m = B.length;
  if (n * m > 9e6) return { text: A.join('\n'), diffs: [], same: false, single: true };
  const w = m + 1, L = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    L[i * w + j] = An[i] === Bn[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
  const out = [], diffs = [];
  const flush = (aLines, bLines) => {
    if (!aLines.length && !bLines.length) return;
    if (!aLines.length) { diffs.push({ main: '', other: bLines.join('\n') }); return; }   // 只有副稿有：主稿漏讀，列在報告裏
    const ja = aLines.join('\n'), jb = bLines.join('\n');
    if (!bLines.length) { out.push(...aLines.map((x, k) => (k === 0 ? x + MARK : x))); diffs.push({ main: ja, other: '' }); return; }
    if (ja.length <= 800 && jb.length <= 800) {
      // 比對時忽略空白：用「去掉空白」的字串比，再用位置對照表換回主稿原位置
      const idx = []; let ca = '';
      for (let k = 0; k < ja.length; k++) if (!/[\s　]/.test(ja[k])) { idx.push(k); ca += norm(ja[k]); }
      const cb = norm(jb);
      const spans = charDiff(ca, cb);
      let s = '', p = 0;
      for (const sp of spans) {
        const end = sp.a1 > sp.a0 ? idx[sp.a1 - 1] + 1 : (sp.a0 < idx.length ? idx[sp.a0] : ja.length);
        s += ja.slice(p, end); p = end; s += MARK;
        diffs.push({ main: sp.a1 > sp.a0 ? ca.slice(sp.a0, sp.a1) : '', other: sp.b });
      }
      s += ja.slice(p);
      out.push(...s.split('\n')); return;
    }
    out.push(...aLines.map((x, k) => (k === 0 ? x + MARK : x))); diffs.push({ main: ja.slice(0, 120), other: jb.slice(0, 120) });
  };
  let i = 0, j = 0, ga = [], gb = [];
  while (i < n || j < m) {
    if (i < n && j < m && An[i] === Bn[j]) { flush(ga, gb); ga = []; gb = []; out.push(A[i]); i++; j++; }
    else if (j < m && (i >= n || L[i * w + j + 1] >= L[(i + 1) * w + j])) gb.push(B[j++]);
    else ga.push(A[i++]);
  }
  flush(ga, gb);
  return { text: out.join('\n'), diffs, same: !diffs.length };
}
