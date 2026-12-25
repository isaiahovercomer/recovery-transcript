// 版本的唯一來源是 version.json（用 tools/bump.mjs 升版），測試不再寫死版本號
import { readFileSync } from 'node:fs';
const v = JSON.parse(readFileSync(new URL('../../version.json', import.meta.url), 'utf8'));
export const FRONT = v.version, API = v.api;
