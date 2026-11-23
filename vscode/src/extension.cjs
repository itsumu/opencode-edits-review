const v = require('vscode');
const fs = require('node:fs'), p = require('node:path');
const store = require('../../lib/store.cjs'), model = require('../../lib/review.cjs');
const { serveEditor } = require('../../lib/editor-bridge.mjs');
const { t, message } = require('../../lib/i18n.mjs').translator(v.env.language);
const SCHEME = 'edits-review';
function keyPath(path) { return process.platform === 'win32' ? path.toLowerCase() : path; }
function inWorkspace(state) {
  if (!state || !v.workspace.isTrusted) return false;
  return v.workspace.workspaceFolders?.some(f => {
    if (f.uri.scheme !== 'file') return false;
    const rel = p.relative(fs.realpathSync(f.uri.fsPath), state.root);
    return !p.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + p.sep);
  });
}
function stateFor(sid) {
  const s = store.load(sid);
  if (!inWorkspace(s)) throw Error('请在包含该会话工作目录的本地 VS Code 窗口中打开。');
  return s;
}
function sourceUri(sid, file, side) {
  return v.Uri.from({ scheme: SCHEME, path: '/' + file, query: new URLSearchParams({ sid, side }).toString() });
}
function active() {
  const t = v.window.tabGroups.activeTabGroup.activeTab?.input;
  if (!(t instanceof v.TabInputTextDiff) || t.original.scheme !== SCHEME) return;
  return { sid: new URLSearchParams(t.original.query).get('sid'), file: t.original.path.slice(1), right: t.modified };
}
function findDoc(path) {
  return v.workspace.textDocuments.find(d => d.uri.scheme === 'file' && keyPath(d.uri.fsPath) === keyPath(path));
}
// Do not replace dirty buffers. Changes to a saved document go through the editor
// and the normal Save pipeline, so an open file participates in VS Code undo.
async function writeResult(root, rel, current, wanted) {
  if (current === wanted) return;
  const { path } = store.safePath(root, rel);
  if (store.snapshot(root, rel) !== current || findDoc(path)?.isDirty) throw Error('文件已变更或尚未保存；请先保存并重新审阅。');
  if (current === null) {
    fs.mkdirSync(p.dirname(path), { recursive: true });
    fs.writeFileSync(path, wanted, { flag: 'wx' });
  } else if (wanted === null) {
    fs.unlinkSync(path); // only AI-added files, and only with exact content match
  } else {
    const doc = await v.workspace.openTextDocument(v.Uri.file(path));
    const raw = doc.getText();
    if (doc.isDirty || store.snapshot(root, rel) !== current ||
        (raw !== current && '\uFEFF' + raw !== current)) throw Error('编辑器与磁盘版本不一致。');
    const bom = current.startsWith('\uFEFF') && raw !== current;
    if (bom !== (wanted.startsWith('\uFEFF') && raw !== current))
      throw Error('无法无损处理 BOM 变化，请手动审阅。');
    const text = bom ? wanted.slice(1) : wanted;
    const edit = new v.WorkspaceEdit();
    edit.replace(doc.uri, new v.Range(doc.positionAt(0), doc.positionAt(raw.length)), text);
    if (!await v.workspace.applyEdit(edit) || !await doc.save()) throw Error('编辑或保存失败；保留待审记录。');
    if (store.snapshot(root, rel) !== wanted) throw Error('保存时内容再次改变（可能为格式化器）；请重新审阅。');
  }
}
async function activate(context) {
  const subs = context.subscriptions;
  const log = v.window.createOutputChannel('Edits Review', { log: true });
  subs.push(log);
  const lensEvent = new v.EventEmitter(), baseEvent = new v.EventEmitter();
  const notify = msg => v.window.showErrorMessage(`Edits Review: ${message(msg)}`);
  const guarded = fn => async (...args) => {
    try { return await fn(...args); } catch (e) { log.warn(String(e)); void notify(e.message ?? String(e)); }
  };
  let seen;
  // Keep virtual baselines readable after the last pending block disappears.
  const last = new Map();
  function refresh() {
    const a = active();
    v.commands.executeCommand('setContext', 'editsReview.active', !!a);
    if (!a) return;
    const st = fs.statSync(store.filename(a.sid), { throwIfNoEntry: false });
    const stamp = `${a.sid}/${a.file}:${st?.mtimeMs}:${st?.size}:${st?.ino}`;
    if (stamp === seen) return;
    seen = stamp;
    baseEvent.fire(sourceUri(a.sid, a.file, 'base'));
    lensEvent.fire();
  }
  subs.push(baseEvent, lensEvent,
    v.workspace.registerTextDocumentContentProvider(SCHEME, {
      onDidChange: baseEvent.event,
      provideTextDocumentContent(uri) {
        const q = new URLSearchParams(uri.query);
        if (q.get('side') !== 'base') return '';
        const f = stateFor(q.get('sid')).files.find(f => f.path === uri.path.slice(1));
        if (f) last.set(uri.toString(), f.base ?? '');
        return last.get(uri.toString()) ?? '';
      },
    }),
    v.workspace.onDidCloseTextDocument(d => last.delete(d.uri.toString())),
    v.window.tabGroups.onDidChangeTabs(() => { seen = undefined; refresh(); }),
    v.window.onDidChangeActiveTextEditor(() => { seen = undefined; refresh(); }),
    v.workspace.onDidChangeTextDocument(() => lensEvent.fire()));
  const timer = setInterval(refresh, 650);
  subs.push({ dispose: () => clearInterval(timer) });
  function requireActive() {
    const a = active();
    if (!a) throw Error('请先打开一个待审 diff。');
    return a;
  }
  async function openFile(sid, name) {
    const s = stateFor(sid), f = s.files.find(f => f.path === name);
    if (!f) throw Error('该文件已无待审变更。');
    const { path } = store.safePath(s.root, name);
    const right = fs.existsSync(path) ? v.Uri.file(path) : sourceUri(sid, name, 'absent');
    await v.commands.executeCommand('vscode.diff', sourceUri(sid, name, 'base'), right,
      `${name} · ${t('待审变更')}`, { preview: false });
    seen = undefined; refresh();
  }
  async function chooseSession() {
    const items = [];
    for (const entry of fs.readdirSync(store.home(), { withFileTypes: true })) {
      if (!entry.isFile() || !/^ses_[\w-]+\.json$/.test(entry.name)) continue;
      const s = store.load(entry.name.slice(0, -5));
      if (inWorkspace(s) && s.files.length) items.push({ label: s.sid, description: `${t('{0} 个文件', s.files.length)} · ${s.root}` });
    }
    if (!items.length) { v.window.showInformationMessage(t('当前工作区没有待审变更。')); return; }
    return (await v.window.showQuickPick(items, { title: t('选择待审会话') }))?.label;
  }
  async function chooseFile() {
    if (!fs.existsSync(store.home())) { v.window.showInformationMessage(t('暂无待审变更。')); return; }
    const sid = await chooseSession();
    if (!sid) return;
    const file = await v.window.showQuickPick(stateFor(sid).files.map(f => {
      const [icon, color] = f.base === null ? ['diff-added', 'added'] : f.tip === null ? ['diff-removed', 'deleted'] : ['diff-modified', 'modified'];
      return { label: f.path, description: counts(f.plus, f.minus),
        iconPath: new v.ThemeIcon(icon, new v.ThemeColor(`gitDecoration.${color}ResourceForeground`)) };
    }), { title: t('选择待审文件') });
    if (file) await openFile(sid, file.label);
  }
  async function act(sid, file, action, index, rev) {
    if (action !== 'keep' && action !== 'reject') throw Error('未知审阅动作。');
    const state = stateFor(sid);
    await store.update(sid, state.root, async s => {
      if (s.active.length) throw Error('Agent 正在写文件，请稍后重试。');
      const f = s.files.find(f => f.path === file);
      if (!f || model.revision(f) !== rev) throw Error('待审版本已变化，请重新选择。');
      const { path } = store.safePath(s.root, file);
      if (findDoc(path)?.isDirty) throw Error('当前有未保存的手改，请先保存再审阅。');
      const current = store.snapshot(s.root, file);
      const result = model.decide(f, current, action, index);
      if (action === 'reject') await writeResult(s.root, file, current, result.current);
      const displayedBase = result.base === result.tip ? result.current : result.base;
      last.set(sourceUri(sid, file, 'base').toString(), displayedBase ?? '');
      Object.assign(f, { base: result.base, tip: result.tip, conflict: false });
      model.prune(s.files, f);
    });
    log.info(JSON.stringify({ action, sid, file, block: index,
      effect: action === 'keep' ? 'baseline-only' : 'revert', revision: rev }));
    seen = undefined; refresh();
  }
  async function fileAction(action) {
    const { sid, file } = requireActive();
    const f = stateFor(sid).files.find(f => f.path === file);
    if (f) await act(sid, file, action, 'all', model.revision(f));
  }
  async function bulk(action, sid) {
    if (action !== 'keep' && action !== 'reject') throw Error('未知批量审阅动作。');
    const s = stateFor(sid);
    const todo = s.files.map(f => [f.path, model.revision(f)]);
    if (!todo.length) return;
    log.info(`request ${action} all ${sid} files=${todo.length}`);
    const reject = action === 'reject';
    const confirm = t(reject ? '拒绝并回退文件' : '保留当前修改');
    const picked = await v.window.showWarningMessage(
      t(reject ? '将回退 {0} 个文件的待审修改。' : '保留 {0} 个文件的当前修改？不会写入工作文件。', todo.length),
      { modal: true }, ...(reject ? [t('不回退'), confirm] : [confirm]));
    if (picked !== confirm) { log.info(`cancel ${action} all ${sid}`); return; }
    log.info(`confirm ${action} all ${sid}`);
    const failed = [];
    for (const [file, rev] of todo) {
      try { await act(sid, file, action, 'all', rev); } catch (e) { failed.push(file + ': ' + message(e.message)); }
    }
    if (failed.length) v.window.showWarningMessage(t('已处理 {0}/{1}。{2}', todo.length - failed.length, todo.length, failed.join('; ')));
    else v.window.showInformationMessage(t(reject ? '已拒绝 {0} 个文件。' : '已保留 {0} 个文件。', todo.length));
  }
  function command(id, fn) { subs.push(v.commands.registerCommand('editsReview.' + id, guarded(fn))); }
  command('open', chooseFile);
  command('keepFile', () => fileAction('keep'));
  command('rejectFile', () => fileAction('reject'));
  command('keepAll', () => bulk('keep', requireActive().sid));
  command('rejectAll', () => bulk('reject', requireActive().sid));
  command('act', act);
  command('block', async () => {
    const { sid, file } = requireActive(), f = stateFor(sid).files.find(f => f.path === file);
    if (!f) return;
    const rev = model.revision(f);
    const block = await v.window.showQuickPick(model.hunks(f).map((h, i) =>
      ({ label: t('块 {0} · 第 {1} 行', i + 1, h.b + 1), description: counts(h.new.length, h.old.length), i })));
    if (!block) return;
    const action = await v.window.showQuickPick([{label:t('保留'), id:'keep'}, {label:t('拒绝'), id:'reject'}]);
    if (action) await act(sid, file, action.id, block.i, rev);
  });
  subs.push(v.languages.registerCodeLensProvider([{ scheme: 'file' }, { scheme: SCHEME }], {
    onDidChangeCodeLenses: lensEvent.event,
    provideCodeLenses(doc) {
      const a = active();
      if (!a || doc.uri.toString() !== a.right.toString()) return [];
      const s = stateFor(a.sid), f = s.files.find(f => f.path === a.file);
      if (!f || s.active.length || doc.isDirty || f.conflict) return [];
      const rev = model.revision(f);
      const drift = model.changes(model.lines(f.tip), model.lines(doc.getText()));
      return model.hunks(f).flatMap((h, i) => {
        let line;
        try { line = model.mapRange(h.b, h.new.length, drift); }
        catch { return []; } // use the file/command palette for conflicting blocks
        line = Math.max(0, Math.min(line, doc.lineCount - 1));
        const range = new v.Range(line, 0, line, 0);
        return ['keep', 'reject'].map(action => new v.CodeLens(range, {
          title: action === 'keep' ? `✓ ${t('保留此块')}` : `× ${t('拒绝此块')}`, command: 'editsReview.act',
          arguments: [a.sid, a.file, action, i, rev],
        }));
      });
    },
  }), v.window.registerUriHandler({ handleUri: guarded(async uri => {
    const q = new URLSearchParams(uri.query), sid = q.get('sid'), action = q.get('action');
    if (action === 'open') await openFile(sid, q.get('file'));
    else if (['reject', 'keep'].includes(action)) await bulk(action, sid);
  }) }));
  const bridge = await serveEditor(() => (v.workspace.workspaceFolders ?? [])
    .filter(f => f.uri.scheme === 'file' && fs.existsSync(f.uri.fsPath)).map(f => fs.realpathSync(f.uri.fsPath)),
    (action, sid, file) => action === 'open' ? openFile(sid, file) : bulk(action, sid), notify);
  subs.push(bridge, v.workspace.onDidChangeWorkspaceFolders(bridge.publish),
    v.window.onDidChangeWindowState(w => { if (w.focused) bridge.publish(); }));
}
function counts(plus, minus) { return [plus > 0 && `+${plus}`, minus > 0 && `−${minus}`].filter(Boolean).join(' '); }
module.exports = { activate };
