// 0.47.0：翻譯頁「從口譯錄音學習」小區塊（選用）。流程（0.47.7）：選口譯錄音 → 上傳到後端（上傳完手機就可以離開）→ 後端辨識、與 AI 譯文比對 → 差異放進後台「待確認」。
// 不會改動譯文；管理者在後台確認後才會變成規則。
import { h, toast, withBusy } from './ui.js';
import { session } from './auth.js';
import { uploadLearnJob, listLearnJobs, retryLearnJob, deleteLearnJob, learnJobText } from './translate-learn.js';

const held = new Map();   // 畫面重畫（翻譯完成、背景同步）時，保留已選的口譯錄音檔

export function interpLearnCard({ getDir, getText, meetingId, holdKey }) {
  const file = h('input', { type: 'file', accept: 'audio/*,video/mp4,.m4a,.mp3,.wav,.mp4', hidden: true });
  const pick = h('button.btn.sm', { type: 'button' }, '選擇口譯錄音檔');
  const name = h('span.muted', null, '');
  const go = h('button.btn.sm.primary', { type: 'button', disabled: true }, '開始比對學習');
  const status = h('div.hint', null, '');
  const key = String(holdKey || (meetingId ? meetingId() : ''));
  const setFile = f => { if (f) held.set(key, f); else held.delete(key); name.textContent = f ? f.name : ''; go.disabled = !f; };
  pick.onclick = () => file.click();
  file.onchange = () => setFile(file.files && file.files[0]);
  if (held.get(key)) setFile(held.get(key));
  const jobsBox = h('div.learn-jobs', null);
  let timer = null;
  const drawJobs = jobs => {
    jobsBox.replaceChildren(...jobs.map(j => h('div.learn-job', null,
      h('b', null, j.name || '口譯錄音'), h('span.muted', null, '　' + learnJobText(j)),
      j.status === 'error' ? h('button.btn.sm', { type: 'button', onclick: async () => { try { await retryLearnJob(j.id); } catch (e) { toast(e.message); } refresh(); } }, '重試') : null,
      j.status === 'done' || j.status === 'error' ? h('button.btn.sm', { type: 'button', onclick: async () => { try { await deleteLearnJob(j.id); } catch (e) { toast(e.message); } refresh(); } }, '清除') : null)));
  };
  // 後端還在做的工作每 8 秒看一次進度；畫面離開（card 不在頁面上）就停
  const refresh = async () => {
    clearTimeout(timer);
    if (!jobsBox.isConnected || !session.get()) return;
    try {
      const jobs = await listLearnJobs();
      drawJobs(jobs);
      if (jobs.some(j => j.status === 'queued' || j.status === 'running')) timer = setTimeout(refresh, 8000);
    } catch { timer = setTimeout(refresh, 20000); }
  };
  queueMicrotask(() => setTimeout(refresh, 300));
  go.onclick = async () => {
    const f = held.get(key) || (file.files && file.files[0]);
    if (!f) { toast('請先選擇口譯錄音檔'); return; }
    if (!session.get()) { toast('請先登入'); return; }
    const text = String(getText() || '').trim();
    if (!text) { toast('這場還沒有譯文，請先翻譯'); return; }
    const dir = getDir();
    await withBusy(go, '上傳中…', async () => {
      await uploadLearnJob(f, { dir, text, meetingId: meetingId && meetingId(), onProgress: p => { status.textContent = `上傳口譯錄音… ${Math.floor(p.sent / Math.max(1, p.total) * 100)}%（上傳完就可以離開網頁）`; } });
      setFile(null); file.value = '';
      status.textContent = '已上傳到後端。可以離開網頁了：後端會辨識錄音、比對譯文，找到的差異會送到後台待管理者確認；回到這裡可以看進度。';
      refresh();
    }, { err: '上傳失敗：' });
  };
  return h('details.card.learn-card', null,
    h('summary', null, h('b', null, '從口譯錄音學習（選用）'), h('span.muted', null, '　上傳目標語言的現場口譯錄音，找出譯文可以更好的地方，交給管理者確認')),
    h('p.hint', null, '錄音先上傳到後端，由後端辨識成逐字稿、再和上面的譯文逐段比對（上傳完就可以離開網頁，不必一直停在這裡）；只挑口譯說得更自然、更達意的地方（口譯漏譯、說錯、只是換說法的都不算）。送出後要管理者在後台確認，才會變成之後翻譯的規則。'),
    h('div.row.wrap', null, pick, name, go), file, status, jobsBox);
}
