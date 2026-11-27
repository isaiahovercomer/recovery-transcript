import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isStorageQuotaError, storageUsageText, formatStorageBytes, STORAGE_SHORT } from '../../js/storage-space.js';
import { shouldShowUpdateBanner } from '../../js/update-check.js';
import { friendlyErrorMessage } from '../../js/friendly-error.js';

test('QuotaExceededError 會辨識成裝置空間不足', () => {
  const e = Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError', code: 22 });
  assert.equal(isStorageQuotaError(e), true);
  assert.match(friendlyErrorMessage(e), /儲存空間不夠/);
  assert.ok(!/org_|quota has been exceeded/i.test(friendlyErrorMessage(e)));
  assert.equal(isStorageQuotaError(new Error('Failed to fetch')), false);
});

test('已用空間說明含約略數字與清理提示', () => {
  assert.equal(formatStorageBytes(1536), '1.5 KB');
  const t = storageUsageText({ usage: 80 * 1048576, quota: 200 * 1048576 });
  assert.match(t, /80 MB／200 MB（40%）。/);
  assert.match(t, /請先匯出並刪除舊聚會/);
  assert.equal(storageUsageText(null), '');
  assert.equal(STORAGE_SHORT.includes('儲存空間不夠'), true);
});

test('新版本提示：遠端不同且未關閉才顯示', () => {
  assert.equal(shouldShowUpdateBanner('0.22.9', '0.23.0', ''), true);
  assert.equal(shouldShowUpdateBanner('0.23.0', '0.23.0', ''), false);
  assert.equal(shouldShowUpdateBanner('0.22.9', '0.23.0', '0.23.0'), false);
  assert.equal(shouldShowUpdateBanner('0.23.0', '', ''), false);
});
