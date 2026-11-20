const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), p = require('node:path'), os = require('node:os');
const store = require('../lib/store.cjs');
const { tracker, targets } = require('../lib/capture.cjs');

test('patch maps both sides of a rename; shell is outside scope', () => {
  assert.deepEqual(targets('apply_patch', { patchText: '*** Begin Patch\n*** Update File: one/a\n*** Move to: two/b\n+a\n*** Delete File: c\n*** End Patch' }), ['one/a', 'two/b', 'c']);
  assert.deepEqual(targets('shell', { command: 'echo test' }), []);
});
test('non-Git root; isolated sessions; survives reload; partial failures and parallel tools', async t => {
  const root = fs.mkdtempSync(p.join(os.tmpdir(), 'edits-test-'));
  process.env.EDITS_REVIEW_HOME = p.join(root, '.state');
  t.after(() => { delete process.env.EDITS_REVIEW_HOME; fs.rmSync(root, { recursive: true, force: true }); });
  for (const name of ['client', 'server']) fs.mkdirSync(p.join(root, name));
  const s = 'ses_test', mk = (rel, id, sid = s) => ({ tool: 'write', input: { path: rel }, id, sessionID: sid });
  const tr = tracker(), a = mk('client/foo', 'a'), b = mk('server/foo', 'b');
  await Promise.all([tr.before(a, root), tr.before(b, root)]);
  assert.equal(store.load(s).active.length, 2);
  fs.writeFileSync(p.join(root, 'client/foo'), 'client');
  fs.writeFileSync(p.join(root, 'server/foo'), 'server');
  await Promise.all([tr.after(a), tr.after({ ...b, status: 'error' })]);
  assert.deepEqual(store.load(s).files.map(f => f.path).sort(), ['client/foo', 'server/foo']);
  const tr2 = tracker(), c = mk('client/foo', 'c', 'ses_other');
  await tr2.before(c, root);
  fs.writeFileSync(p.join(root, 'client/foo'), 'user-facing edit');
  await tr2.after(c);
  assert.equal(store.load(c.sessionID).files[0].base, 'client');
  assert.equal(store.load(s).files.find(f => f.path === 'client/foo').tip, 'client');
  assert.throws(() => store.safePath(root, '../sibling/file'));
  assert.throws(() => store.safePath(root, 'client/.git/config'));
  assert.throws(() => store.filename('../../oops'));
});
