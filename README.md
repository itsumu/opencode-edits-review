# OpenCode Edits Review

在 OpenCode 输入框上方保留一份**跨轮次、按会话隔离**的待审列表。点击文件，跳转到 VS Code 原生差异编辑器。**不依赖 Git**：可以直接把两个仓库的共同父目录作为工作目录。

## 使用示例：跨两个仓库审阅重试策略

第一轮让 Agent 修改 `client/retry.ts` 的重试次数和退避算法，并在 `server/limits.ts` 中定义等待上限；第二轮再补 `client/retry.test.ts`。第一轮没有点保留，两轮的 **3 个待审文件（+19 / −2）** 会一起留在输入框上方。

![实际运行截图：下方是两轮累积的三个待审文件，上方是 client/retry.ts 的左右对照，以及每个差异块的保留和拒绝操作](assets/review-retry-policy.png)

点击下方的 `client/retry.ts` 会打开图中的对照视图。例如，只想保留重试次数从 `2` 到 `4` 的修改，就点右侧 `maxAttempts` 上方的 **✓ 保留此块**；退避算法和另外两个文件仍可继续审阅。

## 本地安装

目标环境：本机 OpenCode 2.3.2，VS Code 桌面版，Node.js 22.12+（开发实测 24）。两个插件在同一台机器、同一个系统用户下运行。

1. 在**本插件仓库**中安装依赖并打包编辑器扩展：

   ```powershell
   npm ci
   npm run package:vscode
   code --install-extension .\vscode\opencode-edits-review-0.1.2.vsix
   ```

2. 把**插件仓库的绝对目录**追加到要工作的父目录的 `opencode.json` 的 `plugins` 数组中。若希望所有工作区启用，也可以改用户的 `~/.config/opencode/opencode.json`。保留已有配置和其他插件。可用 `(Get-Location).Path.Replace('\','/')` 得到正斜杠路径。例如：

   ```json
   {
     "plugins": ["D:/tools/opencode-edits-review"]
   }
   ```

   OpenCode 从同一个包加载服务端和 `./tui` 两个入口。不需要把代码复制到两个子仓库，也不需要在父目录 `git init`。如果已有终端未加载插件，重新打开该项目的 OpenCode 终端。

3. 用 VS Code 打开**包含两个仓库的父目录**，从这个目录运行 `opencode`。让 Agent 使用 `edit`、`write` 或 `patch` 修改文件。待审栏标题负责折叠；点击文件行直接在匹配工作区的编辑器中打开 diff，不依赖系统 URL 协议。新增、修改、删除分别用绿 `A`、黄 `M`、红 `D`；只显示非零的增删行数。若同一个目录开了多个窗口，优先最近获得焦点的窗口。升级扩展后如未连接，请重新加载 VS Code 窗口。

## 审阅方式

- **跨轮累计**：一轮内多次写入和后续轮次写入都对同一基线计算净差异；新增又撤销的内容自动消失。继续对话无需确认，切会话或重新启动后仍可恢复。
- **逐块处理**：左侧是基线，右侧是实际工作文件。点 CodeLens **保留此块 / 拒绝此块**，也可以用标题栏或命令 **Edits Review: 选择差异块并处理**。如果 VS Code 未显示内联按钮，可启用 `editor.codeLens`、`diffEditor.codeLens` 或直接用命令。
- **手改后保存**：右侧直接编辑并按 `Ctrl+S`。保存不等于保留。拒绝其他不重叠的块会保留你的修改；和手改重叠或位置不确定时会停止，允许你手动合并，再保留。未保存的编辑不会被强制写回。
- **Keep** 仅移动该块的审阅基线，**Reject** 将该块从工作文件移除。整文件和会话级操作只针对待审记录。全部操作先确认，冲突文件跳过并报告，不回滚其他已成功处理的文件。
- 有疑问时可在 VS Code 的「输出 → Edits Review」核对批量动作的请求、确认或取消，以及每个已处理文件的 `keep` / `reject`；不记录文件内容。批量按钮只响应在同一按钮上按下并松开的鼠标左键。
- 鼠标悬停在批量按钮时，按钮文字显示下划线；移开即消失。插件同时通过 OpenTUI 请求手形鼠标指针，实际形状取决于终端宿主是否支持。
- **重开 diff** 不会提交 Git、更改暂存区或删除聊天历史。删除文件显示只读空右侧；拒绝删除可以还原文件内容。新增文件作为一个块审阅。

## 捕获范围

| 支持 | 边界 |
|---|---|
| 会话工作目录内、可从工具输入识别路径的 `edit` / `write` / `patch`（含 `apply_patch`） | 不把 shell、生成器、MCP 工具、编辑器自身的写入自动归到 Agent 名下 |
| 新建、修改、删除、补丁移动（按删旧 + 增新审阅） | UTF-8 普通文本，单文件最多 2 MiB；不跟随符号链接/目录联接，不读取 `.git` |
| 单个会话跨两个或多个子目录 | 子 Agent 的独立会话单独记账；不合并不同会话的审阅权 |
| 本机终端 + 本机 VS Code | 不含 Remote SSH、容器桥接、Desktop GUI 原生面板 |

基线是首次被 Agent 修改前**磁盘上的内容**；尚未保存到磁盘的编辑器缓冲区对服务端不可见。同时写同一文件、审阅时外部程序仍在改写、或不完整工具执行都可能使归属不确定。捕获到同会话并发覆盖或跨轮重叠时会标冲突，不做猜测性逆向合并。大规模差异超过计算预算时降级为整块审阅，行数按整块替换显示。只保留会话当前待审集，不是逐条历史审计或备份。

## 状态与移除

每个会话的状态文件位于 `~/.local/state/opencode-edits-review/<sessionID>.json`，包含未确认文件的原文和 Agent 版本。可用 `EDITS_REVIEW_HOME` 覆盖，两个进程需要使用相同的目录。更新通过文件锁和临时文件替换写入；不在工作仓库生成状态文件。保留/拒绝完最后一个块会移除该文件的内容记录。

要卸载，从 `plugins` 中移除这一项，并在 VS Code 卸载 **OpenCode Edits Review**。停止使用后可删除上述状态目录；这只会丢弃待审记录，不改变工作文件。

## 开发与验证

```powershell
npm test                        # 累计、局部接受/拒绝、手改冲突、非 Git 快照
npm run build                   # 打包 VS Code 扩展（无运行时 npm 依赖）
node scripts/test-editor.mjs    # 临时独立 VS Code Extension Host，实际编辑、保存并拒绝另一块
```

`test-editor.mjs` 默认查找 Windows 用户安装版 VS Code，也可指定 `VSCODE_EXECUTABLE`。TUI 冒烟测试 `scripts/test-tui.py DIRECTORY SESSION_ID` 需要 Windows、`pywinpty` 和已有待审记录的测试会话。

| 路径 | 职责 |
|---|---|
| `src/server.ts`、`lib/capture.cjs` | 工具执行前后取样，按会话与相对路径归档 |
| `lib/review.cjs`、`lib/store.cjs` | 行差异、局部决策、保守冲突检测、跨进程持久化 |
| `src/tui.tsx` | `session.composer.top` 可折叠待审栏 |
| `vscode/` | 原生 diff、编辑器 CodeLens、文件及批量操作 |
