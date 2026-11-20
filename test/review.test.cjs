const { test } = require('node:test');
const assert = require('node:assert/strict');
const { capture, hunks, decide, prune } = require('../lib/review.cjs');

test('a review survives turns; keeping a block changes its baseline, not the disk', () => {
  const files = [], path = 'repo-a/service.ts';
  const original = 'already-dirty\r\nfirst\r\nsame\r\nlast\r\n';
  const first = original.replace('first', 'ONE'), second = first.replace('last', 'TWO');
  capture(files, path, original, first);
  capture(files, 'repo-b/service.ts', null, 'other');
  capture(files, path, first, second);
  const f = files[0];
  assert.equal(files.length, 2);
  assert.equal(hunks(f).length, 2);
  const kept = decide(f, second, 'keep', 0);
  assert.equal(kept.base, first);
  assert.equal(kept.current, second);
  Object.assign(f, { base: kept.base, tip: kept.tip });
  capture(files, path, second, second.replace('ONE', 'THREE'));
  assert.equal(decide(f, f.tip, 'reject').current, first);
});
test('user edits one block after generation; rejecting another preserves user bytes', () => {
  const f = { base: 'top\nmiddle\nbottom\n', tip: 'TOP\nmiddle\nBOTTOM\n' };
  const manual = 'TOP\nmiddle\nmanual bottom\n';
  assert.equal(decide(f, manual, 'reject', 0).current, 'top\nmiddle\nmanual bottom\n');
  assert.throws(() => decide(f, manual, 'reject', 1), /重叠/);
  const accepted = decide(f, manual, 'keep', 1);
  assert.equal(accepted.base, 'top\nmiddle\nmanual bottom\n');
  assert.equal(decide(accepted, manual, 'reject').current, accepted.base);
});
test('manual edits outside AI blocks are carried into the next turn baseline', () => {
  const files = [];
  capture(files, 'x', '1\n2\n3\n', 'one\n2\n3\n');
  capture(files, 'x', 'one\n2\nuser\n', 'one\ntwo\nuser\n');
  assert.equal(decide(files[0], files[0].tip, 'reject').current, '1\n2\nuser\n');
});
test('overlapping drift between rounds is not silently attributed to the agent', () => {
  const files = [];
  capture(files, 'x', 'original', 'agent');
  capture(files, 'x', 'user', 'agent again');
  assert.equal(files[0].conflict, true);
  assert.throws(() => decide(files[0], 'agent again', 'reject'));
  assert.equal(decide(files[0], 'user preserved', 'keep').current, 'user preserved');
});
test('net zero disappears; absent and empty are distinct; deleting a changed addition conflicts', () => {
  const files = [];
  capture(files, 'x', null, '');
  assert.equal(files.length, 1);
  assert.equal(decide(files[0], '', 'reject').current, null);
  assert.throws(() => decide(files[0], 'user', 'reject'));
  capture(files, 'x', '', null);
  assert.equal(files.length, 0);
  capture(files, 'x', '', null);
  assert.equal(decide(files[0], null, 'reject').current, '');
  const f = files[0];
  Object.assign(f, decide(f, null, 'keep'));
  prune(files, f);
  assert.equal(files.length, 0);
});
test('repeated lines, insertion, deletion, BOM, CRLF and missing final newline round-trip', () => {
  for (const [base, tip] of [
    ['x\nx\nx\n', 'x\ny\nx\n'], ['start\nend', 'start\nnew\nend'],
    ['\uFEFFa\r\nb\r\nc', '\uFEFFa\r\nc'], ['a\n', 'a'], ['', 'b'],
  ]) {
    assert.equal(decide({ base, tip }, tip, 'reject').current, base);
    assert.equal(decide({ base, tip }, tip, 'keep').base, tip);
  }
});
