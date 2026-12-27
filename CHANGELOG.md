# Changelog

## 0.9.14

- 适配 DSH `0.4.0-rc.1`：`engines.dsh` 改为 `>=0.3.0-rc.4`（不设上界，覆盖 `0.3.0-rc.4` 起的所有预发布与正式版，含 `0.4.0-rc.1` 与 `1.0.0`，避免每次 DSH 升级都要重发），`peerDependencies` 同步补上 `^0.4.0-rc.1` 范围。核对 `0.3.0-rc.4` 到 `0.4.0-rc.1` 的升级指南，本插件用到的 `ctx.mcpManager`、`ctx.tools`/`defineTool`、`ctx.skills.register`、`ctx.remote`、`ctx.slots` 与 client primitives 接口未见改名或移除。

## 0.9.13

- `streamable-http` 的传输方式徽章从 `HTTP` 改为小写 `http`。

## 0.9.12

- 删除按钮的实心红底改用 `#ffffff !important` 白字（不再用主题的 `label-primary-foreground` 变量，该变量在当前主题下是深色导致黑字）；`更多` 菜单里的红色删除项同样固定白字。

## 0.9.11

- 删除 MCP 服务器前弹确认对话框（标题带 serverName，说明会移除 mcp.json 条目、注销工具并关闭连接；取消自动聚焦，Esc / 点遮罩也可取消）。
- 删除按钮改为实心红色按钮（行内单动作与 `更多` 菜单里的 `删除` 都同样处理），避免误点。

## 0.9.10

- `更多` 里只剩一个动作时（例如非 OAuth 服务器的 `删除`）不显示 `更多`，直接把那个动作作为行内按钮显示。
- 传输方式标签简化：`streamable-http` 显示为 `HTTP`；移除行内的 `OAuth` 徽章（OAuth 相关操作仍在 `更多` 菜单里）。

## 0.9.9

- MCP 列表行收起动作区：每行只保留启停开关与 `编辑 / 重启 / 更多`；`更多` 弹出固定定位菜单，放 `重新授权 / 连接`、`退出登录`（OAuth 服务器）与 `删除`，解决动作按钮过长挤压导致 serverName 被挤没的问题。
- `.ske-mcp-name` 增加最小宽度（2.5em），窄宽度下 serverName 至少保留可见的省略文本；菜单支持点击外部 / Esc / 滚动关闭。

## 0.9.8

- 只保留「真实等待浏览器回调」的提示（不限制模型使用什么工具）：`wait` 是阻塞调用，结果里 `waitedMs` 才是真实耗时；模型不得在未看到 `waitedMs` 时声称等过 `timeoutMs`，并持续等到 `wait` 返回 `active` 或 `timedOut: true`。删去 0.9.7 里「不要用 computer-use/CUA」的文案。

## 0.9.7

- `wait` / `ensure` 的返回新增 `waitedMs`（真实阻塞毫秒数）；超时返回 `timedOut: true` 并附 `instruction`（停止等待、继续其他工作），无活动授权时返回 `instruction` 提示先走 `authorize` 确认流程。
- 模型提示加强：`skills-ext` skill 明确「`wait` 是阻塞调用，结果里的 `waitedMs` 才是真实等待，未看到 `waitedMs` 不得声称等过 `timeoutMs`；持续等到 `wait` 返回 `active` 或 `timedOut: true`」。
- `skills_ext_mcp` 工具的 `defineTool` 加上 `timeoutMs: 180000`，保证最大 120 秒的 `wait` 不会被工具执行超时提前打断。
- 对应一次排查：当时（0.9.5）`wait` 在 `status.phase === "auth"` 时毫秒级返回，模型因此误判「已等 120 秒」；0.9.6 已让活跃授权尝试期间真正轮询，本次 0.9.7 把真实耗时与提示暴露给模型。

## 0.9.6

