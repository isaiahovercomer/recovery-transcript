// 大寫國字（綱要大點：壹、貳、叁…）與其常見異體、簡體，供綱要解析與口說對齊共用
// 三：參 U+53C3、叁 U+53C1、参 U+53C2、叄 U+53C4、叅 U+53C5
// 二：貳、贰 U+8D30、貮 U+8CAE；六：陸、陆 U+9646

/** 壹～玖的本字與異體（不含拾） */
export const ZH_CAP_ONES = '壹貳贰貮參叁参叄叅肆伍陸陆柒捌玖';
/** 含拾，用於字類 */
export const ZH_CAP_CHARS = ZH_CAP_ONES + '拾';

export const ZH_CAP_MAP = {
  壹: 1,
  貳: 2, 贰: 2, 貮: 2,
  參: 3, 叁: 3, 参: 3, 叄: 3, 叅: 3,
  肆: 4,
  伍: 5,
  陸: 6, 陆: 6,
  柒: 7,
  捌: 8,
  玖: 9,
  拾: 10,
};

/** 拾壹、貳拾、或單字 壹…拾（含異體） */
export const ZH_CAP_TOKEN = String.raw`(?:拾[${ZH_CAP_ONES}]|[${ZH_CAP_ONES}]拾|[${ZH_CAP_CHARS}])`;

/** 行首大點標號：叁　標題 或 叁、標題（頓號後可有可無空白） */
export const ZH_L1_RE = new RegExp(`^(拾?[${ZH_CAP_CHARS}])(?:[、,，][ 　]*|[ 　]+)`);

/** 把大寫國字（含拾壹、異體）讀成整數；無法辨識則回 null */
export function parseZhCap(s) {
  const t = String(s || '').trim();
  if (!t) return null;
  if (t === '拾') return 10;
  if (t.startsWith('拾') && t.length > 1) {
    const ones = ZH_CAP_MAP[t.slice(1)];
    return ones ? 10 + ones : null;
  }
  if (t.endsWith('拾') && t.length > 1) {
    const tens = ZH_CAP_MAP[t[0]];
    return tens ? tens * 10 : null;
  }
  return ZH_CAP_MAP[t] || null;
}
