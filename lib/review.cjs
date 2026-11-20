// Pure review model. null means "file absent"; "" is an existing empty file.
const { diffArrays } = require('diff');
const { createHash } = require('node:crypto');
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const lines = text => (text ?? '').match(/[^\n]*\n|[^\n]+$/g) ?? [];
const LIMIT = 2 * 1024 * 1024;

function changes(a, b) {
  const pieces = diffArrays(a, b, { timeout: 200, maxEditLength: 4000 });
  if (!pieces) return [{ a: 0, b: 0, old: a, new: b }]; // conservative whole-file block
  let x = 0, y = 0, run;
  const result = [];
  for (const piece of pieces) {
    if (!piece.added && !piece.removed) {
      run = undefined; x += piece.count; y += piece.count; continue;
    }
    if (!run) result.push(run = { a: x, b: y, old: [], new: [] });
    if (piece.removed) { run.old = run.old.concat(piece.value); x += piece.count; }
    else { run.new = run.new.concat(piece.value); y += piece.count; }
  }
  return result;
}

function hunks(file) {
  const a = lines(file.base), b = lines(file.tip);
  // Lifecycle changes are indivisible, including the creation of an empty file.
  return file.base === null || file.tip === null
    ? [{ a: 0, b: 0, old: a, new: b }] : changes(a, b);
}
const revision = f => hash([f.path, f.base, f.tip, f.conflict]);

// Translate a proposed-side range to today's document. Never fuzzy-match similar
// text elsewhere. Edits intersecting a range or its insertion point are conflicts.
function mapRange(start, length, drift) {
  let offset = 0;
  for (const d of drift) {
    const end = d.a + d.old.length;
    if (end < start || (end === start && d.old.length && length)) {
      offset += d.new.length - d.old.length;
    } else if (d.a > start + length || (d.a === start + length && length && d.old.length)) {
      continue;
    } else throw Error('此块与手改重叠；已保留当前内容。请手动合并，或选择保留。');
  }
  return start + offset;
}
function spliceText(text, changes) {
  const arr = lines(text);
  for (const [pos, count, insert] of changes.slice().reverse()) {
    // Avoid spreading a huge insertion into a function call.
    arr.splice(pos, count);
    for (let n = insert.length; n > 0; n -= 4096)
      arr.splice(pos, 0, ...insert.slice(Math.max(0, n - 4096), n));
  }
  return arr.join('');
}

function decide(file, current, action, index = 'all') {
  if (!['keep', 'reject'].includes(action)) throw Error('无效操作');
  if (file.conflict && !(action === 'keep' && index === 'all'))
    throw Error('来源有冲突；请先手动审阅并保留当前文件，不会自动回退。');
  const all = hunks(file);
  const hs = index === 'all' ? all : [all[index]];
  if (!hs.length || hs.some(h => !h)) throw Error('差异块已失效，请重新打开。');
  if (action === 'keep') {
    if (hs.length === all.length) return { base: current, tip: current, current };
    if (current === null) throw Error('工作文件已被删除，请按整文件审阅。');
    const h = hs[0], end = h.b + h.new.length;
    const drift = file.tip === current ? [] : changes(lines(file.tip), lines(current));
    const within = [];
    for (const d of drift) {
      const dEnd = d.a + d.old.length;
      if (d.a >= h.b && dEnd <= end && d.old.length) within.push(d);
      else mapRange(h.b, h.new.length, [d]); // ambiguous boundary or cross-hunk hand edit
    }
    const accepted = spliceText(h.new.join(''), within.map(d => [d.a - h.b, d.old.length, d.new]));
    return {
      base: spliceText(file.base, [[h.a, h.old.length, lines(accepted)]]),
      tip: spliceText(file.tip, [[h.b, h.new.length, lines(accepted)]]),
      current,
    };
  }
  if (file.base === null || file.tip === null || current === null) {
    if (file.tip !== current) throw Error('文件存在状态或内容已改变；未回退。');
    return { base: file.base, tip: file.base, current: file.base };
  }
  const drift = file.tip === current ? [] : changes(lines(file.tip), lines(current));
  const edits = hs.map(h => [mapRange(h.b, h.new.length, drift), h.new.length, h.old]);
  return {
    base: file.base,
    tip: spliceText(file.tip, hs.map(h => [h.b, h.new.length, h.old])),
    current: spliceText(current, edits),
  };
}

function capture(files, path, before, after, forcedConflict = false) {
  if (before === after && !forcedConflict) return;
  let f = files.find(f => f.path === path);
  if (!f) files.push(f = { path, base: before, tip: before, conflict: false });
  if (forcedConflict) f.conflict = true;
  if (!f.conflict && f.tip !== before) {
    // Replay only outstanding AI hunks backwards on the observed pre-image;
    // non-overlapping user work thereby becomes part of the new baseline.
    try { f.base = decide(f, before, 'reject').current; }
    catch { f.conflict = true; }
  }
  f.tip = after;
  prune(files, f);
}
function prune(files, f) {
  if (f.base === f.tip && !f.conflict) files.splice(files.indexOf(f), 1);
}
module.exports = { lines, hunks, hash, revision, mapRange, changes, decide, capture, prune, LIMIT };
