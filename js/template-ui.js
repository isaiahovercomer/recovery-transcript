// 會議記錄範本：取清單、下拉選單、套用到一場交通會議（0.31.0）
// 選的範本存在 p.meeting.templateId，並把當時的內容存一份在 p.meeting.templateSnap（離線、換版後仍照當時的範本產生）
import { h } from './ui.js';
import { api, currentUser } from './auth.js';
import { OFFICIAL_SEEDS, GENERIC_TEMPLATE_ID, GENERIC_TEMPLATE_NAME } from './template-seed.js';
import { templateFor } from './template-prompt.js';

const seedList = () => OFFICIAL_SEEDS.map(s => ({ id: s.id, name: s.name, category: s.category, description: s.description, scope: 'official', shareStatus: 'approved', rev: s.rev, body: s.body, builtIn: true }));
let cache = null, cacheAt = 0;

/** 可以選的範本（官方、自己的、已核准的共用）。沒登入或連不上後端時，至少有內建的官方範本 */
export async function listTemplates({ force = false } = {}) {
  const u = currentUser();
  if (!u || u.status !== 'approved') return seedList();
  if (cache && !force && Date.now() - cacheAt < 60000) return cache;
  try {
    const d = await api('/templates');
    const got = Array.isArray(d.templates) ? d.templates : [];
    for (const s of seedList()) if (!got.some(t => t.id === s.id)) got.unshift(s);
    cache = got; cacheAt = Date.now();
    return got;
  } catch (e) {
    // 0.34.1：連不上時仍回傳內建／上次的清單，但標記 stale，範本頁會說明「清單可能不完整」，不讓人以為自己的範本不見了
    const out = (cache || seedList()).slice(); out.stale = true; out.error = e; return out;
  }
}
export function clearTemplateCache() { cache = null; cacheAt = 0; }

export function templateLabel(t) {
  if (!t) return GENERIC_TEMPLATE_NAME;
  let tag = '';
  if (t.scope === 'official') tag = '官方';
  else if (t.scope === 'shared' && t.shareStatus === 'pending') tag = '我的，等待核准共用';
  else if (t.scope === 'shared') tag = t.mine ? '我的，已共用' : '共用';
  else tag = '我的';
  return `${t.name}（${tag}）`;
}

export { templateFor };

/** 把範本套到這場會議（只改 p.meeting，不存檔）。templateId 為空字串＝通用交通會議 */
export function applyTemplate(p, t) {
  p.meeting = p.meeting || {};
  if (!t || !t.id) { p.meeting.templateId = GENERIC_TEMPLATE_ID; delete p.meeting.templateSnap; return p; }
  p.meeting.templateId = t.id;
  p.meeting.templateSnap = { id: t.id, rev: t.rev || 1, name: t.name, category: t.category || '', description: t.description || '', body: t.body || {} };
  // 範本的預設值只填進還沒填的欄位，已經填的不覆蓋
  for (const f of (t.body && Array.isArray(t.body.header) ? t.body.header : [])) {
    if (f && f.key && f.key !== 'date' && f.default && !p.meeting[f.key]) p.meeting[f.key] = String(f.default);
  }
  return p;
}

/**
 * 範本下拉選單。value：目前的 templateId；onChange(template|null)
 * 先放「通用交通會議」，再放清單（清單非同步載入，載好前只有通用與內建官方範本）
 */
export function templatePicker({ value = GENERIC_TEMPLATE_ID, onChange, id } = {}) {
  const sel = h('select.inp.tpl-picker', { id, 'aria-label': '會議記錄範本' });
  let items = seedList();
  const draw = () => {
    const opts = [h('option', { value: GENERIC_TEMPLATE_ID }, GENERIC_TEMPLATE_NAME), ...items.map(t => h('option', { value: t.id }, templateLabel(t)))];
    // 已套用、但清單裏沒有的（例如被封存或沒權限了）：保留目前的選項，免得不小心換掉
    if (value && !items.some(t => t.id === value)) opts.push(h('option', { value }, '（目前套用的範本）'));
    sel.replaceChildren(...opts);
    sel.value = value || GENERIC_TEMPLATE_ID;
  };
  draw();
  sel.addEventListener('change', () => {
    value = sel.value;
    const t = items.find(x => x.id === value) || null;
    if (onChange) onChange(t);
  });
  listTemplates().then(list => { items = list; draw(); }).catch(() => {});
  return sel;
}

/** 選單下面的一行說明 */
export function templateHint(t) {
  if (!t) return '通用格式：照會議實際順序分 壹、一、1.、a. 各層，附待辦事項總表、重要日程、下次會議、數字摘要。';
  return t.description || `套用「${t.name}」的格式與用字。`;
}
