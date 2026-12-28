// 0.51.0：第 2 步的翻譯卡片，顯示逐字稿時才載入。
import { detectTransDir } from './feature-project.js';
import { fullText, finishRemoteUnit, prepTranslateSrc, translateUnit } from './audio.js';
import { h, toast, isBtnBusy, withBusy, textFieldTools, confirmBox, progress, busyStart, busyEnd, popMenu } from './ui.js';
import { save, canRun } from './app.js';
import { translationText, reflowOverSplitParas, plainSecondPersonYou, applyPastedTranslation, sanitizeTranslationYou, setMergeSource, translationIsStale, commitTranslationSource, textSig } from './merge-source.js';
import { applyEditToPartial, countFilled, inspectTranslation, translationResumeHint, writeTranslationUnit, applyRealign, translateGlossary, translateUnitLimit, beginUnitTranslation, waitTranslateGap, TRANSLATE_UNIT_GAP_MS, isFatalTranslateError, translateRetryDecision, translateRetryStatus, splitTranslateUnits } from './translate-units.js';
import { translationAdvance } from './flow-ui.js';
import { bindAutosave } from './autosave.js';
import { settings } from './store.js';
import { session } from './auth.js';
import { pipelineApi } from './jobs.js';
import { newRemoteDone, remoteStatusText, remoteState, REMOTE_POLL_MS, remoteFinalText, buildRemoteRequest, pickRemoteToAdopt } from './translate-remote.js';
import { canSyncWork } from './collab-work.js';
import { currentTextProviderInfo, currentTextProvider } from './gemini.js';
import { P } from './prompts.js';
import { planTranslate, estTokens } from './ai-limits.js';
import { createResumeCtl, waitForNetwork } from './net-resume.js';
import { friendlyWithReason } from './friendly-error.js';
import { interpLearnCard } from './translate-learn-ui.js';
import { exportBar } from './export-lazy.js';
import { parseTranscript } from './doc.js';
import { exportBasename } from './filenames.js';
import { transOpen } from './feature-audio.js';