- **OAuth 等浏览器回调**：`wait` / `ensure` 在授权 attempt 活跃（`authorization.phase` 为 `starting` / `waiting-browser` / `exchanging` / `committing`）时不再看到 `status.phase === "auth"` 就立刻返回，而是继续轮询直到连接 `active`、attempt 失败/消失或超时；`wait`/`ensure` 的 `timeoutMs` 默认从 10 秒改为 60 秒（上限 120 秒），超时返回 `timedOut: true`。
- `authorize`（以及 `open_authorization`）的 `instruction` 与 `skills-ext` skill 文案提示模型：浏览器打开后调用 `wait`（`timeoutMs: 60000`）等浏览器回调；60 秒无回调就停止等待、继续其他工作或稍后重试，不要死循环轮询。

## 0.9.5

- Windows 外部浏览器改用 cmd 文档化的内建命令 `cmd.exe /d /c start "" "<url>"`（空标题 + 带引号的 URL，`windowsVerbatimArguments` 防止 Node 二次转义）；不再依赖 `rundll32 url.dll,FileProtocolHandler`。实测带 `%E4%B8%AD`、`&`、`%20` 的 URL 能原样打开，且不产生新的资源管理器窗口。macOS `open` / Linux `xdg-open` 不变。

## 0.9.4

- `skills_ext_mcp` 的 `authorize` 现在拿到 `authorizationUrl` 后**直接调用浏览器命令打开它**（`open` 参数默认 `true`；`open: false` 仅返回 URL）。模型只需在调用前用 `ask_user_question` 让用户确认；不再需要 `authorize` → 再 `open_authorization` 两次调用。
- `open_authorization` 保留给「重新打开已经存在的待确认授权页」：只读当前 `authorizationUrl` 并调用外部浏览器，不启动新的授权尝试。`authorize` 的 `instruction` 与 `skills-ext` skill 文案同步更新。

## 0.9.3

- Windows 外部浏览器打开改用更标准的 `rundll32.exe url.dll,FileProtocolHandler <url>`（与 `start` 相同的 Shell URL 处理器路径，不弹出多余的「文件资源管理器」窗口）；macOS `/usr/bin/open`、Linux `xdg-open` 不变。实测 `rundll32` 能调起默认 Chrome 并打开 URL，不产生 explorer 窗口。

## 0.9.2

- **模型侧授权确认**：`skills_ext_mcp` 新增 `open_authorization` 动作，在运行 DSH 的这台电脑上用默认浏览器打开服务器当前待确认的 `authorizationUrl`（Windows `explorer.exe` / macOS `open` / Linux `xdg-open`，仅接受 http(s) URL）。
- `authorize` 的返回 `instruction` 与 `skills-ext` skill 文案现在要求：拿到 `authorizationUrl` 后先调用 `ask_user_question` 给用户选项（如「打开外部浏览器」/「暂不打开」）确认，用户同意后才调用 `open_authorization`，然后 `wait`；不再让模型直接把链接丢给用户。
- 新增 `lib/open-url.js` 与 `test/open-url.test.mjs`（URL 校验 + 三平台命令）。

## 0.9.1

- **OAuth 授权引导修复**：`startAuthorization` 的首次返回是 `phase: "starting"`，真正浏览器地址要等发现/动态注册完成（`phase: "waiting-browser"` 才带 `authorizationUrl`）。此前点「连接」拿不到 URL，既不会打开浏览器也没有提示。
  - Host `mcpAuthorize` 现在等待授权尝试发布 `authorizationUrl`（最多 15 秒）；快照的每个服务器额外带 `authorization`（管理器的 attempt view：`id` / `phase` / `authorizationUrl` / `lastError`）。
  - 客户端：点「连接」后若拿到 URL 直接打开；未拿到时继续按 700ms 轮询尝试视图；一旦某个 attempt 出现 `authorizationUrl` 自动 `window.open` 一次（与官方连接器账号 UI 同一模式）；进入 `waiting-authorization` 且尚无尝试时弹一次提示「需要 OAuth 授权：点连接」；失败尝试的 `lastError` 显示在行内。
  - 模型工具 `skills_ext_mcp`：`authorize` 返回 `attempt`（含 `authorizationUrl`）与 `instruction`，skill 文案改为把 URL 交给用户在浏览器打开，再 `wait`。

