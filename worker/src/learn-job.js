// 0.47.7 / 1.37.0：翻譯學習改成「先上傳、後端慢慢辨識與比對」——手機把口譯錄音上傳到後端就可以離開網頁。
// 流程：POST /translate/learn-jobs（登記＋開分段上傳）→ PUT …/part?part=n（8MB 一段）→ POST …/complete（合併、排進背景）
//   → Durable Object 的 alarm 跑 runLearnJob：① 錄音切 10 分鐘一段，逐段辨識（Scribe → Deepgram → Cloudflare，記帳照正式流程）
//   ② 用譯文逐塊比對、請 AI 判斷「口譯明顯更好」的地方 ③ 存成待確認差異（管理者在後台一筆一筆確認，和以前相同）。
// 每做完一小步就存進 D1，中途被打斷（部署、逾時）會從斷點接著做；做完就把錄音從雲端刪掉。
import { json, err } from './http.js';
import { kick } from './jobs.js';
import { makeAI } from './pipeline.js';
import { r2Source } from './seg-audio.js';
import { probeAudio, sliceAudio } from '../../js/audio-slice.js';
import { sttChain, billSeconds } from './stt-proxy.js';
import { pairChunks, pairBlocks, judgePrompt, cleanLessons } from '../../js/translate-learn.js';
import { boostPrompt, boostInput, cleanBoost, secondTimeOf } from '../../js/boost.js';
import { normalizeChinese, loadOpenCC, textLang } from '../../js/text.js';
import { canRead } from './meetings.js';
import { cutSegment } from './seg-audio.js';
import { submitLessons } from './lessons.js';

