# Scholar PDF Viewer + AI

为本机安装的 Google 学术搜索 PDF 阅读器 0.5.4 添加一个工具栏按钮。点击最右侧的 **AI** 打开 Chrome 侧栏，可围绕当前 PDF 多轮提问。仓库只含适配器、构建脚本和 Codex 连接器，不包含 Google 阅读器的发布文件。

## 在 macOS Chrome 安装

1. 安装 [Google 学术搜索 PDF 阅读器](https://chromewebstore.google.com/detail/dahenjhkoodjbpjheillcadbppiidmhp)。此版本的适配器针对 `0.5.4`。需要 Chrome 116+、Python 3.11+；本地 Codex 模式另需已配置的 `codex` CLI。
2. 在仓库目录运行 `python3 build.py --install-host`；只用 API 时运行 `python3 build.py` 即可。默认从 Chrome 的 `Default` 配置读取原版；其他配置用 `--source '/完整路径/0.5.4_0'`。脚本构建独立 ID 的 `extension/`，不修改原版。不要移动注册后的仓库，或移动后重新执行安装命令。
3. 打开 `chrome://extensions`，停用原版以避免两个阅读器同时接管 PDF。开启「开发者模式」，点「加载已解压的扩展程序」，选择生成的 `extension` 目录。本地 PDF 还需在扩展详情中开启「允许访问文件网址」。重新打开 PDF。

## 对话

- 点击工具栏最右侧 **AI**；齿轮里切换 **本地 Codex** 或 **兼容 API**。模型支持手填；刷新按钮读取本地 Codex 模型目录或供应商的 `GET /models`。推理强度可以留为模型默认。
- API 的 Base URL 是接口根目录，例如 `https://api.openai.com/v1` 或 `http://localhost:1234/v1`，不是完整的对话端点。支持 Chat Completions 和 Responses。API Key 仅保存在 Chrome 会话存储，不写入 Git 或同步存储。
- Codex 使用 Chrome Native Messaging，不监听本地端口。它从 CLI 配置中选取模型、供应商和凭据，在临时工作目录以只读模式运行；不会加载原配置中的 MCP 服务器和插件。模型由配置的供应商运行，不一定在本机推理。
- 每次提问可附当前页、选中文字或不附正文。当前页/选区仅发送已有文本层的前 16,000 字符，不做 OCR。最多携带最近 9 条消息，包含这些消息原先附带的摘录。清空对话可去除先前上下文。对话保留在当前侧栏实例中，不写入磁盘。

## 卸载

移除本地扩展，重新启用原版即可。若安装过 Codex 连接器，可删除 `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/local.scholar_reader.codex.json` 和 `~/Library/Application Support/ScholarReaderAI/launch`。
