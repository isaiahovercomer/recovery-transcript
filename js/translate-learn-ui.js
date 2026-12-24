// 0.47.0：翻譯頁「從口譯錄音學習」小區塊（選用）。流程（0.47.7）：選口譯錄音 → 上傳到後端（上傳完手機就可以離開）→ 後端辨識、與 AI 譯文比對 → 差異放進後台「待確認」。
// 不會改動譯文；管理者在後台確認後才會變成規則。
import { h, toast, withBusy } from './ui.js';
import { session } from './auth.js';
import { uploadLearnJob, listLearnJobs, retryLearnJob, deleteLearnJob, learnJobText } from './translate-learn.js';

const held = new Map();
const statusMem = new Map();   // 0.47.8：畫面重畫時，狀態文字也要跟著回來   // 畫面重畫（翻譯完成、背景同步）時，保留已選的口譯錄音檔

export function interpLearnCard({ getDir, getText, meetingId, holdKey }) {
  const file = h('input', { type: 'file', accept: 'audio/*,video/mp4,.m4a,.mp3,.wav,.mp4', hidden: true });
  const pick = h('button.btn.sm', { type: 'button' }, '選擇口譯錄音檔');
  const name = h('span.muted', null, '');
  const go = h('button.btn.sm.primary', { type: 'button', disabled: true }, '開始比對學習');
  const status = h('div.learn-status', { role: 'status' }, '');
  const badge = h('span.learn-badge', null, '');
  const key = String(holdKey || (meetingId ? meetingId() : ''));
  const setStatus = t => { statusMem.set(key, t); status.textContent = t; status.hidden = !t; };
  const setFile = f => { if (f) held.set(key, f); else held.delete(key); name.textContent = f ? f.name : ''; go.disabled = !f; };
  pick.onclick = () => file.click();
  file.onchange = () => setFile(file.files && file.files[0]);
  if (held.get(key)) setFile(held.get(key));
  const jobsBox = h('div.learn-jobs', null);
  setStatus(statusMem.get(key) || '');
  let timer = null;
  const drawJobs = jobs => {
    const act = jobs.find(j => j.status === 'queued' || j.status === 'running');
    badge.textContent = act ? '　【' + (act.status === 'queued' ? '排隊中' : act.stage === 'judge' ? '比對中' : '辨識中') + '】' : jobs.length && jobs[0].status === 'done' ? '　【已完成比對學習】' : jobs.length && jobs[0].status === 'error' ? '　【沒做成，請展開看】' : '';
    jobsBox.replaceChildren(...jobs.map(j => h('div.learn-job', null,
      h('b', null, j.name || '口譯錄音'), h('span.muted', null, '　' + learnJobText(j)),
      j.status === 'error' ? h('button.btn.sm', { type: 'button', onclick: async () => { try { await retryLearnJob(j.id); } catch (e) { toast(e.message); } refresh(); } }, '重試') : null,
      j.status === 'done' || j.status === 'error' ? h('button.btn.sm', { type: 'button', onclick: async () => { try { await deleteLearnJob(j.id); } catch (e) { toast(e.message); } refresh(); } }, '清除') : null)));
  };
  // 後端還在做的工作每 8 秒看一次進度；畫面離開（card 不在頁面上）就停
  const refresh = async () => {
    clearTimeout(timer);
    if (!session.get()) return;
    if (!jobsBox.isConnected) { if ((refresh.n = (refresh.n | 0) + 1) < 40) timer = setTimeout(refresh, 500); return; }
    refresh.n = 0;
    try {
      const mid = meetingId ? String(meetingId() || '') : '';
      const jobs = mid ? await listLearnJobs(mid) : [];   // 0.47.10：每場聚會只看自己上傳的；還沒有編號就不列
      drawJobs(jobs);
      if (jobs.some(j => j.status === 'queued' || j.status === 'running')) timer = setTimeout(refresh, 8000);
    } catch (e) { jobsBox.replaceChildren(h('div.hint', null, '讀不到學習進度：' + (e && e.message || e) + '（稍後會再試）')); timer = setTimeout(refresh, 20000); }
  };
  queueMicrotask(() => setTimeout(refresh, 300));
  go.onclick = async () => {
    const f = held.get(key) || (file.files && file.files[0]);
    if (!f) { toast('請先選擇口譯錄音檔'); return; }
    if (!session.get()) { toast('請先登入'); return; }
    const text = String(getText() || '').trim();
    if (!text) { toast('這場還沒有譯文，請先翻譯'); return; }
    const dir = getDir();
    setStatus('① 上傳中… 0%（上傳完才能離開網頁）');
    badge.textContent = '　【上傳中】';
    await withBusy(go, '上傳中…', async () => {
      try { await uploadLearnJob(f, { dir, text, meetingId: meetingId && meetingId(), onProgress: p => { setStatus(`① 上傳中… ${Math.floor(p.sent / Math.max(1, p.total) * 100)}%（上傳完才能離開網頁）`); } });
      } catch (e) { setStatus('上傳失敗：' + (e && e.message || e) + '。請再按一次「開始比對學習」。'); badge.textContent = ''; throw e; }
      setFile(null); file.value = '';
      setStatus('② 已上傳完成！你可以離開網頁了。後端正在辨識錄音、比對譯文，找到的差異會放進後台「待確認」；回到這裡可以看進度。');
      toast('已上傳完成，可以離開網頁了；後端會繼續辨識與比對');
      refresh();
    }, { err: '上傳失敗：' });
  };
  return h('details.card.learn-card', { open: !!statusMem.get(key) || undefined },
    h('summary', null, h('b', null, '從口譯錄音學習（選用）'), badge, h('span.muted', null, '　上傳目標語言的現場口譯錄音，找出譯文可以更好的地方，交給管理者確認')),
    h('p.hint', null, '錄音先上傳到後端，由後端辨識成逐字稿、再和上面的譯文逐段比對（上傳完就可以離開網頁，不必一直停在這裡）；只挑口譯說得更自然、更達意的地方（口譯漏譯、說錯、只是換說法的都不算）。送出後要管理者在後台確認，才會變成之後翻譯的規則。'),
    h('div.row.wrap', null, pick, name, go), file, status, jobsBox);
}
