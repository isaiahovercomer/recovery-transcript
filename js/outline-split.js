// 全套綱目智慧分篇：依篇數配對本場、既有聚會或新開聚會。純資料邏輯，不依賴畫面層。
import { extractMessageNo, gatheringName, toZhInt } from './filenames.js';
import { keepOutlineEssentials, parseOutlineRows } from './outline-parse.js';

const FOLD_PUNCT = /[\s　、，。．·．.‧\-–—＿_（）()［］\[\]【】「」『』《》]/g;
const VARIANT = {
  臺: '台', 灣: '湾', 國: '国', 會: '会', 訓: '训', 練: '练',
  歡: '欢', 節: '节', 東: '东', 區: '区', 為: '爲', 裡: '裏',
  羣: '群', 啟: '啓', 語: '语', 說: '说', 這: '这', 個: '个',
  與: '与', 於: '于', 後: '后', 從: '从', 對: '对', 開: '开',
};

export function normalizeGatheringKey(s) {
  let t = String(s || '').normalize('NFKC').toLowerCase();
  t = t.replace(FOLD_PUNCT, '');
  t = [...t].map(ch => VARIANT[ch] || ch).join('');
  return t;
}

/** 忽略空白、全半形與常見異體後，判斷兩個特會名稱是否同一場。 */
export function sameGathering(a, b) {
  const ka = normalizeGatheringKey(a);
  const kb = normalizeGatheringKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const [lo, hi] = ka.length <= kb.length ? [ka, kb] : [kb, ka];
  if (lo.length < 4) return false;
  return hi.includes(lo);
}

export function hasOutlineText(p) {
  return !!(p && p.outline && String(p.outline.text || '').trim());
}

