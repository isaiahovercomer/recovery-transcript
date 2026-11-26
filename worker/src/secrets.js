// 設定與金鑰（AES-GCM）。明文金鑰只在 Worker 記憶體裡短暫出現，不回傳給前台。
const enc = new TextEncoder();

async function aesKey(env) {
  if (!env.MASTER_KEY) throw new Error('後端缺少 MASTER_KEY');
  const raw = Uint8Array.from(atob(env.MASTER_KEY), c => c.charCodeAt(0));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encrypt(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), enc.encode(text)));
  const all = new Uint8Array(12 + ct.length);
  all.set(iv);
  all.set(ct, 12);
  return btoa(String.fromCharCode(...all));
}
export async function decrypt(env, b64) {
  const all = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await aesKey(env), all.slice(12));
  return new TextDecoder().decode(pt);
}
export async function getSetting(env, k) {
  const r = await env.DB.prepare('SELECT v FROM settings WHERE k = ?').bind(k).first();
  return r ? r.v : null;
}
export async function setSetting(env, k, v) {
  if (v == null) return env.DB.prepare('DELETE FROM settings WHERE k = ?').bind(k).run();
  return env.DB.prepare('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, v).run();
}
