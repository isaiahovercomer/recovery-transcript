// Service Worker：程式外殼預先快取；語料（經文、詩歌）看過就快取；OpenCC／docx／ffmpeg／pdfjs 第一次用到才快取；Gemini 不經過快取
const VERSION = '0.57.0';
const SHELL = `shell-${VERSION}`, DATA = 'corpus-v1', MODELS = 'models-dfn3-v1', SHARE = 'rt-share-v1';
const LEGACY_PDF_ASSETS = /\/vendor\/pdf-lib\/|NotoSerifTC-(?:Regular|Bold)\.otf/; // 只用來清掉舊快取（0.30.36）
const FILES = [
  'js/admin-meetings.js', 'js/bible-counts.js', 'js/boost.js', 'js/multi-merge.js', 'js/multi-audio.js', 'js/multi-ui.js', 'js/mm-worker.js', 'js/boost-ui.js', 'js/proofread.js', 'js/transcript-restart.js', 'js/collab-home.js', 'js/export-lazy.js', 'js/feature-analysis.js', 'js/feature-audio.js', 'js/feature-background.js', 'js/feature-help.js', 'js/feature-loader.js', 'js/feature-merge.js', 'js/feature-minutes.js', 'js/feature-outline.js', 'js/feature-project.js', 'js/feature-review.js', 'js/feature-settings.js', 'js/feature-sync.js', 'js/feature-tools.js', 'js/feature-transcript.js', 'js/feature-translation.js', 'js/merge-saved.js', 'js/publish-context.js', 'js/runtime-state.js', 'js/text-only-audio.js', 'js/time-format.js',
  './', 'index.html', 'css/app.css', 'manifest.webmanifest', 'favicon.ico',
  'js/app.js', 'js/icons.js', 'js/ui.js', 'js/store.js', 'js/gemini.js', 'js/prompts.js', 'js/doc.js', 'js/export.js', 'js/file-card.js', 'js/pdf-export.js', 'js/audio.js', 'js/translate-finish.js', 'js/audio-share.js', 'js/merge.js', 'js/align.js', 'js/align-fuzzy.js', 'js/zh-cap-num.js', 'js/outline-parse.js', 'js/text.js', 'js/books.js', 'js/install.js', 'js/tools.js', 'js/dsp.js', 'js/claude.js', 'js/groq.js', 'js/openai.js', 'js/xai.js', 'js/stt.js', 'js/raw-engine.js','js/gemini-tier.js', 'js/auth.js', 'js/version.js', 'js/admin.js', 'js/lab-view.js', 'js/selfcheck-view.js', 'js/flow-ui.js', 'js/text-stream.js', 'js/share-link.js', 'js/share-bar.js', 'js/process-box.js', 'js/export-prep.js', 'js/merge-bounds.js', 'js/point-label.js', 'js/collab.js', 'js/collab-work.js', 'js/work-merge.js', 'js/work-sig.js', 'js/cloud-sync.js', 'js/collab-hydrate.js', 'js/vocab.js', 'js/samples.js', 'js/recorder.js', 'js/rec-rotate.js', 'js/seg-queue.js', 'js/live-seg.js', 'js/audio-slice.js', 'js/dfn.js', 'js/docx-read.js', 'js/material-intake.js', 'js/material-logic.js', 'js/material-ocr.js', 'js/ocr-compare.js', 'js/photos.js', 'js/jobs.js', 'js/dfn-worker.js', 'js/public.js', 'js/outline-nav.js', 'js/merge-source.js', 'js/dedupe.js', 'js/merge-persist.js', 'js/doc-edit.js', 'js/publish-access.js', 'js/filenames.js', 'js/rec-file.js', 'js/piece.js', 'js/quote-auto.js', 'js/quote-auto-run.js', 'js/net-resume.js', 'js/offline-sync.js', 'js/friendly-error.js', 'js/translate-units.js', 'js/ai-limits.js', 'js/translate-engine.js', 'js/translate-remote.js', 'js/eta-progress.js', 'js/storage-space.js', 'js/update-check.js', 'js/update-banner.js', 'js/gemini-sse.js', 'js/transcript-guard.js', 'js/zh-refs.js', 'js/ministry-lexicon.js', 'js/corpus-terms.js', 'js/steps.js', 'js/merge-hits.js', 'js/publish.js', 'js/source.js', 'js/split.js', 'js/outline-split.js', 'js/quote-sites.js', 'js/drop-zone.js', 'js/media-accept.js', 'js/share-target.js', 'js/sha256-stream.js', 'js/sha256-worker.js', 'js/orig-upload.js', 'js/upload-session.js', 'js/stat-terms.js', 'js/trace.js', 'js/orig-upload-net.js', 'js/stages-core.js', 'js/ai-chain.js', 'js/model-fallback.js', 'js/merge-highlight.js', 'js/pdftext.js', 'js/autosave.js', 'js/wake-lock.js', 'js/prepare-guard.js', 'js/verse-color.js', 'js/glossary-trim.js', 'js/help-toc.js', 'js/help-content.js', 'js/local-cache.js', 'js/minute-meta.js', 'js/login-return.js', 'js/save-merge.js', 'js/template-seed.js', 'js/template-prompt.js', 'js/template-ui.js', 'js/speaker-map.js', 'js/speaker-ui.js', 'js/template-examples.js', 'js/template-learn.js', 'js/translate-learn.js', 'js/translate-learn-ui.js', 'js/admin-lessons.js', 'js/template-copy.js', 'js/manual-notes.js', 'js/template-schema.js', 'js/template-builder-logic.js', 'js/templates-page.js', 'js/page.js', 'page.html', 'admin.html', 'vendor/rnnoise/sh.rnnn',
  'icons/emblem.svg', 'icons/favicon.svg', 'icons/favicon-32.png', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png'];
// 0.41.5：程式／樣式檔拿到的若是 HTML（剛部署那幾秒，網站找不到新檔時會回首頁），不能存進快取，否則會一直開出空白頁。
// 安裝時遇到就整個安裝失敗（舊版 SW 照常服務，下次開頁再裝）；平常補快取時遇到就只回給頁面、不存。
const cacheable = (path, r) => {
  if (!r || !r.ok) return false;
  const t = r.headers.get('content-type') || '';
  if (/\.js$/.test(path)) return /javascript|ecmascript/i.test(t);
  if (/\.css$/.test(path)) return /text\/css/i.test(t);
  return true;
};
// 0.55.0：哪個網址用哪一份殼（管理後台不在內，照舊走網路）
const BASE = new URL('./', self.location.href).pathname;
const shellPage = path => {
  const p = path.startsWith(BASE) ? path.slice(BASE.length) : null;
  return p === '' || p === 'index.html' || p === 'index' ? './' : p === 'page' || p === 'page.html' ? 'page.html' : '';
};
// 網站會把 page.html 轉到 /page；轉址過的回應不能直接拿來開頁，要重新包一次
const plain = r => (r.redirected ? new Response(r.body, { status: 200, headers: r.headers }) : r);
self.addEventListener('install', e => { e.waitUntil(caches.open(SHELL).then(c => Promise.all(FILES.map(f => fetch(new Request(f, { cache: 'reload' })).then(r => {
  if (!cacheable(new URL(f, self.location.href).pathname, r)) throw new Error('預先快取失敗：' + f);
  return c.put(f, r);
})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  // 換版後接管所有分頁，但不再強制 navigate：避免中斷錄音或洗掉尚未按「儲存」的修改。
  // 頁內既有的版本更新橫幅會請使用者自行按「立即更新」。
  e.waitUntil(
    caches.keys().then(ks => Promise.all(ks.filter(k => k === 'pdf-fonts-v1' || (k !== SHELL && k !== DATA && k !== MODELS && k !== SHARE)).map(k => caches.delete(k))))
      // 0.30.36：0.30.34 的「文字 PDF」下載的思源宋體（約 10MB）與 PDF 元件也存在 MODELS 裏；PDF 改用列印後用不到了，清掉
      .then(() => caches.has(MODELS)).then(has => has && caches.open(MODELS).then(c => c.keys().then(rs => Promise.all(rs
        .filter(r => LEGACY_PDF_ASSETS.test(r.url)).map(r => c.delete(r))))))
      .catch(() => {})
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // 0.46.9：分享到本網站（Android「分享」選單 → 主恢復文字）：把收到的錄音檔暫存起來，再回首頁由頁面取走
  if (e.request.method === 'POST' && u.origin === location.origin && u.pathname.endsWith('/share-target')) {
    e.respondWith((async () => {
      try {
        const fd = await e.request.formData();
        const c = await caches.open(SHARE);
        for (const k of await c.keys()) await c.delete(k);
        let i = 0;
        for (const v of fd.getAll('audio')) {
          if (!v || typeof v === 'string') continue;
          await c.put(new Request(`./__shared/${i++}`), new Response(v, { headers: { 'content-type': v.type || 'application/octet-stream', 'x-name': encodeURIComponent(v.name || '分享的錄音') } }));
        }
      } catch { /* 收不到就回首頁，頁面會顯示沒收到 */ }
      return Response.redirect('./?shared=1', 303);
    })());
    return;
  }
  if (e.request.method !== 'GET') return;
  // 語料（經文、詩歌）：新來源 hymn-translation.pages.dev/data/，舊來源 …github.io/hymn-translation/data/（已快取的舊檔離線仍可用）
  if ((u.hostname === 'hymn-translation.pages.dev' && u.pathname.startsWith('/data/')) || u.pathname.includes('/hymn-translation/data/')) {
    e.respondWith(caches.open(DATA).then(async c => {
      const hit = await c.match(e.request);
      const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  // 簡繁轉換庫 OpenCC（約 500KB）：實際轉換時才載（js/text.js 的 loadOpenCC），放進不隨版本清掉的 MODELS，
  // 只下載一次；以前放在 SHELL，每次換版都要重抓。換 OpenCC 版本時要改 MODELS 名稱。
  // AI 降噪模型（約 17MB）：第一次用到才下載，之後一直用快取（換模型時改 MODELS 名稱）
  if (u.origin === location.origin && (u.pathname.includes('/vendor/deepfilternet3/') || u.pathname.endsWith('/vendor/opencc.js'))) {
    e.respondWith(caches.open(MODELS).then(async c => {
      const hit = await c.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r;
    }));
    return;
  }
  // 音訊處理元件（ffmpeg.wasm，約 31MB）：第一次下載後一直用快取，不再重複下載
  if (u.origin === 'https://unpkg.com' && u.pathname.startsWith('/@ffmpeg/core@')) {
    e.respondWith(caches.open(MODELS).then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r;
    }));
    return;
  }
  if (u.origin !== location.origin) return;
  const path = u.pathname;
  // 0.55.0：開網頁先用這台裝置裏的版本，不等網路（以前每次都要等伺服器回應，網路延遲 3 秒就空白 3 秒）。
  // 殼和它的程式檔是同一次安裝存進同一個 SHELL 的，一定配得上；有新版時 sw.js 內容會變，背景裝好後由 controllerchange 換頁，version.json 照舊走網路。
  const shell = e.request.mode === 'navigate' ? shellPage(path) : '';
  if (shell) {
    e.respondWith(caches.open(SHELL).then(c => c.match(shell)).catch(() => null).then(hit => (hit ? plain(hit) : fetch(e.request))));
    return;
  }
  // 其餘 HTML 與 version.json 走網路優先，避免舊版號一直卡住；離線時再退回快取。
  const netFirst = e.request.mode === 'navigate' || path === '/' || path.endsWith('.html') || path.endsWith('/version.json') || /\/recovery-transcript\/?$/.test(path);
  if (netFirst) {
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) {
        const copy = r.clone();
        caches.open(SHELL).then(c => c.put(e.request, copy)).catch(() => {});
      }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => {
    if (hit) return hit;
    return fetch(e.request).then(r => {
      if (cacheable(path, r)) {
        const copy = r.clone();
        caches.open(SHELL).then(c => c.put(e.request, copy)).catch(() => {});
      }
      return r;
    });
  }));
});
