// 聖經 66 卷：OSIS、中文全名、恢復本簡稱（依職事文字用字規則附錄 A）、英文縮寫（依 LSM 綱目實測）、章數
export const BOOKS = [
  ['Gen','創世記','創','Gen.',50],['Exod','出埃及記','出','Exo.',40],['Lev','利未記','利','Lev.',27],['Num','民數記','民','Num.',36],
  ['Deut','申命記','申','Deut.',34],['Josh','約書亞記','書','Josh.',24],['Judg','士師記','士','Judg.',21],['Ruth','路得記','得','Ruth',4],
  ['1Sam','撒母耳記上','撒上','1 Sam.',31],['2Sam','撒母耳記下','撒下','2 Sam.',24],['1Kgs','列王紀上','王上','1 Kings',22],['2Kgs','列王紀下','王下','2 Kings',25],
  ['1Chr','歷代志上','代上','1 Chron.',29],['2Chr','歷代志下','代下','2 Chron.',36],['Ezra','以斯拉記','拉','Ezra',10],['Neh','尼希米記','尼','Neh.',13],
  ['Esth','以斯帖記','斯','Esth.',10],['Job','約伯記','伯','Job',42],['Ps','詩篇','詩','Psa.',150],['Prov','箴言','箴','Prov.',31],
  ['Eccl','傳道書','傳','Eccl.',12],['Song','雅歌','歌','S. S.',8],['Isa','以賽亞書','賽','Isa.',66],['Jer','耶利米書','耶','Jer.',52],
  ['Lam','耶利米哀歌','哀','Lam.',5],['Ezek','以西結書','結','Ezek.',48],['Dan','但以理書','但','Dan.',12],['Hos','何西阿書','何','Hosea',14],
  ['Joel','約珥書','珥','Joel',3],['Amos','阿摩司書','摩','Amos',9],['Obad','俄巴底亞書','俄','Obad.',1],['Jonah','約拿書','拿','Jonah',4],
  ['Mic','彌迦書','彌','Micah',7],['Nah','那鴻書','鴻','Nahum',3],['Hab','哈巴谷書','哈','Hab.',3],['Zeph','西番雅書','番','Zeph.',3],
  ['Hag','哈該書','該','Hag.',2],['Zech','撒迦利亞書','亞','Zech.',14],['Mal','瑪拉基書','瑪','Mal.',4],
  ['Matt','馬太福音','太','Matt.',28],['Mark','馬可福音','可','Mark',16],['Luke','路加福音','路','Luke',24],['John','約翰福音','約','John',21],
  ['Acts','使徒行傳','徒','Acts',28],['Rom','羅馬書','羅','Rom.',16],['1Cor','哥林多前書','林前','1 Cor.',16],['2Cor','哥林多後書','林後','2 Cor.',13],
  ['Gal','加拉太書','加','Gal.',6],['Eph','以弗所書','弗','Eph.',6],['Phil','腓立比書','腓','Phil.',4],['Col','歌羅西書','西','Col.',4],
  ['1Thess','帖撒羅尼迦前書','帖前','1 Thes.',5],['2Thess','帖撒羅尼迦後書','帖後','2 Thes.',3],['1Tim','提摩太前書','提前','1 Tim.',6],['2Tim','提摩太後書','提後','2 Tim.',4],
  ['Titus','提多書','多','Titus',3],['Phlm','腓利門書','門','Philem.',1],['Heb','希伯來書','來','Heb.',13],['Jas','雅各書','雅','James',5],
  ['1Pet','彼得前書','彼前','1 Pet.',5],['2Pet','彼得後書','彼後','2 Pet.',3],['1John','約翰一書','約壹','1 John',5],['2John','約翰二書','約貳','2 John',1],
  ['3John','約翰三書','約參','3 John',1],['Jude','猶大書','猶','Jude',1],['Rev','啟示錄','啟','Rev.',22],
].map(([osis, zh, abbr, en, ch]) => ({ osis, zh, abbr, en, ch }));

export const BY_OSIS = Object.fromEntries(BOOKS.map(b => [b.osis, b]));
export const BY_ABBR = Object.fromEntries(BOOKS.map(b => [b.abbr, b]));
export const BY_ZH = Object.fromEntries(BOOKS.map(b => [b.zh, b]));

/** 職事出版與綱目常見異體簡稱 → 正式簡稱（啟 U+555F；啓 U+5553 為職事常用字） */
export const ABBR_ALIASES = {
  '啓': '啟',
};

/** 中文全名異體 → 正式全名 */
export const ZH_NAME_ALIASES = {
  '啓示錄': '啟示錄',
  '曆代志上': '歷代志上',
  '曆代志下': '歷代志下',
  '馬拉基書': '瑪拉基書',
};

export function officialAbbr(abbr) {
  return ABBR_ALIASES[abbr] || abbr;
}

export function officialZhName(name) {
  return ZH_NAME_ALIASES[name] || name;
}

/** 正式簡稱加上異體，長的在前，供正則使用 */
export function allAbbrs() {
  const names = [...BOOKS.map(b => b.abbr), ...Object.keys(ABBR_ALIASES)];
  return [...new Set(names)].sort((a, b) => b.length - a.length);
}

export function bookByAbbr(abbr) {
  return BY_ABBR[officialAbbr(abbr)] || null;
}
