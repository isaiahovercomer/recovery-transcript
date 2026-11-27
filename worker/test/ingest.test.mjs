import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handle } from '../src/index.js';
import { assertPublicUrl, isBlockedHost } from '../src/urlguard.js';
import { captionScore, captionsToText, htmlToText, pickCaption, youtubeId } from '../src/ingest.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');

function failUrl(raw) {
  assert.throws(() => assertPublicUrl(raw), /只接受公開|不允許|不可包含|不正確/);
}

test('網址防護擋下內網、本機與中繼資料', () => {
  failUrl('file:///etc/passwd');
  failUrl('http://localhost/admin');
  failUrl('http://127.0.0.1/');
  failUrl('http://127.0.0.1:8787/');
  failUrl('http://10.1.2.3/');
  failUrl('http://192.168.0.8/secret');
  failUrl('http://172.16.0.4/');
  failUrl('http://169.254.169.254/latest/meta-data');
  failUrl('http://metadata.google.internal/');
  failUrl('http://[::1]/');
  failUrl('http://user:pass@example.com/');
  failUrl('ftp://example.com/a.pdf');
  failUrl('http://2130706433/');
  assert.equal(isBlockedHost('metadata.goog'), true);
  assert.equal(assertPublicUrl('https://example.com/a.pdf?x=1').hostname, 'example.com');
  assert.equal(assertPublicUrl('http://8.8.8.8/file.txt').hostname, '8.8.8.8');
});

