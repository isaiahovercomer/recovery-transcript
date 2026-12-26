// 重新產生 js/stat-terms.js（語料 js/corpus-terms.js 更新後跑一次）
import { writeFileSync } from 'node:fs';
import { CORPUS_TERMS as STAT_PAIRS } from '../js/corpus-terms.js';
import { CORPUS_TERMS } from '../js/vocab.js';
import { computeStatTerms } from '../js/vocab.js';
const list = computeStatTerms(STAT_PAIRS, CORPUS_TERMS);
writeFileSync(new URL('../js/stat-terms.js', import.meta.url), '// 0.50.0：由 js/corpus-terms.js 算出來的「歷年特會中英綱要統計中文詞」（次數 10 以上、2～6 字、來自綱要、內建詞彙沒有的）。\n// 預先算好放這裏，首頁就不必載入整份約 100KB 的對照語料；語料更新後跑 node tools/gen-stat-terms.mjs 重新產生（測試會核對兩邊一致）。\nexport const STAT_TERMS = ' + JSON.stringify(list) + ';\n');
console.log('STAT_TERMS', list.length);
