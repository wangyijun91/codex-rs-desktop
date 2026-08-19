# 源码架构与核心模块

## 1. 目录总览

```text
codex-rs-desktop/
├── src/
│   ├── main/                    # Electron 主进程
│   │   ├── index.ts             # 窗口、IPC、系统能力
│   │   ├── runtime-client.ts    # Rust 子进程与 JSONL 请求管理
│   │   ├── runtime-path.ts      # 开发/打包 runtime 路径策略
│   │   └── jsonl.ts             # 有界 JSONL/日志工具，当前尚未接入 client
│   ├── preload/
│   │   └── index.ts             # contextBridge 白名单 API
│   ├── shared/
│   │   ├── desktop-api.ts       # Preload 契约
│   │   ├── protocol.ts          # Renderer 使用的数据结构
│   │   └── image-attachments.ts # 跨平台图片路径校验
│   └── renderer/
│       ├── App.tsx              # 页面路由壳层和全局 Dialog/Toast
│       ├── lib/desktop.ts       # 真实 DesktopApi 或浏览器 mock
│       ├── state/
│       │   ├── app-store.ts     # Zustand 业务状态与命令调用
│       │   └── core-events.ts   # Core Event → UI 状态
│       ├── components/          # 页面和复用组件
│       └── styles.css           # 官方风格、响应式和窗口布局
├── vendor/
│   └── codex-rs/
│       ├── core/                # 上游 codex-core
│       ├── core-api/            # core 对产品使用方的导出面
│       ├── thread-store/        # 持久化线程
│       ├── core-plugins/        # 插件 manager
│       ├── skills/              # Skills 数据
│       └── desktop-runtime/     # 本项目加入 workspace 的产品 runtime
├── scripts/
│   ├── build-runtime.mjs
│   ├── verify-package-inputs.mjs
│   └── after-pack.mjs
├── runtime/bin/                 # 当前平台待打包 runtime
├── .github/workflows/build.yml  # 三平台构建矩阵
└── package.json                 # 统一脚本和 Electron Builder 配置
```

## 2. 进程与信任边界

```mermaid
flowchart TB
    subgraph Renderer["Sandboxed Renderer"]
        Components["React components"]
        Store["Zustand app-store"]
        Reducer["core-events reducer"]
        Components <--> Store
        Reducer --> Store
    end

    subgraph Preload["Preload / contextBridge"]
        API["DesktopApi"]
    end

    subgraph Main["Electron Main"]
        IPC["IPC handlers"]
        Client["RuntimeClient"]
        Window["BrowserWindow / dialog / shell"]
    end

    subgraph Rust["Bundled Rust process"]
        Protocol["protocol.rs"]
        DesktopRuntime["runtime.rs"]
        Events["thread_events.rs"]
        Catalog["catalog.rs"]
    end

    Store --> API
    API --> IPC
    IPC --> Client
    IPC --> Window
    Client <--> Protocol
    Protocol --> DesktopRuntime
    Events --> Client
    DesktopRuntime --> Codex["codex-core-api + stores + extensions"]
    Catalog --> DesktopRuntime
```

Renderer 是不可信 Web 内容边界：没有 Node.js，不能直接 spawn、读文件或调用 Electron。Preload 把有限 API 显式映射到 IPC。Main process 掌握系统能力和 Rust 进程。Rust runtime 掌握 Codex 核心对象和持久化。

## 3. Rust runtime

### 3.1 `desktop-runtime/src/main.rs`

职责：

- 设置较高 recursion limit；
- 声明 runtime、protocol、catalog、thread events 模块；
- 使用 `arg0_dispatch_or_else` 兼容 Codex 原生 arg0 分发；
- 把解析出的执行路径交给 `runtime::run`。

这个入口很薄，业务逻辑全部留在可测试模块中。

### 3.2 `desktop-runtime/src/protocol.rs`

定义 Rust wire contract：

- `RuntimeRequest`
- `RuntimeMessage::Response`
- `RuntimeMessage::Event`
- `RuntimeError`
- 每个命令的 payload struct
- `ApprovalKind`

