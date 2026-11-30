// Per-segment speaker identification and template hints.
const label = /^@([^：:\n]{1,20})[：:]/;
const rosterName = r => typeof r === 'string' ? r.split(/[｜|]/)[0].trim() : String(r?.name || '').trim();
export function segmentSpeakers(p) {
  const out = [], stages = p.stages || {};
  for (let i = 0; i < (p.audio?.chunks?.length || 0); i++) {
    let text = '';
    for (const stage of ['quote', 'para', 'correct', 'clean', 'raw']) if (stages[stage]?.[i] != null) { text = stages[stage][i]; break; }
    const found = new Map();
    for (const line of String(text || '').split('\n')) {
      const m = line.match(label); if (!m) continue;
      const utterance = line.slice(m[0].length).trim();
      if (!found.has(m[1])) found.set(m[1], { i, spk: m[1], lines: [], chars: 0 });
      const row = found.get(m[1]); row.chars += utterance.length;
      if (row.lines.length < 3) row.lines.push(utterance.slice(0, 100));
    }
    out.push(...found.values());
  }
  return out;
}
export const nameFor = (p, i, spk) => p.speakers?.[`${i}#${spk}`] || p.speakers?.[spk] || '';
export function applySegmentSpeakers(p, i, text) { return String(text).replace(/^@([^：:\n]{1,20})[：:]/gm, (m, spk) => { const name = nameFor(p, i, spk); return name ? `@${name}：` : m; }); }
export function speakerPrompt({ roster = [], hints = [], templateName = '' } = {}) {
  return `你是交通會議發言者辨識助手。辨認每一段的每個標記；段落編號 seg 從 1 開始。同一人的每段都必須使用相同名字。根據逐字稿中的稱呼，例如「請陳弟兄報告」「我是李弟兄」「謝謝王弟兄」，比較報告主題與名單中平常負責的事、提示，以及相鄰段落的延續性。不確定時名字留空且信心低。不可編造名單以外且逐字稿未說出的名字，弟兄或姊妹稱呼照原文。範本：${templateName}\n名單：${JSON.stringify(roster)}\n提示：${JSON.stringify(hints)}\n只輸出 JSON：{"speakers":[{"seg":1,"spk":"spk_1","name":"陳弟兄","confidence":"high|medium|low","why":"short reason"}],"hints":[{"name":"陳弟兄","topics":["訓練中心"],"cues":["主席稱呼他陳弟兄"]}]}`;
}
export function speakerInput(segments, { maxChars = 40000 } = {}) {
  const items = segments.map(s => ({...s, lines: [...s.lines]}));
  const render = () => { let last = -1; return items.map(s => { const head = s.i !== last ? `【第 ${s.i + 1} 段】\n` : ''; last = s.i; return head + `@${s.spk}：` + (s.lines.length ? s.lines.join('\n') : '') + '\n'; }).join(''); };
  while (render().length > maxChars) { const candidates = items.filter(x => x.lines.length > 1).sort((a,b) => b.lines.join('').length - a.lines.join('').length); if (!candidates.length) break; candidates[0].lines.pop(); }
  let result = render();
  while (result.length > maxChars) { const candidates = items.filter(x => x.lines[0]?.length).sort((a,b) => b.lines[0].length - a.lines[0].length); if (!candidates.length) break; const line = candidates[0].lines[0]; candidates[0].lines[0] = line.slice(0, Math.max(0, line.length - (result.length - maxChars))); result = render(); }
  return result;
}
export function normalizeMapping(raw, segments, { roster = [], toTrad = x => x } = {}) {
  const entries = Array.isArray(raw?.speakers) ? raw.speakers : [];
  return segments.map(s => { const x = entries.find(r => Number(r.seg) === s.i + 1 && r.spk === s.spk) || {}; let name = toTrad(String(x.name || '')).trim().slice(0,20); if (name && !/(弟兄|姊妹)$/.test(name)) name = roster.map(rosterName).find(n => n === name + '弟兄' || n === name + '姊妹') || name; return {i:s.i, spk:s.spk, name, confidence:['high','medium','low'].includes(x.confidence) ? x.confidence : 'low', why:toTrad(String(x.why || '')).trim()}; });
}
export function unifyNames(rows) { const names = new Map(), people = new Map(); let unknown = 0; const result = rows.map(r => { const key = String(r.name || '').normalize('NFKC').replace(/\s/g,''); if (!key) { unknown++; return {...r, name:''}; } if (!names.has(key)) names.set(key, r.name.trim()); const name = names.get(key); if (!people.has(name)) people.set(name,new Set()); people.get(name).add(r.i); return {...r,name}; }); return {rows:result, summary:{people:[...people].map(([name,s]) => ({name,segments:s.size})),unknown}}; }
export function mappingToSpeakers(rows, existing = {}) { const result = {...existing}; for (const r of rows) { const key = `${r.i}#${r.spk}`; if (r.name?.trim()) result[key] = r.name.trim(); else delete result[key]; } return result; }
export function minutesReplacements(rows, existingSpeakers = {}) { const names = new Map(); const add = (spk,name) => { if (!name) return; if (!names.has(spk)) names.set(spk,new Set()); names.get(spk).add(name); }; for (const [k,v] of Object.entries(existingSpeakers || {})) if (!k.includes('#')) add(k,v); for (const r of rows) add(r.spk,r.name); const replacements = [], ambiguous = []; for (const [spk,set] of names) if (set.size === 1) replacements.push([spk,[...set][0]]); else ambiguous.push(spk); return {replacements,ambiguous}; }
export function applyToMinutes(minutes, replacements) { let text = String(minutes || ''); for (const [spk,name] of replacements) { const escaped = spk.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'); text = text.replace(new RegExp(`(?<![\\w])@?${escaped}(?![\\w])`,'g'), () => name); } return text; }
export function mergeHints(body = {}, hints = [], rows = []) { const allowed = new Set(rows.map(r => r.name).filter(Boolean)); const map = new Map(); for (const h of [...(Array.isArray(body.speakerHints) ? body.speakerHints : []), ...(Array.isArray(hints) ? hints : []).filter(h => allowed.has(h?.name))]) { const name = String(h?.name || '').trim().slice(0,40); if (!name) continue; if (!map.has(name)) { if (map.size >= 40) continue; map.set(name,{name,topics:[],cues:[]}); } const dest = map.get(name); for (const key of ['topics','cues']) for (const item of Array.isArray(h[key]) ? h[key] : []) { const s = String(item || '').trim().slice(0,40); if (s && !dest[key].includes(s) && dest[key].length < 8) dest[key].push(s); } } return {...body,speakerHints:[...map.values()]}; }
