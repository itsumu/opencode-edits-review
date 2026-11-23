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
const runner = path.join(tmp, 'runner.cjs'), status = path.join(tmp, 'test-result.txt')
fs.writeFileSync(runner, `exports.run = async () => {
  const fs = require('node:fs'), output = ${JSON.stringify(status)};
  try { await require(${JSON.stringify(path.join(repo, 'scripts/editor-smoke.cjs'))}).run(); fs.writeFileSync(output, 'passed') }
  catch (e) { fs.writeFileSync(output, e.stack || String(e)); throw e }
}`)
const env = { ...process.env, EDITS_REVIEW_HOME: path.join(tmp, 'state') }
delete env.ELECTRON_RUN_AS_NODE
const r = spawnSync(exe, ['--user-data-dir', path.join(tmp, 'profile'), '--extensions-dir', path.join(tmp, 'extensions'),
  '--disable-workspace-trust', '--disable-extensions', '--disable-gpu', '--skip-welcome', '--skip-release-notes',
  `--extensionDevelopmentPath=${path.join(repo, 'vscode')}`, `--extensionTestsPath=${runner}`,
  workspace], { env, stdio: 'inherit', timeout: 120000 })
if (r.error) throw r.error
const result = fs.existsSync(status) ? fs.readFileSync(status, 'utf8') : 'test entry did not run'
if (r.status !== 0 || result !== 'passed') throw Error(`Editor test failed (${r.status}): ${result}; logs: ${tmp}`)
console.log('Editor test passed')
