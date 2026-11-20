import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const repo = fileURLToPath(new URL('../', import.meta.url))
const exe = process.env.VSCODE_EXECUTABLE || path.join(process.env.LOCALAPPDATA || '', 'Programs/Microsoft VS Code/Code.exe')
if (!fs.existsSync(exe)) throw Error('Set VSCODE_EXECUTABLE to the VS Code executable')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'edits-review-host-'))
const workspace = fs.mkdtempSync(path.join(tmp, 'edits-review-fixture-'))
const env = { ...process.env, EDITS_REVIEW_HOME: path.join(tmp, 'state') }
delete env.ELECTRON_RUN_AS_NODE
const r = spawnSync(exe, ['--user-data-dir', path.join(tmp, 'profile'), '--extensions-dir', path.join(tmp, 'extensions'),
  '--disable-workspace-trust', '--disable-extensions', '--disable-gpu', '--skip-welcome', '--skip-release-notes',
  `--extensionDevelopmentPath=${path.join(repo, 'vscode')}`, `--extensionTestsPath=${path.join(repo, 'scripts/editor-smoke.cjs')}`,
  workspace], { env, stdio: 'inherit', timeout: 120000 })
if (r.error) throw r.error
if (r.status !== 0) throw Error(`Editor test failed (${r.status}); logs: ${tmp}`)
console.log('Editor test passed')
