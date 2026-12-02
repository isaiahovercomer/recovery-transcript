import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../../js/icons.js', import.meta.url), 'utf8');
const { ICON_PATHS, icon } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
test('decorative icons are hidden from assistive technology and contain no cross glyphs', () => {
  assert.doesNotMatch(source, /[✝✞✟†]/u);
  const oldDocument = globalThis.document;
  globalThis.document = { createElementNS: (_ns, tag) => ({ tag, attrs: {}, children: [], classList: { add() {} }, setAttribute(k, v) { this.attrs[k] = v; }, append(child) { this.children.push(child); } }) };
  try {
    for (const name of Object.keys(ICON_PATHS)) {
      const svg = icon(name);
      assert.equal(svg.attrs['aria-hidden'], 'true');
      assert.equal(svg.attrs.focusable, 'false');
      assert.ok(svg.children[0].attrs.d);
    }
    assert.throws(() => icon('unknown'));
  } finally { globalThis.document = oldDocument; }
});
