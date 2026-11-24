// Run by a real VS Code Extension Host. The launcher provides an empty, temporary workspace.
const v = require('vscode'), fs = require('node:fs'), p = require('node:path');
const assert = require('node:assert/strict');
const store = require('../lib/store.cjs'), model = require('../lib/review.cjs');
exports.run = async function () {
  const root = v.workspace.workspaceFolders[0].uri.fsPath;
  if (!process.env.EDITS_REVIEW_HOME || !p.basename(root).startsWith('edits-review-fixture-')) throw Error('Requires isolated smoke workspace');
  const sid = 'ses_editorSmoke', file = '测试 & #1.txt', path = p.join(root, file);
  const base = 'original user header\nfirst\nseparator\nlast\n', tip = 'original user header\nONE\nseparator\nTWO\n';
  fs.writeFileSync(path, tip);
  await store.update(sid, root, s => model.capture(s.files, file, base, tip));
  const { publisher, name } = require('../vscode/package.json');
  await v.extensions.getExtension(`${publisher}.${name}`).activate();
  const left = v.Uri.from({ scheme: 'edits-review', path: '/' + file, query: `sid=${sid}&side=base` });
  const right = v.Uri.file(path);
  const { openInEditor } = await import('../lib/editor-bridge.mjs');
  await openInEditor(sid, 'open', file); // same path as clicking a TUI file row
  const opened = v.window.tabGroups.activeTabGroup.activeTab.input;
  assert.ok(opened instanceof v.TabInputTextDiff && opened.modified.toString() === right.toString());
  const doc = await v.workspace.openTextDocument(right);
  assert.equal((await v.workspace.openTextDocument(left)).getText(), base);
  const f = store.load(sid).files[0];
  const lenses = await v.commands.executeCommand('vscode.executeCodeLensProvider', right);
  assert.ok(lenses.some(l => l.command?.command === 'editsReview.act'), 'inline review actions visible');
  const edit = new v.WorkspaceEdit();
  edit.replace(right, doc.lineAt(3).range, 'manually improved B');
  assert.ok(await v.workspace.applyEdit(edit));
  await v.commands.executeCommand('editsReview.act', sid, file, 'reject', 0, model.revision(f));
  assert.equal(store.load(sid).files[0].tip, tip, 'dirty buffer protected');
  assert.ok(await doc.save());
  await v.commands.executeCommand('editsReview.act', sid, file, 'reject', 0, model.revision(f));
  assert.equal(fs.readFileSync(path, 'utf8'), 'original user header\nfirst\nseparator\nmanually improved B\n');
  assert.equal(model.hunks(store.load(sid).files[0]).length, 1);
  await v.commands.executeCommand('editsReview.keepFile');
  assert.equal(store.load(sid).files.length, 0);
  assert.equal(fs.readFileSync(path, 'utf8'), 'original user header\nfirst\nseparator\nmanually improved B\n');
  // Exercise the actual Keep CodeLens (not a manually constructed "keep" argument).
  // Keep must not rewrite the modified file, delete an addition, or restore a deletion.
  for (const [name, before, after] of [
    ['modified.txt', 'base\n', 'accepted\n'], ['added.txt', null, 'new\n'], ['deleted.txt', 'removed\n', null],
  ]) {
    const path = p.join(root, name);
    if (after !== null) fs.writeFileSync(path, after);
    const initialTime = fs.statSync(path, { throwIfNoEntry: false })?.mtimeMs;
    await store.update(sid, root, s => model.capture(s.files, name, before, after));
    await openInEditor(sid, 'open', name);
    const rhs = v.window.tabGroups.activeTabGroup.activeTab.input.modified;
    const buttons = await v.commands.executeCommand('vscode.executeCodeLensProvider', rhs);
    const label = (await import('../lib/i18n.mjs')).translator(v.env.language).t('保留此块');
    const keep = buttons.find(b => b.command?.title === `✓ ${label}`)?.command;
    assert.ok(keep, 'missing Keep CodeLens for ' + name);
    await v.commands.executeCommand(keep.command, ...keep.arguments);
    assert.equal(store.load(sid).files.length, 0);
    assert.equal(store.snapshot(root, name), after);
    assert.equal(fs.statSync(path, { throwIfNoEntry: false })?.mtimeMs, initialTime);
  }
  console.log('Edits Review: editor diff, lenses, dirty-buffer guard, reject, manual save and keep PASS');
};
