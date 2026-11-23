// A local rendezvous per editor window. No protocol association, shell or Explorer.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { home, load } from './reader.mjs'

const directory = () => path.join(home(), 'editor-windows')
const within = (folder, root) => {
  const rel = path.relative(folder, root)
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)
}
function entries() {
  const dir = directory()
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter(n => n.endsWith('.json')).flatMap(n => {
    try {
      const file = path.join(dir, n)
      const item = JSON.parse(fs.readFileSync(file, 'utf8'))
      try { process.kill(item.pid, 0) } catch (e) {
        if (e.code === 'ESRCH') { fs.rmSync(file, { force: true }); return [] }
      }
      return [item]
    } catch { return [] }
  })
}
export async function serveEditor(folders, handle, report) {
  const id = randomUUID(), token = randomUUID(), dir = directory()
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const registration = path.join(dir, id + '.json')
  const server = http.createServer(async (req, res) => {
    const finish = (status, text = '') => { res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(text) }
    if (req.method !== 'POST' || req.headers.authorization !== 'Bearer ' + token) return finish(403)
    try {
      const url = new URL(req.url, 'http://localhost'), sid = url.searchParams.get('sid')
      const action = url.searchParams.get('action'), file = url.searchParams.get('file')
      const s = load(sid)
      if (url.pathname !== '/review' || !s || !folders().some(f => within(f, s.root)) ||
          !['open', 'keep', 'reject'].includes(action)) return finish(400)
      if (action === 'open') { await handle(action, sid, file); finish(200) }
      else { finish(202); await handle(action, sid) } // confirmation is shown inside the editor
    } catch (e) { if (!res.headersSent) finish(409, e.message); else report(e.message) }
  })
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok) })
  server.unref()
  const publish = () => {
    const data = { port: server.address().port, token, pid: process.pid, folders: folders(), time: Date.now() }
    fs.writeFileSync(registration + '.tmp', JSON.stringify(data), { mode: 0o600 })
    fs.renameSync(registration + '.tmp', registration)
  }
  const dispose = () => { server.close(); fs.rmSync(registration, { force: true }) }
  try { publish() } catch (e) { dispose(); throw e }
  return { publish, dispose }
}
export async function openInEditor(sid, action, file) {
  const root = load(sid)?.root
  const candidates = entries().filter(e => root && e.folders.some(f => within(f, root))).sort((a,b) => b.time-a.time)
  const q = new URLSearchParams({ sid, action })
  if (file) q.set('file', file)
  for (const e of candidates) {
    if (!Number.isInteger(e.port) || e.port < 1 || e.port > 65535) continue
    let r
    try {
      r = await fetch(`http://127.0.0.1:${e.port}/review?${q}`, { method: 'POST', redirect: 'error',
        headers: { Authorization: 'Bearer ' + e.token }, signal: AbortSignal.timeout(8000) })
    } catch (err) {
      if (err.cause?.code === 'ECONNREFUSED' || err.code === 'ConnectionRefused') continue
      throw Error('编辑器未响应，请在 VS Code 运行「Edits Review: 打开待审变更」。')
    }
    if (!r.ok) throw Error(await r.text() || '编辑器未接受本次请求')
    return
  }
  throw Error('未找到已启用 Edits Review 的 VS Code 工作区。请打开项目父目录并重新加载扩展。')
}
