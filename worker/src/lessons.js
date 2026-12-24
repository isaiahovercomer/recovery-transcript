// 翻譯學習（1.35.0）：拿「目標語言的口譯逐字稿」和 AI 譯文比對，學到的差異先放「待確認」，
// 管理者在後台一筆一筆選擇哪個版本比較好；確認後才會變成規則（術語或寫法），之後的翻譯自動帶上。
// 瀏覽器端用自己選的模型做比對（和翻譯同一套 AI 管道），這裏只負責存、列、確認、提供規則。
// 資料表用 CREATE TABLE IF NOT EXISTS 在第一次用到時建立（不需要手動跑 migration）。
import { json, err } from './http.js';
import { rulesNotes } from '../../js/translate-learn.js';
export { rulesNotes };

export const LESSON_STATUS = ['pending', 'approved', 'rejected'];
const MAX_PER_POST = 60;
const MAX_TEXT = 1200;
export const GLOSSARY_SENT = 80;   // 一次翻譯最多帶幾筆術語
export const STYLE_SENT = 25;      // 一次翻譯最多帶幾條寫法規則
const RULE_MAX = 200;
const MAX_PENDING = 500;   // 待確認累積上限，避免被灌爆

let ready = null;
export function ensureLessonTables(env) {
  if (!ready) {
    ready = (async () => {
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS translate_lessons (
        id INTEGER PRIMARY KEY AUTOINCREMENT, hash TEXT UNIQUE, dir TEXT NOT NULL, src TEXT, ai_text TEXT, interp_text TEXT,
        better TEXT, reason TEXT, term_from TEXT, term_to TEXT, style_text TEXT,
        status TEXT NOT NULL DEFAULT 'pending', choice TEXT, final_text TEXT, rule_id INTEGER,
        meeting_id TEXT, user_id INTEGER, created_at INTEGER NOT NULL, decided_at INTEGER, decided_by INTEGER)`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS translate_rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT, dir TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1, lesson_id INTEGER, created_at INTEGER NOT NULL)`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS translate_review_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, user_id TEXT, user_name TEXT, action TEXT NOT NULL,
        lesson_id INTEGER, rule_id INTEGER, detail TEXT)`).run();
      for (const col of ['created_by TEXT', 'created_by_name TEXT', 'changed_by TEXT', 'changed_by_name TEXT', 'changed_at INTEGER']) {
        try { await env.DB.prepare(`ALTER TABLE translate_rules ADD COLUMN ${col}`).run(); } catch { /* 已經有了 */ }
      }
      try { await env.DB.prepare('ALTER TABLE translate_lessons ADD COLUMN decided_by_name TEXT').run(); } catch { /* 已經有了 */ }
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS translate_reviewers (user_id TEXT PRIMARY KEY, added_at INTEGER NOT NULL)').run();
    })().catch(e => { ready = null; throw e; });
  }
  return ready;
}

/** 0.47.9：每一次確認、開關、刪除規則都記下是哪個帳號、什麼時候（稽核紀錄，刪掉規則後也查得到） */
const who = u => ({ id: u && u.id != null ? String(u.id) : null, name: clip(u && (u.name || u.email) || (u && u.id) || '', 80) });
async function logReview(env, user, action, lessonId, ruleId, detail) {
  const w = who(user);
  try { await env.DB.prepare('INSERT INTO translate_review_log (at, user_id, user_name, action, lesson_id, rule_id, detail) VALUES (?,?,?,?,?,?,?)').bind(Date.now(), w.id, w.name, action, lessonId || null, ruleId || null, clip(detail, 400)).run(); } catch { /* 紀錄失敗不影響確認 */ }
}

const clip = (s, n = MAX_TEXT) => String(s == null ? '' : s).trim().slice(0, n);
const okDir = d => (d === 'en2zh' || d === 'zh2en') ? d : '';

async function sha(s) {
  const b = new TextEncoder().encode(s);
  const h = await crypto.subtle.digest('SHA-256', b);
  return [...new Uint8Array(h)].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('');
}

/** 0.47.9：管理者或「協作確認者」（管理者在後台勾選的已核准使用者）可以在前台確認差異、管理規則 */
export async function isReviewer(env, user) {
  if (!user || user.status !== 'approved') return false;
  if (user.role === 'admin') return true;
  try {
    await ensureLessonTables(env);
    return !!(await env.DB.prepare('SELECT 1 x FROM translate_reviewers WHERE user_id = ?').bind(String(user.id)).first());
  } catch { return false; }
}

/** 管理者：列出已核准的使用者與誰是確認者；設定／取消確認者 */
export async function listReviewers(env) {
  await ensureLessonTables(env);
  const users = (await env.DB.prepare("SELECT id, name, picture, role FROM users WHERE status = 'approved' ORDER BY name").all()).results || [];
  const on = new Set(((await env.DB.prepare('SELECT user_id FROM translate_reviewers').all()).results || []).map(r => String(r.user_id)));
  return json({ users: users.map(u => ({ id: u.id, name: u.name, picture: u.picture, admin: u.role === 'admin', reviewer: on.has(String(u.id)) })) });
}
export async function setReviewer(env, b, user) {
  await ensureLessonTables(env);
  const id = String(b && b.userId || '').slice(0, 80);
  if (!id) return err('缺少使用者', 400);
  const u = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND status = 'approved'").bind(id).first();
  if (!u) return err('找不到這位已核准的使用者', 404);
  await logReview(env, user, b.on ? 'reviewer-add' : 'reviewer-remove', null, null, id);
  if (b.on) await env.DB.prepare('INSERT OR IGNORE INTO translate_reviewers (user_id, added_at) VALUES (?, ?)').bind(id, Date.now()).run();
  else await env.DB.prepare('DELETE FROM translate_reviewers WHERE user_id = ?').bind(id).run();
  return json({ ok: true });
}

/** 一般使用者：送出比對學到的差異（只會進「待確認」，不會直接影響任何翻譯） */
export async function submitLessons(env, user, b) {
  await ensureLessonTables(env);
  const dir = okDir(b && b.dir);
  if (!dir) return err('方向不對', 400);
  const list = Array.isArray(b.lessons) ? b.lessons.slice(0, MAX_PER_POST) : [];
  const pend = await env.DB.prepare("SELECT COUNT(*) n FROM translate_lessons WHERE status = 'pending'").first();
  if (pend && pend.n >= MAX_PENDING) return err('待確認的差異已經很多了，請等管理者處理後再送', 429);
  let added = 0, dup = 0;
  for (const x of list) {
    const ai = clip(x.ai), interp = clip(x.interp);
    if (!ai || !interp || ai === interp) continue;
    const hash = await sha([dir, clip(x.src, 400), ai, interp].join('\u0001'));
    const better = ['interp', 'ai', 'both'].includes(x.better) ? x.better : 'interp';
    const r = await env.DB.prepare(`INSERT OR IGNORE INTO translate_lessons
      (hash, dir, src, ai_text, interp_text, better, reason, term_from, term_to, style_text, meeting_id, user_id, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(hash, dir, clip(x.src), ai, interp, better, clip(x.reason, 400), clip(x.term_from, 80), clip(x.term_to, 80), clip(x.style, RULE_MAX), clip(b.meetingId, 80), user ? user.id : null, Date.now()).run();
    if (r.meta && r.meta.changes) added++; else dup++;
  }
  return json({ ok: true, added, duplicate: dup });
}

/** 管理者：列出差異（預設待確認） */
export async function listLessons(env, url) {
  await ensureLessonTables(env);
  const status = LESSON_STATUS.includes(url.searchParams.get('status')) ? url.searchParams.get('status') : 'pending';
  const dir = okDir(url.searchParams.get('dir'));
  const q = `SELECT id, dir, src, ai_text, interp_text, better, reason, term_from, term_to, style_text, status, choice, final_text, created_at, decided_at, decided_by, decided_by_name FROM translate_lessons WHERE status = ?${dir ? ' AND dir = ?' : ''} ORDER BY id DESC LIMIT 100`;
  const st = env.DB.prepare(q);
  const rows = (await (dir ? st.bind(status, dir) : st.bind(status)).all()).results || [];
  const counts = {};
  for (const r of (await env.DB.prepare('SELECT status, COUNT(*) n FROM translate_lessons GROUP BY status').all()).results || []) counts[r.status] = r.n;
  return json({ lessons: rows, counts });
}

/**
 * 管理者確認一筆：
 *   choice：'ai'（AI 譯文比較好，不加規則）、'interp'（口譯版本比較好）、'custom'（自己改，final_text）、'skip'（略過、不採用）
 *   addAs：'glossary'（術語 term_from＝term_to）、'style'（一條寫法規則 text）、'none'
 */
export async function decideLesson(env, admin, b) {
  await ensureLessonTables(env);
  const id = b && b.id | 0;
  const les = id ? await env.DB.prepare('SELECT * FROM translate_lessons WHERE id = ?').bind(id).first() : null;
  if (!les) return err('找不到這一筆', 404);
  if (les.status !== 'pending') return err('這一筆已經處理過了', 409);
  const choice = ['ai', 'interp', 'custom', 'skip'].includes(b.choice) ? b.choice : '';
  if (!choice) return err('請選擇採用哪一個版本', 400);
  const addAs = ['glossary', 'style', 'none'].includes(b.addAs) ? b.addAs : 'none';
  let ruleId = null, final = choice === 'ai' ? les.ai_text : choice === 'interp' ? les.interp_text : choice === 'custom' ? clip(b.final_text) : '';
  if (choice === 'custom' && !final) return err('請填寫你要採用的寫法', 400);
  if (choice !== 'skip' && addAs !== 'none') {
    let text = '';
    if (addAs === 'glossary') {
      const from = clip(b.term_from, 80), to = clip(b.term_to, 80);
      if (!from || !to) return err('術語要填「原詞」和「譯法」', 400);
      text = `${from}＝${to}`;
    } else {
      text = clip(b.text, RULE_MAX);
      if (!text) return err('請填寫規則內容', 400);
    }
    const dupe = await env.DB.prepare('SELECT id FROM translate_rules WHERE dir = ? AND kind = ? AND text = ?').bind(les.dir, addAs, text).first();
    if (dupe) ruleId = dupe.id;
    else {
      const r = await env.DB.prepare('INSERT INTO translate_rules (dir, kind, text, enabled, lesson_id, created_at, created_by, created_by_name) VALUES (?,?,?,1,?,?,?,?)').bind(les.dir, addAs, text, id, Date.now(), who(admin).id, who(admin).name).run();
      ruleId = (r.meta && r.meta.last_row_id) || null;
    }
  }
  const status = choice === 'skip' || choice === 'ai' ? (choice === 'skip' ? 'rejected' : 'approved') : 'approved';
  await env.DB.prepare('UPDATE translate_lessons SET status = ?, choice = ?, final_text = ?, rule_id = ?, decided_at = ?, decided_by = ?, decided_by_name = ? WHERE id = ?')
    .bind(status, choice, final, ruleId, Date.now(), who(admin).id, who(admin).name, id).run();
  await logReview(env, admin, 'decide:' + choice, id, ruleId, (final || '').slice(0, 200));
  return json({ ok: true, ruleId });
}

export async function listRules(env, url) {
  await ensureLessonTables(env);
  const rows = (await env.DB.prepare('SELECT id, dir, kind, text, enabled, lesson_id, created_at, created_by_name, changed_by_name, changed_at FROM translate_rules ORDER BY id DESC LIMIT 300').all()).results || [];
  return json({ rules: rows });
}

export async function toggleRule(env, b, user) {
  await ensureLessonTables(env);
  const id = b && b.id | 0;
  if (!id) return err('缺少規則編號', 400);
  const old = await env.DB.prepare('SELECT text, dir, kind FROM translate_rules WHERE id = ?').bind(id).first();
  if (b.remove) await env.DB.prepare('DELETE FROM translate_rules WHERE id = ?').bind(id).run();
  else await env.DB.prepare('UPDATE translate_rules SET enabled = ?, changed_by = ?, changed_by_name = ?, changed_at = ? WHERE id = ?').bind(b.enabled ? 1 : 0, who(user).id, who(user).name, Date.now(), id).run();
  await logReview(env, user, b.remove ? 'rule-delete' : (b.enabled ? 'rule-on' : 'rule-off'), null, id, old ? `${old.dir}/${old.kind}：${old.text}` : '');
  return json({ ok: true });
}

/** 已啟用的規則（術語、寫法），數量有上限，新的優先 */
export async function activeRules(env, dir) {
  try {
    await ensureLessonTables(env);
    const rows = (await env.DB.prepare('SELECT kind, text FROM translate_rules WHERE dir = ? AND enabled = 1 ORDER BY id DESC LIMIT 200').bind(dir).all()).results || [];
    return {
      glossary: rows.filter(r => r.kind === 'glossary').slice(0, GLOSSARY_SENT).map(r => r.text),
      style: rows.filter(r => r.kind === 'style').slice(0, STYLE_SENT).map(r => r.text),
    };
  } catch { return { glossary: [], style: [] }; }
}

/** 路由：回傳 Response，不是這一類路徑就回傳 null */
export async function handleLessons(req, env, user, path, url, b) {
  if ((path === '/translate/lessons' || path === '/translate/rules') && (!user || user.status !== 'approved')) return err('帳號尚未核准', 403);
  if (path === '/translate/lessons' && req.method === 'POST') return submitLessons(env, user, b || {});
  if (path === '/translate/rules' && req.method === 'GET') {
    const dir = okDir(url.searchParams.get('dir'));
    if (!dir) return err('方向不對', 400);
    return json(await activeRules(env, dir));
  }
  if (path === '/admin/review-log' && req.method === 'GET') {
    if (!(await isReviewer(env, user))) return err('只有管理者或被指定的確認者可以使用', 403);
    await ensureLessonTables(env);
    return json({ log: (await env.DB.prepare('SELECT at, user_name, action, lesson_id, rule_id, detail FROM translate_review_log ORDER BY id DESC LIMIT 200').all()).results || [] });
  }
  if (path === '/admin/lesson-reviewers') {
    if (!user || user.role !== 'admin' || user.status !== 'approved') return err('只有管理者可以使用', 403);
    if (req.method === 'GET') return listReviewers(env);
    if (req.method === 'POST') return setReviewer(env, b || {}, user);
  }
  if (path.startsWith('/admin/lessons') || path.startsWith('/admin/rules')) {
    if (!(await isReviewer(env, user))) return err('只有管理者或被指定的確認者可以使用', 403);
    if (path === '/admin/lessons' && req.method === 'GET') return listLessons(env, url);
    if (path === '/admin/lessons/decide' && req.method === 'POST') return decideLesson(env, user, b || {});
    if (path === '/admin/rules' && req.method === 'GET') return listRules(env, url);
    if (path === '/admin/rules' && req.method === 'POST') return toggleRule(env, b || {}, user);
  }
  return null;
}
