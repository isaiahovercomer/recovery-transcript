import { FRONT, API } from './_version.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureQuoteDomain, VERSION } from '../src/index.js';

test('ensureQuoteDomain 會在舊清單後追加 logos-rhema.com，不改既有順序', () => {
  const old = 'lsmchinese.org\nbibleread.online\nbibletool.online\nministrybooks.org';
  assert.equal(
    ensureQuoteDomain(old),
    old + '\nlogos-rhema.com',
  );
});

test('ensureQuoteDomain 已有該網域時不重複追加', () => {
  const have = 'lsmchinese.org\nlogos-rhema.com\nbibleread.online';
  assert.equal(ensureQuoteDomain(have), have);
  assert.equal(ensureQuoteDomain('https://logos-rhema.com/books'), 'https://logos-rhema.com/books');
});

test('ensureQuoteDomain 空值時只補上該網域', () => {
  assert.equal(ensureQuoteDomain(''), 'logos-rhema.com');
  assert.equal(ensureQuoteDomain(null), 'logos-rhema.com');
});

test('後端版本為 1.26.0', () => {
  assert.equal(VERSION, API);
});