export function createTranslateCard({ p, waitUntilForeground }) {
function translateCard() {
    const tr0 = p.translation;
    // 已經有（沒翻完的）譯文時，方向以那份譯文的為準，避免選單跟譯文方向不同而被當成「要整份重來」
    const hasStored = !!(tr0 && tr0.chunks && tr0.chunks.some(c => c && String(c).trim()));
    const dirVal = (hasStored && tr0.dir) || p.transDirManual || (tr0 && tr0.dir) || detectTransDir(fullText(p));
    const dir = h('select.inp.sm', { 'aria-label': '翻譯方向', title: p.transDirManual ? '已依你的選擇' : '已依逐字稿自動判斷，可再改' },
      h('option', { value: 'zh2en', selected: dirVal === 'zh2en' }, '中文 → 英文'),
      h('option', { value: 'en2zh', selected: dirVal === 'en2zh' }, '英文 → 中文'));
    dir.addEventListener('change', async () => { p.transDirManual = dir.value; await save(); syncChrome(); });
    const out = h('textarea.editor.tall.trans-edit', {
      spellcheck: false,
      value: translationText(p),
      placeholder: '翻譯結果會出現在這裏，也可以直接修改。若站內模型暫時無法使用，可按「複製」把原文譯文拿到其他模型翻譯，再按「貼上」回來。',
    });
    const getText = () => (out.value || translationText(p) || '').trim() ? (out.value || translationText(p)) : '';
    const applyManual = async (text, { replace = false } = {}) => {
      // 還沒翻完時，textarea 的修改不可以把整份壓成「貼上的完整譯文」（那會讓程式以為翻完了、也不再提供「接著翻完」）
      const tr = p.translation;
      // 0.48.7：內容和目前的譯文一樣＝沒有修改（後端把譯文寫進來、畫面更新後切到別的分頁也會走到這裏）：甚麼都不做。
      // 以前這時會把整份譯文存成「貼上的一段」，之後回到這一頁又把後端的第 2 段以後接進來一次，譯文後半就重複了。
      if (!replace && String(text || '').trim() === translationText(p).trim()) return;
      const unitShaped = !!(tr && !tr.pasted && Array.isArray(tr.chunks) && tr.chunks.some(c => c && String(c).trim()));
      const partial = !replace && String(text || '').trim() && unitShaped && transInfo().mode === 'resume';
      if (partial) {
        if (applyEditToPartial(p, text, c => reflowOverSplitParas(plainSecondPersonYou(c)), translationText(p))) { await save(); syncChrome(); return; }
        out.value = translationText(p);
        toast('還沒翻完時，這個修改橫跨了好幾段或對不上位置，已還原。請先按「接著翻完」，翻完再修改；在同一段裏改字、增減段落都可以。', 'err');
        syncChrome();
        return;
      }
      // 已翻完、仍是一段一段的譯文：修改落在同一段裏就只改那一段（保留分段，之後還能重新翻譯）；跨了好幾段才存成整份
      if (!replace && String(text || '').trim() && unitShaped && tr.chunks.length > 1
        && applyEditToPartial(p, text, c => reflowOverSplitParas(plainSecondPersonYou(c)), translationText(p))) { await save(); syncChrome(); return; }
      applyPastedTranslation(p, text, dir.value, fullText(p));
      out.value = translationText(p);
      await save();
      syncChrome();
    };
    const goTranslationAdvance = async ev => {
      if (!translationText(p).trim()) return toast('請先完成翻譯，或把譯文貼到下面的文字框', 'err');
      const btn = ev.currentTarget;
      if (isBtnBusy(btn)) return;
      const act = translationAdvance(p);
      await withBusy(btn, '正在切換…', async () => {
        if (out) out.value = plainSecondPersonYou(out.value || '');
        sanitizeTranslationYou(p);
        setMergeSource(p, 'translation');
        await save();
        toast(act.toast);
        window.__mergeAutostart = act.autostart ? p.id : null;
        location.hash = `#/p/${p.id}/${act.step}`;
      });
    };
    const makeJump = () => h('button.btn.sm.merge-jump', { type: 'button', onclick: goTranslationAdvance }, '');
    const jumpBottom = makeJump();
    const jumpHint = h('p.hint.merge-jump-hint', null, '');
    const syncJump = () => {
      const has = !!translationText(p).trim();
      const hide = p.type === 'meeting';
      const act = translationAdvance(p);
      jumpHint.textContent = act.step === 'outline'
        ? '這場還沒有綱要。會先存成用譯文合併，並前往第 3 步貼綱要。'
        : '第 4 步會用這份譯文和綱要對齊，而不是原稿。也可在合併頁改回原稿。';
      for (const b of [jumpBottom]) {
        b.textContent = act.label;
        b.disabled = !has;
        b.hidden = hide;
      }
      jumpHint.hidden = hide;
      jumpBottom.classList.toggle('merge-jump-bottom', true);
    };
    const staleBox = h('div.notice.warn.trans-stale');
    const transBtn = h('button.btn.sm.primary', { type: 'button' }, '開始翻譯');
    const freshBtn = h('button.btn.sm', { type: 'button', hidden: true }, '重新翻譯');
    const tools = textFieldTools({
      getValue: () => out.value,
      setValue: async v => {
        const filled = p.translation && p.translation.chunks ? countFilled(p.translation.chunks) : 0;
        if (String(v || '').trim() && filled && transInfo().mode === 'resume' && !await confirmBox('用貼上的內容取代？', `目前有 ${filled} 段已翻好、還沒翻完。貼上會把它們換成你貼的內容（視為已翻完），原本的譯文會被取代。`, '取代')) return;
        await applyManual(v, { replace: true });
      },
      focus: () => out.focus(),
      copyLabel: '複製全文',
      copiedLabel: '已複製全文',
      confirmTitle: '清空翻譯結果？',
      confirmBody: '會清掉目前這份譯文（包含自行貼上的內容）。之後可按「開始翻譯」，或再從別處貼上。',
    });
    const transInfo = () => inspectTranslation(p, fullText(p), dir.value);
    const syncChrome = () => {
      const has = !!translationText(p).trim();
      const stale = translationIsStale(p, fullText(p));
      const info = transInfo();
      const filled = p.translation && p.translation.chunks ? countFilled(p.translation.chunks) : 0;
      freshBtn.hidden = !(has && p.translation && !p.translation.pasted && info.mode === 'resume') || isBtnBusy(transBtn);   // 0.49.0：主按鈕是「接著翻完」時才需要另一顆「重新翻譯」；其餘情形主按鈕本身就是
      staleBox.classList.remove('warn', 'info', 'err');
      if (info.mode === 'resume') {
        const left = info.total - info.done;
        if (!isBtnBusy(transBtn)) transBtn.textContent = `接著翻完（剩 ${left} 段）`;
        transBtn.classList.add('primary', 'trans-resume');
        staleBox.hidden = false;
        staleBox.classList.add('notice', 'warn', 'trans-stale');
        staleBox.textContent = translationResumeHint(info) + (stale && p.translation && p.translation.sourceSig ? '（原稿在翻譯之後有改過；沒改到的段落仍然保留。）' : '');
      } else if (stale && has) {
        if (!isBtnBusy(transBtn)) transBtn.textContent = '重新翻譯';
        transBtn.classList.add('primary');
        transBtn.classList.remove('trans-resume');
        staleBox.hidden = false;
        staleBox.classList.add('notice', 'warn', 'trans-stale');
        staleBox.textContent = `原文已更新，這份譯文可能是舊的。按「重新翻譯」會先確認，再清掉目前 ${filled || 1} 段譯文、依目前的逐字稿重新翻。`;
      } else {
        if (!isBtnBusy(transBtn)) { transBtn.textContent = has ? '重新翻譯' : '開始翻譯'; transBtn.classList.toggle('primary', !has); }
        transBtn.classList.remove('trans-resume');
        staleBox.hidden = true;
        staleBox.textContent = '';
        staleBox.classList.add('notice', 'warn', 'trans-stale');
      }
      if (tools.sync) tools.sync();
      syncJump();
    };
    let transDraft = null;
    const draw = () => {
      out.value = translationText(p);
      if (transDraft) transDraft.markSaved();   // 0.48.7：程式自己更新的內容不算「使用者改過」
      syncChrome();
    };
    out.addEventListener('input', () => { if (tools.sync) tools.sync(); syncJump(); });
    transDraft = bindAutosave(out, { write: () => {}, save: () => applyManual(out.value), delay: 700 });
    const isCancelErr = e => !!(e && (e.cancelled || e.stopped || e.name === 'AbortError' || /已取消|已停止|已暫停/.test(e.message || '')));
    const pauseBtn = h('button.btn.sm', { type: 'button', hidden: true }, '暫停');
    /* ---- 交給後端翻譯：離開網頁、關螢幕都會繼續；回來自動取回，已翻好的段落不重送、不重翻 ---- */
    const remoteOn = () => settings.get().remoteTranslate !== false && !!session.get();
    const sleepMs = ms => new Promise(r => setTimeout(r, ms));
    const clearRemote = async () => { if (p.translation && p.translation.remote) { delete p.translation.remote; await save(); } };
    const remoteFollow = async ({ id, units, n, src, btn }) => {
      card.querySelectorAll(':scope > .prog-wrap, :scope > .prog').forEach(el => el.remove());
      let paused = false;
      const stopRemote = () => { paused = true; pipelineApi.stop(id).catch(() => {}); };
      const pr = progress(card, { text: '後端翻譯中…', onCancel: stopRemote });
      pauseBtn.hidden = false; pauseBtn.onclick = stopRemote;
      const have = () => new Set(units.map((_, i) => i).filter(i => String(((p.translation && p.translation.chunks) || [])[i] || '').trim()));
      const doneNow = () => countFilled(p.translation && p.translation.chunks, n);
      await withBusy(btn, '後端翻譯中…', async () => {
        let view = null, bad = 0;
        try {
          while (true) {
            if (!card.isConnected) { if (!location.hash.startsWith(`#/p/${p.id}/`)) toast('已離開翻譯頁面：後端仍在翻譯，回到第 2 步會自動接上進度。'); return; }   // 離開了這一頁：後端會繼續，回來會自動接上（不清掉連結）
            try { view = await pipelineApi.get(id); bad = 0; }
            catch (e) {
              if (e.status === 404) { await clearRemote(); pr.fail(`後端那份翻譯已經不在了（超過 7 天或被清除）。已暫存 ${doneNow()}/${n} 段，按「接著翻完」會從沒翻的段落接著做。`); return; }
              if (e.status === 401) { pr.fail('登入已過期，請重新登入後按「接著翻完」（後端還在翻，已翻好的會保留）。'); return; }
              bad++; pr.set(doneNow() / n, `連線不穩，後端仍在翻譯，稍後自動再取回（已完成 ${doneNow()}/${n} 段）…`);
              await sleepMs(Math.min(30000, 3000 * bad)); continue;
            }
            // 0.48.7：這場的譯文已經換成別的樣子（整份一段、或段數不同）＝不是這條流程的那一份：停止取回，不寫任何一段
            const trNow = p.translation;
            if (trNow && ((trNow.pasted && trNow.status === 'done') || (trNow.total != null && trNow.total !== n && countFilled(trNow.chunks, trNow.total) > 0))) {
              await clearRemote(); pr.done('這場已經有完整的譯文，不再取回後端的分段結果。'); return;
            }
            const fresh = newRemoteDone(view, have());
            for (const c of fresh) {
              // 後端已經收尾好（經文換成恢復本）就直接用；舊的流程或後端當時讀不到語料才在這裏收尾
              const text = c.fin ? plainSecondPersonYou(c.fin) : await finishRemoteUnit(units[c.i], c.out, dir.value);
              if (text && text.trim()) { p.translation = p.translation || { dir: dir.value, chunks: [] }; writeTranslationUnit(p, c.i, text, { total: n }); }
            }
            if (fresh.length) { commitTranslationSource(p, src); await save(); draw(); }
            pr.set(doneNow() / n, remoteStatusText(view, n, doneNow()));
            if (remoteState(view).finished) break;
            await sleepMs(REMOTE_POLL_MS);
          }
          const done = doneNow();
          await clearRemote();
          if (view.status === 'done' && done >= n) {
            commitTranslationSource(p, src);
            if (p.translation) p.translation.status = 'done';
            await save(); draw();
            pr.done(remoteFinalText(view, n, done));
            toast('翻譯完成，可用前進按鈕繼續');
          } else {
            pr.fail(remoteFinalText(view, n, done));
            if (done) toast(`翻譯暫停：已暫存 ${done}/${n} 段，可從中斷處繼續`);
          }
          pipelineApi.stop(id).catch(() => {});   // 結果已取回，刪掉後端那份
        } finally { pr.stopEta(); pauseBtn.hidden = true; pauseBtn.onclick = null; syncChrome(); }
      }, { err: '翻譯失敗：', lock: card });
      syncChrome();   // 按鈕文字在忙碌時不動，結束後依最新進度更新（接著翻完／重新翻譯）
    };
    /** 交辦給後端；成功回傳 true（之後由 remoteFollow 取回）。後端不能用就回傳 false，由前台自己翻 */
    const remoteStart = async ({ btn, units, n, src }) => {
      const cleaned = units.map(prepTranslateSrc);
      const haveIdx = units.map((_, i) => i).filter(i => String(((p.translation && p.translation.chunks) || [])[i] || '').trim());
      if (haveIdx.length >= n) return false;
      const s0 = settings.get();
      let r;
      try {
        // meetingId：這場聚會已經連到後端、而且文字是由這台同步的，後端翻完就直接把譯文寫進這場聚會（換瀏覽器或裝置也看得到）
        r = await pipelineApi.start(buildRemoteRequest({ name: p.name, type: p.type, localId: p.id, dir: dir.value, units: cleaned, haveIdx, models: s0.models, wording: s0.wording !== false, outline: (p.outline && p.outline.text) || '', meetingId: canSyncWork(p) ? p.serverId : '',
          meta: { sourceHash: textSig(src), unitSigs: units.map(u => textSig(u)), maxChars: (p.translation && p.translation.maxChars) || 0 } }));
      } catch (e) {
        if (e && e.status === 401) return false;
        toast('後端翻譯暫時用不了，改在這個頁面翻譯（離開頁面就會中斷）');
        return false;
      }
      p.translation = p.translation || { dir: dir.value, chunks: [] };
      p.translation.remote = { id: r.id, dir: dir.value, n, at: Date.now() };
      await save();
      await remoteFollow({ id: r.id, units: cleaned, n, src, btn });
      return true;
    };
    const go = async (ev, { forceFresh = false } = {}) => {
      const btn = (ev && ev.currentTarget) || transBtn;
      if (isBtnBusy(transBtn) || isBtnBusy(freshBtn)) return;
      if (!await canRun()) return;
      const src = fullText(p).trim();
      if (!src) return toast('還沒有可以翻譯的逐字稿', 'err');
      let info = transInfo();
      // 已經有譯文時，只要不是「接著翻」就是清空重來：一律先確認、說清楚會清掉幾段（不會默默清掉）
      if (!forceFresh && info.mode !== 'resume') {
        const have = p.translation && p.translation.chunks ? countFilled(p.translation.chunks) : 0;
        if (have && !await confirmBox('重新翻譯？', `目前已有 ${have} 段譯文，重新翻譯會全部清掉、從第 1 段重來（會再花一次額度）。確定要重新翻譯嗎？`, '清掉重翻')) return;
      }
      if (info.mode === 'resume' && info.realign) { applyRealign(p, info); await save(); info = transInfo(); }   // 切法與已翻段落對不上時，先把已完成的段落認領到現在的切法，再只補缺的
      if (forceFresh || info.mode !== 'resume') {
        // 每個翻譯單位的大小依「現在會先用的那一家模型」的限制算（輸出上限、輸出速度、每分鐘額度），不再固定 24,000 字
        const cur = currentTextProviderInfo();
        const sys = P.translate(dir.value, translateGlossary(dir.value), (p && p.outline && p.outline.text) || '');
        const plan = planTranslate(cur.prov, cur.model, dir.value, { sysTokens: estTokens(sys), capChars: translateUnitLimit(src), tier: settings.get().geminiTier });
        if (p.translation && p.translation.remote && p.translation.remote.id) pipelineApi.stop(p.translation.remote.id).catch(() => {});   // 重新翻譯：後端舊的那份不要再跑
        info = beginUnitTranslation(p, dir.value, src, { maxChars: plan.maxChars });
        out.value = '';
        await save();
        draw();
      }
      const units = info.units;
      const n = units.length;
      if (!n) return toast('還沒有可以翻譯的逐字稿', 'err');
      card.open = true; transOpen.set(p.id, true);
      // 能交給後端就交給後端翻（離開網頁也會繼續）；後端不能用（舊版後端、沒登入、連不上）才在這個頁面翻
      // 後端那份還在跑（例如別的分頁／裝置按過、或剛才網頁斷線）：直接接上它，不另外再開一條重複花額度
      const rmOld = info.mode === 'resume' && p.translation && p.translation.remote;
      if (rmOld && rmOld.id && remoteOn() && !forceFresh) {
        let alive = false;
        try { const v = await pipelineApi.get(rmOld.id); alive = !!(v && v.status === 'running'); } catch { alive = false; }
        if (alive) { await remoteFollow({ id: rmOld.id, units: units.map(prepTranslateSrc), n, src, btn }); return; }
        await clearRemote();
      }
      if (remoteOn() && await remoteStart({ btn, units, n, src })) return;
      card.querySelectorAll(':scope > .prog-wrap, :scope > .prog').forEach(el => el.remove());
      const ctlNet = createResumeCtl();
      let paused = false;
      const pr = progress(card, {
        text: info.start > 0 ? `準備從第 ${info.start + 1}/${n} 段繼續翻譯…` : '準備翻譯…',
        onCancel: () => { paused = true; ctlNet.cancel('已暫停'); },
      });
      pauseBtn.hidden = false;
      pauseBtn.onclick = () => { paused = true; ctlNet.cancel('已暫停'); };
      let wake = null;
      let wakeOnVis = null;
      const acquireWake = async () => {
        try {
          if (typeof navigator !== 'undefined' && navigator.wakeLock && typeof navigator.wakeLock.request === 'function') {
            wake = await navigator.wakeLock.request('screen');
          }
        } catch { wake = null; }
      };
      const releaseWake = () => {
        try { if (wake && typeof wake.release === 'function') wake.release(); } catch {}
        wake = null;
        if (wakeOnVis && typeof document !== 'undefined') document.removeEventListener('visibilitychange', wakeOnVis);
        wakeOnVis = null;
      };
      await withBusy(btn, '正在翻譯…', async ctl => {
        await busyStart();
        await acquireWake();
        if (typeof document !== 'undefined') {
          wakeOnVis = () => { if (document.visibilityState === 'visible') acquireWake(); };
          document.addEventListener('visibilitychange', wakeOnVis);
        }
        try {
          for (let i = info.start; i < n; i++) {
            if (p.translation && p.translation.chunks && String(p.translation.chunks[i] || '').trim()) continue;
            let who = currentTextProvider();
            let waitNote = '';
            const label = () => waitNote || `正在用 ${who} 翻譯第 ${i + 1}/${n} 段…`;
            const runOne = async () => {
              ctl.label(`正在翻譯第 ${i + 1}/${n} 段…`);
              pr.hideResume();
              pr.startEta({ index: i + 1, total: n, chars: (units[i] || '').length, kind: 'translate', textFn: label });
              const preview = current => {
                const parts = [];
                for (let j = 0; j <= i; j++) {
                  const t = j === i ? current : (p.translation && p.translation.chunks && p.translation.chunks[j]);
                  if (t && String(t).trim()) parts.push(String(t).trim());
                }
                out.value = parts.join('\n\n');
                if (tools.sync) tools.sync();
              };
              const piece = await translateUnit(p, units[i], dir.value, i, {
                total: n,
                signal: ctlNet.signal,
                onProvider: w => { who = w || who; waitNote = ''; ctl.label(`正在用 ${who} 翻譯第 ${i + 1}/${n} 段…`); },
                onWait: w => { waitNote = w && w.sec > 0 ? `第 ${i + 1}/${n} 段：${who} ${w.reason === 'rate' ? '每分鐘上限，等額度重置' : '暫時中斷（逾時、忙碌或截斷）'}，${w.sec} 秒後自動續翻…` : ''; },
                onText: t => { waitNote = ''; preview(t); },
              });
              pr.stopEta();
              if (!piece || !String(piece).trim()) throw new Error('翻譯結果是空白的，請再試一次');
              pr.set((i + 1) / n, label());
              commitTranslationSource(p, src);
              await save();
              draw();
            };
            let attempts = 0;
            while (true) {
              try {
                await runOne();
                if (i + 1 < n) {
                  pr.set((i + 1) / n, `第 ${i + 1}/${n} 段已完成，2 秒後繼續下一段…`);
                  try { await waitTranslateGap(TRANSLATE_UNIT_GAP_MS, ctlNet.signal); }
                  catch (w) {
                    if (paused || ctlNet.signal.aborted || isCancelErr(w)) {
                      const done = countFilled(p.translation && p.translation.chunks, n);
                      pr.fail(done ? `已暫停。已暫存 ${done}/${n} 段，可從第 ${Math.min(done + 1, n)} 段繼續。` : '已暫停翻譯');
                      return;
                    }
                    throw w;
                  }
                }
                break;
              } catch (e) {
                pr.stopEta();
                commitTranslationSource(p, src);
                await save();
                draw();
                const done = countFilled(p.translation && p.translation.chunks, n);
                const stopped = paused || ctlNet.signal.aborted || isCancelErr(e);
                const stopMsg = done ? `已暫停。已暫存 ${done}/${n} 段，可從第 ${Math.min(done + 1, n)} 段繼續。` : '已暫停翻譯';
                if (stopped) { pr.fail(stopMsg); return; }
                if (isFatalTranslateError(e)) {
                  const hint = done ? ` 已暫存 ${done}/${n} 段，可從第 ${Math.min(done + 1, n)} 段繼續，不會重翻已完成段落。` : '';
                  pr.fail((e.message || '翻譯失敗') + hint);
                  if (done) toast(`翻譯中斷，已暫存 ${done}/${n} 段，可從中斷處繼續`);
                  return;
                }
                attempts += 1;
                const dec = translateRetryDecision(e, attempts - 1);   // 429 等重置時間、暫時性錯誤指數退避、真的無法完成才停
                if (dec.stop || isFatalTranslateError(e)) {
                  const why = `${dec.reason ? dec.reason + '：' : ''}${friendlyWithReason(e)}`;
                  const hint = done ? `已暫存 ${done}/${n} 段，可從第 ${Math.min(done + 1, n)} 段按「接著翻完」。` : '請稍後再按「繼續翻譯」，或聯絡管理者檢查模型設定。';
                  pr.fail(why + ' ' + hint);
                  if (done) toast(`翻譯暫停：${why} 已暫存 ${done}/${n} 段`);
                  return;
                }
                const ms = dec.waitMs;
                const sec = Math.max(1, Math.round(ms / 1000));
                pr.set(done / Math.max(n, 1), translateRetryStatus(i + 1, n, sec, e, { withReason: true }));
                pr.showResume({ onRetry: () => ctlNet.retryNow(), onCancel: () => { paused = true; ctlNet.cancel('已暫停'); } });
                try {
                  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                    await waitUntilForeground(ctlNet);
                  } else {
                    await waitForNetwork({ signal: ctlNet.signal, ctl: ctlNet, backoff: ms, settle: 200, offlineCap: 10 * 60e3 });
                  }
                  await acquireWake();
                } catch (w) {
                  if (paused || ctlNet.signal.aborted || isCancelErr(w)) { pr.fail(stopMsg); return; }
                }
              }
            }
          }
          commitTranslationSource(p, src);
          if (p.translation) p.translation.status = 'done';
          await save();
          draw();
          pr.done('翻譯完成（經文已換成另一語言的恢復本；書報引文請另行核對）');
          toast('翻譯完成，可用前進按鈕繼續');
        } catch (e) {
          const done = countFilled(p.translation && p.translation.chunks, n);
          if (paused || isCancelErr(e)) {
            pr.fail(done ? `已暫停。已暫存 ${done}/${n} 段，可從第 ${Math.min(done + 1, n)} 段繼續。` : '已暫停翻譯');
            return;
          }
          pr.fail(e.message || '翻譯失敗');
          if (done) toast(`翻譯中斷，已暫存 ${done}/${n} 段，可從中斷處繼續`);
          else throw e;
        } finally { pr.stopEta(); releaseWake(); pauseBtn.hidden = true; pauseBtn.onclick = null; busyEnd(); }
      }, { err: '翻譯失敗：', lock: card });
      syncChrome();
    };
    transBtn.onclick = ev => go(ev, { forceFresh: false });
    freshBtn.onclick = async ev => {
      const have = p.translation && p.translation.chunks ? countFilled(p.translation.chunks) : 0;
      if (!await confirmBox('重新翻譯？', `會清掉目前已翻好的 ${have || 1} 段譯文，從第 1 段全部重來（會再花一次額度）。${transInfo().mode === 'resume' ? '如果只是想把沒翻完的補完，請按「接著翻完」，已翻好的不會動。' : ''}`, '清掉重翻')) return;
      go(ev, { forceFresh: true });
    };
    const card = h('details.card.trans-card', { open: transOpen.get(p.id) != null ? transOpen.get(p.id) : (!!translationText(p) || translationIsStale(p, fullText(p)) || transInfo().mode === 'resume' || !!(p.translation && p.translation.remote && p.translation.remote.id)) },
      h('summary', null, h('b', null, '翻譯（選用）'), h('span.muted', null, '　依恢復本與職事用語，經文直接換成另一語言的恢復本')),
      staleBox,
      h('div.row.wrap.trans-toolbar', null, dir, transBtn, pauseBtn, popMenu('⋯', [tools.copyBtn, tools.pasteBtn, freshBtn, tools.clearBtn], { aria: '譯文的其他動作' })),
      out,
      interpLearnCard({ getDir: () => dir.value, getText: () => translationText(p), meetingId: () => p.id, holdKey: p.id }),
      h('div.merge-jump-foot', null, jumpBottom, jumpHint),
      exportBar(() => { const t = translationText(p); const b = t ? parseTranscript(t) : []; return b && b.length ? b : (t ? [{ k: 'p', runs: [{ t }] }] : []); }, () => exportBasename(p, 'translation'), { label: '匯出譯文', publish: true }));
    draw();
    card._sync = syncChrome;
    card._redraw = draw;   // 0.54.0：第二份錄音補強改了譯文，文字框跟着更新
    // 記住使用者打開／摺起的狀態；翻譯進行中不讓它被摺起（進度和錯誤訊息都在卡片裏）
    card.addEventListener('toggle', () => {
      if (!card.open && (isBtnBusy(transBtn) || isBtnBusy(freshBtn))) { card.open = true; toast('翻譯進行中，進度顯示在「翻譯（選用）」裏；要停下請按「暫停」。'); return; }
      transOpen.set(p.id, card.open);
    });
    // 回到這一頁時，後端若還在翻（或已翻完）就自動接上取回，不用再按
    const rm = p.translation && p.translation.remote;
    if (rm && rm.id && session.get()) setTimeout(async () => {
      if (!card.isConnected || isBtnBusy(transBtn)) return;
      const info = transInfo();
      // 0.50.0：剛開始翻、一段都還沒回來時 inspectTranslation 會說 fresh/units——那不是「對不上」，後端那份還在跑，要接上而不是丟掉
      const mismatch = info.mode === 'done' || (info.mode === 'fresh' && info.reason && info.reason !== 'units') || (rm.n && info.total && rm.n !== info.total);
      if (mismatch) { await clearRemote(); return; }
      card.open = true;
      remoteFollow({ id: rm.id, units: info.units.map(prepTranslateSrc), n: info.total, src: fullText(p).trim(), btn: transBtn });
    }, 400);
    // 本機沒有後端翻譯的紀錄（換裝置、清過資料、別的分頁開始的）：問後端這場聚會有沒有還在翻或剛翻完的，有就接上顯示進度、取回譯文，不重翻
    else if (session.get() && remoteOn() && !(p.sample) && fullText(p).trim()) setTimeout(async () => {
      if (!card.isConnected || isBtnBusy(transBtn)) return;
      try {
        const { pipelines } = await pipelineApi.list(p.id);
        const src = fullText(p).trim();
        const tr = p.translation;
        const have = tr ? countFilled(tr.chunks, tr.total || (tr.chunks || []).length) : 0;
        const hit = pickRemoteToAdopt(pipelines, { localSig: textSig(src), dir: dir.value, haveDone: have, total: tr && tr.total, pasted: !!(tr && tr.pasted) });
        if (!hit || !card.isConnected || isBtnBusy(transBtn)) return;
        const maxChars = hit.meta.maxChars || translateUnitLimit(src);
        const units = splitTranslateUnits(src, maxChars);
        if (units.length !== hit.meta.total) return;   // 切法對不上就不硬接（不會重翻，使用者仍可按「開始翻譯」）
        if (tr && countFilled(tr.chunks) && (tr.dir !== dir.value || (tr.sourceHash || tr.sourceSig) !== textSig(src))) return;   // 本機已有別份譯文：不覆蓋
        if (!tr || tr.dir !== dir.value || (tr.sourceHash || tr.sourceSig) !== textSig(src)) {
          p.translation = { dir: dir.value, chunks: [], stale: false, sourceSig: textSig(src), sourceHash: textSig(src), unitSigs: units.map(u => textSig(u)), total: units.length, maxChars, status: 'partial' };
        }
        p.translation.remote = { id: hit.id, dir: dir.value, n: units.length, at: Date.now() };
        await save();
        remoteFollow({ id: hit.id, units: units.map(prepTranslateSrc), n: units.length, src, btn: transBtn });
      } catch { /* 後端暫時問不到：不影響使用，之後再開就會接上 */ }
    }, 600);
    return card;
  }
  return translateCard();
}