export function conferenceTitleFromPieces(pieces, fallback = '') {
  const blob = (pieces || []).map(p => `${p.title || ''}\n${p.text || ''}`).join('\n');
  const subj = blob.match(/(?:^|\n)\s*(?:總題|GENERAL SUBJECT)[:：]\s*(\S[^\n]{0,80})/i);
  if (subj) return subj[1].trim();
  const conf = blob.match(/(?:^|\n)\s*#?\s*([^\n]{2,40}(?:特會|訓練|相調))/);
  if (conf) return conf[1].replace(/^#\s*/, '').trim();
  return fallback || '';
}

export function messageLabel(n) {
  return '第' + toZhInt(n) + '篇';
}

export function projectNameFor(gathering, n) {
  const label = messageLabel(n);
  const title = String(gathering || '').trim();
  return title ? `${title} ${label}` : label;
}

export function pieceMessage(piece, fallbackIndex) {
  const msg = extractMessageNo(piece && piece.title, piece && piece.text);
  if (msg && msg.n > 0) return msg;
  if (fallbackIndex >= 0) return { n: fallbackIndex + 1, label: messageLabel(fallbackIndex + 1) };
  return null;
}

export function findMatchingProject(list, { gathering, n, excludeId } = {}) {
  return (list || []).find(p => {
    if (!p || p.sample) return false;
    if (excludeId && p.id === excludeId) return false;
    const msg = extractMessageNo(p.name);
    if (!msg || msg.n !== n) return false;
    const other = gatheringName(p) || p.name;
    return sameGathering(gathering, other);
  }) || null;
}

function gatheringOf(current, pieces) {
  const fromName = current ? gatheringName(current) : '';
  if (fromName) return fromName;
  return conferenceTitleFromPieces(pieces, (current && current.name) || '') || '未命名聚會';
}

/**
 * 依目前聚會與既有列表，規劃「本場放入／放入既有／新開／略過」。
 * selectedN：當名稱沒有篇數時，由使用者選定「這場是第幾篇」。
 */
export function planOutlineDistribution({ current, pieces, list, selectedN = null } = {}) {
  const items = (pieces || []).map((piece, i) => {
    const msg = pieceMessage(piece, i);
    return {
      piece,
      n: msg.n,
      label: msg.label,
      title: (piece && piece.title) || msg.label,
      text: (piece && piece.text) || '',
    };
  });
  const gathering = gatheringOf(current, pieces);
  const named = current ? extractMessageNo(current.name) : null;
  const curN = (named && named.n) || (selectedN > 0 ? selectedN : null);
  const needPick = !!(current && !curN);
  const rows = items.map(it => {
    const projectName = projectNameFor(gathering, it.n);
    if (current && curN && it.n === curN) {
      return {
        ...it,
        action: 'current',
        checked: true,
        projectId: current.id,
        projectName: current.name || projectName,
        note: hasOutlineText(current) ? '將取代本場現有綱要' : '本場放入',
      };
    }
    const hit = findMatchingProject(list, { gathering, n: it.n, excludeId: current && current.id });
    if (hit && hasOutlineText(hit)) {
      return {
        ...it,
        action: 'skip',
        checked: false,
        projectId: hit.id,
        projectName: hit.name,
        note: '略過（已有綱要）',
      };
    }
    if (hit) {
      return {
        ...it,
        action: 'fill',
        checked: true,
        projectId: hit.id,
        projectName: hit.name,
        note: '放入既有（尚無綱要）',
      };
    }
    return {
      ...it,
      action: 'create',
      checked: true,
      projectName,
      note: '新開聚會',
    };
  });
  return {
    gathering,
    currentN: curN,
    needPick,
    options: [...new Set(items.map(it => it.n))].sort((a, b) => a - b),
    rows,
    pieceCount: items.length,
  };
}

export function planSummary(plan) {
  const rows = (plan && plan.rows) || [];
  const of = (action, checkedOnly = true) => rows.filter(r => r.action === action && (!checkedOnly || r.checked));
  return {
    current: of('current'),
    fill: of('fill'),
    create: of('create'),
    skip: rows.filter(r => r.action === 'skip'),
  };
}

function setOutline(p, text) {
  p.outline = p.outline || { text: '', lang: 'zh', withVerses: false };
  p.outline.text = text;
  p.outline.lang = p.outline.lang || 'zh';
}

/**
 * 依確認後的計畫寫入 store（create／save 由呼叫端注入）。
 * 只新增或更新，絕不刪既有聚會。
 */
export async function applyOutlinePlan(plan, { current, list, createProject, saveProject, applyShare } = {}) {
  const result = { current: null, filled: [], created: [], skipped: [], savedIds: [] };
  const rows = (plan && plan.rows) || [];
  for (const row of rows) {
    if (row.action === 'skip' || !row.checked) {
      if (row.action === 'skip') result.skipped.push(row);
      continue;
    }
    if (row.action === 'current') {
      if (!current) continue;
      setOutline(current, row.text);
      await saveProject(current);
      result.current = row;
      result.savedIds.push(current.id);
      continue;
    }
    if (row.action === 'fill') {
      const p = (list || []).find(x => x.id === row.projectId);
      if (!p) continue;
      setOutline(p, row.text);
      await saveProject(p);
      result.filled.push({ ...row, id: p.id });
      result.savedIds.push(p.id);
      continue;
    }
    if (row.action === 'create') {
      const p = await createProject({
        name: row.projectName,
        date: (current && current.date) || '',
        type: (current && current.type) || 'message',
      });
      setOutline(p, row.text);
      await saveProject(p);
      if (applyShare) await applyShare(p);
      result.created.push({ ...row, id: p.id });
      result.savedIds.push(p.id);
    }
  }
  return result;
}

export function summarizeApplyResult(result) {
  const bits = [];
  if (result.current) bits.push('本場已放入' + result.current.label);
  if (result.filled.length) bits.push('已寫入 ' + result.filled.length + ' 場既有聚會');
  if (result.created.length) bits.push('新開 ' + result.created.length + ' 場');
  if (result.skipped.length) bits.push('略過 ' + result.skipped.length + ' 場（已有綱要）');
  return bits.join('；') || '沒有變更';
}

/**
 * 登入後從後端補回本機沒有的聚會（只新增、不刪本機場次，也不覆蓋已有綱要）。
 * remote 為 GET /meetings 的 meetings 陣列。
 */
export async function restoreMissingOwnerMeetings({ local, remote, createProject, saveProject } = {}) {
  const list = local || [];
  const byServer = new Set(list.map(p => p.serverId).filter(Boolean));
  const byId = new Map(list.map(p => [p.id, p]));
  let added = 0, linked = 0;
  for (const m of remote || []) {
    const sid = m && (m.id || m.serverId);
    if (!sid || byServer.has(sid)) continue;
    const localId = m.localId || m.local_id || '';
    if (localId && byId.has(localId)) {
      const p = byId.get(localId);
      if (!p.serverId) {
        p.serverId = sid;
        p.collab = !!m.public;
        if (m.webPublished) p.webPublished = true;
        await saveProject(p);
        linked++;
      }
      continue;
    }
    const p = await createProject({
      name: m.title || m.name || '未命名聚會',
      date: m.date || '',
      type: m.type || 'message',
    });
    p.serverId = sid;
    p.collab = !!m.public;
    p.webPublished = !!m.webPublished;
    p.serverMine = m.mine !== false;
    await saveProject(p);
    byServer.add(sid);
    added++;
  }
  return { added, linked, kept: list.length };
}

/** 0.46.5：聚會還沒有名字（空白、「未命名聚會」、「綱要」）才算預設名稱。 */
export function isDefaultMeetingName(n) {
  const t = String(n || '').trim();
  return !t || t === '未命名聚會' || t === '綱要';
}

/**
 * 0.46.5：從綱要文字（或錄音檔名）自動取聚會名稱：「XXXX特會訓練 第X篇」。
 * 綱要的 # 標題（沒有就用總題）當特會訓練名稱，第N篇來自綱要的篇序，沒有再看檔名。
 * 只在名稱還是預設名稱時才取；使用者自己取過的名字不動。回傳新名稱，不需要改就回傳空字串。
 */
export function autoMeetingName(p, { outlineText = '', fileName = '' } = {}) {
  if (!p || !isDefaultMeetingName(p.name)) return '';
  const text = outlineText || (p.outline && p.outline.text) || '';
  let gathering = '', msg = null;
  if (text.trim()) {
    const rows = parseOutlineRows(keepOutlineEssentials(text));
    const pick = k => (rows.find(r => r.k === k) || {}).text || '';
    gathering = pick('doctitle').trim() || pick('subject').replace(/^(總題|主題|訓練主題|GENERAL SUBJECT)[：:]\s*/i, '').trim();
    msg = extractMessageNo(pick('msgno'), pick('msgtitle'));
  }
  if (!msg && fileName) msg = extractMessageNo(fileName);
  if (!gathering && fileName) gathering = gatheringName({ name: String(fileName).replace(/\.[^.]+$/, '') });
  if (!gathering && !msg) return '';
  return msg ? projectNameFor(gathering, msg.n) : gathering;
}
