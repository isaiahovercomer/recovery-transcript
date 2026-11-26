// Service Worker：程式外殼預先快取；語料（經文、詩歌）看過就快取；Gemini 與 ffmpeg 不經過快取
const VERSION = '0.12.0';
const SHELL = `shell-${VERSION}`, DATA = 'corpus-v1';
const FILES = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'favicon.ico',
  'js/app.js', 'js/ui.js', 'js/store.js', 'js/gemini.js', 'js/prompts.js', 'js/doc.js', 'js/export.js', 'js/audio.js', 'js/merge.js', 'js/text.js', 'js/books.js', 'js/install.js', 'js/tools.js', 'js/dsp.js', 'js/claude.js', 'js/groq.js', 'js/auth.js', 'js/version.js', 'js/admin.js', 'js/vocab.js', 'js/samples.js', 'js/recorder.js', 'admin.html', 'vendor/rnnoise/sh.rnnn',
  'vendor/opencc.js', 'vendor/diff-match-patch.js', 'vendor/docx.iife.js',
  'vendor/ffmpeg/index.js', 'vendor/ffmpeg/classes.js', 'vendor/ffmpeg/const.js', 'vendor/ffmpeg/errors.js', 'vendor/ffmpeg/types.js', 'vendor/ffmpeg/utils.js', 'vendor/ffmpeg/worker.js',
  'vendor/ffmpeg-util/index.js', 'vendor/ffmpeg-util/const.js', 'vendor/ffmpeg-util/errors.js', 'vendor/ffmpeg-util/types.js',
  'icons/emblem.svg', 'icons/favicon.svg', 'icons/favicon-32.png', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== DATA).map(k => caches.delete(k)))).then(() => self.clients.claim()));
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
  if (u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
