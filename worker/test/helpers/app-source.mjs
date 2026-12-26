// 0.51.0：app.js 拆成啟動核心與按需功能模組；檢查整個前台行為的測試一起讀這些檔。
import { readFileSync, readdirSync } from 'node:fs';
const dir = new URL('../../../js/', import.meta.url);
export function readAppSource() {
  const features = readdirSync(dir).filter(f => /^feature-.*\.js$/.test(f) && f !== 'feature-loader.js').sort();
  const extra = ['collab-home.js', 'publish-context.js', 'merge-saved.js', 'time-format.js', 'text-only-audio.js', 'runtime-state.js', 'export-lazy.js'];
  return ['app.js', ...features, ...extra].map(f => readFileSync(new URL(f, dir), 'utf8')).join('\n');
}
export function readAdminSource() {
  return ['admin.js', 'admin-meetings.js'].map(f => readFileSync(new URL(f, dir), 'utf8')).join('\n');
}
