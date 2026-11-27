// 把含有多篇信息的文字拆開。純函式，不碰網路與畫面。

const HEAD = /^(?:#{1,3}[ \t]*)?(?:第[ \t]*[0-9０-９一二三四五六七八九十百]+[ \t]*篇|篇[ \t]*[0-9０-９一二三四五六七八九十]+|message[ \t]+(?:no\.?[ \t]*)?(?:\d+|i{1,3}|iv|vi{0,3}|ix|xi{0,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)|msg\.?[ \t]*\d+)/i;

function linesOf(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  let page = 1;
  const pages = [];
  for (const line of lines) {
    pages.push(page);
    const n = (line.match(/\f/g) || []).length;
    if (n) page += n;
  }
  return { lines, pages };
}
function piece(lines, pages, start, end, title) {
  const text = lines.slice(start, end).join('\n').replace(/\f/g, '').trim();
  return {
    title: String(title || lines[start] || '').replace(/^#{1,3}\s*/, '').replace(/\f/g, '').trim().slice(0, 80) || '未命名信息',
    text,
    line: start + 1,
    page: pages[start] || 1,
    chars: text.length,
  };
}

/** 依「第一篇／篇一／Message 1」這類標題拆開。不足兩篇時回傳 null。 */
export function splitMessages(text) {
  const { lines, pages } = linesOf(text);
  const marks = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\f/g, '').trim();
    if (line.length > 80) continue;
    if (HEAD.test(line)) marks.push(i);
  }
  if (marks.length < 2) return null;
  const pieces = [];
  for (let m = 0; m < marks.length; m++) {
    const start = marks[m];
    const end = m + 1 < marks.length ? marks[m + 1] : lines.length;
    const body = piece(lines, pages, start, end);
    if (!body.text) continue;
    if (m === 0 && marks[0] > 0) {
      const pre = lines.slice(0, marks[0]).join('\n').replace(/\f/g, '').trim();
      if (pre) body.text = pre + '\n\n' + body.text;
      body.chars = body.text.length;
      body.page = pages[0] || 1;
    }
    pieces.push(body);
  }
  return pieces.length >= 2 ? pieces : null;
}

/** 結構不明、但出現兩次以上的總題或讀經時，才值得請模型判斷切分點。 */
export function needsAiSplit(text) {
  if (splitMessages(text)) return false;
  const hits = String(text || '').match(/(^|\n)\s*(讀經[:：]|Scripture Reading:|總題[:：]|GENERAL SUBJECT:)/gi) || [];
  return hits.length >= 2;
}

/** 依模型給的起始行（必須與某一行完全一致）切開。 */
export function splitByStarts(text, starts) {
  const { lines, pages } = linesOf(text);
  const marks = [];
  const used = new Set();
  for (const s of starts || []) {
    const want = String(s && s.start || '').trim();
    if (!want) continue;
    const i = lines.findIndex((line, idx) => !used.has(idx) && line.replace(/\f/g, '').trim() === want);
    if (i < 0) continue;
    used.add(i);
    marks.push({ i, title: s.title });
  }
  marks.sort((a, b) => a.i - b.i);
  if (marks.length < 2) return null;
  const pieces = [];
  for (let m = 0; m < marks.length; m++) {
    const end = m + 1 < marks.length ? marks[m + 1].i : lines.length;
    const body = piece(lines, pages, marks[m].i, end, marks[m].title);
    if (body.text) pieces.push(body);
  }
  return pieces.length >= 2 ? pieces : null;
}
