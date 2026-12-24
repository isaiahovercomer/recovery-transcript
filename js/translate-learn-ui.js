// 0.47.0：翻譯頁「從口譯錄音學習」小區塊（選用）。流程：選口譯錄音 → 辨識 → 與 AI 譯文比對 → 把差異送到後端「待確認」。
// 不會改動譯文；管理者在後台確認後才會變成規則。
import { h, toast, withBusy } from './ui.js';
import { session } from './auth.js';
import { transcribeRecording, findLessons, submitLessons } from './translate-learn.js';
import { settings } from './store.js';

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
  go.onclick = async () => {
    const f = held.get(key) || (file.files && file.files[0]);
    if (!f) { toast('請先選擇口譯錄音檔'); return; }
    if (!session.get()) { toast('請先登入'); return; }
    const text = String(getText() || '').trim();
    if (!text) { toast('這場還沒有譯文，請先翻譯'); return; }
    const dir = getDir();
    await withBusy(go, '學習中…', async () => {
      const onProgress = p => { status.textContent = p.text; };
      const interp = await transcribeRecording(f, { onProgress });
      if (!interp) { status.textContent = '這個錄音沒有辨識出文字。'; return; }
      const s = settings.get();
      const { lessons, matched } = await findLessons(dir, text, interp, { onProgress, model: s.models && s.models.analyze });
      const r = await submitLessons(dir, lessons, meetingId && meetingId());
      status.textContent = lessons.length
        ? `比對了 ${matched} 段，找到 ${lessons.length} 處口譯較好的地方，已送到後台待管理者確認（新增 ${r.added}，重複 ${r.duplicate}）。`
        : `比對了 ${matched} 段，沒有找到口譯明顯比較好的地方。`;
    }, { err: '學習失敗：' });
  };
  return h('details.card.learn-card', null,
    h('summary', null, h('b', null, '從口譯錄音學習（選用）'), h('span.muted', null, '　上傳目標語言的現場口譯錄音，找出譯文可以更好的地方，交給管理者確認')),
    h('p.hint', null, '錄音會辨識成逐字稿，再和上面的譯文逐段比對；只挑口譯說得更自然、更達意的地方（口譯漏譯、說錯、只是換說法的都不算）。送出後要管理者在後台確認，才會變成之後翻譯的規則。'),
    h('div.row.wrap', null, pick, name, go), file, status);
}
