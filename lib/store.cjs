const fs = require('node:fs');
const p = require('node:path');
const { randomUUID } = require('node:crypto');
const locks = require('proper-lockfile');
const { LIMIT, hunks } = require('./review.cjs');
const { home, filename, load } = require('./reader.mjs');
async function update(sid, root, fn) {
  fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  const file = filename(sid);
  const release = await locks.lock(file, { realpath: false, stale: 30000,
    retries: { retries: 70, factor: 1.1, minTimeout: 20, maxTimeout: 180 } });
  try {
    const s = load(sid) ?? { version: 1, sid, root, files: [], active: [], warnings: [] };
    if (s.root !== root) throw Error('会话工作目录已变更，不能混用审阅基线。');
    for (const a of [...s.active]) {
      try { process.kill(a.pid, 0); } catch (e) {
        if (e.code === 'ESRCH') {
          s.active.splice(s.active.indexOf(a), 1);
          if (!s.warnings.includes('上次写入中断；请检查工作文件。')) s.warnings.push('上次写入中断；请检查工作文件。');
        }
      }
    }
    const prev = new Map(s.files.map(f => [f.path, [f.base, f.tip]]));
    const value = await fn(s);
    for (const f of s.files) {
      const old = prev.get(f.path);
      if (old && old[0] === f.base && old[1] === f.tip && f.plus !== undefined) continue;
      const hs = hunks(f);
      f.plus = hs.reduce((n, h) => n + h.new.length, 0);
      f.minus = hs.reduce((n, h) => n + h.old.length, 0);
    }
    const tmp = file + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600, flag: 'wx' });
      fs.renameSync(tmp, file);
    } finally { fs.rmSync(tmp, { force: true }); }
    return value;
  } finally { await release(); }
}
function safePath(root, name) {
  const path = p.resolve(root, name), rel = p.relative(root, path);
  if (!rel || /^(?:\.\.(?:[\\/]|$))/.test(rel) || p.isAbsolute(rel) ||
      rel.split(p.sep).some(s => s.toLowerCase() === '.git')) throw Error('路径不在可审阅范围内');
  let cur = root;
  for (const part of rel.split(p.sep)) {
    cur = p.join(cur, part);
    const st = fs.lstatSync(cur, { throwIfNoEntry: false });
    if (st?.isSymbolicLink()) throw Error('不跟随符号链接或目录联接');
  }
  return { path, rel: rel.split(p.sep).join('/') };
}
function snapshot(root, rel) {
  const { path } = safePath(root, rel);
  const st = fs.statSync(path, { throwIfNoEntry: false });
  if (!st) return null;
  if (!st.isFile() || st.size > LIMIT) throw Error('非普通文本或超过 2 MiB');
  const buf = fs.readFileSync(path);
  if (buf.includes(0)) throw Error('不支持二进制文本');
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
}
module.exports = { home, filename, load, update, safePath, snapshot };