Serde 使用 camelCase，保证 TypeScript 调用可直接传 `threadId`、`approvalId`、`localImagePaths`。协议测试验证：

- 请求解析；
- event 字段命名；
- approval kind；
- 文本 Turn 图片字段可选；
- Windows/POSIX 图片路径；
- rename payload。

### 3.3 `desktop-runtime/src/runtime.rs`

这是 Rust 产品层核心，主要数据结构：

```rust
struct DesktopRuntime {
    base_config: Config,
    state_db: Option<StateDbHandle>,
    auth_manager: Arc<AuthManager>,
    thread_manager: Arc<ThreadManager>,
    thread_store: Arc<dyn ThreadStore>,
    thread_lifecycle: Mutex<()>,
    threads: RwLock<HashMap<String, LoadedThread>>,
    output: mpsc::UnboundedSender<RuntimeMessage>,
}
```

职责分组：

| 区域 | 关键函数 | 说明 |
| --- | --- | --- |
| 进程循环 | `run`, `write_messages` | 读取 stdin、并发处理命令、串行写 stdout |
| 初始化 | `DesktopRuntime::new` | 配置、认证、数据库、环境、扩展、ThreadManager |
| 命令路由 | `handle` | 点分命令到具体实现 |
| 查询 | `list_threads`, `list_models`, `read_account` | 桌面初始化数据 |
| Catalog | `list_skills`, `list_plugins`, `catalog_config` | 工作区感知的 Skills/Plugins |
| 线程 | `start_thread`, `resume_thread`, `install_thread`, `thread` | 创建、恢复、加载表 |
| 生命周期 | `rename_thread`, `archive_thread`, `delete_thread` | 持久化和 Agent 子树处理 |
| Turn | `start_turn`, `interrupt_turn` | 用户输入和中断 |
| 审批 | `resolve_approval` | command/patch ReviewDecision |
| 配置 | `thread_config` | cwd、model、reasoning、approval、workspace-write |
| 退出 | `prepare_thread_for_removal`, `shutdown` | 关闭 core 线程 |
| 校验 | `parse_thread_id`, `normalize_thread_name`, `user_inputs_for_turn` | 边界输入检查 |

并发规则：

- 请求可以并发执行；
- 线程 map 用 `RwLock`；
- rename/archive/delete 共享 `thread_lifecycle: Mutex`，避免相互竞争；
- 每个线程独立读取事件；
- 所有输出经一个 unbounded channel 汇入单 writer。

注意：unbounded channel 便于避免阻塞 core event loop，但极端高频输出可能增加内存压力，后续可考虑有界队列和背压策略。

### 3.4 `desktop-runtime/src/thread_events.rs`

每个加载的 `CodexThread` 启动一个 Tokio task：

1. 调用 `thread.next_event().await`；
2. 将原生 `Event` 放入 `RuntimeMessage::Event`；
3. 发送失败或收到 `ShutdownComplete` 时退出。

这里不重新定义 core event schema，减少信息损失。兼容工作由 Renderer reducer 承担。

### 3.5 `desktop-runtime/src/catalog.rs`

把上游复杂类型转换为桌面友好的 JSON：

- Skill metadata、interface、dependencies、scope、enabled；
- Plugin interface、版本、来源、category、brand、策略；
- Marketplaces 和加载错误。

Catalog 测试防止上游结构变化后桌面字段静默丢失。

### 3.6 Runtime 到上游核心模块

```mermaid
flowchart LR
    Runtime["desktop-runtime"] --> API["core-api"]
    API --> Core["core"]
    Runtime --> ThreadStore["thread-store"]
    Runtime --> Plugins["core-plugins"]
    Runtime --> Skills["skills + skills-extension"]
    Core --> Protocol["codex-protocol Events/Ops"]
    Core --> State["state DB / rollout"]
```

`core-api` 是 facade，不是服务进程。它重新导出 `codex-core` 的关键对象，允许产品 runtime 在源码级直接链接。

`core-api` 自身还依赖并重新导出少量 `codex-app-server-protocol` 共享类型。这是上游 crate 复用关系，不代表桌面应用启动 `codex-app-server` 或使用它的 RPC。当前 desktop runtime 没有 `codex-app-server` crate 依赖，Electron 也只 spawn `codex-desktop-runtime`。

