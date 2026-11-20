/** @jsxImportSource @opentui/solid */
import { Plugin, usePlugin } from "@opencode/plugin/tui"
import { createSignal, For, Show, onMount, onCleanup } from "solid-js"
import { spawn } from "node:child_process"
import { statSync } from "node:fs"
import { filename, load } from "../lib/reader.mjs"

function ReviewBar(props: { sid: string }) {
  const ctx = usePlugin()
  const [open, toggle] = createSignal(true)
  const [rows, setRows] = createSignal<{ path: string; plus: number; minus: number; conflict: boolean }[]>([])
  const [warning, setWarning] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  let stamp = ""
  function refresh() {
    try {
      const f = statSync(filename(props.sid), { throwIfNoEntry: false })
      const next = `${props.sid}:${f?.mtimeMs}:${f?.size}:${f?.ino}`
      if (next === stamp) return
      const state = f && load(props.sid)
      setRows((state?.files ?? []).map((file: any) => ({
        path: file.path, plus: file.plus, minus: file.minus, conflict: file.conflict,
      })))
      setWarning(state?.warnings?.at(-1) ?? "")
      setBusy(!!state?.active.length)
      stamp = next
    } catch (e) { setWarning(String(e)) }
  }
  onMount(() => { refresh(); const t = setInterval(refresh, 500); onCleanup(() => clearInterval(t)) })
  function launch(action: string, path?: string) {
    const uri = new URL("vscode://local-review.opencode-edits-review/open")
    uri.searchParams.set("sid", props.sid)
    uri.searchParams.set("action", action)
    if (path) uri.searchParams.set("file", path)
    const exe = process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open"
    const p = spawn(exe, [uri.href], { stdio: "ignore", detached: true, shell: false })
    p.on("error", () => ctx.ui.toast.show({ message: "请在 VS Code 运行 «Edits Review: 打开待审变更»", variant: "error" }))
    p.unref()
  }
  return <Show when={rows().length || warning()}>
    <box flexDirection="column">
      <box flexDirection="row" flexWrap="wrap">
        <text onMouseDown={() => toggle(!open())}>{open() ? "▾ " : "▸ "}待审变更 · {rows().length} 个文件  </text>
        <text fg="#4cc991">+{rows().reduce((n, r) => n + r.plus, 0)} </text>
        <text fg="#ec7c84">−{rows().reduce((n, r) => n + r.minus, 0)}  </text>
        <Show when={!busy()} fallback={<text>记录中…</text>}>
          <text onMouseDown={() => launch("reject")}>[全部拒绝] </text>
          <text onMouseDown={() => launch("keep")}>[全部保留]</text>
        </Show>
      </box>
      <Show when={open()}>
        <Show when={rows().length}>
          <scrollbox height={Math.min(6, rows().length)}>
            <For each={rows()}>{r => <text onMouseDown={() => launch("open", r.path)}>
              {r.conflict ? "⚠ " : "  "}{r.path}  +{r.plus} −{r.minus}
            </text>}</For>
          </scrollbox>
        </Show>
        <Show when={warning()}><text fg="#e6bd6c">{warning()}</text></Show>
      </Show>
    </box>
  </Show>
}

export default Plugin.define({
  id: "edits-review.tui",
  setup(ctx) {
    return ctx.ui.slot({ append: "session.composer.top", render: props => <ReviewBar sid={props.sessionID} /> })
  },
})
