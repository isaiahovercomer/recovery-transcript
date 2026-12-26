// 0.51.0：功能模組只在第一次使用時下載；同時呼叫共用同一個 Promise，失敗後可重試。
const loaders = {
  project: () => import('./feature-project.js'),
  audio: () => import('./feature-audio.js'),
  outline: () => import('./feature-outline.js'),
  tools: () => import('./feature-tools.js'),
  merge: () => import('./feature-merge.js'),
  analysis: () => import('./feature-analysis.js'),
  minutes: () => import('./feature-minutes.js'),
  settings: () => import('./feature-settings.js'),
  help: () => import('./feature-help.js'),
  review: () => import('./feature-review.js'),
  background: () => import('./feature-background.js'),
};
const pending = new Map();
export function loadFeature(name) {
  if (!Object.hasOwn(loaders, name)) return Promise.reject(new Error('未知的功能模組：' + name));
  if (!pending.has(name)) {
    const needsSync = ['project', 'audio', 'outline', 'tools', 'merge', 'analysis', 'minutes'].includes(name);
    const p = Promise.resolve().then(async () => {
      const [m] = await Promise.all([loaders[name](), needsSync ? import('./feature-sync.js') : null]);
      return m;
    });
    pending.set(name, p);
    p.catch(() => { if (pending.get(name) === p) pending.delete(name); });
  }
  return pending.get(name);
}
export function featureLoadError(e) {
  console.warn('[lazy] 功能模組載入失敗', e);
  const el = document.getElementById('main');
  const msg = '這個功能載入失敗，請確認網路後重新整理。';
  if (el) {
    const box = document.createElement('p');
    box.className = 'notice warn';
    box.setAttribute('role', 'alert');
    box.textContent = msg;
    el.replaceChildren(box);
  }
}