## 4. Electron main

### 4.1 `src/main/index.ts`

负责：

- 创建默认 1090×760 BrowserWindow；
- macOS hiddenInset 和 traffic lights；
- Windows/Linux 自绘窗口控制所需 IPC；
- 注册 runtime、shell、dialog IPC；
- 阻止任意 Web 导航；
- 把 runtime event/status 广播到窗口；
- 安装基础应用菜单；
- 应用退出时断开 runtime。

系统文件选择器只允许当前支持的图片扩展名。External URL 有 scheme 白名单。

### 4.2 `src/main/runtime-path.ts`

路径规则：

```text
开发 + override  → CODEX_DESKTOP_RUNTIME_PATH
开发无 override  → <appPath>/runtime/bin/codex-desktop-runtime[.exe]
packaged          → <resources>/runtime/codex-desktop-runtime[.exe]
```

packaged 分支优先级最高，主动忽略 override。对应单元测试覆盖 macOS、Linux override 和 Windows `.exe`。

### 4.3 `src/main/runtime-client.ts`

职责：

- resolve runtime 路径；
- spawn 私有子进程；
- 管理连接状态；
- 发送 JSONL 请求；
- 维护 pending request map；
- 使用 Node `readline` 逐行解析 stdout；
- 转发事件；
- 把 stderr 写入 Electron 日志；
- 子进程退出时拒绝所有 pending 请求。

当前连接握手以 `runtime.initialize` 成功为准。

待改进点：

- 没有请求超时和取消；
- stderr 直接输出，没有有界 tail；
- stdout 使用 `readline`，未应用 `JsonlDecoder` 的 8MiB 行限制；
- 没有 protocol version/capabilities 握手；
- 没有重启或指数退避。
- `disconnect()` 直接 kill 子进程，没有先关闭 stdin 并等待 Rust 完成优雅 shutdown。

### 4.4 `src/main/jsonl.ts`

提供：

- `JsonlDecoder`：处理分块、CRLF、尾行和最大行字节数；
- `BoundedTextLog`：只保留限定大小的 stderr tail。

当前没有被 `RuntimeClient` 导入，属于已经准备但尚未集成的防御性工具。

## 5. Preload 与共享契约

### 5.1 `src/preload/index.ts`

通过 `contextBridge.exposeInMainWorld("codex", api)` 暴露 `DesktopApi`。事件监听器返回 unsubscribe，避免组件重复挂载后泄漏。

### 5.2 `src/shared/desktop-api.ts`

这是 main/preload/renderer 的编译期边界，包含：

- runtime API；
- shell API；
- window API。

新增 IPC 能力应先修改该接口，再修改 preload 和 main handler。

### 5.3 `src/shared/protocol.ts`

定义 Renderer 的稳定视图模型：

- connection；
- core event envelope；
- thread/turn/item；
- user input；
- model；
- skill；
- plugin。

这里不是完整复制上游 Rust schema，而是 UI 需要的投影。上游新增事件不一定要扩充该文件，只有 reducer 要渲染的新 item 才需要。

### 5.4 `src/shared/image-attachments.ts`

统一 macOS/Linux 的 `/` 和 Windows 的 `\` 路径处理，完成：

- 文件名提取；
- 大小写不敏感扩展名检查；
- 保序去重。

Rust 端重复校验属于有意的纵深防御。

## 6. Renderer

### 6.1 `src/renderer/App.tsx`

顶层职责：

- 初始化 store；
- 根据 `View` 选择页面；
- Settings 模式切换独立壳层；
- 全局快捷键：New chat、Toggle sidebar；
- 渲染全局 notice 和 ApprovalDialog。

当前没有引入 URL router；导航历史由 Zustand 自己维护，适合单窗口本地应用。

### 6.2 `src/renderer/lib/desktop.ts`

运行时选择：

```ts
window.codex ?? createBrowserMock()
```

Electron 中使用真实 preload API；普通浏览器中使用 mock。Mock 支持线程、模型、账户、catalog、resume/start/rename/archive/delete/turn 等 UI 场景。

边界：browser mock 不应被当作 Rust 功能验证。

### 6.3 `src/renderer/state/app-store.ts`

这是主要应用服务层。

初始化：

```mermaid
sequenceDiagram
    participant App
    participant Store
    participant Desktop
    participant Runtime
    App->>Store: initialize()
    Store->>Desktop: onStatus / onEvent
    Store->>Runtime: connect()
    Store->>Runtime: threads.list
    Store->>Runtime: models.list
    Store->>Runtime: account.read
    Store->>Runtime: skills.list + plugins.list
