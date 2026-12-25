// 主恢復用語庫（0.48.4）：語音辨識用的人名／地名／用詞，以及英翻中、中翻英的固定譯法。
// 優先順序（高到低）：這篇信息的正式綱目 → 這裏的用語庫 → 聖經恢復本與職事書報的用語 → 才是自己翻。
// 0.49.1：每一條都用歷年特會中英綱要（data/corpus）或水流職事站出版品核對過；新增時不可憑印象寫，測試會拿語料檢查。
// 前台與後端共用（純資料與純函式，不碰畫面）。管理者在「翻譯學習」確認的規則會另外附在後面，優先於這裏。

/** 英文 → 中文（也反過來給中翻英用）。 [英文, 中文] */
export const LEX = [
  // 神聖經綸與三一神
  ['God\'s economy', '神的經綸'], ['the divine economy', '神聖的經綸'], ['the economy of God', '神的經綸'],
  ['the divine dispensing', '神聖的分賜'], ['dispensing', '分賜'], ['dispense', '分賜'],
  ['the processed Triune God', '經過過程的三一神'], ['the processed and consummated Triune God', '經過過程並終極完成的三一神'],
  ['the Triune God', '三一神'], ['the Divine Trinity', '神聖三一'], ['the Godhead', '神格'],
  ['consummated', '終極完成'], ['consummation', '終極完成'], ['processed', '經過過程'],
  ['incarnation', '成為肉體'], ['crucifixion', '釘十字架'], ['resurrection', '復活'], ['ascension', '升天'],
  ['the Spirit of life', '生命之靈'], ['the life-giving Spirit', '賜生命的靈'], ['the Spirit of reality', '實際的靈'],
  ['the compound Spirit', '複合的靈'], ['the mingled spirit', '調和的靈'], ['the consummated Spirit', '終極完成的靈'],
  ['the Spirit', '那靈'], ['the Holy Spirit', '聖靈'], ['the Lord Spirit', '主靈'], ['the pneumatic Christ', '是靈的基督'],
  ['the all-inclusive Christ', '包羅萬有的基督'], ['all-inclusive', '包羅萬有'], ['the God-man', '神人'], ['God-man living', '神人生活'],
  ['the law of the Spirit of life', '生命之靈的律'], ['the law of life', '生命之律'],
  // 聯合、生機、生命
  ['organic', '生機的'], ['organically', '生機的'], ['organic union', '生機的聯結'], ['organic salvation', '生機的救恩'],
  ['identified with', '與…聯合'], ['identification with', '與…聯合'], ['identification', '聯合'], ['identified', '聯合'],
  ['joined to', '聯於'], ['joined', '聯結'], ['union', '聯結'], ['oneness', '一'], ['mingling', '調和'], ['mingled', '調和'], ['blending', '相調'],
  ['transferred', '遷'], ['transfer', '遷移'], ['constituted', '構成'], ['constitute', '構成'], ['impart', '分賜'],
  ['divine life', '神聖的生命'], ['divine nature', '神聖的性情'], ['the divine element', '神聖的元素'], ['element', '元素'],
  ['regeneration', '重生'], ['sanctification', '聖別'], ['justification', '稱義'], ['reconciliation', '和好'], ['redemption', '救贖'],
  ['judicial redemption', '法理的救贖'], ['organic salvation', '生機的救恩'], ['transformation', '變化'], ['conformation', '模成'], ['glorification', '得榮'],
  ['dealing', '對付'], ['enjoyment', '享受'], ['experience', '經歷'], ['to experience', '經歷'], ['practical', '實際的'], ['reality', '實際'],
  ['the fellowship of life', '生命的交通'], ['fellowship', '交通'], ['the inner life', '內裏的生命'], ['the inward parts of Christ', '基督的心腸'], ['the inward parts of Christ Jesus', '基督耶穌的心腸'], ['the compound ointment', '複合的膏油'],
  ['the human spirit', '人的靈'], ['the soul', '魂'], ['the mind', '心思'], ['the heart', '心'], ['the conscience', '良心'],
  // 召會
  ['the church', '召會'], ['the local church', '地方召會'], ['the local churches', '眾地方召會'], ['the churches', '眾召會'], ['the Body of Christ', '基督的身體'],
  ['the church life', '召會生活'], ['the ground of oneness', '一的立場'], ['the building up of the Body of Christ', '建造基督的身體'], ['the building up of the Body', '身體的建造'], ['the building of the church', '召會的建造'],
  ['the Lord\'s recovery', '主的恢復'], ['the Lord\'s move', '主的行動'], ['the overcomers', '得勝者'], ['an overcomer', '得勝者'],
  ['the New Jerusalem', '新耶路撒冷'], ['the kingdom', '國度'], ['the Father\'s house', '父的家'], ['the house of God', '神的家'],
  ['the ministry', '職事'], ['the Lord\'s ministry', '主的職事'], ['the ministry of the word', '話語的職事'],
  ['the Recovery Version', '恢復本'], ['Life-study', '生命讀經'], ['Morning Revival', '晨興聖言'], ['morning revival', '晨興'],
  ['pray-read', '禱讀'], ['prophesy', '申言'], ['prophesying', '申言'], ['calling on the name of the Lord', '呼求主名'], ['call on the Lord', '呼求主'],
  ['shepherding', '牧養'], ['the all-inclusive Spirit', '包羅萬有的靈'], ['the saints', '聖徒'], ['the elders', '長老'], ['the responsible brothers', '負責弟兄'],
  ['the full-time training', '全時間訓練'], ['the training', '訓練'], ['the conference', '特會'], ['the Lord\'s table meeting', '擘餅聚會'], ['the table meeting', '擘餅聚會'], ['table meeting', '擘餅聚會'], ['the bread-breaking meeting', '擘餅聚會'], ['the Lord\'s table', '主的桌子'], ['the Lord\'s supper', '主的晚餐'], ['the breaking of bread', '擘餅'],
  ['Hallelujah', '阿利路亞'], ['hallelujah', '阿利路亞'], ['Amen', '阿們'], ['Praise the Lord', '讚美主'],
  // 稱呼
  ['Brother Lee', '李弟兄'], ['Brother Nee', '倪弟兄'], ['Witness Lee', '李常受'], ['Watchman Nee', '倪柝聲'], ['Brother Watchman Nee', '倪柝聲弟兄'],
  ['Lord Jesus', '主耶穌'], ['the Lord', '主'], ['Christ Jesus', '基督耶穌'], ['Jesus Christ', '耶穌基督'],
  // 人名
  ['Margaret E. Barber', '和受恩'], ['Miss Barber', '和受恩姊妹'], ['Madame Guyon', '蓋恩夫人'], ['Jeanne Guyon', '蓋恩夫人'], ['Hudson Taylor', '戴德生'],
  ['Andrew Murray', '慕安得烈'], ['J. N. Darby', '達祕'], ['John Nelson Darby', '達祕'], ['Brother Lawrence', '勞倫斯弟兄'], ['Count Zinzendorf', '新生鐸夫'],
  ['T. Austin-Sparks', '史百克'], ['G. H. Pember', '彭伯'], ['Robert Govett', '郭維德'], ['D. M. Panton', '潘湯'], ['G. H. Lang', '蘭格'], ['Jessie Penn-Lewis', '賓路易師母'], ['Mrs. Penn-Lewis', '賓路易師母'], ['Martin Luther', '馬丁路德'], ['John Wesley', '衛斯理約翰'],
  ['Charles Wesley', '衛斯理查理'], ['George Whitefield', '懷特腓喬治'], ['A. B. Simpson', '宣信'], ['D. L. Moody', '慕迪'], ['George Müller', '慕勒'], ['George Mueller', '慕勒'],
  ['John Bunyan', '本仁約翰'], ['Paul', '保羅'], ['Peter', '彼得'], ['John', '約翰'],
  // 地名
  ['Anaheim', '安那翰'], ['Taipei', '台北'], ['Taichung', '台中'], ['Irvine', '爾灣'], ['Fuzhou', '福州'], ['Foochow', '福州'], ['Chefoo', '煙台'],
  ['Los Angeles', '洛杉磯'], ['Jerusalem', '耶路撒冷'], ['Damascus', '大馬色'], ['Antioch', '安提阿'], ['Ephesus', '以弗所'], ['Corinth', '哥林多'],
];

