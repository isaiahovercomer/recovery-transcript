// 靜態檢查：抓住「呼叫了某函式卻沒在本檔宣告或 import」的疏漏。
// v0.30.1 曾把 preview.innerHTML = blocksToHtml(...) 改成 await paintBlocks(...)，卻沒定義 paintBlocks。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const JS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../js');

const KEYWORDS = new Set('if for while switch catch with function async await return throw typeof instanceof void new delete yield case else do try finally debugger import export of in class const let var static get set extends super constructor'.split(' '));

const GLOBALS = new Set([
  'undefined', 'NaN', 'Infinity', 'globalThis', 'global', 'self', 'window', 'document', 'navigator',
  'location', 'history', 'console', 'performance', 'crypto', 'caches', 'clients', 'indexedDB',
  'localStorage', 'sessionStorage', 'fetch', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
  'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback',
  'queueMicrotask', 'reportError', 'structuredClone', 'atob', 'btoa', 'parseInt', 'parseFloat',
  'isNaN', 'isFinite', 'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI',
  'escape', 'unescape', 'eval', 'alert', 'confirm', 'prompt', 'open', 'close', 'focus', 'blur',
  'print', 'stop', 'getComputedStyle', 'matchMedia', 'getSelection', 'createImageBitmap',
  'Object', 'Array', 'String', 'Number', 'Boolean', 'RegExp', 'Date', 'Math', 'JSON', 'Error',
  'TypeError', 'RangeError', 'SyntaxError', 'URIError', 'ReferenceError', 'EvalError', 'AggregateError',
  'Promise', 'Map', 'Set', 'WeakMap', 'WeakSet', 'WeakRef', 'FinalizationRegistry', 'Proxy', 'Reflect',
  'Symbol', 'BigInt', 'Function', 'ArrayBuffer', 'SharedArrayBuffer', 'DataView', 'Atomics',
  'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array',
  'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array',
  'TextEncoder', 'TextDecoder', 'URL', 'URLSearchParams', 'Blob', 'File', 'FileReader', 'FileList',
  'FormData', 'Headers', 'Request', 'Response', 'AbortController', 'AbortSignal', 'ReadableStream',
  'WritableStream', 'TransformStream', 'ByteLengthQueuingStrategy', 'CountQueuingStrategy',
  'DOMParser', 'XMLSerializer', 'Image', 'ImageData', 'ImageBitmap', 'OffscreenCanvas', 'Path2D',
  'CanvasRenderingContext2D', 'Audio', 'AudioContext', 'MediaRecorder', 'Worker', 'SharedWorker',
  'ServiceWorker', 'BroadcastChannel', 'MessageChannel', 'MessagePort', 'Event', 'CustomEvent',
  'HashChangeEvent', 'PopStateEvent', 'ErrorEvent', 'PromiseRejectionEvent', 'CloseEvent',
  'Element', 'Node', 'DocumentFragment', 'HTMLElement', 'Text', 'Comment', 'ShadowRoot',
  'MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'PerformanceObserver',
  'Intl', 'CSS', 'Notification', 'XMLHttpRequest', 'ClipboardItem', 'DecompressionStream',
  'CompressionStream', 'DOMException', 'FileSystemFileHandle', 'showSaveFilePicker',
  'addEventListener', 'removeEventListener', 'dispatchEvent', 'postMessage',
  'importScripts', 'skipWaiting', 'claim', 'structuredClone', 'queueMicrotask',
  'Buffer', 'process', 'require', 'module', 'exports',
]);

function stripCommentsAndStrings(src) {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      out += src[i] === '\n' ? '\n' : '';
      continue;
    }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i++;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const q = c;
      out += ' ';
      i++;
      while (i < src.length) {
        if (src[i] === '\\') { i += 2; continue; }
        if (q === '`' && src[i] === '$' && src[i + 1] === '{') {
          i += 2;
          let depth = 1, start = i;
          while (i < src.length && depth) {
            if (src[i] === "'" || src[i] === '"' || src[i] === '`') {
              const iq = src[i]; i++;
              while (i < src.length) {
                if (src[i] === '\\') { i += 2; continue; }
                if (src[i] === iq) { i++; break; }
                i++;
              }
              continue;
            }
            if (src[i] === '{') depth++;
            else if (src[i] === '}') { depth--; if (!depth) break; }
            i++;
          }
          out += stripCommentsAndStrings(src.slice(start, i));
          continue;
        }
        if (src[i] === q) break;
        i++;
      }
      continue;
    }
    out += c;
  }
  return out;
}