Runtime-->>Store: data
    Store-->>App: initialized
```

模块级 `initialization` Promise 用于抵消 React StrictMode 的重复 mount。当前失败路径会把 `initialized` 设为 true，同时保留已 rejected 的 Promise，缺少可靠的用户触发重试流程。

发送消息：

```mermaid
sequenceDiagram
    participant Composer
    participant Store
    participant Runtime
    participant Core
    Composer->>Store: sendMessage(text, images)
    alt 没有工作区
        Store->>Composer: 选择目录
    end
    alt 没有 active thread
        Store->>Runtime: thread.start
        Runtime->>Core: start_thread
        Core-->>Runtime: SessionConfigured
        Runtime-->>Store: thread
    end
    Store->>Runtime: turn.start
    Runtime->>Core: start_turn_if_idle
    Runtime-->>Store: turnId
    Store->>Store: 乐观插入 userMessage
    Core-->>Runtime: Event stream
    Runtime-->>Store: runtime:event
    Store->>Store: reduceCoreEvent
```

关键不变量：

- active thread 同时存在于 `threads` 投影中；
- 相同 ID 的 thread 使用 replace，不产生重复项；
- `isSending` 只由 active thread 的事件影响；
- 删除/归档必须同时清理历史导航；
- catalog 失败不会阻止应用初始化。

当前 `isSending` 是全局布尔值，`approval` 也只有一个全局槽位。它们适合当前单活跃线程交互，但不能正确表达多个后台线程同时运行或多个审批并发到达。

### 6.4 `src/renderer/state/core-events.ts`

Reducer 负责将上游多种命名和新旧事件统一为 UI item：

| Core 事件 | UI 结果 |
| --- | --- |
| `task_started` / `turn_started` | 创建或标记进行中的 Turn |
| `task_complete` / `turn_complete` | 完成或失败 |
| `turn_aborted` | interrupted |
| `item_started` / `item_completed` | 标准化完整 item |
| `agent_message_content_delta` | 追加 Agent Markdown |
| `plan_delta` | 追加 Plan |
| reasoning deltas | 分片写入 summary/content |
| `exec_command_output_delta` | Base64 解码并追加输出 |
| approval events | 产生阻塞审批状态 |
| legacy events | 恢复历史 rollout |

它使用 immutable copy 更新 Turn 和 Item，便于 Zustand/React 检测变化。

### 6.5 主要组件

| 组件 | 职责 | 业务状态 |
| --- | --- | --- |
| `Sidebar.tsx` | 主导航、项目、Recents、搜索、账户入口 | 真实线程摘要 |
| `Titlebar.tsx` | 侧栏、前进后退、跨平台窗口按钮 | 真实导航 |
| `Composer.tsx` | 文本、图片、审批、模型、effort、发送/停止 | 真实 runtime |
| `ThreadView.tsx` | 消息流、标题、项目操作、生命周期 Dialog | 真实 runtime |
| `ThreadItems.tsx` | Markdown、reasoning、command、file、MCP | 真实 core event 投影 |
| `ApprovalDialog.tsx` | command/patch 审批 | 真实 runtime |
| `Pages.tsx` | New chat、catalog、Scheduled、Pull requests | 混合真实与占位 |
| `SettingsPage.tsx` | 双栏设置、Configuration、Archived 状态 | 部分真实 |
| `IconButton.tsx` | Tooltip 和统一图标按钮 | 纯 UI |

`Pages.tsx` 末尾还有一个旧的 `SettingsPage` 导出，但 `App.tsx` 实际导入的是独立 `components/SettingsPage.tsx`。该重复实现应删除。

`@tanstack/react-query` 当前列在依赖中，但 Renderer 没有实际使用；远端和 runtime 数据全部由 Zustand 直接管理。

### 6.6 `src/renderer/styles.css`

单文件定义：

- 全局 token；
- 275px/58px Sidebar；
- 48px titlebar；
- 1090×760 主页基线；
- Composer、Thread、Catalog、Settings、Dialog；
- 820px、620px 和低高度响应式断点；
- macOS drag region 和 non-drag 控件。

CSS 当前主要是深色固定主题，没有主题 token 切换和真实 vibrancy。

Electron 窗口的 `minWidth` 是 760px，因此 620px 以下断点主要用于浏览器预览或未来放宽窗口最小宽度后的场景，不能当作当前桌面窗口实测覆盖。

## 7. 关键调用映射

| 用户操作 | Renderer | IPC/runtime 命令 | Rust/Core |
| --- | --- | --- | --- |
| 启动应用 | `initialize` | `runtime.initialize` | 构造 DesktopRuntime |
| 查看 Recents | `initialize` | `threads.list` | ThreadStore |
| 打开线程 | `openThread` | `thread.resume` | rollout resume |
| 发送消息 | `sendMessage` | `thread.start` + `turn.start` | ThreadManager/CodexThread |
| 停止 | `interruptTurn` | `turn.interrupt` | `Op::Interrupt` |
| 审批 | `resolveApproval` | `approval.resolve` | Exec/Patch Approval Op |
| 改名 | `renameThread` | `thread.rename` | metadata patch |
| 归档 | `archiveThread` | `thread.archive` | subtree + ThreadStore |
| 删除 | `deleteThread` | `thread.delete` | subtree + store + state DB |
| 列出 Skills | `requestCatalogs` | `skills.list` | Skills service |
| 列出 Plugins | `requestCatalogs` | `plugins.list` | Plugins manager |

## 8. 构建模块

### 8.1 `scripts/build-runtime.mjs`

- 使用 locked workspace manifest；
- 只构建 `codex-desktop-runtime` package；
- 默认 release；
- 尊重 `CARGO_TARGET_DIR`；
- 复制当前平台二进制到 `runtime/bin`；
- 非 Windows 设置 executable bit。

### 8.2 `scripts/verify-package-inputs.mjs`

打包前检查：

- Electron distribution；
- main/preload/renderer；
- runtime；
- license/notice；
- runtime 可执行权限；
- main 没有内联 data URL；
- renderer 没有无法在 `file://` 下加载的 root-relative asset。

