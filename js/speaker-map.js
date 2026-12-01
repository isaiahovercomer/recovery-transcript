// 發言者名單對應（0.34.0）：Gemini 每段各自標 spk_1、spk_2…，跨段不一致；這裏把每段的標記對應到名字（存在 p.speakers 的「段#標記」鍵），並把確認過的對應記成範本提示。不用聲紋。純函式，前台與測試共用。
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
// 0.34.1：這一段明確清空（存成空字串）時，不再退回舊的全域對應（以前清空後匯出仍寫舊名字）
export const nameFor = (p, i, spk) => { const sp = p.speakers || {}, k = `${i}#${spk}`; return Object.prototype.hasOwnProperty.call(sp, k) ? (sp[k] || '') : (sp[spk] || ''); };
export function applySegmentSpeakers(p, i, text) { return String(text).replace(/^@([^：:\n]{1,20})[：:]/gm, (m, spk) => { const name = nameFor(p, i, spk); return name ? `@${name}：` : m; }); }
export function speakerPrompt({ roster = [], hints = [], templateName = '' } = {}) {
  const people = (Array.isArray(roster) ? roster : []).map(r => typeof r === 'string' ? r : [r?.name, r?.unit, r?.role].filter(Boolean).join('｜')).filter(Boolean);
  const hintLines = (Array.isArray(hints) ? hints : []).filter(x => x && x.name).map(x => `${x.name}：${[...(x.topics || []).map(t => '常報告 ' + t), ...(x.cues || [])].join('；')}`);
  return `你是召會事奉交通的記錄弟兄，要認出一場交通會議${templateName ? `（「${templateName}」）` : ''}逐字稿裏每個發言者是誰。
逐字稿切成好幾段（每段約 5 分鐘），語音辨識在每一段各自用 spk_1、spk_2… 標記發言者，同一個標記在不同段可能是不同的人。

【判斷依據】
1. 稱呼：例如「請陳弟兄報告」「我是李弟兄」「謝謝王弟兄」「陳弟兄剛才說」；被點名報告的人，通常就是接著發言的標記。
2. 報告的主題：對照下面名單上每個人常負責的事和過去的提示。
3. 前後段的接續：上一段最後在說話的人，下一段開頭常是同一人；口氣與話題延續。

【規則】
1. 同一人在每一段都要用完全相同的名字寫法。
2. 不可編造名字：只能用名單上的名字，或逐字稿裏明確說出的稱呼；名字照原文的「弟兄」「姊妹」寫法。
3. 認不出來就把 name 留空、confidence 寫 low；只有稱呼或主題明確時才寫 high。
4. 每一段的每個標記都要回一筆；seg 從 1 開始。
5. 繁體中文；不要使用表情符號或圖示。

【常出席的人】（稱呼｜所屬｜常負責的事）
${people.length ? people.join('\n') : '（沒有名單，只能依逐字稿裏的稱呼判斷）'}
${hintLines.length ? `\n【過去確認過的提示】\n${hintLines.join('\n')}\n` : ''}
只輸出 JSON：{"speakers":[{"seg":1,"spk":"spk_1","name":"陳弟兄","confidence":"high|medium|low","why":"一句話理由"}],"hints":[{"name":"陳弟兄","topics":["訓練中心"],"cues":["主席稱呼他陳弟兄"]}]}`;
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
export function mappingToSpeakers(rows, existing = {}) { const result = {...existing}; for (const r of rows) { const key = `${r.i}#${r.spk}`; if (r.name?.trim()) result[key] = r.name.trim(); else if (result[r.spk]) result[key] = ''; else delete result[key]; } return result; }
/** 會議記錄裏的 spk 標記要換成誰。0.34.1：表格裏這個標記只要有一段沒填名字，就不換（以前會把沒認出來的那段也算成同一人）。
 *  舊的全域對應只用在表格裏沒有出現的標記。回傳 ambiguous（對應到不同人）與 unresolved（有段落沒填名字）。 */
export function minutesReplacements(rows, existingSpeakers = {}) {
  const names = new Map(), unresolved = new Set(), inRows = new Set();
  const add = (spk, name) => { if (!names.has(spk)) names.set(spk, new Set()); names.get(spk).add(name); };
  for (const r of rows) { inRows.add(r.spk); const name = String(r.name || '').trim(); if (name) add(r.spk, name); else unresolved.add(r.spk); }
  for (const [k, v] of Object.entries(existingSpeakers || {})) if (!k.includes('#') && v && !inRows.has(k)) add(k, v);
  const replacements = [], ambiguous = [];
  for (const [spk, set] of names) { if (unresolved.has(spk)) continue; if (set.size === 1) replacements.push([spk, [...set][0]]); else ambiguous.push(spk); }
  return { replacements, ambiguous, unresolved: [...unresolved].filter(spk => names.has(spk)) };
}
export function applyToMinutes(minutes, replacements) { let text = String(minutes || ''); for (const [spk,name] of replacements) { const escaped = spk.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'); text = text.replace(new RegExp(`(?<![\\w])@?${escaped}(?![\\w])`,'g'), () => name); } return text; }
export function mergeHints(body = {}, hints = [], rows = []) { const allowed = new Set(rows.map(r => r.name).filter(Boolean)); const map = new Map(); for (const h of [...(Array.isArray(body.speakerHints) ? body.speakerHints : []), ...(Array.isArray(hints) ? hints : []).filter(h => allowed.has(h?.name))]) { const name = String(h?.name || '').trim().slice(0,40); if (!name) continue; if (!map.has(name)) { if (map.size >= 40) continue; map.set(name,{name,topics:[],cues:[]}); } const dest = map.get(name); for (const key of ['topics','cues']) for (const item of Array.isArray(h[key]) ? h[key] : []) { const s = String(item || '').trim().slice(0,40); if (s && !dest[key].includes(s) && dest[key].length < 8) dest[key].push(s); } } return {...body,speakerHints:[...map.values()]}; }