/** 一定要改的字（語音辨識與翻譯常見的錯字、用字）。回傳修正後文字；只動中文。 */
export const ZH_FIXES = [
  ['哈利路亞', '阿利路亞'], ['哈裡路亞', '阿利路亞'], ['哈里路亞', '阿利路亞'], ['哈利路亚', '阿利路亞'], ['哈雷路亞', '阿利路亞'],
  ['經倫', '經綸'], ['神聖的分次', '神聖的分賜'], ['分次', '分賜'],
  // 0.49.1：the Lord's table meeting 一律「擘餅聚會」；單說 the Lord's table 是「主的桌子」（官方沒有「主桌」這個說法）
  ['主桌聚會', '擘餅聚會'], ['主桌聚集', '擘餅聚會'], ['主的桌子聚會', '擘餅聚會'], ['主桌子聚會', '擘餅聚會'], ['主的筵席聚會', '擘餅聚會'], ['主筵席聚會', '擘餅聚會'], ['桌子聚會', '擘餅聚會'],
  ['本路易師母', '賓路易師母'], ['本路易', '賓路易'], ['親岑多夫', '新生鐸夫'], ['喬治慕勒', '慕勒'], ['喬治·慕勒', '慕勒'], ['約翰本仁', '本仁約翰'], ['約翰衛斯理', '衛斯理約翰'], ['查理衛斯理', '衛斯理查理'],
  ['巴伯姊妹', '和受恩姊妹'], ['巴伯姐妹', '和受恩姊妹'], ['巴勃姊妹', '和受恩姊妹'],
];
const FIX_RE = new RegExp(ZH_FIXES.map(([a]) => a).sort((x, y) => y.length - x.length).join('|'), 'g');
const FIX_MAP = Object.fromEntries(ZH_FIXES);
export function applyZhFixes(text) {
  return String(text || '').replace(FIX_RE, m => FIX_MAP[m] || m).replace(/主桌(?!子)/g, '主的桌子')
    .replace(/調和的膏油/g, '複合的膏油').replace(/(複合的膏油所(?:豫|預)表的)調和的靈/g, '$1複合的靈');   // 出埃及三十章的膏油是 compound ointment
}

