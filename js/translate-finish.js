// 翻譯的收尾：把「模型回的原始譯文」變成最後的譯文——經文段換成另一語言的恢復本、用字統一、書報引文加註記。
// 不依賴畫面與瀏覽器，前台（js/audio.js）和後端（worker/src/translate-run.js）用的是同一支，所以兩邊結果一樣。
// 1.18.0 起後端翻完一個單位就自己收尾（存成 fin），不必等使用者開著網頁才換經文；
// 後端收尾時語料讀不到就不存 fin，交回前台照舊處理。
import { parseRefs, parseRefsEn, getVerses, formatRefEn, formatRefZh, cleanupVerseArtifacts, normalizeChinese, loadOpenCC } from './text.js';
import { plainSecondPersonYou } from './merge-source.js';
import { applyZhFixes, applySourceFixes } from './ministry-lexicon.js';

/** 送去翻之前的原文整理（前台自己翻與交給後端翻都用同一個，收回來才對得上） */
export const prepTranslateSrc = unit => cleanupVerseArtifacts(String(unit || '').trim());

/**
 * src：送去翻的原文（已 prepTranslateSrc）；rawText：模型回的譯文；dir：zh2en｜en2zh；wording：要不要套職事用字（預設要）。
 * 不寫入、不呼叫模型；只會去讀語料（經文）。結果是空白就丟例外。
 */
export async function finishTranslationText(src, rawText, dir, { wording } = {}) {
  await loadOpenCC();   // 這裏面會做簡繁轉換（後端立刻回來）
  // 經文段：用原文段的出處，換成另一語言恢復本
  const srcBlocks = String(src || '').split(/\n\s*\n/), outBlocks = String(rawText || '').split(/\n\s*\n/);
  const srcVerses = srcBlocks.filter(b => b.startsWith('~ '));
  let vi = 0;
  for (let k = 0; k < outBlocks.length; k++) {
    if (!outBlocks[k].startsWith('~ ')) continue;
    const sv = srcVerses[vi++]; if (!sv) continue;
    const tail = (sv.match(/[（(]([^（）()]+)[）)]\s*$/) || [])[1] || '';
    // 中文稿的出處是「弗三16～17」，英文稿是「Eph. 3:16-17」。1.18.0 以前只認中文寫法，所以英翻中的經文段其實從來沒有換成恢復本
    let refs = parseRefs(tail);
    if (!refs.length) refs = parseRefsEn(tail);
    if (!refs.length) continue;
    const parts = [];
    for (const r of refs) {
      const vs = await getVerses(r);
      if (!vs || !vs.length) continue;
      parts.push(vs.map(v => dir === 'zh2en' ? v.en : v.zh).join(dir === 'zh2en' ? ' ' : '') + (dir === 'zh2en' ? ` (${formatRefEn(r)})` : `（${formatRefZh(r)}）`));
    }
    if (parts.length) outBlocks[k] = '~ ' + parts.join(dir === 'zh2en' ? ' ' : '');
  }
  let out = cleanupVerseArtifacts((dir === 'en2zh' ? applySourceFixes(srcBlocks, outBlocks) : outBlocks).join('\n\n').trim());
  if (dir === 'en2zh') out = applyZhFixes(normalizeChinese(out, { wording }).trim());   // 0.48.4：阿利路亞等固定用字，不論模型怎麼翻都照用語庫改
  out = plainSecondPersonYou(out);
  out = out.replace(/^> (.*)$/gm, (m, t2) => `> ${t2}${dir === 'zh2en' ? ' [published English text to be verified]' : '（已出版中文原文待核對）'}`).trim();
  out = cleanupVerseArtifacts(out);
  if (!out) throw new Error('翻譯結果是空白的，請再試一次');
  return out;
}
