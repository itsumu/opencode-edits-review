// Shared runtime copy. Chinese source strings are also stable keys for older stored warnings.
const en = {
  '待审变更': 'Pending edits', '{0} 个文件': '{0} files', '记录中…': 'Recording…',
  '全部拒绝': 'Reject all', '全部保留': 'Keep all', '保留此块': 'Keep block', '拒绝此块': 'Reject block',
  '保留': 'Keep', '拒绝': 'Reject', '选择待审会话': 'Choose a review session',
  '选择待审文件': 'Choose a file to review', '当前工作区没有待审变更。': 'No pending edits in this workspace.',
  '暂无待审变更。': 'No pending edits.', '请先打开一个待审 diff。': 'Open a pending diff first.',
  '请在包含该会话工作目录的本地 VS Code 窗口中打开。': 'Open a local VS Code window containing the session folder.',
  '该文件已无待审变更。': 'There are no pending edits for this file.',
  '文件已变更或尚未保存；请先保存并重新审阅。': 'The file changed or has unsaved edits. Save it and review again.',
  '编辑器与磁盘版本不一致。': 'The editor and on-disk versions differ.',
  '无法无损处理 BOM 变化，请手动审阅。': 'The byte-order mark changed. Review this file manually.',
  '编辑或保存失败；保留待审记录。': 'Edit or save failed. The edit is still pending.',
  '保存时内容再次改变（可能为格式化器）；请重新审阅。': 'The content changed during save, possibly due to formatting. Review it again.',
  '未知审阅动作。': 'Unknown review action.', '未知批量审阅动作。': 'Unknown bulk review action.',
  'Agent 正在写文件，请稍后重试。': 'The agent is writing files. Try again when it finishes.',
  '待审版本已变化，请重新选择。': 'The pending revision has changed. Select it again.',
  '当前有未保存的手改，请先保存再审阅。': 'Save your edits before reviewing this file.',
  '拒绝并回退文件': 'Reject and revert files', '保留当前修改': 'Keep current edits', '不回退': 'Do not revert',
  '将回退 {0} 个文件的待审修改。': 'Revert pending edits in {0} file(s)?',
  '保留 {0} 个文件的当前修改？不会写入工作文件。': 'Keep current edits in {0} file(s)? No working files will be written.',
  '已处理 {0}/{1}。{2}': 'Processed {0} of {1}. {2}', '已保留 {0} 个文件。': 'Kept edits in {0} file(s).',
  '已拒绝 {0} 个文件。': 'Rejected edits in {0} file(s).', '块 {0} · 第 {1} 行': 'Block {0} · Line {1}',
  '无效会话 ID': 'Invalid session ID', '无法识别审阅记录': 'Unrecognized review record',
  '会话工作目录已变更，不能混用审阅基线。': 'The session folder changed. Its review baseline cannot be reused.',
  '上次写入中断；请检查工作文件。': 'The previous write was interrupted. Check the working file.',
  '路径不在可审阅范围内': 'Path outside the review scope', '不跟随符号链接或目录联接': 'Symbolic links and junctions are not followed',
  '非普通文本或超过 2 MiB': 'Not a regular text file or exceeds 2 MiB', '不支持二进制文本': 'Binary files are not supported',
  '此块与手改重叠；已保留当前内容。请手动合并，或选择保留。': 'This block overlaps manual edits. The file was left intact. Merge manually or choose Keep.',
  '无效操作': 'Invalid action', '来源有冲突；请先手动审阅并保留当前文件，不会自动回退。': 'Conflicting edits. Review the file manually and keep it; automatic rollback is disabled.',
  '差异块已失效，请重新打开。': 'This block is stale. Reopen the diff.',
  '工作文件已被删除，请按整文件审阅。': 'The working file was deleted. Review it as a whole file.',
  '文件存在状态或内容已改变；未回退。': 'The file was created, deleted or changed. Nothing was reverted.',
  '记录器在工具执行期间卸载；请检查实际文件。': 'Capture stopped while a tool was running. Check the working file.',
  '编辑器未响应，请在 VS Code 运行「Edits Review: 打开待审变更」。': 'Editor did not respond. Run “Edits Review: Open pending edits” in VS Code.',
  '编辑器未接受本次请求': 'The editor did not accept this request',
  '未找到已启用 Edits Review 的 VS Code 工作区。请打开项目父目录并重新加载扩展。': 'No VS Code workspace has Edits Review active. Open the parent folder and reload the extension.',
}
export function translator(hostLocale, env = process.env) {
  let vscodeLocale
  try { vscodeLocale = JSON.parse(env.VSCODE_NLS_CONFIG || '{}').locale } catch {}
  const lang = String(env.EDITS_REVIEW_LANG || hostLocale || vscodeLocale || env.LC_ALL || env.LC_MESSAGES || env.LANG || Intl.DateTimeFormat().resolvedOptions().locale)
  const chinese = /^zh(?:$|[-_.])/i.test(lang)
  function t(source, ...args) {
    const text = !chinese && source === '{0} 个文件' && args[0] === 1 ? '1 file'
      : !chinese && Object.hasOwn(en, source) ? en[source] : source
    return text.replace(/\{(\d+)\}/g, (match, n) => n < args.length ? String(args[n]) : match)
  }
  function message(raw) {
    if (chinese || !raw) return raw
    if (Object.hasOwn(en, raw)) return en[raw]
    const pos = raw.lastIndexOf(': ') + 2 // persisted warnings: "path: reason"
    return pos >= 2 && Object.hasOwn(en, raw.slice(pos)) ? raw.slice(0, pos) + en[raw.slice(pos)] : raw
  }
  return { t, message }
}
