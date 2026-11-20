import { Plugin } from "@opencode/plugin"
import tracking from "../lib/capture.cjs"

export default Plugin.define({
  id: "edits-review",
  async setup(ctx) {
    const tracker = tracking.tracker()
    const before = await ctx.tool.hook("execute.before", async event => {
      if (!tracking.targets(event.tool, event.input).length) return
      const session = await ctx.session.get({ sessionID: event.sessionID })
      await tracker.before(event, session.location.directory)
    })
    const after = await ctx.tool.hook("execute.after", event => tracker.after(event))
    return async () => {
      await before.dispose()
      await after.dispose()
      await tracker.dispose()
    }
  },
})