/**
 * 0.49.1：對照原文才判斷得出來的錯譯。srcBlocks／outBlocks 是逐段對應的英文與中文，段數不同就不處理。
 * compound Spirit 是「複合的靈」，mingled spirit 才是「調和的靈」；同一段兩個都有時不動，免得改錯。
 */
export function applySourceFixes(srcBlocks, outBlocks) {
  if (!srcBlocks || !outBlocks || srcBlocks.length !== outBlocks.length) return outBlocks;
  return outBlocks.map((b, i) => (/\bcompound(?:ed)? spirit\b/i.test(srcBlocks[i]) && !/\bmingled spirit\b/i.test(srcBlocks[i]) ? b.replace(/調和的靈|調和之靈/g, '複合的靈') : b));
}

/** 給語音辨識的自訂詞彙：人名、地名、職事用詞（中文）。 */
export const LEX_ASR_ZH = [...new Set(LEX.map(([, zh]) => zh.replace(/（.*?）/g, '').replace(/…/g, '')).filter(t => /[\u4e00-\u9fff]/.test(t) && t.length >= 2 && t.length <= 12))];
/** 英文錄音的辨識詞彙：人名、地名與職事英文詞。 */
export const LEX_ASR_EN = [...new Set(LEX.map(([en]) => en).filter(t => t.length >= 4 && t.length <= 40))];

/** 翻譯用的固定譯法對照字串（依方向）。maxPairs 限制長度；方向不同，寫法就不同。 */
export function lexiconGlossary(dir, maxPairs = 260) {
  const seen = new Set(); const out = [];
  for (const [en, zh] of LEX) {
    const key = dir === 'zh2en' ? zh : en;
    if (seen.has(key)) continue; seen.add(key);
    out.push(dir === 'zh2en' ? `${zh.replace(/（.*?）/g, '')}＝${en}` : `${en}＝${zh}`);
    if (out.length >= maxPairs) break;
  }
  return out.join('；');
}