## 0.9.0

- **MCP 并入 DSH 官方 MCP 管理器**：`lib/mcp-runtime.js` 不再自己 `ctx.plugin('@deepseek-ai/dsh-mcp-client')` 挂载，而是把 `mcp.json` 里每个启用的服务器通过 `ctx.mcpManager.register(name, entry)` 注册进 `dsh-mcp-manager`（与 profile 配置行合并、由管理器托管实例与状态）。`mcp.json` 仍是唯一配置来源；改动/启停/删除后按差异重新注册；禁用时不注册。状态改从 `mcpManager.list()` 读取（connected→运行中，waiting-authorization→需要授权等）。
- **OAuth 支持**：`mcpServers` 条目支持 `oauth: true`（默认 `credentialKey: "mcp-client/<name>"`）或 `oauth: { credentialKey, clientId, scope, requestTimeoutMs, authorizationTimeoutMs }`；透传给管理器，插件页新增「连接 / 重新授权 / 退出登录」按钮（走管理器 `startAuthorization` / `signOut`）与「需要授权」状态。与 `Authorization` 请求头同时配置会被拒绝。表单的「高级选项」里 HTTP 传输新增 OAuth 开关与凭证键输入；JSON 编辑器同样可写。
- **把插件能力暴露给模型**：新增 `skills_ext_mcp` 工具（list/add/remove/set_enabled/restart/authorize/sign_out/wait/ensure）、`skills_ext_skills` 工具（list/add_preset/remove_preset/link/unlink/link_preset/unlink_preset/set_scan_depth/refresh），以及运行时 skill `skills-ext`（说明何时与如何用这两个工具安装/配置 MCP、处理 OAuth 授权、按需 `ensure` 启动关联 MCP 并调用其 `mcp__<name>__*` 工具）。
- `engines.dsh` 收紧为 `^0.3.0-rc.4`（依赖 `ctx.mcpManager` 与 `@deepseek-ai/dsh-tools`）。

## 0.8.0

- **编辑 JSON 窗口支持折叠**：`mcpServers` 有多个服务器时以折叠列表显示（打开时全部折叠，每行只显示 `serverName`，不显示摘要）；点击行展开该条目的 JSON 文本并可直接编辑，修改合法时即时写回总文本。提供「全部折叠」「全部展开」与「纯文本」模式切换（纯文本即原整段 textarea，用于粘贴/新增整个配置）；条目 JSON 解析失败时显示错误并禁用保存。编辑 JSON 卡片的格式说明提示文字已移除。
- **新增/编辑表单精简**：必填项（名称、传输方式、命令 / URL、参数）放在最上方并标 `*`；不常用的字段（工作目录、环境变量 / 请求头、备注、调用超时、启动失败即报错）收进可手动展开的「高级选项」，已填写时显示已填项数。新增和编辑均默认折叠为空白表单。

## 0.7.0

