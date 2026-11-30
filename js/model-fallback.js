// 0.30.31：逐字辨識因為 Gemini 額度用完（例如 Google 帳號的每月花費上限）停下來時，畫面上說清楚，並讓使用者改用另一個辨識模型接著做。
// 已經做好的段落不會重做（startOrigPipeline 只把還沒做完的段落交給後端；已經有逐字稿的從去贅字接著做）。
// 純函式，前台畫面與測試共用。
import { isGeminiQuotaMsg } from './ai-chain.js';

/** 上次的後端流程是不是因為 Gemini 額度用完而停下（看整條的錯誤，也看各段的錯誤） */
export function stoppedByGeminiQuota(L) {
  if (!L || L.status !== 'error') return false;
  if (isGeminiQuotaMsg(L.error)) return true;
  return (L.failed || []).some(f => f && isGeminiQuotaMsg(f.error));
}

/**
 * 要顯示的說明與可選的模型。
 * type：'meeting'（交通會議）或其他；hasOpenai：後端有沒有 OpenAI 金鑰（settings 的 openaiKey === 'server'）。
 * 回傳 { title, lines: [字串], choices: [{ engine, label, note }] }；choices 空的就是沒有別的模型可以換。
 */
export function geminiQuotaHelp({ type = 'message', hasOpenai = false } = {}) {
  const lines = [
    'Gemini 的額度已經用完（多半是 Google 帳號設定的每月花費上限），現在重試也一樣會失敗。',
    '已經做好的段落都保留著，接著做時不會重做。',
  ];
  const choices = [];
  if (hasOpenai) {
    choices.push({ engine: 'openai', label: '改用 OpenAI 接著做',
      note: 'OpenAI 的 gpt-transcribe 依錄音長度計費；去贅字、校正、分段照舊由其他 AI 接手。'
        + (type === 'meeting' ? '注意：OpenAI 不能分辨發言者，這次辨識的段落不會標出是誰在說話。' : '') });
  } else {
    lines.push('目前沒有其他可以改用的語音辨識模型：請管理者在管理後台設定 OpenAI 金鑰，就可以改用 OpenAI 接著做。');
  }
  lines.push('管理者也可以到 Google AI Studio（ai.studio/spend）調高花費上限，或等額度重置後，再按「再試一次」繼續用 Gemini。');
  return { title: 'Gemini 額度用完了', lines, choices };
}