### 8.3 `scripts/after-pack.mjs`

打包后：

- 删除 Electron default app；
- 非 macOS 规范化 Electron license 名称；
- 检查 app.asar、runtime、Codex license/notice；
- 检查 runtime executable bit。

### 8.4 CI

`.github/workflows/build.yml` 在：

- macOS 14
- Ubuntu 22.04
- Windows 2022

安装固定 Node、pnpm、Rust，运行 typecheck、test、runtime check 和 native package，并上传 `release/*`。

CI 配置存在不等于目标平台实机验收完成。签名、安装、窗口和 sandbox 行为仍要在对应平台验证。

当前 CI 没有统信 UOS Desktop 1070 runner。由于 `scripts/build-runtime.mjs` 不传 Cargo `--target`，Rust runtime 是构建机本机架构产物；Ubuntu 22.04 产物不能自动视为 UOS 1070 amd64 产物。UOS 应在目标机或 ABI 等价环境原生构建，并用 `file`、`ldd`、`readelf` 检查 x86_64/glibc/动态库，再完成 Electron 启动、runtime handshake、sandbox 和 AppImage/DEB 安装回归。

CI 当前没有执行 Rust test/fmt、Playwright/Electron E2E、packaged runtime handshake、签名或安装器启动验证。`@playwright/test` 虽已安装，仓库中没有持久化的 Playwright spec/config。

## 9. 测试分层

