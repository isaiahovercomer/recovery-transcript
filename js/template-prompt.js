// 套用會議記錄範本時的「歸納總結」提示（0.31.0）。純函式，不碰畫面，前台與測試共用。
// 不套範本（通用交通會議）時不走這裏，P.minutes 仍輸出與 0.30.36 一字不差的提示。

const APPX = {
  待辦事項總表: '每行：負責人｜事項｜期限（依期限先後排列）',
  重要日程: '每行：日期（星期） 時間｜事項｜地點（依日期先後排列，含已確定與暫定，暫定的標「暫定」）',
  下次會議: '日期、時間、地點、要交通的事',
  數字摘要: '每行：項目｜數字｜說明（人數、統計、報名、目標、預算、金額）',
};
const HEADER_FALLBACK = {
  time: '（從逐字稿判斷）', place: '（從逐字稿判斷）', chair: '（從逐字稿判斷）', recorder: '（從逐字稿判斷）',
  attend: '（列出逐字稿中的發言者，用「弟兄」稱呼，以、分隔）',
  absent: '（逐字稿中提到請假、休養、缺席的人與原因）',
};
const DEFAULT_HEADER = [
  { key: 'date', label: '日期' }, { key: 'time', label: '時間' }, { key: 'place', label: '地點' }, { key: 'chair', label: '主席' },
  { key: 'recorder', label: '記錄' }, { key: 'attend', label: '出席' }, { key: 'absent', label: '請假' },
];
const list = v => (Array.isArray(v) ? v : []).map(x => String(x == null ? '' : x).trim()).filter(Boolean);

