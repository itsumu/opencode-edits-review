const fs = require('node:fs');
const store = require('./store.cjs');
const { capture } = require('./review.cjs');

function targets(tool, input) {
  if (['write', 'edit', 'multiedit'].includes(tool)) {
    const path = input?.path ?? input?.filePath;
    return typeof path === 'string' ? [path] : [];
  }
  if (!['patch', 'apply_patch'].includes(tool)) return [];
  const body = typeof input === 'string' ? input :
    input?.patchText ?? input?.patch ?? input?.input ?? input?.text;
  if (typeof body !== 'string') return [];
  return [...new Set([...body.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+?)\r?$/gm)].map(m => m[1]))];
}
function warn(s, text) {
  if (!s.warnings.includes(text)) s.warnings = [...s.warnings.slice(-7), text];
}
function tracker() {
  const pending = new Map();
  const key = e => `${e.sessionID}/${e.id}`;
  return {
    async before(e, dir) {
      const paths = targets(e.tool, e.input);
      if (!paths.length) return;
      const root = fs.realpathSync(dir), sid = e.sessionID;
      const saved = [];
      await store.update(sid, root, s => {
        for (const name of paths) {
          try {
            const { rel } = store.safePath(root, name);
            const before = store.snapshot(root, rel);
            const others = s.active.filter(a => a.rel === rel);
            for (const a of others) a.conflict = true;
            s.active.push({ id: key(e), pid: process.pid, rel, conflict: !!others.length });
            saved.push({ rel, before });
          } catch (err) { warn(s, `${name}: ${err.message}`); }
        }
      });
      pending.set(key(e), { sid, root, saved });
    },
    async after(e) {
      const call = pending.get(key(e));
      if (!call) return;
      const { sid, root, saved } = call;
      await store.update(sid, root, s => {
        for (const { rel, before } of saved) {
          try {
            const after = store.snapshot(root, rel);
            capture(s.files, rel, before, after, s.active.some(a => a.id === key(e) && a.rel === rel && a.conflict));
          } catch (err) {
            const f = s.files.find(f => f.path === rel);
            if (f) f.conflict = true;
            warn(s, `${rel}: ${err.message}`);
          }
        }
        s.active = s.active.filter(a => a.id !== key(e));
      });
      pending.delete(key(e));
    },
    async dispose() {
      for (const [id, { sid, root }] of pending)
        await store.update(sid, root, s => {
          s.active = s.active.filter(a => a.id !== id);
          warn(s, '记录器在工具执行期间卸载；请检查实际文件。');
        });
      pending.clear();
    },
  };
}
module.exports = { targets, tracker };
