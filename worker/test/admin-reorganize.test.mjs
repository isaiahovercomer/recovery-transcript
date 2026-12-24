// 管理後台整理（前台 0.43.1）：分區、規則檢查、一鍵套用的設定都是後端真的收的欄位
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const ad = readFileSync(new URL('../../js/admin.js', import.meta.url), 'utf8');
const idx = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');

test('一鍵套用建議設定：每個欄位後端 /admin/config 都收，值是規則要的', () => {
  const m = ad.match(/const RULE_CONFIG = \{([^}]*)\}/); assert.ok(m);
  const keys = [...m[1].matchAll(/(\w+):/g)].map(x => x[1]);
  assert.deepEqual(keys, ['engine', 'segMode', 'geminiAudio', 'legacyDirectFallback', 'textOrder', 'quoteEngine']);
  const allowed = idx.match(/const allowed = \[([^\]]*)\]/)[1];
  for (const k of keys) assert.ok(allowed.includes(`'${k}'`), `後端不收 ${k}`);
  assert.match(m[1], /engine: 'scribe'/); assert.match(m[1], /segMode: 'scribe'/);
  assert.match(m[1], /geminiAudio: false/); assert.match(m[1], /legacyDirectFallback: false/);
  assert.match(m[1], /textOrder: 'claude,openai,gemini'/); assert.match(m[1], /quoteEngine: 'auto'/);
});

test('後台依序是：規則檢查、金鑰、引擎與模型；金鑰與設定都分成「錄音辨識」「文字工作」', () => {
  assert.match(ad, /rulesCard\(\), keysCard\(\), modelsCard\(\)/);
  for (const t of ['一、文字工作　Claude → OpenAI → Gemini', '二、錄音辨識　ElevenLabs → Deepgram → Cloudflare', '一、錄音辨識　ElevenLabs Scribe → Cloudflare Whisper', '二、文字工作　Claude → OpenAI → Gemini', '三、Gemini 的模型'])
    assert.ok(ad.includes(t), t);
  assert.ok(!/錄音辨識、綱要 OCR 仍用 Gemini/.test(ad), '舊的過時說明不再出現');
});

test('設定欄位一個都沒掉：儲存時送出的每個欄位仍有對應的輸入欄', () => {
  for (const f of ['m.ocr', 'm.transcribe', 'm.light', 'm.analyze', 'engine', 'legacyDirectFallback', 'segMode', 'geminiAudio', 'liveMode', 'geminiTier', 'textOrderSel', 'groqModel', 'openaiModel', 'openaiTextModel', 'groqTextModel', 'qe', 'claudeModel', 'domains'])
    assert.equal((ad.match(new RegExp(`fld\\('[^']*', ${f.replace('.', '\\.')}[,)]`, 'g')) || []).length, 1, `${f} 要剛好出現在一個欄位`);
});
