/** @jsxImportSource @opentui/solid */
import { Plugin, usePlugin } from "@opencode/plugin/tui"
import { createSignal, For, Show, onMount, onCleanup, type JSX } from "solid-js"
import { statSync } from "node:fs"
import { filename, load } from "../lib/reader.mjs"
import { openInEditor } from "../lib/editor-bridge.mjs"
import { translator } from "../lib/i18n.mjs"

const green = "#4cc991", red = "#ec7c84", yellow = "#e6bd6c"

function ReviewButton(props: { label: string; color: string; click: () => void; children?: JSX.Element }) {
  const { renderer } = usePlugin()
  const [hovered, setHovered] = createSignal(false)
  let pressed = false
  function leave() {
    pressed = false
    if (!hovered()) return
    setHovered(false)
    renderer.setMousePointer?.("auto")
  }
  onCleanup(leave)
  return <text selectable={false} fg={props.color}
    onMouseOver={() => {
      setHovered(true)
      renderer.setMousePointer?.("pointer")
    }}
    onMouseOut={leave}
    onMouseDown={e => { pressed = e.button === 0 }}
    onMouseDrag={() => { pressed = false }}
    onMouseUp={e => {
      const click = pressed && e.button === 0 && !e.isDragging
      pressed = false
      if (click) props.click()
    }}>
    <span style={{ fg: props.color, underline: hovered() }}>{props.label}</span>
    {props.children}
  </text>
}

function ReviewBar(props: { sid: string }) {
  const ctx = usePlugin()
  const { t, message } = translator()
  const [open, toggle] = createSignal(true)
  const [rows, setRows] = createSignal<{ path: string; plus: number; minus: number; conflict: boolean; color: string; badge: string }[]>([])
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
        path: file.path, plus: file.plus ?? 0, minus: file.minus ?? 0, conflict: file.conflict,
        color: file.base === null ? green : file.tip === null ? red : yellow,
        badge: file.base === null ? "A" : file.tip === null ? "D" : "M",
      })))
      setWarning(message(state?.warnings?.at(-1) ?? ""))
      setBusy(!!state?.active.length)
      stamp = next
    } catch (e) { setWarning(message(e instanceof Error ? e.message : String(e))) }
  }
  onMount(() => { refresh(); const t = setInterval(refresh, 500); onCleanup(() => clearInterval(t)) })
  async function launch(action: string, path?: string) {
    try { await openInEditor(props.sid, action, path) }
    catch (e) { ctx.ui.toast.show({ message: message(e instanceof Error ? e.message : String(e)), variant: "error" }) }
  }
  const plus = () => rows().reduce((n, r) => n + r.plus, 0)
  const minus = () => rows().reduce((n, r) => n + r.minus, 0)
  return <Show when={rows().length || warning()}>
    <box flexDirection="column" border={["left"]} borderColor="#64778a" paddingLeft={1}>
      <box flexDirection="row" flexWrap="wrap">
        <text onMouseDown={() => toggle(!open())}>{open() ? "▾ " : "▸ "}{t("待审变更")} · {t("{0} 个文件", rows().length)}  </text>
        <Show when={plus() > 0}><text fg={green}>+{plus()} </text></Show>
        <Show when={minus() > 0}><text fg={red}>−{minus()}  </text></Show>
        <Show when={!busy()} fallback={<text>{t("记录中…")}</text>}>
          <ReviewButton color={red} label={`[${t("全部拒绝")}]`} click={() => !busy() && launch("reject")} />
          <text>  </text>
          <ReviewButton color={green} label={`[${t("全部保留")}]`} click={() => !busy() && launch("keep")} />
        </Show>
      </box>
      <Show when={open()}>
        <Show when={rows().length}>
          <scrollbox height={Math.min(6, rows().length)}>
            <For each={rows()}>{r => <ReviewButton color={r.color}
              label={`${r.conflict ? "⚠ " : "  "}${r.badge}  ${r.path}`} click={() => launch("open", r.path)}>
              <span style={{ fg: green }}>{r.plus > 0 ? `  +${r.plus}` : ""}</span>
              <span style={{ fg: red }}>{r.minus > 0 ? `  −${r.minus}` : ""}</span>
            </ReviewButton>}</For>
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
