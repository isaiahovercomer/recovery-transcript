import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  OPUS_SHARE_BITRATE, compressionRatio, compressionLabel, fileSizeDurationText,
  localAudioStatsText, compressReassureText, expectedOpusBytes, isPlausibleOpusSize,
  uploadQuery, verifyUploadReceipt, receiptMismatchMessage, sha256Hex, maybeSha256,
  HASH_MAX, shouldKeepOriginal, releaseOrigIfConfirmed, rememberOriginalAudio,
  shareAudioJobs, fileFromShareJob, runShareAudioUploads, uploadSuccessText, origBlobKey,
} from '../../js/audio-share.js';

// 線上「感恩節特會 第二篇（壓縮）.ogg」實測（唯讀副本 ffprobe）：12,182,712 位元組、5037.167813 秒、約 19.3 kbps。
const LIVE_SIZE = 12_182_712;
const LIVE_DURATION = 5037.167813;
const SAID_ORIG = 41 * 1024 * 1024;

test('20 kbps Opus 可合理解釋 41MB → 11.6MB 且時長約 84 分', () => {
  const expect20k = expectedOpusBytes(LIVE_DURATION, OPUS_SHARE_BITRATE);
  assert.ok(Math.abs(expect20k - Math.round(LIVE_DURATION * 20_000 / 8)) < 2);
  assert.equal(isPlausibleOpusSize(LIVE_SIZE, LIVE_DURATION), true);
  // 實測位元率 19348，落在 20k 目標附近，不是截成短檔
  const bps = LIVE_SIZE * 8 / LIVE_DURATION;
  assert.ok(bps > 18_000 && bps < 22_000);
  const r = compressionRatio(SAID_ORIG, LIVE_SIZE);
  assert.ok(r > 0.25 && r < 0.32);
  assert.match(compressionLabel(SAID_ORIG, LIVE_SIZE), /由 41\.0 MB 壓縮，約 28%/);
  // 約 1:23:57
  assert.match(fileSizeDurationText({ size: LIVE_SIZE, origSize: SAID_ORIG, duration: LIVE_DURATION, compressed: true }), /長 1:23:57・11\.6 MB・（由 41\.0 MB 壓縮，約 28%）/);
});

test('localAudioStatsText 與安心說明同時列出原檔、壓縮後、時長', () => {
  const audio = { origSize: SAID_ORIG, procSize: LIVE_SIZE, duration: LIVE_DURATION, chunks: [1, 2, 3] };
  assert.match(localAudioStatsText(audio), /原檔 41\.0 MB・壓縮後 11\.6 MB（約 28%）.+1:23:57・3 段/);
  assert.match(compressReassureText(audio), /壓縮後會上傳 11\.6 MB（原檔 41\.0 MB），時長 1:23:57/);
});

test('uploadQuery 附加 duration 與 origSize', () => {
  assert.equal(uploadQuery({}), '');
  assert.equal(uploadQuery({ duration: 61.27 }), '?duration=61.3');
  assert.equal(uploadQuery({ duration: 5037.16, origSize: SAID_ORIG }), '?duration=5037.2&origSize=42991616');
  assert.equal(uploadQuery({ origSize: 0, duration: 0 }), '');
});

test('verifyUploadReceipt 比對大小與雜湊；缺雜湊時只核對大小', () => {
  assert.deepEqual(verifyUploadReceipt({ localSize: 12, remote: { size: 12, sha256: 'aa' }, localHash: 'aa' }), { ok: true, reason: 'size-hash' });
  assert.equal(verifyUploadReceipt({ localSize: 12, remote: { size: 11 } }).ok, false);
  assert.equal(verifyUploadReceipt({ localSize: 12, remote: { size: 11 } }).reason, 'size');
  assert.equal(verifyUploadReceipt({ localSize: 12, localHash: 'aa', remote: { size: 12, sha256: 'bb' } }).reason, 'hash');
  assert.equal(verifyUploadReceipt({ localSize: 12, localHash: 'aa', remote: { size: 12 } }).ok, true);
  assert.equal(verifyUploadReceipt({ localSize: 12, remote: null }).reason, 'missing');
  assert.match(receiptMismatchMessage({ ok: false, reason: 'size', localSize: SAID_ORIG, remoteSize: LIVE_SIZE }), /41\.0 MB/);
  assert.match(receiptMismatchMessage({ ok: false, reason: 'size', localSize: 1, remoteSize: 2 }, { retrying: true }), /正在重新上傳/);
});

test('sha256Hex 與 maybeSha256 對同一內容一致', async () => {
  const raw = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4]);
  const expect = createHash('sha256').update(Buffer.from(raw)).digest('hex');
  assert.equal(await sha256Hex(raw), expect);
  const file = { size: raw.byteLength, arrayBuffer: async () => raw.buffer };
  assert.equal(await maybeSha256(file), expect);
  assert.equal(await maybeSha256({ size: HASH_MAX + 1, arrayBuffer: async () => raw.buffer }), '');
});

