import assert from 'node:assert/strict';
import { test } from 'node:test';
import { helpSections, withHelpHeadingIds, helpTocHtml } from '../../js/help-toc.js';

const SAMPLE = `
<h3>流程</h3>
<p>說明</p>
<h3>資料與隱私</h3>
<p>再說明</p>
`;

test('helpSections：依 h3 抽出可跳轉節目', () => {
  const secs = helpSections(SAMPLE);
  assert.deepEqual(secs, [
    { id: 'help-s1', title: '流程' },
    { id: 'help-s2', title: '資料與隱私' },
  ]);
});

test('withHelpHeadingIds 與目錄 HTML', () => {
  const { html, sections } = withHelpHeadingIds(SAMPLE);
  assert.match(html, /<h3 id="help-s1">流程<\/h3>/);
  assert.match(html, /<h3 id="help-s2">資料與隱私<\/h3>/);
  const toc = helpTocHtml(sections);
  assert.match(toc, /aria-label="說明目錄"/);
  assert.match(toc, /href="#\/help" data-help-id="help-s1">流程</);
  assert.match(toc, /data-help-id="help-s2">資料與隱私</);
  assert.equal(helpTocHtml([]), '');
});
