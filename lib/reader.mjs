import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const home = () => process.env.EDITS_REVIEW_HOME ||
  path.join(os.homedir(), '.local', 'state', 'opencode-edits-review')
export function filename(sid) {
  if (!/^ses_[A-Za-z0-9_-]{1,160}$/.test(sid)) throw Error('无效会话 ID')
  return path.join(home(), sid + '.json')
}
export function load(sid) {
  try {
    const s = JSON.parse(fs.readFileSync(filename(sid), 'utf8'))
    if (s.version !== 1 || s.sid !== sid) throw Error('无法识别审阅记录')
    return s
  } catch (e) { if (e.code === 'ENOENT') return null; throw e }
}
