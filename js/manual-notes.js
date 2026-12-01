// 0.37.0：會議的「人工記錄」——記錄弟兄在會中手寫或打字的筆記。純函式，前台與測試共用。
// 產生歸納總結時當成逐字稿以外的參考；人名、職稱、數字、日期、決議等事實兩邊不一樣時以人工記錄為準。
// 沒填人工記錄時提示詞完全不變（通用交通會議仍與 0.30.36 一字不差）。

export const MANUAL_NOTES_MAX = 20000;

export function cleanManualNotes(text) {
  return String(text == null ? '' : text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{4,}/g, '\n\n\n').trim();
}

/** 提示詞裏的人工記錄段落；沒有內容回 '' */
export function manualNotesSection(notes) {
  const t = cleanManualNotes(notes).slice(0, MANUAL_NOTES_MAX);
  if (!t) return '';
  return `【人工記錄】（記錄弟兄在會中親手記下的筆記，請和逐字稿一起參考）
使用原則：
1. 人名、稱呼、職稱、數字、金額、日期、時間、地點，以及會中決定的事與交辦的事（負責人、期限），人工記錄和逐字稿不一樣時，以人工記錄為準。
2. 人工記錄有、逐字稿沒有（或聽不清楚）的事項，特別是決議與待辦，也要寫進歸納總結，放在最相關的點下。
3. 人工記錄沒寫到的內容，照逐字稿整理；人工記錄只是參考，不要照抄它的格式或編號，仍照上面規定的格式。
4. 人工記錄裏看不懂的縮寫或簡記，不要猜，照寫並在後面標「（待確認）」。
---
${t}
---`;
}

/** 在歸納總結的提示詞後面加上人工記錄（沒有就原樣回傳） */
export function withManualNotes(system, notes) {
  const sec = manualNotesSection(notes);
  return sec ? `${system}\n\n${sec}` : system;
}

/** 「存成範例」可以選的來源：歸納總結（定稿）、人工記錄 */
export function exampleSources(p) {
  const out = [];
  const minutes = String((p && p.minutes) || '').trim();
  const notes = cleanManualNotes(p && p.meeting && p.meeting.manualNotes);
  if (minutes) out.push({ key: 'final', label: '歸納總結（定稿）', text: minutes, meetingId: String(p.id || '') });
  if (notes) out.push({ key: 'manual', label: '人工記錄', text: notes, meetingId: String(p.id || '') + ':manual' });
  return out;
}

/** 上傳的 .txt／.docx → 文字；docxText 由呼叫端傳入（瀏覽器才有 DOMParser） */
export async function readManualNotesFile(file, { docxText } = {}) {
  const name = String((file && file.name) || '');
  if (/\.docx$/i.test(name)) {
    if (!docxText) throw new Error('這個瀏覽器不能讀 Word 檔，請把內容複製貼上');
    const r = await docxText(file);
    return cleanManualNotes(typeof r === 'string' ? r : r && r.text);
  }
  if (/\.(txt|md|text)$/i.test(name) || /^text\//.test(String(file && file.type || ''))) return cleanManualNotes(await file.text());
  if (/\.doc$/i.test(name)) throw new Error('舊版 Word（.doc）讀不到，請另存成 .docx 或把內容複製貼上');
  throw new Error('只能上傳 .txt 或 .docx，其他格式請把內容複製貼上');
}