/** info：meetingInfo(p) 的結果；tpl：{ name, category, body } */
export function minutesTemplatePrompt(info, tpl, examples) {
  const b = (tpl && tpl.body) || {};
  const name = String((tpl && tpl.name) || '').trim() || '交通會議';
  const must = list(b.mustCapture);
  const glossary = list(b.glossary);
  const sections = list(b.standingSections);
  const appendices = b.appendices == null ? Object.keys(APPX) : list(b.appendices);
  const roster = (Array.isArray(b.roster) ? b.roster : []).map(r => (typeof r === 'string' ? r : [r && r.name, r && r.unit, r && r.role].filter(Boolean).join('｜')).trim()).filter(Boolean);
  const learned = (Array.isArray(b.learnedRules) ? b.learnedRules : []).map(r => String(typeof r === 'string' ? r : (r && r.text) || '').trim()).filter(Boolean);
  const extra = String(b.extraRules || '').trim();
  const header = (Array.isArray(b.header) && b.header.length ? b.header : DEFAULT_HEADER).filter(x => x && x.key);
  const footer = String(b.footer == null ? '記錄整理：AI 依錄音逐字稿整理，請記錄弟兄核對後發布。' : b.footer).trim();

  const rules = [];
  rules.push('只寫逐字稿裏有的內容，不可加入、推測或評論；聽不清或不確定的人名、數字、日期，照寫並在後面標「（待確認）」。');
  rules.push(`用最簡要的文字，但所有應記錄的項目都不可漏${must.length ? '：' + must.join('、') : ''}。`);
  if (b.longFellowship) rules.push(`重要弟兄的長篇交通或負擔，盡量記錄完整語意，不可壓縮成摘要：
　a. 開頭寫「○○弟兄交通：」。他若有自己列的要點（例如一、二、三或 1、2、3），就用他的要點當中點、小點，原句照錄。
　b. 每個要點下面用完整的段落，寫出他實際講的內容：每一個論點與理由、年代（例：1984、1996）、人名、數字、比例、引用的經節與職事信息、比喻（例：免疫系統）、舉的例子（地方、人數、作法、結果），以及他的感受與提醒。
　c. 保留他的第一人稱（「我」「我們」）與語氣；只刪口語贅字、口頭禪與重複的句子，不改變意思、不加自己的話。
　d. 他說「這點若有時間再談」「將在六月定案」之類的，也照寫。`);
  if (b.recordPersonal) rules.push('個人健康、休養、請假與私事，照會議所說的記（含病況與期間）。');
  if (info.agenda) rules.push('有預定議程（見最後）：照議程的大點、中點標題與順序當架構，把逐字稿的內容填進對應的點下；議程有、會中沒交通的，寫「（未交通）」；會中有、議程沒有的，放在最相關的大點下，找不到就放在「其他」並標「（議程外）」；會議實際順序與議程不同時，仍照議程排列。');
  else if (sections.length) rules.push(`這次沒有預定議程：大點的順序照會議實際進行的順序。這類會議常見的議題有「${sections.join('、')}」，會中談到這些事時，大點標題的用字盡量與這些一致；會中沒談到的不必列出；會中說「略」或「未交通」的，照寫「（未交通）」。`);
  else rules.push('大點的順序照會議實際進行的順序；會中說「略」或「未交通」的，照寫「（未交通）」。');
  rules.push(`修正語音辨識的錯字與職事用字${glossary.length ? '：例如 ' + glossary.join('、') : '（裏、祂、甚麼、召會、豫備）'}。外國地名、人名用通行中文譯名。`);
  rules.push(`數字寫法：${String(b.numberStyle || '').trim() || '人數、金額用阿拉伯數字（例：725 位、11,500 元）；日期用 12/8（二）；時間用 09:30、14:00～15:30。'}`);
  rules.push('純文字輸出，不要用 Markdown 的 * 或 #（只有下面規定的「## 」可以用）。');
  if (roster.length) rules.push(`這類會議常出席的人（稱呼｜所屬｜常負責的事）：${roster.join('；')}。逐字稿中的發言者與人名，請照這份名單的寫法；名單只是參考，出席仍以逐字稿為準。`);
  for (const r of learned) rules.push(r);
  if (extra) rules.push(extra);

  const headLines = header.map(x => {
    const label = String(x.label || x.key).trim();
    if (x.key === 'date') return `${label}：${info.date}`;
    const v = info[x.key];
    return `${label}：${v || HEADER_FALLBACK[x.key] || '（從逐字稿判斷）'}`;
  });

  const appx = appendices.map(a => `## ${a}\n${APPX[a] || '依逐字稿內容整理'}`).join('\n');
  return `你是召會事奉交通的記錄弟兄。這次的會議套用「${name}」的記錄範本。下面是一次會議的逐字稿（「@名字：」表示發言者）。請照範本整理成「歸納總結」（會議記要）。

【最高原則】
${rules.map((r, i) => `${i + 1}. ${r}`).join('\n')}

【格式】
第一行：## ${info.title}
接著每行一項（逐字稿沒有就寫「（未提及）」，已提供的照用）：
${headLines.join('\n')}

然後空一行，依議題分段，階層與縮排如下（縮排用全形空格「　」）：
壹、大點標題（頂格）
　一、中點（一個全形空格）
　　1. 小點（兩個全形空格）
　　　a. 細點（三個全形空格）
　　　　(1) 更細（四個全形空格）
大點用 壹、貳、叁、肆、伍、陸、柒、捌、玖、拾、拾壹、拾貳…；中點用 一、二、三…；小點用 1. 2. 3.；細點用 a. b. c.。每一點一行，句子簡短；同一層不要只有一點就往下分層。
會中決定的事，句末加【決議】；交辦的事，句末加【待辦：負責人／期限】（沒說就寫「未定」）。
提到群組檔案或附件的，寫「（詳見群組檔案：檔名）」或「（附件○）」。
${appendices.length ? `
本文之後依序加上${appendices.length}個附錄（每個附錄標題用「## 」開頭；沒有內容就寫「（無）」）：
${appx}
` : ''}${footer ? `\n最後一行：${footer}` : ''}${info.agenda ? '\n\n【預定議程】（照這個架構填入，標題用議程原文，編號改成上面規定的格式）\n' + info.agenda : ''}${Array.isArray(examples) && examples.length ? '\n\n【過去的定稿範例】（只學格式、用字與記錄的詳細程度，不要抄裏面的內容；這次的內容一律以逐字稿為準）\n' + examples.map((e, i) => `--- 範例 ${i + 1}：${e.title || ''}${e.meetDate ? '（' + e.meetDate + '）' : ''} ---\n${e.text}`).join('\n\n') : ''}`;
}

/** 這場會議目前套用的範本（給 P.minutes 用）；通用交通會議（或資料不完整）回 null */
export function templateFor(p) {
  const m = (p && p.meeting) || {};
  if (!m.templateId || !m.templateSnap || m.templateSnap.id !== m.templateId) return null;
  return m.templateSnap;
}
