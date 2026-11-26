// 網址抓取的 SSRF 防護：只允許公開 http／https，擋內網、本機與中繼資料位址。

const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};

function parseV4(host) {
  const parts = String(host || '').split('.');
  if (parts.length !== 4) return null;
  const nums = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    if (p.length > 1 && p.startsWith('0')) return 'bad';
    const n = Number(p);
    if (n > 255) return 'bad';
    nums.push(n);
  }
  return nums;
}
function privateV4(nums) {
  const [a, b] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && (b === 168 || b === 0)) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 198 && (b === 18 || b === 19 || b === 51)) return true;
  if (a === 203 && b === 0) return true;
  if (a >= 224) return true;
  return false;
}
function privateV6(host) {
  const h = host.toLowerCase();
  if (h === '::' || h === '::1') return true;
  if (h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
  if (h.startsWith('ff')) return true;
  const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) {
    const v4 = parseV4(mapped[1]);
    return !v4 || v4 === 'bad' || privateV4(v4);
  }
  return false;
}

/** 主機名或 IP 是否不可連。 */
export function isBlockedHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.localdomain') || h.endsWith('.internal') || h.endsWith('.intranet')) return true;
  if (h === 'metadata.google.internal' || h === 'metadata.goog' || h === 'metadata' || h === 'instance-data') return true;
  if (!h.includes('.') && !h.includes(':')) return true;
  const v4 = parseV4(h);
  if (v4 === 'bad') return true;
  if (v4) return privateV4(v4);
  if (h.includes(':')) return privateV6(h);
  if (!/^[a-z0-9.-]+$/.test(h)) return true;
  return false;
}

/** 檢查使用者貼上的網址。回傳標準化後的 URL。 */
export function assertPublicUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); }
  catch { fail('網址不正確'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') fail('只接受公開的 http 或 https 網址');
  if (u.username || u.password) fail('網址不可包含帳號或密碼');
  const host = u.hostname.toLowerCase();
  if (isBlockedHost(host)) fail('不允許連到內網、本機或中繼資料位址');
  u.hash = '';
  return u;
}

export async function lookupPublicHost(host, fetchImpl = fetch) {
  const bare = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (isBlockedHost(bare)) fail('不允許連到內網、本機或中繼資料位址');
  const v4 = parseV4(bare);
  if (v4 && v4 !== 'bad') return [bare];
  if (bare.includes(':')) return [bare];
  const ips = [];
  for (const type of ['A', 'AAAA']) {
    let r;
    try {
      r = await fetchImpl('https://cloudflare-dns.com/dns-query?name=' + encodeURIComponent(bare) + '&type=' + type, {
        headers: { accept: 'application/dns-json' },
        signal: AbortSignal.timeout(8000),
      });
    } catch { fail('無法確認這個網址是否為公開網站', 502); }
    if (!r.ok) fail('無法確認這個網址是否為公開網站', 502);
    const d = await r.json().catch(() => ({}));
    for (const a of d.Answer || []) {
      if (a.type === 1 || a.type === 28) ips.push(String(a.data || '').replace(/\.$/, ''));
    }
  }
  if (!ips.length) fail('找不到這個網址', 404);
  for (const ip of ips) {
    if (isBlockedHost(ip)) fail('不允許連到內網、本機或中繼資料位址');
  }
  return ips;
}

export async function readMax(res, max) {
  const len = Number(res.headers.get('content-length') || '');
  if (Number.isFinite(len) && len > max) fail('檔案超過大小上限', 413);
  if (!res.body || !res.body.getReader) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > max) fail('檔案超過大小上限', 413);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let n = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) {
      try { await reader.cancel(); } catch { /* 已超過上限 */ }
      fail('檔案超過大小上限', 413);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.byteLength; }
  return out;
}

/** 手動跟隨重新導向，每一跳都再檢查。 */
export async function safeFetch(raw, { fetchImpl = fetch, maxBytes = 1024 * 1024, timeoutMs = 15000, accept = '*/*', method = 'GET', body = undefined, headers = {} } = {}) {
  let current = assertPublicUrl(raw).toString();
  for (let hop = 0; hop < 4; hop++) {
    const u = assertPublicUrl(current);
    await lookupPublicHost(u.hostname, fetchImpl);
    let res;
    try {
      res = await fetchImpl(u.toString(), {
        method: hop === 0 ? method : 'GET',
        redirect: 'manual',
        body: hop === 0 ? body : undefined,
        headers: { accept, 'user-agent': 'RecoveryTranscript/1.3', ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      if (e && e.status) throw e;
      const name = e && e.name;
      fail(name === 'TimeoutError' || name === 'AbortError' ? '抓取逾時，已中止' : '無法連到這個網址', 504);
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get('location');
      if (!loc) fail('重新導向沒有目標', 502);
      current = new URL(loc, u).toString();
      try { await res.body?.cancel?.(); } catch { /* 忽略 */ }
      continue;
    }
    if (!res.ok) fail('無法取得這個網址（HTTP ' + res.status + '）', 502);
    const bytes = await readMax(res, maxBytes);
    return { bytes, type: (res.headers.get('content-type') || '').toLowerCase(), finalUrl: u.toString(), headers: res.headers };
  }
  fail('重新導向次數過多', 502);
}
