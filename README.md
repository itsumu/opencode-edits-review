# OpenCode Edits Review

[简体中文](README.zh-CN.md) · **English**

Let the agent keep working. OpenCode tracks what you haven't reviewed yet; VS Code opens each file in its native diff editor so you can keep, reject, or **edit** individual blocks. The workspace does not have to be a Git repository.

![Live example: the pending list on the left contains three files from two turns; the editable diff on the right shows the client's retry policy](assets/review-retry-policy.en.png)

**Example: change a retry policy across two repositories.** The first turn updates the client and adds a server limit; the second adds tests. All three files (+19 / −2) stay pending. Open `client/retry.ts` and keep just the `maxAttempts: 2 → 4` block. The remaining edits stay available for review. Both panels shown above are cropped from a live session.

**Language:** English and Simplified Chinese. Editor controls follow the VS Code display language; a standalone terminal uses its environment locale. Other languages fall back to English. To override runtime labels, set `EDITS_REVIEW_LANG=en` or `zh-CN` before starting the respective process. Command Palette titles always use VS Code's display language.

## Install locally

Tested with OpenCode 2.3.2, VS Code Desktop and Node.js 24. Use Node.js 22.12 or later. Both clients must run locally under the same OS account.

1. From **this plugin repository**:

   ```powershell
   npm ci
   npm run package:vscode
   code --install-extension .\vscode\opencode-edits-review-0.2.0.vsix
   ```

2. Append the plugin repository's absolute path to `plugins` in the **workspace parent's** `opencode.json`, or in `~/.config/opencode/opencode.json` for all workspaces:

   ```json
   { "plugins": ["D:/tools/opencode-edits-review"] }
   ```

3. Open the parent directory in VS Code and start OpenCode there. Ask the agent to edit a file. Click the file above the prompt to open its diff, or run **Edits Review: Open pending edits** from the Command Palette. If a running window still uses an older extension, reload that window.

## How review works

- **Keep** moves the review baseline for that block; it does not write a working file. **Reject** reverts that block. A later change to a kept block appears as a new edit.
- **Edit directly** on the working side of the diff, then save. Saving is not accepting. Unsaved edits are protected, unrelated changes are preserved, and overlapping edits stop an automatic rollback.
- **Keep all / Reject all** apply only to the selected session and require confirmation. Conflicting files are skipped and reported. See **Output → Edits Review** for the recorded actions.
- Changes are color-coded: green `A` for additions, yellow `M` for modifications, red `D` for deletions. Hovering a file or action underlines it. If inline controls are hidden, enable `editor.codeLens` and `diffEditor.codeLens`, or run **Edits Review: Review a block**.

## Scope and storage

Capture covers direct `edit`, `write` and `patch`/`apply_patch` changes within the session folder. Shell commands, generators and external writers are not automatically attributed to the agent. Moves appear as delete + add. UTF-8 regular files up to 2 MiB are supported; `.git`, symlinks and junctions are excluded. Child sessions are tracked separately. Remote SSH, containers and the Desktop GUI are outside the current scope.

The baseline is the on-disk content before the first tracked write, including any existing uncommitted work. Large diffs can fall back to whole-file review. Pending state survives restarts in `~/.local/state/opencode-edits-review/<sessionID>.json`, which contains file contents. Both clients may use the same custom `EDITS_REVIEW_HOME`. This store is not a backup or an edit history.

To uninstall, remove the plugin entry and the VS Code extension. Once stopped, removing the state directory discards pending records without changing working files.

## Development

```powershell
npm test
npm run build
node scripts/test-editor.mjs
```

The last command tests the extension in an isolated VS Code window; use `VSCODE_EXECUTABLE` to select an executable. The TUI smoke tests require Windows, `pywinpty`, and a disposable session. Capture and review logic live in `lib/`; `src/tui.tsx` renders the review bar and `vscode/` hosts the diff editor integration.