function collectBindingsBase(raw) {
  const names = new Set();
  const addList = text => {
    if (!text) return;
    for (const m of String(text).matchAll(/([A-Za-z_$][\w$]*)/g)) {
      if (!KEYWORDS.has(m[1])) names.add(m[1]);
    }
  };
  for (const m of raw.matchAll(/(?:^|\n)\s*import\s+([\s\S]*?)\s+from\s*['"][^'"]+['"]/g)) {
    const clause = m[1].trim();
    const def = clause.match(/^([A-Za-z_$][\w$]*)/);
    if (def && !clause.startsWith('{') && !clause.startsWith('*')) names.add(def[1]);
    const star = clause.match(/\*\s+as\s+([A-Za-z_$][\w$]*)/);
    if (star) names.add(star[1]);
    const brace = clause.match(/\{([^}]*)\}/);
    if (brace) {
      for (const part of brace[1].split(',')) {
        const bit = part.trim();
        if (!bit) continue;
        const bits = bit.split(/\s+as\s+/);
        names.add((bits[1] || bits[0]).trim());
      }
    }
  }
  const text = stripCommentsAndStrings(raw);
  for (const m of text.matchAll(/\b(?:export\s+)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of text.matchAll(/\b(?:export\s+)?class\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of text.matchAll(/\b(?:export\s+)?(?:const|let|var)\s+([\s\S]*?)\s*=/g)) addList(m[1]);
  for (const m of text.matchAll(/\b(?:async\s+)?function\*?\s+[A-Za-z_$][\w$]*\s*\(([^)]*)\)/g)) addList(m[1]);
  for (const m of text.matchAll(/\b(?:async\s+)?\(([^)]*)\)\s*=>/g)) addList(m[1]);
  for (const m of text.matchAll(/\b(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/g)) names.add(m[1]);
  for (const m of text.matchAll(/\bcatch\s*\(\s*([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of text.matchAll(/\bfor\s*\(\s*(?:const|let|var)?\s*(?:\[)?([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  // 物件／deps 參數裏當函式呼叫的名稱（uploadMeetingFile, saveProject 等）
  for (const m of text.matchAll(/\b([A-Za-z_$][\w$]*)\s*=/g)) names.add(m[1]);
  return names;
}

/** 物件方法 list() { … } 也是宣告。 */
function collectBindings(raw) {
  const names = collectBindingsBase(raw);
  const text = stripCommentsAndStrings(raw);
  for (const m of text.matchAll(/(?:^|[\n;,{}])\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\((?:[^()]|\([^()]*\))*\)\s*\{/g)) {
    if (!KEYWORDS.has(m[1])) names.add(m[1]);
  }
  return names;
}

/** 只檢查 await foo(：v0.30.1 的 paintBlocks／ensureDiffLib 都是這種漏寫。 */
function helperCalls(text) {
  const names = new Set();
  for (const m of text.matchAll(/\bawait\s+([A-Za-z_$][\w$]*)\s*\(/g)) names.add(m[1]);
  return [...names].filter(n => !KEYWORDS.has(n) && !GLOBALS.has(n));
}

test('js/ 的輔助函式呼叫都有宣告或 import（no-undef）', () => {
  const files = readdirSync(JS_DIR).filter(f => f.endsWith('.js') && f !== 'text.js').sort();
  const missing = [];
  for (const file of files) {
    const src = readFileSync(join(JS_DIR, file), 'utf8');
    const text = stripCommentsAndStrings(src);
    const bindings = collectBindings(src);
    for (const name of helperCalls(text)) {
      if (!bindings.has(name)) missing.push(`${file}: ${name}(...) 沒有在本檔宣告或 import`);
    }
  }
  assert.equal(missing.join('\n'), '', missing.join('\n') || undefined);
});

test('回歸：若呼叫 paintBlocks 卻沒匯入，本檢查會抓到', () => {
  const src = 'async function paintResult() { await paintBlocks(preview, blocks); }\n';
  const bindings = collectBindings(src);
  const text = stripCommentsAndStrings(src);
  assert.equal(bindings.has('paintBlocks'), false);
  assert.ok(helperCalls(text).includes('paintBlocks'));
});
