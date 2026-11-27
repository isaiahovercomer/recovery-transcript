// 讓後端（Cloudflare Worker）也能簡轉繁：把 OpenCC 放到 globalThis（前台是用 <script> 載入 vendor/opencc.js）
import OpenCC from '../vendor/opencc.js';
if (!globalThis.OpenCC) globalThis.OpenCC = OpenCC && OpenCC.Converter ? OpenCC : (OpenCC && OpenCC.default) || OpenCC;