- **`mcp.json` 改用常见客户端的 `mcpServers` 格式**：服务器名作为 key，不再有 `version` 外壳和 `servers` 数组，也不再写出 `id` / `serverName` / `transport`；stdio 条目直接是 `command` / `args` / `env` / `cwd`，远程条目是 `type: "http"` + `url` / `headers`，停用写 `disabled: true`。可直接与 Claude Desktop / Cursor / Claude Code / Cline 等客户端互相复制。
- **读取兼容与别名**：继续读取旧版 `{ version: 1, servers: [...] }`、裸数组、`mcpServers` 对象和 VS Code 的 `servers` 映射（名→配置）；`type` 识别 `stdio` / `http` / `streamable-http` / `streamableHttp`（`streamable_http`）、`httpUrl` 与 `disabled`；不支持 `sse`（DSH 的 mcp-client 没有 SSE 传输），会给出 `mcp-invalid-transport` 而不是当成 HTTP 去连。
- 插件私有可选字段 `note` / `toolCallTimeoutMs` / `maxInstructionBytes` / `failOnStartupError` / `reconnect` 仅在有值时写入条目；旧格式文件在下一次通过界面保存/编辑时自动写成新格式。
- 测试新增标准格式读写、`disabled` 映射、`type` 别名、VS Code `servers` 映射与旧格式往返；`mcpRaw` 的空白默认文本改为 `{ "mcpServers": {} }`。

## 0.6.0

- **适配 DSH 0.3.0-rc.2**：
  - `package.json` 新增 `engines.dsh`（`^0.1.7-rc.0 || ^0.2.0-rc.1 || ^0.2.1-rc.0 || ^0.3.0-rc.2`），4 个 DSH `peerDependencies` 范围补上 `^0.3.0-rc.2` —— 0.3 起 `engines.dsh` 单独决定兼容性；此前仅靠 peer 范围（上界 `<0.3.0`），升级后被 `incompatible-version` 拒绝加载。
  - DSH 0.3 移除 `ctx.tools.schemas()`：MCP 服务器的工具清单改由 `ctx.tools.getAll()` 读取（返回工具定义的 `name` / `description`，前缀 `mcp__<serverName>__` 不变）；旧宿主回退 `schemas()`。
  - 其余用到的宿主接口在 0.3 保持可用：`skills.invalidateCache()`、`skills/change`、`plugin-manager/changed`、`ctx.plugin(@deepseek-ai/dsh-mcp-client)`（0.3 的 `dsh-mcp-client` 改为命名导出命名空间插件、无 default export，`module.default ?? module` 已兼容）、cordis `FiberState` 枚举、`ctx.remote.$mount`、`uiWorkspace.pickDirectory()`、`layout.selectPanel()` 与 `settings.section` / `settings.section.icon` / `sidebar.panellist` / `main` / `shell.overlay` 插槽。
  - 新增 `test/mcp-runtime.test.mjs`（0.3 `getAll()`、0.2 `schemas()`、两者都在时优先 `getAll()`、缺失/抛错降级为空）。

## 0.5.4

- **技能行的路径改为按链接状态显示**：已链接时显示链接目标（`<dshHome>/skills/<技能名>`），未链接时显示技能自己所在的原始目录 —— 此前无论是否链接都显示链接目标，容易让人以为技能本体就在那里。
- **刷新提示带计数**：点「刷新」后提示「已刷新 · N 个技能」，可以直接确认磁盘被重新读取过，而不再只是一句「已刷新」。（`state()` 本身每次都会重扫磁盘，无缓存；这一点已用探针实测：删除技能后下一次调用立刻返回新数量。）

## 0.5.3

- **设置页导航图标改用宿主官方插槽**：DSH 0.2.2 起设置外壳通过 `settings.section.icon`（`root` / `list` / `inline`）渲染行图标，注册时 `id` 必须等于 `settings.section` 的 `id`（本插件为 `skills-ext`）。图标是纯 React 节点、`currentColor` 绘制，选中态/hover/明暗主题自动跟随。
- **移除旧的 CSS mask DOM 增强**：`NAV_ICON_SELECTOR/MARKER/SIZE`、`navIconMaskSvg/navIconMaskUrl/navIconCss`、`supportsMaskImage`、`isOwnNavRow`、`installSettingsNavIcon`（含 MutationObserver 与 `<style data-plugin-css="dsh-skills-ext/settings-nav-icon">` 注入）全部删除 —— 那套在宿主升级后会与新插槽图标并排显示成「两个图标」。`navIconWarn` 保留（侧栏面板逻辑仍在用）。
- 旧版宿主（无该插槽）注册被静默忽略、保留默认齿轮，其余功能不受影响。

