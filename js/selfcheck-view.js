// 管理後台「每日自我檢查」卡片的純資料判斷（不依賴畫面層，可供 Node 測試）。結果的格式見 worker/src/selfcheck.js。
export const LEVEL_MARK = { ok: '✓', bad: '✗', warn: '△', skip: '－' };
export const LEVEL_ZH = { ok: '正常', bad: '壞了', warn: '要留意', skip: '沒有設定' };

/** 卡片最上面那一句。tone：bad 壞了｜warn 有沒連上的｜ok 全部正常｜none 還沒檢查過 */
export function selfCheckSummary(last) {
  if (!last || !Array.isArray(last.items) || !last.items.length) return { tone: 'none', text: '還沒有檢查過。按下面的按鈕可以現在檢查一次。' };
  const n = lv => last.items.filter(x => x.level === lv).length;
  const who = last.by === 'manual' ? '手動檢查' : '每日自動檢查';
  if (n('bad')) return { tone: 'bad', text: `${n('bad')} 項壞了${n('warn') ? `、${n('warn')} 項要留意` : ''}（${who}）` };
  if (n('warn')) return { tone: 'warn', text: `沒有壞掉的項目；${n('warn')} 項要留意，不影響使用（${who}）` };
  return { tone: 'ok', text: `${n('ok')} 項全部正常（${who}）` };
}

/** 每一列：[記號, 項目, 說明] */
export function selfCheckRows(last) {
  return ((last && last.items) || []).map(x => [LEVEL_MARK[x.level] || '?', x.label, x.level === 'ok' ? (x.detail || LEVEL_ZH.ok) : (x.detail || LEVEL_ZH[x.level] || '')]);
}

/** 通知送到哪裏了（沒有發通知就回空字串） */
export function selfCheckNotifyText(last) {
  const ns = (last && last.notify) || [];
  return ns.length ? '這次的通知：' + ns.map(n => `${n.channel}${n.ok ? '已送出' : `沒送出（${n.error || '原因不明'}）`}`).join('、') : '';
}
