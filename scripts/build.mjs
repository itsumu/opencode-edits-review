import { build } from "esbuild"
import { fileURLToPath } from "node:url"
await build({
  absWorkingDir: fileURLToPath(new URL("../", import.meta.url)),
  entryPoints: ["vscode/src/extension.cjs"], outfile: "vscode/dist/extension.cjs",
  platform: "node", target: "node20", format: "cjs", bundle: true, external: ["vscode"],
})