## 0.5.2

- **命令字段变成「下拉 + 输入」组合框**：下拉位于输入框**左侧**，列出 `$DSH_HOME/dsh-runtimes/<payload>/dependencies` 下 DSH 已解包的运行时（Node / Python / PNPM，带版本号）。选中内置运行时时，输入框改为**不可编辑**样式并显示 **`$DSH_HOME/...` 形式的路径**（不是本机绝对路径，避免误以为写死了路径），鼠标悬停可看完整路径；下拉末尾始终有「自定义」，选中即清空输入框恢复编辑，「选择目录」按钮也只在自定义时出现。存进去的始终是**运行时名称**（`node` / `python` / `pnpm`）或你手输的内容。
- **存的是可迁移的名称，不是本机绝对路径**：挂载时才把名称展开成该机器上已解包的路径，所以 `mcp.json` 拷到另一台设备依然有效。PNPM 是脚本，挂载时自动展开成 `node pnpm.cjs`（不会污染 `args`，也不会重复追加）。绝对路径与 `npx` 这类命令原样透传。
- **子进程 PATH 前置内置运行时**：挂载时把 payload 的 `node/bin`、`pnpm/bin`、`python` 等目录放到 `PATH` 最前，服务器自身的 `npx` 调用也能命中 DSH 自带版本。
- **只解析 `$DSH_HOME`**：不读取安装目录的运行时（安装后 `$DSH_HOME` 必有解包版本），因此不依赖 Electron 的 `process.resourcesPath`，换盘/换安装位置都正确；`dsh-runtimes` 尚未解包时降级为只剩自定义输入。
- 新增 `lib/runtimes.js` 与 `test/runtime.test.mjs`（payload 发现、primary 优先、缺目录/缺可执行文件降级、名称展开、PATH 组合）。

## 0.5.1

- **改名与页面结构**：显示名改为 **Skills与MCP管理**（en: `Skills & MCP`），插件列表标题、设置导航行与页面标题一致；页面顶部新增标题，「Skills 管理 + 链接目标路径 + 计数」整行下移到侧边栏开关区块下面，并把「技能 / MCP 服务器」分段切换移到该行**上方** —— 切换时标题、路径、计数一起变，不再像两个割裂的区块。
- **MCP 视图细化**：ⓘ 提示改为 MCP 说明；展开条目列出该服务器已注册的工具名与说明（自动去掉 `mcp__<server>__` 前缀，最多 260px 内部滚动）；`编辑 / 重启 / 删除` 移到摘要行开关右侧；新增/编辑表单与「编辑 JSON」的保存/取消按钮移到卡片标题行，JSON 卡片的文件路径也挪到标题旁（过长省略）。展开区不再重复显示命令/端点与备注。
- **状态自动更新**：条目处于「连接中」时每 700ms 静默重拉快照（不置忙、不弹提示，最多 20 次），编辑保存后无需再手点刷新。
- **失败态修正**：按 cordis `FiberState` 区分 `FAILED` / `DISPOSED`，启动失败现在显示「失败」并给出排查提示（此前会一直停在「连接中」）。

## 0.5.0

**新增 MCP 服务器管理。**

