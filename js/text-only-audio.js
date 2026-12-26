const STAGE_KEYS = ['raw', 'clean', 'correct', 'para', 'quote', 'final'];
const textish = v => String(v || '').trim();
function stagesHaveText(st) {
  return !!(st && Object.values(st).some(a => Array.isArray(a) && a.some(x => textish(x))));
}
export function ensureTextOnlyAudio(p) {
  if (!p || p.sample) return false;
  if (p.audio && !p.audio.textOnly) return false;
  const n = Math.max(0, ...STAGE_KEYS.map(k => (p.stages && Array.isArray(p.stages[k]) ? p.stages[k].length : 0)));
  if (!n || !stagesHaveText(p.stages)) return false;
  if (p.audio && (p.audio.chunks || []).length === n) return false;
  p.audio = { name: '這台裝置沒有錄音（只有文字）', size: 0, duration: 0, mode: 'text', textOnly: true,
    chunks: Array.from({ length: n }, (_, i) => ({ i, start: 0, dur: 0 })) };
  return true;
}