| 层 | 文件 | 覆盖 |
| --- | --- | --- |
| Main | `runtime-path.test.ts` | packaged/runtime override/Windows 名称 |
| Shared | `image-attachments.test.ts` | 扩展名、去重、路径 |
| Store | `app-store.test.ts` | 图片 Turn、rename/archive/delete |
| Reducer | `core-events.test.ts` | streaming、命令输出、审批 |
| Rust protocol | `protocol_tests.rs` | wire contract |
| Rust catalog | `catalog_tests.rs` | Skill/Plugin JSON |
| Rust input | `runtime.rs::input_tests` | 图片和生命周期输入 |

尚缺：

- RuntimeClient 子进程异常和 pending rejection 测试；
- Rust command handler 的 store mock 集成测试；
- Renderer 组件自动化可访问性测试；
- Electron packaged E2E；
- 自动截图 diff；
- Linux/Windows runtime E2E。
- UOS Desktop 1070 amd64 的原生构建、ABI、Electron、sandbox 和安装 E2E。
- 多线程并发状态、多个审批和初始化失败重试测试。

## 10. 修改指南

### 新增 runtime 命令

1. 在 Rust `protocol.rs` 增加 payload；
2. 在 `runtime.rs::handle` 注册命令；
3. 实现 core/store 调用；
4. 增加 Rust wire 和业务测试；
5. 在 `shared/protocol.ts` 增加结果投影；
6. 从 store 调用命令；
7. 增加 Zustand 测试；
8. 更新文档命令表。

### 支持新的 core item/event

1. 收集上游事件实际字段；
2. 在 `core-events.ts` 标准化；
3. 必要时扩展 `ThreadItem`；
4. 在 `ThreadItems.tsx` 增加渲染；
5. 覆盖完整 item 和 delta 两种路径；
6. 验证历史 hydration。

### 新增系统能力

1. 扩展 `DesktopApi`；
2. 在 preload 映射 IPC；
3. 在 main 注册 handler 并做输入限制；
4. Renderer 只通过 `desktop` 调用；
5. 考虑 browser mock；
6. 增加平台测试。

### 修改打包资源

1. 更新 `package.json build.files/extraResources`；
2. 更新 `verify-package-inputs.mjs`；
3. 更新 `after-pack.mjs`；
4. 在三平台考虑文件名和 executable bit；
5. 用 `build:dir` 验证，再生成安装包。

## 11. 当前技术债清单

- `RuntimeClient` 尚未使用已有的有界 JSONL 和日志工具。
- 没有协议版本、capability negotiation 和请求超时。
- `runtime.initialize.version` 是 Cargo workspace 版本，不是独立协议版本。
- `threads.list` 固定最多 100 条未归档线程，没有分页、搜索、归档列表和恢复归档命令。
- Account 只有 read，没有登录或登出命令。
- Event 直接耦合上游 `EventMsg`，升级 vendored Codex 后必须做兼容回归。
- event forwarder 可能在 `thread.start` 响应前发送早期事件，而 Store 会忽略尚无摘要的 thread event。
- Runtime 使用 unbounded 输出 channel，没有背压上限。
- Electron disconnect 直接 kill runtime，优雅退出仍可改进。
- Settings 存在 UI 状态与真实 Codex 配置不一致。
- 插件页面“Install”文字与实际 openPath 行为不一致。
- Catalog refresh 没有传 `forceReload: true`，请求也没有传当前 cwd；加载错误目前被 Store 丢弃。
- Scheduled 和 Pull requests 不是持久化业务功能。
- Archived chats 没有 list/restore 命令。
- `Pages.tsx` 有重复 Settings 实现。
- Share、Help、Catalog settings、Add、Connect GitHub 等无行为按钮应隐藏、禁用或实现。
- Thread 自动滚动依赖 item 数量；同一 Agent item 的文本 delta 增长不一定触发滚动。
- 长对话没有虚拟化，Turn error 和部分工具错误也没有专门展示。
- macOS vibrancy、品牌图标、签名、公证未完成。
- Linux/Windows 仍需目标平台安装与执行证据。
- UOS Desktop 1070 amd64 仍是“源码路径具备、目标平台待验证”，不能写成已认证兼容。

这些项目应在后续迭代中按“协议真实性优先于视觉按钮数量”的原则处理。