test('YouTube 連結、字幕優先順序與網頁文字', () => {
  assert.equal(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://www.youtube.com/live/abcdefghijk'), 'abcdefghijk');
  assert.equal(youtubeId('https://www.youtube.com/shorts/abcdefghijk?feature=share'), 'abcdefghijk');
  assert.equal(youtubeId('https://example.com/watch?v=dQw4w9WgXcQ'), '');
  const tracks = [
    { baseUrl: 'https://www.youtube.com/api/timedtext?lang=en', languageCode: 'en', kind: 'asr' },
    { baseUrl: 'https://www.youtube.com/api/timedtext?lang=zh-Hans', languageCode: 'zh-Hans' },
    { baseUrl: 'https://www.youtube.com/api/timedtext?lang=zh-Hant', languageCode: 'zh-Hant', kind: 'asr' },
  ];
  assert.equal(pickCaption(tracks).languageCode, 'zh-Hant');
  assert.ok(captionScore({ languageCode: 'zh-TW' }) > captionScore({ languageCode: 'zh-CN' }));
  assert.ok(captionScore({ languageCode: 'zh-Hant' }) > captionScore({ languageCode: 'zh-Hant', kind: 'asr' }));
  const text = captionsToText(JSON.stringify({ events: [{ segs: [{ utf8: '我們是' }, { utf8: '藉著' }] }, { segs: [{ utf8: '\n' }] }, { segs: [{ utf8: '生命。' }] }] }));
  assert.match(text, /藉著/);
  assert.match(text, /生命/);
  const html = htmlToText('<html><head><style>p{}</style><script>alert(1)</script></head><body><nav>選單</nav><article><h1>標題</h1><p>正文甲</p><p>正文乙</p></article></body></html>');
  assert.match(html, /標題/);
  assert.match(html, /正文甲/);
  assert.equal(html.includes('alert'), false);
  assert.equal(html.includes('選單'), false);
});

function d1(db) {
  const runWith = (sql, args) => ({
    sql, args,
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: info.changes || 0 } }; },
  });
  return {
    prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; },
    async batch(stmts) { for (const s of stmts) await s.run(); },
  };
}
function envOf(db) {
  return {
    DB: d1(db), FILES: null, MASTER_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
    ALLOWED_ORIGINS: 'https://example.com', ADMIN_EMAILS: 'admin@example.com',
    GOOGLE_CLIENT_ID: 'test-client', LINE_CHANNEL_ID: 'line', LIFF_ID: 'liff',
  };
}
function user(db) {
  const now = Date.now();
  db.prepare('INSERT INTO users (id, name, picture, status, role, note, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run('ownerownerownerowner', '建立者', '', 'approved', 'user', '', now, now);
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run('owner-token', 'ownerownerownerowner', now + 864e5);
}
function req(path, body) {
  return new Request('https://api.test' + path, {
    method: 'POST',
    headers: { authorization: 'Bearer owner-token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('抓取網址會擋下重新導向到內網，並讀取公開網頁', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const env = envOf(db);
  user(db);
  const orig = global.fetch;
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('dns-query')) {
      const name = new URL(u).searchParams.get('name');
      const ip = name === 'evil.example' || name === 'docs.example' ? '93.184.216.34' : '127.0.0.1';
      return new Response(JSON.stringify({ Answer: [{ type: 1, data: ip }] }), { headers: { 'content-type': 'application/json' } });
    }
    if (u.startsWith('https://evil.example/go')) {
      return new Response('', { status: 302, headers: { location: 'http://127.0.0.1/secret' } });
    }
    if (u.startsWith('https://docs.example/note')) {
      return new Response('<html><head><title>聚會筆記</title></head><body><article><p>今天交通到生命。</p></article></body></html>', {
        status: 200, headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }
    return new Response('no', { status: 404 });
  };
  try {
    const blocked = await handle(req('/ingest/url', { url: 'https://evil.example/go' }), env);
    const blockedBody = await blocked.json();
    assert.equal(blocked.status, 400);
    assert.match(blockedBody.error.message, /不允許/);
    const ok = await handle(req('/ingest/url', { url: 'https://docs.example/note' }), env);
    const body = await ok.json();
    assert.equal(ok.status, 200);
    assert.equal(body.kind, 'html');
    assert.equal(body.title, '聚會筆記');
    assert.match(body.text, /生命/);
    assert.equal(JSON.stringify(body).includes('owner-token'), false);
  } finally {
    global.fetch = orig;
  }
});

test('YouTube 有繁體字幕時直接整理，不呼叫 Gemini', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const env = envOf(db);
  user(db);
  const orig = global.fetch;
  let gemini = 0;
  global.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('dns-query')) {
      return new Response(JSON.stringify({ Answer: [{ type: 1, data: '142.250.190.78' }] }), { headers: { 'content-type': 'application/json' } });
    }
    if (u.includes('/youtubei/v1/player')) {
      return new Response(JSON.stringify({
        playabilityStatus: { status: 'OK' },
        videoDetails: { title: '週三信息', videoId: 'abcdefghijk' },
        captions: { playerCaptionsTracklistRenderer: { captionTracks: [
          { baseUrl: 'https://www.youtube.com/api/timedtext?v=abcdefghijk&lang=zh-Hans', languageCode: 'zh-Hans' },
          { baseUrl: 'https://www.youtube.com/api/timedtext?v=abcdefghijk&lang=zh-Hant', languageCode: 'zh-Hant' },
        ] } },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.includes('/api/timedtext') && u.includes('zh-Hant')) {
      assert.equal(opts.method, 'GET');
      return new Response(JSON.stringify({ events: [{ segs: [{ utf8: '藉著那靈而活。' }] }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.includes('generativelanguage.googleapis.com')) { gemini++; return new Response('{}', { status: 500 }); }
    return new Response('no', { status: 404 });
  };
  try {
    const res = await handle(req('/ingest/url', { url: 'https://youtu.be/abcdefghijk' }), env);
    const body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    assert.equal(body.kind, 'youtube');
    assert.equal(body.via, 'captions');
    assert.equal(body.lang, 'zh-Hant');
    assert.match(body.text, /藉著那靈而活/);
    assert.equal(gemini, 0);
    assert.equal(JSON.stringify(body).includes('@'), false);
  } finally {
    global.fetch = orig;
  }
});