- **页面顶部加分段切换**：`技能` / `MCP 服务器`；MCP 页沿用折叠列表样式，行内显示 serverName、传输方式、状态徽章（连接中/运行中/已停用/失败）与工具数，展开可编辑/重启/删除，摘要行右侧是启停开关。
- **服务器列表存在插件私有目录的 `mcp.json`**（JSON、明文、可手改），**不写 profile 组合**：每个启用的服务器由本插件在运行时 `ctx.plugin('@deepseek-ai/dsh-mcp-client', config)` 挂载，工具以 `mcp__<serverName>__<tool>` 注册，禁用/删除/改参数即 unmount/remount。
- **新增/编辑表单**：serverName、传输方式（stdio / streamable-http）、命令、工作目录、参数（每行一个）、环境变量（每行 `KEY=VALUE`）、URL、请求头、备注、调用超时、启动失败即报错；命令/工作目录/参数三个字段带「选择目录」按钮，复用宿主原生目录选择器并把路径插入光标处（含空格自动加引号）。
- **手动编辑 JSON**：直接展示 `mcp.json` 原文，保存时支持 `servers` 数组、裸数组与 `mcpServers` 对象三种形状（后两者自动推断 transport）。
- **Host 新增 Remote**：`mcpState / mcpCreate / mcpUpdate / mcpRemove / mcpToggle / mcpRestart / mcpRaw / mcpSaveRaw`；`mcp.json` 与校验逻辑在 `lib/mcp.js`，挂载与状态在 `lib/mcp-runtime.js`。
- **状态映射修正**：按 cordis `FiberState` 区分 `FAILED`（失败）与 `DISPOSED`（已停用），失败且无具体错误时给出排查提示。
- 依赖新增 peer：`@deepseek-ai/dsh-mcp-client`；测试新增 `test/mcp.test.mjs`（校验/导入/文件往返）与 `test/i18n.test.mjs`（中英键一致、Host 错误码必须本地化、字典外不得有中文字面量）。

## 0.4.1

- **修复深色模式下扫描层级下拉的弹出列表看不清**：原生 `<select>` 的弹出层由浏览器绘制，此前只设了控件文字色（深色下为白色）却没设 `option` 背景，于是白底白字。现在给 `option` 使用 `--dsw-alias-bg-overlay` / `--dsw-alias-label-primary`，控件本身用 `--dsw-alias-bg-layer-1`，并按页面实际背景亮度设置 `color-scheme`，让原生装饰（边框、滚动条、选中高亮）也跟随主题。

## 0.4.0

**页面结构与交互重做。**

- **预设路径与技能列表合并为折叠菜单**：每个预设是一个折叠项（宿主 `DisclosureRow`），**默认折叠**、默认只在本次会话内记忆展开状态，设置页与侧边栏面板共享。
- **折叠摘要**：预设路径 + `已链接 M · 共 N 个` 徽章 + 该路径的批量按钮与删除按钮；展开后显示该路径下的技能列表（层级/重名徽章、来源路径、链接/解除链接按钮）。
- **每个路径支持批量操作**：未全部链接时显示「链接」，全部链接后显示「取消链接」，一次处理该路径下所有技能。Host 新增 `linkPreset` / `unlinkPreset`，返回快照 + `summary { linked|unlinked, skipped, failed, failures }`；被真实目录或外部链接占用的名字记为失败而不会被覆盖。
- **头部精简**：链接目标路径移到标题后（`Skills 管理 ⓘ <路径>`），工具栏只保留「预设路径 + 扫描层级 + 添加 + 刷新」。
- **细节**：折叠箭头常显（`previewChevron: false`，宿主默认是 hover 才出现）、条目之间加分隔线、条目 `padding: 14px 0`、删除/批量按钮与内容两端对齐。
- **去除操作时的闪烁**：busy 状态不再是一个全局标志 —— 每个控件只按自己的动作 key 判定禁用与文案，点一行只有那一个按钮短暂变淡；按钮也不再切换成「处理中…」，避免宽度抖动带动整行重排。
- 清理不再使用的文案与样式；core 测试补充批量链接/解除用例。

## 0.3.0

- **多层级扫描**：新增全局「扫描层级」选择框（1–10 级，默认 1 级），解决技能不在预设目录第一层子目录时扫不出来的问题。修改即持久化到 `$DSH_HOME/skills-ext/settings.json`，在下一次添加或刷新时生效；深层找到的技能在列表里带「第 N 层」标记。含 `SKILL.md` 的目录视为技能包，不再向下递归。
- Host 新增 `setScanDepth` Remote 方法；`state` 快照增加 `scanDepth`、`settingsFile`，技能条目增加 `level` 与 `relativePath`。
- 核心测试补充层级用例（默认层级、深层发现、层级持久化、上下限截断）。