export const LEARN_PART = 8 * 1024 * 1024;
export const LEARN_MAX_BYTES = 300 * 1024 * 1024;
export const LEARN_TEXT_MAX = 600000;
export const LEARN_SEG_SEC = 600;
const MAX_ACTIVE = 4;
const MAX_LESSONS = 300;
const BUDGET_MS = 8 * 60 * 1000;
const now = () => Date.now();
const rid = (n = 12) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const E = (m, o = {}) => Object.assign(new Error(m), o);
const okDir = d => (d === 'en2zh' || d === 'zh2en') ? d : isBoost(d) ? d : '';
// 1.43.0：同一張表也放「第二份錄音補強」的工作：dir＝same（同語言的另一份錄音）或 interp（口譯）。
// src_text 是 JSON { lang: 第二份錄音的語言, terms, main: { meetingId, fileId }, blocks: [{ seg, a, o }] }；做完結果留在 lessons，錄音留到工作清掉為止（7 天），才能回聽。
const isBoost = d => d === 'same' || d === 'interp';
const BOOST_BLOCKS = 400;
function readBoost(text) {
  let j = null; try { j = JSON.parse(text); } catch { return null; }
  const blocks = (Array.isArray(j && j.blocks) ? j.blocks : []).filter(b => b && Number.isInteger(b.seg) && b.seg >= 0 && b.seg < 400 && String(b.a || '').trim())
    .slice(0, BOOST_BLOCKS).map(b => ({ seg: b.seg, a: String(b.a).slice(0, 4000), ...(b.o ? { o: String(b.o).slice(0, 6000) } : {}) }));
  if (!blocks.length || (j.lang !== 'zh' && j.lang !== 'en')) return null;
  const m = j.main || {};
  return { lang: j.lang, terms: (Array.isArray(j.terms) ? j.terms : []).map(x => String(x).slice(0, 40)).slice(0, 100), main: { meetingId: String(m.meetingId || '').slice(0, 80), fileId: String(m.fileId || '').slice(0, 80) }, blocks };
}
const CLIP_SEC = 20;
/** 回聽：which=main 主錄音、其餘＝第二份；t 前 5 秒起、約 20 秒的一小段 */
async function clipOf(env, user, row, url) {
  if (!isBoost(row.dir)) return err('這個工作不能回聽', 400);
  const start = Math.max(0, (Number(url.searchParams.get('t')) || 0) - 5);
  try {
    let out;
    if (url.searchParams.get('which') === 'main') {
      const m = (readBoost(row.src_text) || {}).main || {};
      const f = m.fileId ? await env.DB.prepare('SELECT * FROM meeting_files WHERE id = ? AND meeting_id = ?').bind(m.fileId, m.meetingId).first() : null;
      const mt = f ? await env.DB.prepare('SELECT * FROM meetings WHERE id = ?').bind(f.meeting_id).first() : null;
      if (!mt || !canRead(user, mt)) return err('找不到主錄音的雲端原檔', 404);
      out = await cutSegment(env, m.fileId, start, CLIP_SEC);
    } else {
      const src = r2Source(env, row.r2_key, row.size), info = await probeAudio(src);
      if (!info || !info.sliceable) return err('這個格式不能只播一小段', 415);
      out = await sliceAudio(src, info, Math.min(start, Math.max(0, info.duration - CLIP_SEC)), CLIP_SEC);
    }
    return new Response(out.bytes, { headers: { 'content-type': out.mime || 'audio/mpeg', 'cache-control': 'private, max-age=3600' } });
  } catch (e) { return err('取不到這一段聲音：' + String(e && e.message || e).slice(0, 160), 502); }
}
const EXT_OF = { 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg', 'audio/webm': 'webm', 'audio/aac': 'aac', 'video/mp4': 'mp4' };

const ensured = new WeakSet();
export async function ensureLearnTable(env) {
  if (ensured.has(env.DB)) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS translate_learn_jobs (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, dir TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', mime TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0, r2_key TEXT, r2_upload_id TEXT, parts TEXT NOT NULL DEFAULT '[]',
    src_text TEXT NOT NULL DEFAULT '', meeting_id TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'uploading',
    stage TEXT NOT NULL DEFAULT '', seg_i INTEGER NOT NULL DEFAULT 0, seg_n INTEGER NOT NULL DEFAULT 0,
    stt TEXT NOT NULL DEFAULT '[]', judge_i INTEGER NOT NULL DEFAULT 0, judge_n INTEGER NOT NULL DEFAULT 0,
    lessons TEXT NOT NULL DEFAULT '[]', found INTEGER NOT NULL DEFAULT 0, added INTEGER NOT NULL DEFAULT 0,
    tries INTEGER NOT NULL DEFAULT 0, error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_learn_jobs_user ON translate_learn_jobs(user_id, created_at)').run();
  ensured.add(env.DB);
}

const view = r => ({
  id: r.id, dir: r.dir, name: r.name, size: r.size, status: r.status, stage: r.stage, error: r.error || '',
  segI: r.seg_i, segN: r.seg_n, judgeI: r.judge_i, judgeN: r.judge_n, found: r.found, added: r.added,
  createdAt: r.created_at, updatedAt: r.updated_at,
});

async function setRow(env, id, fields) {
  const keys = Object.keys(fields);
  await env.DB.prepare(`UPDATE translate_learn_jobs SET ${keys.map(k => k + ' = ?').join(', ')}, updated_at = ? WHERE id = ?`)
    .bind(...keys.map(k => fields[k]), now(), id).run();
}

/** /translate/learn-jobs 路由；不是這組路徑回 null */
export async function handleLearnJobs(req, env, user, path, url) {
  if (!path.startsWith('/translate/learn-jobs')) return null;
  if (user.status !== 'approved') return err('等待管理者核准後才能使用', 403);
  if (!env.FILES) return err('後端還沒有設定檔案儲存空間', 503);
  await ensureLearnTable(env);
  const bits = path.split('/').filter(Boolean);   // translate, learn-jobs, :id, action
  const id = bits[2] || '';

  if (!id) {
    if (req.method === 'GET') {
      // 0.48.4：依聚會分開——只列這場聚會上傳的（不帶 meeting 就列全部，給舊版畫面用）
      const mid = String(new URL(req.url).searchParams.get('meeting') || '').slice(0, 80);
      const st = env.DB.prepare(`SELECT * FROM translate_learn_jobs WHERE user_id = ? AND status != 'uploading' AND dir ${url.searchParams.get('kind') === 'boost' ? '' : 'NOT '}IN ('same','interp')${mid ? ' AND meeting_id = ?' : ''} ORDER BY created_at DESC LIMIT 8`);
      const { results } = await (mid ? st.bind(user.id, mid) : st.bind(user.id)).all();
      return json({ jobs: (results || []).map(view) });
    }
    if (req.method !== 'POST') return err('不允許的方法', 405);
    let b = {}; try { b = await req.json(); } catch { return err('請求格式不對', 400); }
    const dir = okDir(b.dir);
    if (!dir) return err('方向不對', 400);
    const size = Math.floor(Number(b.size) || 0);
    if (!(size > 0) || size > LEARN_MAX_BYTES) return err(`錄音檔大小要在 1 位元組到 ${LEARN_MAX_BYTES / 1048576}MB 之間`, 413);
    const text = String(b.text || '').trim();
    if (text.length < 20) return err('沒有可以比對的譯文', 400);
    if (text.length > LEARN_TEXT_MAX) return err('文字太長了', 413);
    if (isBoost(dir) && !readBoost(text)) return err('沒有可以比對的逐字稿', 400);
    const act = await env.DB.prepare("SELECT COUNT(*) n FROM translate_learn_jobs WHERE user_id = ? AND status IN ('uploading','queued','running')").bind(user.id).first();
    if (act && act.n >= MAX_ACTIVE) return err('同時進行中的學習太多了，請等前面的做完', 429);
    const name = String(b.name || '口譯錄音').slice(0, 120);
    const mime = String(b.mime || 'audio/mpeg').toLowerCase().split(';')[0].slice(0, 60);
    const jid = 'l' + rid(10);
    const key = `learn/${jid}`;
    const mp = await env.FILES.createMultipartUpload(key, { httpMetadata: { contentType: mime } });
    await env.DB.prepare(`INSERT INTO translate_learn_jobs (id, user_id, dir, name, mime, size, r2_key, r2_upload_id, src_text, meeting_id, status, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?, 'uploading', ?, ?)`).bind(jid, user.id, dir, name, mime, size, key, mp.uploadId, text, String(b.meetingId || '').slice(0, 80), now(), now()).run();
    return json({ id: jid, partSize: LEARN_PART }, 201);
  }

  const row = await env.DB.prepare('SELECT * FROM translate_learn_jobs WHERE id = ? AND user_id = ?').bind(id, user.id).first();
  if (!row) return err('找不到這個學習工作', 404);
  const action = bits[3] || '';

  if (!action) {
    if (req.method === 'GET') {
      let items; if (isBoost(row.dir) && row.status === 'done') { try { items = JSON.parse(row.lessons || '[]'); } catch { items = []; } }
      return json({ ...view(row), ...(items ? { items } : {}) });
    }
    if (req.method === 'DELETE') {
      if (row.status === 'uploading') { try { await env.FILES.resumeMultipartUpload(row.r2_key, row.r2_upload_id).abort(); } catch { /* 已中止 */ } }
      else { try { await env.FILES.delete(row.r2_key); } catch { /* 沒有就算了 */ } }
      await env.DB.prepare('DELETE FROM translate_learn_jobs WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
    return err('不允許的方法', 405);
  }

  if (action === 'clip' && req.method === 'GET') return clipOf(env, user, row, url);

  if (action === 'part' && req.method === 'PUT') {
    if (row.status !== 'uploading') return err('這個工作已經不在上傳中', 409);
    const n = Number(url.searchParams.get('part'));
    const total = Math.ceil(row.size / LEARN_PART);
    if (!Number.isInteger(n) || n < 1 || n > total) return err('片段編號不正確', 400);
    const want = n < total ? LEARN_PART : row.size - LEARN_PART * (total - 1);
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.byteLength !== want) return err('片段大小與檔案不符，請重新上傳', 400, { code: 'part_size' });
    const up = await env.FILES.resumeMultipartUpload(row.r2_key, row.r2_upload_id).uploadPart(n, bytes);
    const cur = await env.DB.prepare('SELECT parts FROM translate_learn_jobs WHERE id = ?').bind(id).first();
    let list = []; try { list = JSON.parse(cur.parts || '[]'); } catch { list = []; }
    list = list.filter(p => p.partNumber !== n); list.push({ partNumber: n, etag: up.etag });
    await setRow(env, id, { parts: JSON.stringify(list) });
    return json({ partNumber: n, received: list.length, total });
  }

  if (action === 'complete' && req.method === 'POST') {
    if (row.status !== 'uploading') return json(view(row));
    const total = Math.ceil(row.size / LEARN_PART);
    let list = []; try { list = JSON.parse(row.parts || '[]'); } catch { list = []; }
    list.sort((a, b) => a.partNumber - b.partNumber);
    if (list.length !== total || list.some((p, i) => p.partNumber !== i + 1)) return err(`還有片段沒傳完（${list.length}／${total}）`, 400);
    try { await env.FILES.resumeMultipartUpload(row.r2_key, row.r2_upload_id).complete(list.map(p => ({ partNumber: p.partNumber, etag: p.etag }))); }
    catch { return err('檔案合併失敗，請重新上傳', 500); }
    await setRow(env, id, { status: 'queued', stage: 'stt', parts: '[]' });
    await kick(env, id);
    return json({ ...view({ ...row, status: 'queued', stage: 'stt' }) });
  }

  if (action === 'retry' && req.method === 'POST') {
    if (row.status !== 'error') return err('這個工作不是失敗狀態', 409);
    await setRow(env, id, { status: 'queued', error: null, tries: 0 });
    await kick(env, id);
    return json({ ok: true });
  }
  return err('找不到', 404);
}

const termsOfDir = () => [];

/** 背景執行（Durable Object alarm，id 以 l 開頭）。回傳 { retryIn } 表示稍後接著做 */
export async function runLearnJob(env, id, deps) {
  await ensureLearnTable(env);
  const row = await env.DB.prepare('SELECT * FROM translate_learn_jobs WHERE id = ?').bind(id).first();
  if (!row || row.status === 'done' || row.status === 'error' || row.status === 'uploading') return {};
  const t0 = now();
  const fail = async msg => { await setRow(env, id, { status: 'error', error: String(msg).slice(0, 400) }); return {}; };
  const user = { id: row.user_id };
  try {
    await setRow(env, id, { status: 'running' });
    /* ① 辨識口譯錄音 */
    let texts = []; try { texts = JSON.parse(row.stt || '[]'); } catch { texts = []; }
    const src = r2Source(env, row.r2_key, row.size);
    const bst = isBoost(row.dir) ? readBoost(row.src_text) : null;
    if (isBoost(row.dir) && !bst) return fail('這個工作的內容壞了，請重新上傳');
    const lang = bst ? bst.lang : row.dir === 'zh2en' ? 'en' : 'zh';
    const what = bst && row.dir === 'same' ? '第二份錄音' : '口譯錄音';
    if (row.stage === 'stt' || !row.stage) {
      let info = null;
      try { info = await probeAudio(src); } catch { info = null; }
      const sliceable = !!(info && info.sliceable && info.duration > LEARN_SEG_SEC * 1.2);
      const n = sliceable ? Math.ceil(info.duration / LEARN_SEG_SEC) : 1;
      if (row.seg_n !== n) await setRow(env, id, { seg_n: n });
      for (let i = texts.length; i < n; i++) {
        if (now() - t0 > BUDGET_MS) return { retryIn: 500 };
        let piece;
        if (sliceable) { const sl = await sliceAudio(src, info, i * LEARN_SEG_SEC, LEARN_SEG_SEC); piece = { bytes: sl.bytes, mime: sl.mime, ext: sl.ext }; }
        else {
          if (row.size > 100 * 1024 * 1024) return fail('這個錄音格式無法切段，檔案又超過 100MB：請轉成 m4a 或 mp3 再上傳。');
          const obj = await env.FILES.get(row.r2_key);
          if (!obj) return fail('雲端的錄音不見了，請重新上傳。');
          piece = { bytes: new Uint8Array(await obj.arrayBuffer()), mime: row.mime, ext: EXT_OF[row.mime] || 'mp3' };
        }
        let out;
        try { out = await sttChain(env, { bytes: piece.bytes, mime: piece.mime, ext: piece.ext, meeting: false, terms: bst ? bst.terms : termsOfDir(), lang }, deps); }
        catch (e) {
          const tries = row.tries + 1;
          if (e && e.retry && tries < 6) { await setRow(env, id, { tries }); row.tries = tries; return { retryIn: Math.min(60000, 5000 * tries) }; }
          return fail(`辨識${what}失敗：` + String(e && e.message || e));
        }
        texts.push(String(out.text || '').trim());
        const sec = await billSeconds(piece.bytes, 0, out.audioSec);
        try { await deps.record(env, user, { provider: out.provider === 'scribe' ? 'elevenlabs' : out.provider === 'deepgram' ? 'deepgram' : 'cloudflare', model: out.model, kind: 'transcribe', inTok: sec, outTok: 0, extra: piece.bytes.length }); } catch { /* 記帳失敗不影響 */ }
        await setRow(env, id, { stt: JSON.stringify(texts), seg_i: texts.length, tries: 0 });
        row.tries = 0;
      }
      await setRow(env, id, { stage: 'judge' });
      row.stage = 'judge';
    }
    /* ② 逐塊比對 */
    if (bst && lang === 'zh') { await loadOpenCC(); texts = texts.map(t => normalizeChinese(t)); }   // 和主稿同一套用字，才比得準
    const interp = texts.filter(Boolean).join('\n');
    if (interp.length < 20) return fail(`${what}沒有辨識出文字（錄音是不是太小聲、或選錯${bst ? '語言' : '方向'}？）`);
    if (bst && textLang(interp) !== lang) return fail(`${what}聽起來是${lang === 'zh' ? '英文' : '中文'}，和選的種類不合：請改選另一種再上傳。`);
    const all = bst ? pairBlocks(bst.blocks.map(b => b.a), interp).map((x, k) => ({ ...x, block: bst.blocks[k] })) : pairChunks(row.src_text, interp);
    const pairs = all.filter(x => x.interp);
    if (bst && !pairs.length) return fail(`${what}和這場的內容對不起來，是不是選錯檔案了？`);
    if (row.judge_n !== pairs.length) await setRow(env, id, { judge_n: pairs.length });
    let lessons = []; try { lessons = JSON.parse(row.lessons || '[]'); } catch { lessons = []; }
    let total2 = 0;
    if (bst) { try { total2 = Number((await probeAudio(src)).duration) || 0; } catch { total2 = 0; } }
    const conf = await deps.getConfig(env);
    const ai = makeAI(env, deps, { id, user_id: row.user_id }, 'learn', conf);
    const model = (conf.models && (bst ? conf.models.analyze || conf.models.light : conf.models.light || conf.models.analyze)) || '';
    let ji = row.judge_i;
    while (ji < pairs.length) {
      if (now() - t0 > BUDGET_MS) { await setRow(env, id, { judge_i: ji, lessons: JSON.stringify(lessons), found: lessons.length }); return { retryIn: 500 }; }
      try {
        if (bst) {
          const pr = pairs[ji];
          const { data } = await ai.generateJSON([{ text: boostInput(row.dir, pr.block, pr.interp) }], { system: boostPrompt(row.dir, lang), model, thinking: 'low' });
          for (const it of cleanBoost(row.dir, data, pr.block, pr.interp, pr.score)) { const { ins, ...rest } = it; lessons.push({ ...rest, t2: Math.round(secondTimeOf(texts, texts.length > 1 ? LEARN_SEG_SEC : total2, pr.interp, ins, total2)) }); }
          row.tries = 0; ji++;
          if (lessons.length >= MAX_LESSONS) break;
          if (ji % 5 === 0) await setRow(env, id, { judge_i: ji, lessons: JSON.stringify(lessons), found: lessons.length });
          continue;
        }
        const { data } = await ai.generateJSON([{ text: `A（AI 翻譯）：\n${pairs[ji].ai}\n\nB（現場口譯逐字稿）：\n${pairs[ji].interp}` }], { system: judgePrompt(row.dir), model, thinking: 'low' });
        lessons.push(...cleanLessons(data, pairs[ji]));
        row.tries = 0;
      } catch (e) {
        if (e && (e.fatal || e.quota)) { await setRow(env, id, { judge_i: ji, lessons: JSON.stringify(lessons), found: lessons.length }); return fail('AI 額度不足或金鑰有問題：' + String(e.message || e).slice(0, 200) + '（已比對的結果有保留，處理好後按「重試」會接著做）'); }
        row.tries++;
        if (row.tries < 4) { await setRow(env, id, { judge_i: ji, lessons: JSON.stringify(lessons), found: lessons.length, tries: row.tries }); return { retryIn: 4000 * row.tries }; }
        row.tries = 0;   // 這一塊一直失敗就略過，不影響其他塊
      }
      ji++;
      if (lessons.length >= MAX_LESSONS) break;
      if (ji % 5 === 0) await setRow(env, id, { judge_i: ji, lessons: JSON.stringify(lessons), found: lessons.length });
    }
    if (bst) {   // 補強：結果留在這一列給前台取；錄音留着回聽，7 天後（或使用者清除時）一起刪
      await setRow(env, id, { status: 'done', stage: 'done', judge_i: pairs.length, lessons: JSON.stringify(lessons), stt: '[]', found: lessons.length, added: lessons.filter(x => x.auto).length, error: null });
      return {};
    }
    /* ③ 存成待確認，刪掉錄音 */
    let added = 0;
    if (lessons.length) {
      const res = await submitLessons(env, user, { dir: row.dir, meetingId: row.meeting_id, lessons: lessons.slice(0, MAX_LESSONS) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return fail('存到待確認失敗：' + String(d.error || d.message || res.status).slice(0, 200));
      added = d.added | 0;
    }
    try { await env.FILES.delete(row.r2_key); } catch { /* 清理失敗不影響結果 */ }
    await setRow(env, id, { status: 'done', stage: 'done', judge_i: pairs.length, lessons: '[]', stt: '[]', found: lessons.length, added, error: null });
    return {};
  } catch (e) {
    const tries = (row.tries | 0) + 1;
    if (tries < 5) { await setRow(env, id, { tries, status: 'queued' }).catch(() => {}); return { retryIn: 8000 * tries }; }
    return fail(String(e && e.message || e));
  }
}

/** 清掉太久沒動的工作：上傳到一半超過 12 小時中止；做完／失敗超過 7 天刪列（錄音另外刪） */
export async function sweepLearnJobs(env) {
  await ensureLearnTable(env);
  const { results } = await env.DB.prepare("SELECT id, r2_key, r2_upload_id, status FROM translate_learn_jobs WHERE (status = 'uploading' AND updated_at < ?) OR (status IN ('done','error') AND updated_at < ?)").bind(now() - 12 * 3600e3, now() - 7 * 86400e3).all();
  // 背景被打斷（部署、機房重啟）而 20 分鐘沒動的，再叫起來接著做
  const { results: stuck } = await env.DB.prepare("SELECT id FROM translate_learn_jobs WHERE status IN ('queued','running') AND updated_at < ?").bind(now() - 20 * 60e3).all();
  for (const r of stuck || []) { try { await kick(env, r.id); } catch { /* 下一輪再試 */ } }
  for (const r of results || []) {
    try { if (r.status === 'uploading') await env.FILES.resumeMultipartUpload(r.r2_key, r.r2_upload_id).abort(); else await env.FILES.delete(r.r2_key); } catch { /* 已清掉 */ }
    await env.DB.prepare('DELETE FROM translate_learn_jobs WHERE id = ?').bind(r.id).run();
  }
}
