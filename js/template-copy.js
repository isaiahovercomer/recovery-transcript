// 1.28.1／0.37.0：「複製成我的」——後端不允許自己的範本同名，名稱被用過就自動改成「（複本 2）」「（複本 3）」…

export function copyName(name, n, max = 80) {
  const suffix = n <= 1 ? '（複本）' : `（複本 ${n}）`;
  return String(name || '').slice(0, Math.max(1, max - suffix.length)) + suffix;
}

export async function copyTemplate(t, { max = 80, post = async body => (await import('./auth.js')).api('/templates', { method: 'POST', body }) } = {}) {
  for (let n = 1; n <= 20; n++) {
    try {
      return await post({ name: copyName(t.name, n, max), category: t.category, description: t.description, body: t.body || {} });
    } catch (e) {
      if (e && e.code === 'duplicate_name') continue;
      throw e;
    }
  }
  throw new Error('同名的複本太多了，請先把舊的複本改名或封存。');
}
