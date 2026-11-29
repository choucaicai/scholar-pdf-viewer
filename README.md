# Scholar PDF Viewer + AI

为本机安装的 Google 学术搜索 PDF 阅读器 0.5.4 添加一个工具栏按钮。点击三点菜单前的 **AI** 打开阅读器右侧的对话栏，可直接输入问题。关闭对话栏会恢复阅读宽度，重新打开时保留草稿。仓库只含适配器、构建脚本和 Codex 连接器，不包含 Google 阅读器的发布文件。

## 在 macOS Chrome 安装

1. 安装 [Google 学术搜索 PDF 阅读器](https://chromewebstore.google.com/detail/dahenjhkoodjbpjheillcadbppiidmhp)。此版本的适配器针对 `0.5.4`。需要 Chrome 116+、Python 3.11+；本地 Codex 模式另需已配置的 `codex` CLI。
2. 在仓库目录运行 `python3 build.py --install-host`；只用 API 时运行 `python3 build.py` 即可。默认从 Chrome 的 `Default` 配置读取原版；其他配置用 `--source '/完整路径/0.5.4_0'`。脚本构建独立 ID 的 `extension/`，不修改原版。不要移动注册后的仓库，或移动后重新执行安装命令。
3. 打开 `chrome://extensions`，停用原版以避免两个阅读器同时接管 PDF。开启「开发者模式」，点「加载已解压的扩展程序」，选择生成的 `extension` 目录。本地 PDF 还需在扩展详情中开启「允许访问文件网址」。重新打开 PDF。

## 对话

选中 PDF 正文，点右侧批注工具条底部的 **AI** 即可对这段文字提问。侧栏会显示引用预览并聚焦输入框，按 Enter 后才发送。点引用右侧的 **×** 可移除引用并继续编辑，草稿不变，发送范围恢复为「整个 PDF」。

输入框底部的模型和推理强度均可直接选择，改动自动保存并用于下一条消息。模型不在列表中时，可在同一位置选择「输入模型 ID…」。

- 点击工具栏的 **AI**；在连接设置中切换 **本地 Codex** 或 **兼容 API**。模型支持手填；刷新按钮读取本地 Codex 模型目录或供应商的 `GET /models`。推理强度可以留为模型默认。
- API 的 Base URL 是接口根目录，例如 `https://api.openai.com/v1` 或 `http://localhost:1234/v1`，不是完整的对话端点。支持 Chat Completions 和 Responses。API Key 仅保存在 Chrome 会话存储，不写入 Git 或同步存储。
- Codex 使用 Chrome Native Messaging 运行本机的 `codex exec`，继承 CLI 的配置、模型和凭据。在临时工作目录使用 `--sandbox read-only`，启用实时网页搜索（取决于供应商是否支持）。本地只读沙箱不管辖外部工具的写操作，因此不自动加载 hooks、插件、应用和电脑控制；确认服务端权限只读的 MCP 可以通过连接器进程的 `SCHOLAR_READONLY_MCP` 指定，多个服务名用逗号隔开。
- 回复在本机使用 markdown-it 15.0.3 渲染。支持表格、列表、引用、代码和网页链接，不执行回复中的 HTML，也不自动加载远程图片。
- 默认发送「整个 PDF」：按页码附上所有页面的可提取文字，包括未翻到的页，不做 OCR。全文超过 480 KiB 时会提示改选范围，不会截断后当作全文发送。选中文字提问只引用该选区，发送成功后恢复全文。也可手动选择当前页、选中文字（各最多 16,000 字符）或不附正文。
- Enter 发送，Shift+Enter 换行。请求最多携带同一供应商最近 9 条消息，历史消息不会重复附上全文。
- 每个 PDF 地址（忽略 `#page` 等片段）支持 32 个独立会话。用顶部选择器切换，点加号新建；首个问题自动成为会话标题。垃圾桶只删除选中的会话。重新打开会回到上次选择的会话，旧版历史自动迁入首个会话。
- 每个会话在本机保存最近 40 轮成功问答，不保存附加的 PDF 摘录。等待回复时可以切换会话，回复仍归入原会话。侧栏打开期间切换会话会保留输入草稿；无痕窗口使用会话存储。

## 卸载

移除本地扩展，重新启用原版即可。若安装过 Codex 连接器，可删除 `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/local.scholar_reader.codex.json` 和 `~/Library/Application Support/ScholarReaderAI/launch`。
