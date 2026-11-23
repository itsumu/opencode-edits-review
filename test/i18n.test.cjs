const { test } = require('node:test');
const assert = require('node:assert/strict');
const { translator } = require('../lib/i18n.mjs');

test('locale override, IDE vs shell precedence, English fallback and file counts', () => {
  assert.equal(translator('en', {EDITS_REVIEW_LANG:'zh-CN'}).t('保留此块'), '保留此块');
  assert.equal(translator(undefined, {VSCODE_NLS_CONFIG:'{"locale":"zh-cn"}',LANG:'en_US.UTF-8'}).t('全部拒绝'), '全部拒绝');
  const { t, message } = translator('fr', {});
  assert.equal(t('{0} 个文件', 1), '1 file');
  assert.equal(t('{0} 个文件', 3), '3 files');
  assert.equal(message('客户端/保留.ts: 不支持二进制文本'), '客户端/保留.ts: Binary files are not supported');
});