test('rememberOriginalAudio 寫入 origKey 且確認前不釋放', async () => {
  const store = new Map();
  const blobs = {
    put: (k, v) => store.set(k, v),
    get: k => store.get(k),
    remove: k => store.delete(k),
  };
  const file = { size: 100, name: '現場.m4a', type: 'audio/mp4' };
  const p = { id: 'abc', audio: { name: '現場.m4a', procKey: 'abc:proc', duration: 10 } };
  store.set('abc:proc', { size: 40 });
  await rememberOriginalAudio(p, file, blobs);
  assert.equal(p.audio.origKey, origBlobKey('abc'));
  assert.equal(p.audio.origSize, 100);
  assert.equal(p.audio.procSize, 40);
  assert.equal(p.audio.shareConfirmed, false);
  assert.equal(store.has('abc:orig'), true);
  assert.equal(shouldKeepOriginal(p), true);
  assert.equal(await releaseOrigIfConfirmed(p, blobs), false);
  assert.equal(store.has('abc:orig'), true);
  p.audio.shareConfirmed = true;
  assert.equal(shouldKeepOriginal(p), false);
  assert.equal(await releaseOrigIfConfirmed(p, blobs), true);
  assert.equal(store.has('abc:orig'), false);
  assert.equal(p.audio.origKey, '');
});

test('勾選也上傳原檔時，確認前不釋放；錄音 key 永不刪', async () => {
  const store = new Map([['rec1', { size: 9 }]]);
  const blobs = { put() {}, get: k => store.get(k), remove: k => store.delete(k) };
  const p = {
    id: 'x',
    recording: { key: 'rec1' },
    audio: { origKey: 'rec1', shareConfirmed: true, uploadOriginal: true, origShareConfirmed: true },
  };
  assert.equal(shouldKeepOriginal(p), true);
  assert.equal(await releaseOrigIfConfirmed(p, blobs), false);
  assert.equal(store.has('rec1'), true);
  const q = { id: 'y', audio: { origKey: 'y:orig', shareConfirmed: true, uploadOriginal: true, origShareConfirmed: false } };
  store.set('y:orig', { size: 1 });
  assert.equal(shouldKeepOriginal(q), true);
  assert.equal(await releaseOrigIfConfirmed(q, blobs), false);
});

test('shareAudioJobs 預設只傳壓縮檔，勾選才加原檔', () => {
  const p = {
    audio: { name: '感恩節特會 第二篇.m4a', procKey: 'p:proc', origKey: 'p:orig', origName: '感恩節特會 第二篇.m4a', origMime: 'audio/mp4', origSize: SAID_ORIG, duration: LIVE_DURATION, uploadOriginal: false },
  };
  const only = shareAudioJobs(p);
  assert.equal(only.length, 1);
  assert.equal(only[0].role, 'compressed');
  assert.equal(only[0].name, '感恩節特會 第二篇（壓縮）.ogg');
  assert.equal(only[0].origSize, SAID_ORIG);
  p.audio.uploadOriginal = true;
  const both = shareAudioJobs(p);
  assert.equal(both.length, 2);
  assert.equal(both[1].role, 'original');
  assert.equal(both[1].name, '感恩節特會 第二篇.m4a');
});

test('無壓縮檔時 shareAudioJobs 傳原檔', () => {
  const p = { audio: { name: 'a.webm', origKey: 'p:orig', origName: 'a.webm', duration: 10 }, recording: { key: 'p:orig' } };
  const jobs = shareAudioJobs(p);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].role, 'original');
  assert.equal(shareAudioJobs({ audio: { name: 'x' } }).length, 0);
});

test('runShareAudioUploads 核對後標記確認並釋放可丟的原檔', async () => {
  const store = new Map();
  store.set('p:proc', { size: 50, type: 'audio/ogg' });
  store.set('p:orig', { size: 200, type: 'audio/mp4' });
  const blobs = { get: k => store.get(k), remove: k => store.delete(k) };
  class FakeFile {
    constructor(parts, name, opts) { this.parts = parts; this.name = name; this.type = (opts && opts.type) || ''; this.size = parts[0].size; }
  }
  const p = {
    id: 'p', serverId: 'm1',
    audio: { name: '現場.m4a', procKey: 'p:proc', origKey: 'p:orig', origName: '現場.m4a', origSize: 200, duration: 12, uploadOriginal: true },
  };
  const calls = [];
  const uploadMeetingFile = async (id, file, kind, onP, dur, opts) => {
    calls.push({ id, name: file.name, kind, dur, origSize: opts && opts.origSize });
    return { id: 'f' + calls.length, size: file.size, duration: dur, sha256: 'ab' };
  };
  const uploaded = await runShareAudioUploads(p, {
    uploadMeetingFile, blobs, FileCtor: FakeFile, saveProject: async () => {},
    markCompressed: (proj, out) => { proj.audio.serverFileId = out.id; },
    markOriginal: (proj, out) => { proj.audio.origServerFileId = out.id; },
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].name, '現場（壓縮）.ogg');
  assert.equal(calls[0].origSize, 200);
  assert.equal(calls[1].name, '現場.m4a');
  assert.equal(p.audio.shareConfirmed, true);
  assert.equal(p.audio.origShareConfirmed, true);
  assert.equal(store.has('p:orig'), false);
  assert.match(uploadSuccessText(uploaded), /壓縮檔 50 B、長 00:12，由 200 B 壓縮/);
  assert.match(uploadSuccessText(uploaded), /原始檔 200 B/);
  assert.match(uploadSuccessText(uploaded), /伺服器大小與本機相符/);
});

test('fileFromShareJob 讀不到 blob 就回傳 null', async () => {
  assert.equal(await fileFromShareJob({ audio: {} }, { key: 'missing', name: 'a' }, { blobs: { get: async () => null }, FileCtor: class {} }), null);
});
