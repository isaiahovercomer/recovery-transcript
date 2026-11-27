// Service Worker：程式外殼預先快取；語料（經文、詩歌）看過就快取；Gemini 與 ffmpeg 不經過快取
const VERSION = '0.23.9';
const SHELL = `shell-${VERSION}`, DATA = 'corpus-v1', MODELS = 'models-dfn3-v1';
const FILES = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'favicon.ico',
  'js/app.js', 'js/ui.js', 'js/store.js', 'js/gemini.js', 'js/prompts.js', 'js/doc.js', 'js/export.js', 'js/pdf-export.js', 'js/audio.js', 'js/merge.js', 'js/align.js', 'js/zh-cap-num.js', 'js/outline-parse.js', 'js/text.js', 'js/books.js', 'js/install.js', 'js/tools.js', 'js/dsp.js', 'js/claude.js', 'js/groq.js', 'js/auth.js', 'js/version.js', 'js/admin.js', 'js/collab.js', 'js/vocab.js', 'js/samples.js', 'js/recorder.js', 'js/dfn.js', 'js/docx-read.js', 'js/photos.js', 'js/jobs.js', 'js/dfn-worker.js', 'js/public.js', 'js/outline-nav.js', 'js/merge-source.js', 'js/merge-persist.js', 'js/doc-edit.js', 'js/publish-access.js', 'js/filenames.js', 'js/rec-file.js', 'js/net-resume.js', 'js/friendly-error.js', 'js/translate-units.js', 'js/eta-progress.js', 'js/storage-space.js', 'js/update-check.js', 'js/update-banner.js', 'js/gemini-sse.js', 'js/transcript-guard.js', 'js/zh-refs.js', 'js/steps.js', 'js/merge-hits.js', 'js/publish.js', 'js/source.js', 'js/split.js', 'js/stages-core.js', 'js/ai-chain.js', 'js/pdftext.js', 'js/page.js', 'page.html', 'admin.html', 'vendor/rnnoise/sh.rnnn',
  'vendor/opencc.js', 'vendor/diff-match-patch.js', 'vendor/docx.iife.js',
  'vendor/ffmpeg/index.js', 'vendor/ffmpeg/classes.js', 'vendor/ffmpeg/const.js', 'vendor/ffmpeg/errors.js', 'vendor/ffmpeg/types.js', 'vendor/ffmpeg/utils.js', 'vendor/ffmpeg/worker.js',
  'vendor/ffmpeg-util/index.js', 'vendor/ffmpeg-util/const.js', 'vendor/ffmpeg-util/errors.js', 'vendor/ffmpeg-util/types.js',
  'icons/emblem.svg', 'icons/favicon.svg', 'icons/favicon-32.png', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  // 換版後接管所有分頁並強制導向一次：主程式若載入失敗（卡在「載入中…」），也能立刻拿到新外殼，不必再手動重開。
  e.waitUntil(
    caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== DATA && k !== MODELS).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then(list => Promise.all(list.map(c => typeof c.navigate === 'function' ? c.navigate(c.url) : null)))
  );
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.pathname.includes('/hymn-translation/data/')) {
    e.respondWith(caches.open(DATA).then(async c => {
      const hit = await c.match(e.request);
      const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  // AI 降噪模型（約 17MB）：第一次用到才下載，之後一直用快取（換模型時改 MODELS 名稱）
  if (u.origin === location.origin && u.pathname.includes('/vendor/deepfilternet3/')) {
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
  // HTML 與 version.json 改走網路優先，避免 cache-first 把舊殼或舊版號一直卡住；離線時再退回快取。
  const path = u.pathname;
  const netFirst = e.request.mode === 'navigate' || path.endsWith('.html') || path.endsWith('/version.json') || /\/recovery-transcript\/?$/.test(path);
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
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
