// 「會議範本」頁的純邏輯（0.32.0）：共用狀態的說法、樣本類型、AI 能不能開始、額度用完要停。前台與測試共用。
import { isGeminiQuotaMsg } from './ai-chain.js';

export const PRELOAD_KEY = 'rt.tplPreload';

/** 清單上的狀態標籤：{ text, cls } */
export function shareState(t) {
  if (!t) return { text: '', cls: '' };
  if (t.scope === 'official') return { text: '官方', cls: 'official' };
  if (t.scope === 'shared' && t.shareStatus === 'pending') return { text: '等待管理者核准共用', cls: 'pending' };
  if (t.scope === 'shared') return { text: t.mine ? '已共用給所有人' : '共用', cls: 'shared' };
  if (t.shareStatus === 'rejected') return { text: '共用申請被退回', cls: 'rejected' };
  return { text: '只有自己用', cls: 'own' };
}

const KIND_ZH = { text: '貼上的文字', pdf: 'PDF', docx: 'Word', url: '網址', meeting: '我的會議' };
export const sampleKind = k => KIND_ZH[k] || '文字';

/** 開始用 AI 之前：沒核准、本月額度停用都擋下來；回傳要顯示的原因，可以開始就回 '' */
export function canStartAi(u) {
  if (!u) return '請先登入。';
  if (u.status !== 'approved') return u.status === 'disabled' ? '你的帳號已被停用，請聯絡管理者。' : '等管理者核准後才能使用 AI。';
  if (u.quota && u.quota.paused) return '本月的總額度已用完（花費上限），AI 已經停止，請聯絡管理者。';
  return '';
}

/** 錯誤是不是「額度用完／花費上限」：是的話停下來，不自動重試 */
export function isQuotaStop(e) {
  if (!e) return false;
  if (e.quota || e.status === 402) return true;
  const m = String(e.message || e);
  return isGeminiQuotaMsg(m) || /額度不足|額度已用完|spending cap|spend cap|總額度/.test(m);
}

/** 第 5 步「用這場的記錄建立新範本」要帶到建立頁的資料 */
export function preloadFromMeeting(p, fullTextOf) {
  const m = (p && p.meeting) || {};
  const name = String(m.name || (p && p.name) || '').trim();
  return { label: `${(p && p.date) || ''} ${name}`.trim() || '這場會議的記錄', text: String((p && p.minutes) || '').trim(), transcript: String(fullTextOf ? fullTextOf(p) : '').slice(0, 12000), projectId: p && p.id };
}