## 0.2.1

- 包名改为组织作用域 **`@ancircle0/dsh-skills-ext`**（`publishConfig.access: "public"`），`cordis.patch.yml` 的行名与客户端模块 id 同步更新。安装时请使用新的包名。

## 0.2.0

**宿主能力用起来，不再自己造轮子。**

- **Host**：回到官方写法 —— `class SkillsExtService extends TypertRemoteService`，`[Service.init]()` 里用 `@Remote` 标记方法；删除手写的 `typert.host.js` 清单与手搓的 `typertRemote` / `remote-methods` 记录；失败改用 `RemoteError`。
- **依赖**：改用 `peerDependencies` 声明宿主包（`@deepseek-ai/cordis`、`dsh-typert-protocol`、`dsh-client-ui-primitives`、`dsh-client-store`），不再自带任何副本，也没有 `dependencies`。
- **Client**：控件与状态全部改用宿主实现 —— `Switch`、`Button`、`Tooltip`（标题旁 ⓘ）、`Toast`（提示，取代自绘 div + 计时器）、`Tag`（状态徽章）、`PathLabel`（路径展示）、`@deepseek-ai/dsh-client-store`（快照 store）。只在网格件缺失时退回等价的最小实现。
- **测试方式**：改为 `npm pack` 打包后安装 tgz 验证，**不再用 `link:`** —— link 会让加载器解析到源码目录，`peerDependencies` 在那里不可解析，会掩盖真实安装问题。

## 0.1.3

- **所有动作按钮改用宿主自带的 `Button`**（`@deepseek-ai/dsh-client-ui-primitives`，与宿主各处 UI 同一个组件）：添加/链接用 `primary`，刷新/删除/解除链接用 `outline`（`0.5px solid border-l3`，有明确的点击边界），尺寸随宿主（`sm` / 添加按钮 `md`）——与宿主审批卡「拒绝(outline) + 允许一次(primary)」的搭配一致。
- 修复深色模式下「添加」按钮文字与底色同色的问题：此前按钮是自绘的，白字写死 `#fff`、底色用 `brand-primary`；现在兜底样式也改用宿主专用 token（`button-primary-fill` / `button-primary-hover` / `label-primary-foreground`），与宿主按钮完全一致。

## 0.1.2

- 链接/解除链接后**立即生效**：先让技能注册表失效缓存（`invalidateCache()`），再广播一次 `plugin-manager/changed`，让 `/` 技能选择器等客户端缓存也重拉。
- 修复 0.1.0 从 npm 安装后无法启用的问题（`ERR_MODULE_NOT_FOUND: @deepseek-ai/cordis`）。

## 0.1.1

- Host 半改为零宿主依赖的纯插件：`apply(ctx)` 通过 `ctx.reflect.provide()` 发布 `skillsExt` 服务，Remote 标记（`typertRemote` 与 `remote-methods` 描述符）手写，等价于 `TypertRemoteService` + `@Remote()`；`typert` 清单不再依赖 `zod`。
- 因此 `peerDependencies` 全部移除，从 npm 安装即可加载。

## 0.1.0

- 首个发布：设置面板「Skills 管理」页 + 侧边栏全局面板，共享同一页面快照。
- 预设路径（系统目录选择器，选完即添加）、按预设计算并分组列出技能。
- 每个技能右侧「链接」/「解除链接」：Windows 用目录联接（junction）、其他平台用符号链接；只删链接，不动源目录；同名真实目录或指向别处的链接不会被覆盖。
- 侧边栏图标常驻开关（优先使用宿主 `Switch`）、设置导航行图标注入（best-effort，失败保留默认齿轮）、浮层吐司提示。
