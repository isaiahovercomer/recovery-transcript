// 會議記錄範本（Worker 1.25.0）
// - 所有核准使用者可以建立自己的範本（own）；要讓別人也能選，先申請共用，管理者核准後才出現在別人的清單（shared＋approved）
// - 官方範本（official）由管理者維護；內建的種子範本（js/template-seed.js）在第一次查清單時寫進 D1
// - 共用範本被建立者修改後，要重新送管理者核准（管理者自己改的不用）
import { err, json } from './http.js';
import { OFFICIAL_SEEDS } from '../../js/template-seed.js';
import { pickExamples, examplesSection, EXAMPLES_MARKER_RE } from '../../js/template-examples.js';

export const TEMPLATE_LIMITS = { name: 80, category: 40, description: 500, note: 300, body: 64 * 1024, perUser: 100 };
const ID = /^tpl-[a-z0-9-]{4,64}$/;
const rid = () => 'tpl-' + [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
const now = () => Date.now();
const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

function needApproved(user) {
  if (!user) return err('請先登入', 401, { code: 'login' });
  if (user.status !== 'approved') return err(user.status === 'disabled' ? '你的帳號已被停用' : '等待管理者核准後才能使用', 403, { code: user.status });
  return null;
}
async function readJson(req) { try { return await req.json(); } catch { return {}; } }
const isAdmin = user => !!user && user.role === 'admin';

/** 別人看得到（可以選）的範本 */
export function canUseTemplate(user, row) {
  if (!user || user.status !== 'approved' || !row || row.status !== 'active') return isAdmin(user) && !!row;
  if (row.owner_id === user.id || isAdmin(user)) return true;
  return row.scope === 'official' || (row.scope === 'shared' && row.share_status === 'approved');
}
/** 可以修改內容：自己的（官方範本除外）或管理者 */
export function canEditTemplate(user, row) {
  if (!user || user.status !== 'approved' || !row) return false;
  if (isAdmin(user)) return true;
  return row.owner_id === user.id && row.scope !== 'official';
}

function parseBody(s) { try { const o = JSON.parse(s || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } }
export function presentTemplate(row, user) {
  return {
    id: row.id, name: row.name, category: row.category, description: row.description,
    scope: row.scope, shareStatus: row.share_status, shareNote: row.share_note, status: row.status,
    rev: row.rev, body: parseBody(row.body_json),
    owner: { id: row.owner_id, name: row.owner_name || (row.owner_id === 'system' ? '系統' : '') },
    mine: !!user && row.owner_id === user.id,
    editable: canEditTemplate(user, row),
    shareExamples: !!Number(row.share_examples || 0),   // 1.27.0：共用時也參考範例（預設關）
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

/** 檢查使用者送來的範本內容；回 { fields } 或 { error } */
export function sanitizeTemplate(b, { partial = false } = {}) {
  const out = {};
  if (!partial || 'name' in b) {
    const name = clip(b.name, TEMPLATE_LIMITS.name + 1);
    if (!name) return { error: '請填範本名稱' };
    if (name.length > TEMPLATE_LIMITS.name) return { error: `範本名稱最多 ${TEMPLATE_LIMITS.name} 字` };
    out.name = name;
  }
  if (!partial || 'category' in b) out.category = clip(b.category, TEMPLATE_LIMITS.category);
  if (!partial || 'description' in b) out.description = clip(b.description, TEMPLATE_LIMITS.description);
  if (!partial || 'body' in b) {
    const body = b.body == null ? {} : b.body;
    if (typeof body !== 'object' || Array.isArray(body)) return { error: '範本內容格式不對' };
    const s = JSON.stringify(body);
    if (s.length > TEMPLATE_LIMITS.body) return { error: '範本內容超過大小上限（64KB）' };
    out.body_json = s;
  }
  return { fields: out };
}

let seeded = false;
/** 把內建的官方範本寫進 D1（沒有就新增；種子改版而且沒被管理者改過才更新） */
export async function ensureSeeds(env, { force = false } = {}) {
  if (seeded && !force) return;
  for (const s of OFFICIAL_SEEDS) {
    const row = await env.DB.prepare('SELECT id, rev, updated_by FROM minute_templates WHERE id = ?').bind(s.id).first();
    const body = JSON.stringify(s.body);
    const t = now();
    if (!row) {
      await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO minute_templates (id, owner_id, scope, share_status, status, name, category, description, body_json, rev, created_at, updated_at, updated_by)
          VALUES (?, 'system', 'official', 'approved', 'active', ?, ?, ?, ?, ?, ?, ?, 'system')`).bind(s.id, s.name, s.category, s.description, body, s.rev, t, t),
        env.DB.prepare(`INSERT OR IGNORE INTO minute_template_revs (template_id, rev, name, body_json, note, created_by, created_at) VALUES (?, ?, ?, ?, '內建種子', 'system', ?)`).bind(s.id, s.rev, s.name, body, t),
      ]);
    } else if (row.updated_by === 'system' && Number(row.rev) < s.rev) {
      await env.DB.batch([
        env.DB.prepare(`UPDATE minute_templates SET name = ?, category = ?, description = ?, body_json = ?, rev = ?, updated_at = ? WHERE id = ?`).bind(s.name, s.category, s.description, body, s.rev, t, s.id),
        env.DB.prepare(`INSERT OR IGNORE INTO minute_template_revs (template_id, rev, name, body_json, note, created_by, created_at) VALUES (?, ?, ?, ?, '內建種子更新', 'system', ?)`).bind(s.id, s.rev, s.name, body, t),
      ]);
    }
  }
  seeded = true;
}
export function resetSeedFlag() { seeded = false; }

const SELECT = `SELECT t.*, u.name AS owner_name FROM minute_templates t LEFT JOIN users u ON u.id = t.owner_id`;
async function getRow(env, id) {
  if (!ID.test(String(id || ''))) return null;
  return env.DB.prepare(`${SELECT} WHERE t.id = ?`).bind(id).first();
}
const ORDER = `ORDER BY CASE t.scope WHEN 'official' THEN 0 WHEN 'own' THEN 1 ELSE 2 END, t.updated_at DESC`;

/** 寫成新版本。1.26.1：只在資料庫裏還是讀到的那一版（row.rev）時才寫；兩個人同時存，後到的回傳 false（呼叫端回 409），
 *  不再悄悄蓋掉先到的修改和它的版本紀錄（以前用 INSERT OR REPLACE、UPDATE 只看 id）。 */
async function writeRev(env, row, fields, user, note, extra = {}) {
  const base = Number(row.rev || 1);
  const rev = base + 1;
  const t = now();
  const sets = { ...fields, ...extra, rev, updated_at: t, updated_by: user.id };
  const cols = Object.keys(sets);
  const out = await env.DB.batch([
    // 先寫版本紀錄（只有目前還是第 base 版才寫），再改範本本身（同樣只在第 base 版時改）
    env.DB.prepare(`INSERT INTO minute_template_revs (template_id, rev, name, body_json, note, created_by, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM minute_templates WHERE id = ? AND rev = ?)
      AND NOT EXISTS (SELECT 1 FROM minute_template_revs WHERE template_id = ? AND rev = ?)`)
      .bind(row.id, rev, sets.name ?? row.name, sets.body_json ?? row.body_json, clip(note, TEMPLATE_LIMITS.note), user.id, t, row.id, base, row.id, rev),
    env.DB.prepare(`UPDATE minute_templates SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE id = ? AND rev = ?`).bind(...cols.map(c => sets[c]), row.id, base),
  ]);
  return !!(out && out[1] && out[1].meta && out[1].meta.changes);
}
const CONFLICT_MSG = '這個範本已經被別人改過，請重新整理後再改';

/** /templates、/templates/:id、/templates/:id/share|unshare|archive */
/** 1.28.1：範本名稱比對（去頭尾空白、連續空白當一個、不分大小寫與全半形空白） */
export const normName = n => String(n || '').replace(/[\s\u3000]+/g, ' ').trim().toLowerCase();
async function nameTaken(env, ownerId, name, exceptId) {
  const want = normName(name); if (!want) return false;
  const { results } = await env.DB.prepare(`SELECT id, name FROM minute_templates WHERE owner_id = ? AND status = 'active' AND id != ?`).bind(ownerId, exceptId || '').all();
  return (results || []).some(r => normName(r.name) === want);
}
const dupName = name => err(`你已經有一個叫「${String(name).trim()}」的範本，請換個名稱（例如加上地區、會議種類或年份）。`, 409, { code: 'duplicate_name' });

export async function handleTemplates(req, env, user) {
  const path = new URL(req.url).pathname;
  if (path !== '/templates' && !path.startsWith('/templates/')) return null;
  const denied = needApproved(user);
  if (denied) return denied;
  await ensureSeeds(env);
  const bits = path.split('/').filter(Boolean);

  if (bits.length === 1 && req.method === 'GET') {
    const { results } = await env.DB.prepare(`${SELECT} WHERE t.status = 'active' AND (t.owner_id = ? OR t.scope = 'official' OR (t.scope = 'shared' AND t.share_status = 'approved')) ${ORDER} LIMIT 300`).bind(user.id).all();
    return json({ templates: (results || []).map(r => presentTemplate(r, user)) });
  }
  if (bits.length === 1 && req.method === 'POST') {
    const b = await readJson(req);
    const s = sanitizeTemplate(b);
    if (s.error) return err(s.error);
    const official = b.scope === 'official';
    if (official && !isAdmin(user)) return err('只有管理者可以建立官方範本', 403);
    const { n } = await env.DB.prepare(`SELECT COUNT(*) AS n FROM minute_templates WHERE owner_id = ? AND status = 'active'`).bind(user.id).first();
    if (!official && n >= TEMPLATE_LIMITS.perUser) return err(`每人最多 ${TEMPLATE_LIMITS.perUser} 個範本`);
    if (await nameTaken(env, user.id, s.fields.name, '')) return dupName(s.fields.name);
    const id = rid(), t = now(), f = s.fields;
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO minute_templates (id, owner_id, scope, share_status, status, name, category, description, body_json, rev, created_at, updated_at, updated_by)
        VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, 1, ?, ?, ?)`).bind(id, user.id, official ? 'official' : 'own', official ? 'approved' : 'none', f.name, f.category, f.description, f.body_json, t, t, user.id),
      env.DB.prepare(`INSERT INTO minute_template_revs (template_id, rev, name, body_json, note, created_by, created_at) VALUES (?, 1, ?, ?, '建立', ?, ?)`).bind(id, f.name, f.body_json, user.id, t),
    ]);
    return json({ template: presentTemplate(await getRow(env, id), user) });
  }

  const row = bits.length >= 2 ? await getRow(env, bits[1]) : null;
  if (!row || !canUseTemplate(user, row)) return err('找不到這個範本', 404);

  // 範例全文只有擁有者與管理者看得到；其他可以用這個範本的人（共用、官方）只拿到份數，
  // 產生記錄時由後端把範例放進提示詞（injectTemplateExamples），原文不會回給他們。
  if (bits[2] === 'examples') {
    if (!canEditTemplate(user, row)) {
      if (bits.length === 3 && req.method === 'GET') {
        // 1.27.0：擁有者沒打開「共用時也參考範例」時，其他人產生記錄不參考範例（份數回 0，前台就不會送記號）
        if (!examplesSharedFor(user, row)) return json({ examples: [], hidden: true, count: 0, shared: false });
        const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM minute_examples WHERE template_id = ?').bind(row.id).first();
        return json({ examples: [], hidden: true, count: Number(c && c.n) || 0, shared: true });
      }
      return err('找不到', 404);
    }
    const present = x => ({ id:x.id, meetingId:x.meeting_id, source:x.source, title:x.title, meetDate:x.meet_date, text:x.text, chars:x.text.length, pinned:!!x.pinned, createdAt:x.created_at, updatedAt:x.updated_at });
    if (bits.length === 3 && req.method === 'GET') {
      const { results } = await env.DB.prepare('SELECT * FROM minute_examples WHERE template_id = ? ORDER BY updated_at DESC LIMIT 50').bind(row.id).all();
      return json({ examples: (results || []).map(present) });
    }
    if (bits.length === 3 && req.method === 'POST') {
      const b = await readJson(req), text = String(b.text || '').trim(), title = String(b.title || '').trim(), date = String(b.meetDate || '').trim(), meeting = String(b.meetingId || '').trim();
      if (!text) return err('請填定稿文字');
      if (text.length > 30000) return err('定稿文字最多 30000 字');
      if (title.length > 120) return err('標題最多 120 字');
      if (date.length > 20) return err('日期最多 20 字');
      if (meeting.length > 80 || (meeting && !/^[\w.:-]+$/.test(meeting))) return err('會議編號格式不對');
      const old = meeting ? await env.DB.prepare('SELECT * FROM minute_examples WHERE template_id = ? AND meeting_id = ?').bind(row.id, meeting).first() : null;
      if (!old) { const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM minute_examples WHERE template_id = ?').bind(row.id).first(); if (count.n >= 50) return err('每個範本最多 50 份範例'); }
      const id = old?.id || 'mx-' + [...crypto.getRandomValues(new Uint8Array(12))].map(v => v.toString(16).padStart(2, '0')).join(''), t = now();
      if (old) await env.DB.prepare('UPDATE minute_examples SET owner_id = ?, source = ?, title = ?, meet_date = ?, text = ?, updated_at = ? WHERE id = ?').bind(user.id, clip(b.source || 'final', 40), title, date, text, t, id).run();
      else await env.DB.prepare('INSERT INTO minute_examples (id, template_id, owner_id, meeting_id, source, title, meet_date, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, row.id, user.id, meeting, clip(b.source || 'final', 40), title, date, text, t, t).run();
      const example = await env.DB.prepare('SELECT * FROM minute_examples WHERE id = ?').bind(id).first();
      return json({ example: present(example), replaced: !!old });
    }
    if (bits.length >= 4) {
      const example = await env.DB.prepare('SELECT * FROM minute_examples WHERE template_id = ? AND id = ?').bind(row.id, bits[3]).first();
      if (!example) return err('找不到範例', 404);
      if (bits.length === 4 && req.method === 'DELETE') { await env.DB.prepare('DELETE FROM minute_examples WHERE id = ?').bind(example.id).run(); return json({ ok:true }); }
      if (bits.length === 5 && bits[4] === 'pin' && req.method === 'POST') { const b = await readJson(req); if (typeof b.pinned !== 'boolean') return err('釘選狀態格式不對'); await env.DB.prepare('UPDATE minute_examples SET pinned = ?, updated_at = ? WHERE id = ?').bind(b.pinned ? 1 : 0, now(), example.id).run(); return json({ example: present(await env.DB.prepare('SELECT * FROM minute_examples WHERE id = ?').bind(example.id).first()) }); }
    }
    return err('找不到', 404);
  }
  if (bits[2] === 'revs' && req.method === 'GET') {
    // 1.26.1：版本清單（含舊名稱、修改備註）也只給建立者與管理者；共用範本的其他使用者看不到改名前的私人名稱與備註
    if (bits.length === 3) { if (!canEditTemplate(user, row)) return err('只有建立者或管理者可以查看版本紀錄', 403); const { results } = await env.DB.prepare('SELECT rev, name, note, created_by, created_at FROM minute_template_revs WHERE template_id = ? ORDER BY rev DESC').bind(row.id).all(); return json({ revs:(results || []).map(r => ({rev:r.rev, name:r.name, note:r.note, createdBy:r.created_by, createdAt:r.created_at})) }); }
    if (bits.length === 4) { if (!canEditTemplate(user, row)) return err('只有建立者或管理者可以查看內容', 403); const r = await env.DB.prepare('SELECT * FROM minute_template_revs WHERE template_id = ? AND rev = ?').bind(row.id, Number(bits[3])).first(); if (!r) return err('找不到版本', 404); return json({ rev:{rev:r.rev, name:r.name, note:r.note, body:parseBody(r.body_json), createdAt:r.created_at} }); }
  }
  if (bits.length === 3 && bits[2] === 'revert' && req.method === 'POST') {
    if (!canEditTemplate(user, row)) return err('只有建立者或管理者可以修改這個範本', 403);
    const b = await readJson(req);
    if (Number.isInteger(b.currentRev) && b.currentRev !== Number(row.rev)) return err('這個範本已經被別人改過，請重新整理後再改', 409, {code:'conflict'});
    const old = await env.DB.prepare('SELECT * FROM minute_template_revs WHERE template_id = ? AND rev = ?').bind(row.id, Number(b.rev)).first();
    if (!old) return err('找不到版本', 404);
    // 1.29.0：退回會連名稱一起還原；舊名稱跟自己另一個使用中的範本同名就擋下（建立、改名本來就擋）
    if (normName(old.name) !== normName(row.name) && await nameTaken(env, row.owner_id, old.name, row.id)) {
      return err(`第 ${old.rev} 版的名稱是「${String(old.name).trim()}」，你已經有另一個範本叫這個名稱，所以不能退回這一版。請先把另一個範本改名或封存，再退回。`, 409, { code: 'duplicate_name' });
    }
    const extra = row.scope === 'shared' && !isAdmin(user) ? { share_status:'pending', share_note:'' } : {};
    if (!await writeRev(env, row, {name:old.name, body_json:old.body_json}, user, `退回第 ${old.rev} 版`, extra)) return err(CONFLICT_MSG, 409, {code:'conflict'});
    return json({template:presentTemplate(await getRow(env, row.id), user)});
  }
  if (bits.length === 2 && req.method === 'GET') return json({ template: presentTemplate(row, user) });
  if (bits.length === 2 && req.method === 'PUT') {
    if (!canEditTemplate(user, row)) return err('只有建立者或管理者可以修改這個範本', 403);
    const b = await readJson(req);
    const s = sanitizeTemplate(b, { partial: true });
    if (s.error) return err(s.error);
    if (!Object.keys(s.fields).length) return err('沒有要修改的內容');
    if (Number.isInteger(b.rev) && b.rev !== Number(row.rev)) return err('這個範本已經被別人改過，請重新整理後再改', 409, { code: 'conflict' });
    // 1.28.1：改名時不能跟自己（範本擁有者）其他範本同名；名稱沒變就不檢查（既有的同名範本照舊能存）
    if (s.fields.name != null && normName(s.fields.name) !== normName(row.name) && await nameTaken(env, row.owner_id, s.fields.name, row.id)) return dupName(s.fields.name);
    // 共用範本被建立者（非管理者）修改：要重新核准，核准前別人看不到新版
    const extra = row.scope === 'shared' && !isAdmin(user) ? { share_status: 'pending', share_note: '' } : {};
    if (!await writeRev(env, row, s.fields, user, b.note || '修改', extra)) return err(CONFLICT_MSG, 409, { code: 'conflict' });
    return json({ template: presentTemplate(await getRow(env, row.id), user) });
  }
  if (bits.length === 3 && req.method === 'POST') {
    const act = bits[2];
    const b = await readJson(req);
    if (act === 'share') {
      if (row.owner_id !== user.id && !isAdmin(user)) return err('只有建立者可以申請共用', 403);
      if (row.scope === 'official') return err('官方範本本來就給所有人使用');
      const auto = isAdmin(user);
      await env.DB.prepare(`UPDATE minute_templates SET scope = 'shared', share_status = ?, share_note = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?`)
        .bind(auto ? 'approved' : 'pending', clip(b.note, TEMPLATE_LIMITS.note), auto ? user.id : '', auto ? now() : 0, now(), row.id).run();
      return json({ template: presentTemplate(await getRow(env, row.id), user) });
    }
    if (act === 'share-examples') {
      // 1.27.0：「共用時也參考範例」開關，只有建立者或管理者能改；不建立新版本、不需要重新核准
      if (!canEditTemplate(user, row)) return err('只有建立者或管理者可以改這個設定', 403);
      if (typeof b.on !== 'boolean') return err('請指定要打開或關閉');
      await env.DB.prepare('UPDATE minute_templates SET share_examples = ? WHERE id = ?').bind(b.on ? 1 : 0, row.id).run();
      return json({ template: presentTemplate(await getRow(env, row.id), user) });
    }
    if (act === 'unshare') {
      if (row.owner_id !== user.id && !isAdmin(user)) return err('只有建立者或管理者可以取消共用', 403);
      if (row.scope === 'official') return err('官方範本不能取消共用');
      await env.DB.prepare(`UPDATE minute_templates SET scope = 'own', share_status = 'none', updated_at = ? WHERE id = ?`).bind(now(), row.id).run();
      return json({ template: presentTemplate(await getRow(env, row.id), user) });
    }
    if (act === 'archive') {
      if (!canEditTemplate(user, row)) return err('只有建立者或管理者可以封存這個範本', 403);
      // 封存範本時保留範例。
      await env.DB.prepare(`UPDATE minute_templates SET status = 'archived', updated_at = ?, updated_by = ? WHERE id = ?`).bind(now(), user.id, row.id).run();
      return json({ ok: true });
    }
  }
  return err('找不到', 404);
}

/** /admin/templates（列出等待核准的共用申請）、/admin/templates/:id/review（核准或退回） */
export async function handleAdminTemplates(req, env, user) {
  const url = new URL(req.url);
  const path = url.pathname;
  if (path !== '/admin/templates' && !path.startsWith('/admin/templates/')) return null;
  if (!isAdmin(user)) return err('只有管理者可以使用', 403);
  await ensureSeeds(env);
  const bits = path.split('/').filter(Boolean);
  if (bits.length === 2 && req.method === 'GET') {
    const st = url.searchParams.get('status') || 'pending';
    const where = st === 'all' ? `t.status = 'active'` : `t.scope = 'shared' AND t.share_status = 'pending' AND t.status = 'active'`;
    const { results } = await env.DB.prepare(`${SELECT} WHERE ${where} ${ORDER} LIMIT 300`).all();
    return json({ templates: (results || []).map(r => presentTemplate(r, user)) });
  }
  if (bits.length === 4 && bits[3] === 'review' && req.method === 'POST') {
    const row = await getRow(env, bits[2]);
    if (!row) return err('找不到這個範本', 404);
    if (row.scope !== 'shared' || row.share_status !== 'pending') return err('這個範本沒有在等待核准');
    const b = await readJson(req);
    const ok = !!b.approve;
    // 1.26.1：核准的是管理者看過的那一版（b.rev）；看的時候建立者又改了，就回 409 請重新看（以前會核准到沒看過的新版）
    if (Number.isInteger(b.rev) && b.rev !== Number(row.rev)) return err('建立者在你審核時又改過這個範本，請重新整理後再看一次', 409, { code: 'conflict' });
    const r = await env.DB.prepare(`UPDATE minute_templates SET scope = ?, share_status = ?, share_note = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND rev = ? AND share_status = 'pending'`)
      .bind(ok ? 'shared' : 'own', ok ? 'approved' : 'rejected', clip(b.note, TEMPLATE_LIMITS.note), user.id, now(), now(), row.id, Number(row.rev)).run();
    if (!(r && r.meta && r.meta.changes)) return err('建立者在你審核時又改過這個範本，請重新整理後再看一次', 409, { code: 'conflict' });
    return json({ template: presentTemplate(await getRow(env, row.id), user) });
  }
  return err('找不到', 404);
}


/** 1.27.0：這個人產生記錄時能不能參考這個範本的定稿範例：擁有者、管理者一定可以；其他人要擁有者打開「共用時也參考範例」 */
export function examplesSharedFor(user, row) {
  if (!user || !row) return false;
  if (canEditTemplate(user, row)) return true;
  return !!Number(row.share_examples || 0);
}

/** 把 AI 轉送請求裏的 [[RT_EXAMPLES:tpl-…]] 換成這個範本的定稿範例（最多 3 份、合計 1.2 萬字）。
 *  只在使用者能用這個範本時才放；不能用或沒有範例就換成空字串。body 是 JSON 文字；回傳新的 JSON 文字（沒有記號就原樣回傳）。 */
export async function injectTemplateExamples(env, user, bodyText) {
  const text = String(bodyText || '');
  if (!text.includes('[[RT_EXAMPLES:')) return text;
  let data;
  try { data = JSON.parse(text); } catch { return text.replace(EXAMPLES_MARKER_RE, ''); }
  const strings = [];
  const walk = v => { if (typeof v === 'string') strings.push(v); else if (v && typeof v === 'object') for (const k in v) walk(v[k]); };
  walk(data);
  const ids = [...new Set(strings.flatMap(x => [...x.matchAll(EXAMPLES_MARKER_RE)].map(m => m[1])))].slice(0, 1);
  const query = strings.join('\n').replace(EXAMPLES_MARKER_RE, '');
  const sections = {};
  for (const id of ids) {
    let out = '';
    try {
      const row = await getRow(env, id);
      if (row && canUseTemplate(user, row) && examplesSharedFor(user, row)) {
        const { results } = await env.DB.prepare('SELECT id, title, meet_date, text, pinned, updated_at FROM minute_examples WHERE template_id = ? ORDER BY updated_at DESC LIMIT 50').bind(row.id).all();
        const list = (results || []).map(x => ({ id: x.id, title: x.title, meetDate: x.meet_date, text: x.text, pinned: !!x.pinned, updatedAt: x.updated_at }));
        const body = parseBody(row.body_json);
        out = examplesSection(pickExamples(list, query, { sections: Array.isArray(body.standingSections) ? body.standingSections : [] }));
      }
    } catch { out = ''; }
    sections[id] = out;
  }
  const swap = v => {
    if (typeof v === 'string') return v.replace(EXAMPLES_MARKER_RE, (_, id) => sections[id] || '');
    if (Array.isArray(v)) return v.map(swap);
    if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = swap(v[k]); return o; }
    return v;
  };
  return JSON.stringify(swap(data));
}
