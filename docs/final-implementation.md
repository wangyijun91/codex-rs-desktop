# 最终实现方案

## 1. 方案摘要

Codex Desktop 的最终形态是一个跨平台 Electron 桌面壳层，加一个随产品分发的原生 Rust runtime：

```mermaid
flowchart LR
    UI["React Renderer<br/>UI + Zustand"] -->|"window.codex"| Preload["Electron Preload<br/>白名单桥"]
    Preload -->|"IPC invoke / events"| Main["Electron Main<br/>窗口、文件选择、runtime 生命周期"]
    Main -->|"JSONL over stdin/stdout"| Runtime["codex-desktop-runtime<br/>产品自有 Rust 进程"]
    Runtime --> CoreAPI["codex-core-api"]
    CoreAPI --> Core["codex-core / ThreadManager / CodexThread"]
    Runtime --> Store["codex-thread-store / state DB"]
    Runtime --> Catalog["Skills / Plugins / Models / Auth"]
```

这里的“自有 runtime”是由本项目源码构建并随应用打包的 `codex-desktop-runtime` 原生二进制。它由 Electron 主进程作为私有子进程启动，但内部直接链接 `codex-rs` 核心 crate；它不是 `codex app-server` 的包装器，也不通过 app-server RPC 工作。上游 `codex-core-api` 仍复用少量 `codex-app-server-protocol` 数据类型，但这些类型不是本产品的进程或通信边界。

## 2. 目标与非目标

### 2.1 目标

- 从 OpenAI 开源 `codex-rs` 源码构建核心能力。
- 复现官方 Codex Desktop 的主要视觉结构和交互模型。
- 完成真实线程、Turn、事件流、审批、图片和本地持久化。
- Rust runtime、前端和 Electron 统一构建。
- 为 macOS、Linux、Windows 生成各自原生包。
- packaged 应用只能使用包内 runtime，避免被开发环境变量替换。

### 2.2 当前非目标或未完成目标

- 不复制官方客户端编译产物。
- 不实现与官方内部私有服务完全相同的未开源后端。
- 当前不把 Pull requests、Scheduled 和所有 Settings 页面宣称为完整业务功能。
- 当前不提供插件安装、升级和认证的完整命令闭环。
- 当前没有代码签名、公证、生产级自动更新或崩溃上报方案。

## 3. 核心架构决策

### 3.1 直接接入 core API

`vendor/codex-rs/desktop-runtime/Cargo.toml` 直接依赖：

- `codex-core-api`
- `codex-core-plugins`
- `codex-thread-store`
- `codex-skills`
- `codex-skills-extension`

`codex-core-api` 是 `codex-core` 的稳定导出面，提供 `ThreadManager`、`CodexThread`、配置、认证、事件、state DB 和权限等对象。Desktop runtime 通过这些对象实现产品命令。

该设计带来的结果：

- 上游核心逻辑只存在一份；
- 线程、工具、审批和 rollout 语义与 Codex core 一致；
- 不需要复制 app-server 的大协议面；
- 桌面协议只暴露 Renderer 实际需要的能力；
- 后续上游升级的主要适配点集中在 Rust runtime 和事件 reducer。

### 3.2 独立原生子进程

没有把 Rust 编译为 Node native addon，原因是：

- 子进程隔离 Rust panic、原生依赖和 Electron 主进程；
- stdin/stdout 在三个目标平台上行为稳定；
- runtime 可以脱离 UI 进行协议测试；
- 不需要维护 N-API ABI 和 Electron 版本绑定；
- runtime 二进制可以使用 `arg0_dispatch_or_else` 和 Codex 原生执行路径。

代价是需要维护进程生命周期、协议兼容、错误传播和事件背压。

### 3.3 JSONL 而不是 app-server transport

桌面协议仅有两类消息：

请求：

```json
{"id":1,"command":"threads.list","payload":{}}
```

响应：

```json
{"kind":"response","id":1,"ok":true,"result":{"data":[]}}
```

事件：

```json
{"kind":"event","threadId":"...","event":{"id":"...","msg":{"type":"..."}}}
```

Electron `RuntimeClient` 为每个请求分配递增 ID，以 pending map 解析响应；事件通过 `EventEmitter` 广播到所有窗口。Rust 每读取一行就派生一个 Tokio task 处理命令，并通过单独 writer task 串行写 stdout。

请求允许并发完成，因此响应顺序不保证与请求顺序一致，关联必须完全依赖 `id`。

## 4. Rust runtime 初始化

`DesktopRuntime::new` 的初始化顺序：

1. `ConfigBuilder::default().build()` 读取 Codex 配置和 `CODEX_HOME`；
2. 写入由 `arg0_dispatch_or_else` 解析出的原生执行路径；
3. 初始化 state DB；
4. 创建 `AuthManager`，允许读取 Codex 登录和 API key 环境；
5. 构造 `EnvironmentManager`；
6. 从配置创建 `ThreadStore`；
7. 解析 installation ID；
8. 创建用户指令 provider；
9. 注册 image generation extension；
10. 构造 `ThreadManager`；
11. 建立已加载线程表、生命周期互斥锁和输出通道。

Runtime 设置 `SessionSource::Custom("codex_desktop")`，并在列表查询时允许交互式来源和该桌面来源，确保本产品线程能被持续读取。

## 5. 桌面 runtime 命令

| 命令 | 主要输入 | 核心实现 | 当前状态 |
| --- | --- | --- | --- |
| `runtime.initialize` | 空 | 返回版本、Codex home、OS、架构 | 已实现 |
| `threads.list` | 空 | `ThreadStore::list_threads`，最近 100 个未归档线程 | 已实现 |
| `models.list` | 空 | `ThreadManager::list_models` | 已实现 |
| `account.read` | 空 | `AuthManager` | 已实现 |
| `thread.start` | cwd、model、reasoning、approval | `ThreadManager::start_thread` | 已实现 |
| `thread.resume` | threadId、可选 cwd | rollout 查找 + `resume_thread_from_rollout` | 已实现 |
| `thread.rename` | threadId、name | `update_thread_metadata` | 已实现 |
| `thread.archive` | threadId | Agent 子树 + `archive_threads` | 已实现 |
| `thread.delete` | threadId | 子树关闭 + thread store/state DB 删除 | 已实现 |
| `turn.start` | threadId、text、图片路径 | `start_turn_if_idle` | 已实现 |
| `turn.interrupt` | threadId | `Op::Interrupt` | 已实现 |
| `approval.resolve` | 审批 ID、类型、决定 | `Op::ExecApproval`/`Op::PatchApproval` | 已实现 |
| `skills.list` | cwd、forceReload | Skills service + plugin skill roots | 已实现 |
| `plugins.list` | cwd、forceReload | Plugins manager marketplace 列表 | 已实现 |

未知命令由 runtime 拒绝。Electron main 还要求命令名符合小写点分格式，避免 IPC 传入任意通道名。

当前没有 archived list/unarchive、登录登出、配置读写、插件管理、调度和 Pull requests runtime 命令。

## 6. 线程与 Turn 方案

### 6.1 创建线程

Renderer 第一次发送消息时：

1. 如果没有工作区，则打开目录选择器；
2. 调用 `thread.start`；
3. Runtime 克隆基础配置，并覆盖 cwd、workspace roots、模型、推理强度和审批策略；
4. Runtime 固定使用 `PermissionProfile::workspace_write()`；
5. `ThreadManager` 创建线程；
6. Runtime 保存 `CodexThread` 和 `SessionConfiguredEvent`；
7. 启动 `next_event()` 转发任务；
8. Renderer 调用 `turn.start`。

重要边界：当前审批策略可配置，但 sandbox profile 固定为 workspace-write。Settings 中的 Sandbox settings 尚未写入 runtime，因此 UI 不应宣称已经切换到 read-only 或 danger-full-access。

### 6.2 恢复线程

`threads.list` 只返回摘要。用户打开未加载线程时：

- Runtime 根据 thread ID 查找 rollout path；
- 使用基础配置和摘要 cwd 恢复线程；
- `SessionConfiguredEvent.initial_messages` 返回历史；
- Renderer 用 `hydrateInitialMessages` 重放为统一的 Turn/Item 结构。

### 6.3 事件流

每个已加载线程有一个独立 Tokio event loop，把完整 core `Event` 原样包入桌面事件。Renderer reducer 处理：

- Turn 开始、完成和中断；
- item started/completed；
- Agent 文本 delta；
- Plan delta；
- reasoning summary/raw delta；
- 命令输出 delta；
- 命令审批；
- patch 审批；
- 兼容历史 rollout 的旧事件形式。

未知事件目前被忽略，不会破坏已有线程状态。

### 6.4 生命周期

Rename 使用 thread metadata patch 持久化名称。

Archive/Delete 会先读取 Agent 子树并关闭已加载的线程：

- 生命周期操作用 Mutex 串行化；
- 关闭单线程最多等待 10 秒；
- 归档按子树顺序处理，并把 writer locks 交给 store；
- 删除先删除 descendants，再删除 root；
- 删除同时清理 state DB；
- Renderer 根据返回 ID 集合清理 Recents、active thread、审批和导航历史。

## 7. 图片、模型和审批

### 7.1 图片

支持：

- PNG
- JPG/JPEG
- GIF
- WebP

Renderer、Electron 文件选择器和 Rust runtime 都会校验格式。路径去重后以 `UserInput::LocalImage` 放在文本输入之前；允许纯图片 Turn。

### 7.2 模型和推理强度

Runtime 使用 `RefreshStrategy::OnlineIfUncached` 获取可见模型，并返回默认模型、说明和支持的 reasoning effort。Renderer 在模型变化时同步采用该模型的默认 effort。

### 7.3 审批

当前完整支持 command 和 patch 两类审批：

- Core 发出审批事件；
- Renderer 显示阻塞 Dialog；
- 用户选择 Allow、Allow for session、Deny 或 Abort；
- Store 将选择映射为 `ReviewDecision` 可反序列化值；
- Runtime 把决定提交回原 `CodexThread`。

## 8. Electron 边界与安全

BrowserWindow 使用：

- `contextIsolation: true`
- `sandbox: true`
- `nodeIntegration: false`
- 本地 preload
- 禁止页面任意导航
- 新窗口只允许由 main process 打开 HTTP(S) 外部链接

Preload 只暴露：

- runtime connect/disconnect/request/events/status；
- 打开外部链接和本地路径；
- 目录、图片选择；
- 最小窗口控制。

Main process 额外限制：

- runtime 命令名格式；
- 外部 URL 只允许 HTTP(S) 和 mailto；
- Renderer 导航离开当前页面时阻止；
- packaged 模式忽略 `CODEX_DESKTOP_RUNTIME_PATH`；
- runtime 缺失时明确报错，而不是寻找 app-server。

仍需改进：

- `index.html` 尚未定义明确的 Content Security Policy；
- IPC handler 没有验证调用 frame 的 URL/origin；
- `shell.openPath` 和 `showItemInFolder` 目前信任本地 Renderer 提供的路径；
- 开发 Vite 页面拥有同一套 preload 能力，应配合 origin 校验；
- runtime request 没有统一超时；
- `src/main/jsonl.ts` 已有行大小和 stderr 限制工具，但当前 `RuntimeClient` 尚未接入；
- runtime 子进程继承 main process 环境；
- 没有正式的 Content Security Policy 文档和签名校验。

## 9. Renderer 方案

### 9.1 状态中心

Zustand store 是 Renderer 的单一业务状态中心，维护：

- runtime 状态和初始化错误；
- 线程摘要及 active thread；
- 视图导航历史；
- 工作区；
- 模型、effort、approval policy；
- account、skills、plugins；
- isSending 和当前审批；
- toast notice。

它同时负责乐观插入用户消息，避免等待 core 回放后界面才出现输入。

### 9.2 页面组成

真实接入 runtime 的页面和组件：

- New chat / Composer
- Thread view
- Approval dialog
- Sidebar Recents
- Plugins/Skills 列表
- General Settings 的 runtime/account/model 信息
- Configuration 中的 approval policy

部分实现或占位：

- Scheduled 仅 React 内存状态；
- Pull requests 仅筛选和空状态；
- Archived chats 固定显示加载失败参考态；
- 大多数 Settings 标签只有标题和图标；
- 插件 Install 没有安装命令；
- Share、Help、Catalog settings、Add、Connect GitHub 等按钮没有完整行为。

## 10. 统一构建

`pnpm build` 的顺序：

```text
scripts/build-runtime.mjs
  → cargo build --locked -p codex-desktop-runtime --release
  → copy runtime to runtime/bin
  → tsc -b
  → vite build renderer/main/preload
  → verify-package-inputs.mjs
  → electron-builder
  → after-pack.mjs verification
```

`build-runtime.mjs` 根据平台自动选择：

- macOS/Linux：`codex-desktop-runtime`
- Windows：`codex-desktop-runtime.exe`

Electron package 只包含：

- `dist`
- `dist-electron`
- `package.json`
- `runtime/bin` 中当前平台 runtime
- Codex license/notice

不会包含 `vendor/codex-rs/target`、上游源码树或官方客户端产物。

只有 `pnpm build`/`pnpm build:dir` 会先从当前 Rust 源码重建 runtime。单独执行 `pnpm package` 只检查 `runtime/bin` 已存在，不能证明它不是旧二进制。

## 11. 跨平台策略

| 平台 | 窗口适配 | runtime | 包类型 | 当前验证 |
| --- | --- | --- | --- | --- |
| macOS | hiddenInset、traffic lights、macOS app lifecycle | Mach-O 原生二进制 | DMG、ZIP、目录包 | arm64 目录包已实测 |
| Linux | 自绘标题栏控制 | ELF 原生二进制 | AppImage、DEB | CI 已配置，待目标机实测 |
| Windows | 自绘标题栏、AppUserModelId、隐藏子进程窗口 | `.exe` | NSIS、ZIP | CI 已配置，待目标机实测 |
| 统信 UOS Desktop 1070 amd64 | 复用 Linux 窗口和 runtime 路径 | x86_64 ELF 原生二进制 | AppImage、DEB（需目标机验证） | 源码路径具备，未实机认证 |

常规构建不做跨 OS 交叉编译。每个平台在对应 runner 上编译 Rust 和 Electron 原生产物。

当前矩阵覆盖三个操作系统，不是所有 CPU 架构矩阵。构建脚本没有传 Cargo `--target`，`runtime/bin` 也没有按架构分目录，因此每个 runner 只生成自身架构产物。

统信 UOS Desktop 1070 amd64 不能因为 Ubuntu CI 能构建就直接判定兼容。推荐在 UOS 本机或与其 glibc/系统库 ABI 等价的受控环境中编译；至少要核对 `uname -m`、`/etc/os-release`、glibc 版本、`file`、`ldd`、`readelf --version-info`，并实测 Electron 窗口、runtime 初始化、线程生命周期、命令审批、sandbox、AppImage/DEB 安装和卸载。没有这些证据时，产品状态只能写为“目标平台待验证”。详细命令见 [`docs/build/uos-1070-amd64.md`](./build/uos-1070-amd64.md)。

## 12. 开发与发布命令

Renderer-only：

```sh
pnpm dev:ui
```

完整开发：

```sh
pnpm dev
```

检查：

```sh
pnpm check
cargo test --locked --manifest-path vendor/codex-rs/Cargo.toml -p codex-desktop-runtime
```

目录包：

```sh
pnpm build:dir
```

安装包：

```sh
pnpm build
```

## 13. 发布验收清单

### 源码和协议

- `pnpm typecheck`
- `pnpm test`
- Rust fmt/check/test
- 命令表与 TypeScript 契约同步

### runtime

- 隔离 `CODEX_HOME` 初始化
- 创建/恢复线程
- 文本、图片和图片-only Turn
- command/patch 审批
- rename/list/archive/delete 持久化
- 正常退出，无遗留 runtime 进程

### packaged app

- 设置无效 runtime override，仍使用 bundled runtime
- app.asar、runtime、license、notice 都存在
- runtime 可执行权限正确
- 目标平台安装/卸载
- 文件选择器、外部链接和窗口控制
- 正式发布时通过签名、公证或平台等价校验

### UI

- 标准 1090×760 对照
- 窄屏无横向溢出
- hover、focus、disabled、loading、error、dialog
- 长线程名、长路径、长命令输出和多图片

## 14. 下一阶段

优先级建议：

1. 给 Configuration 增加真实配置读取/写入命令；
2. 实现 archived threads list/restore/delete；
3. 为插件安装、卸载、启停和认证增加 runtime 命令；
4. 将 Scheduled 接入持久化调度服务；
5. 明确 Pull requests 的真实数据源和认证模型；
6. 接入 `JsonlDecoder`、stderr 上限、请求超时和协议版本；
7. 清理未使用的旧 Settings 和无行为按钮；
8. 完成 Linux/Windows 实机矩阵，并增加 UOS Desktop 1070 amd64 的 ABI、sandbox、安装和重启持久化验收；
9. 增加品牌图标、签名、公证和发布元数据；
10. 建立自动截图和差异阈值回归。

当前 macOS arm64 目录包可用于本地运行验证，但仍使用 `electron.icns`，没有正式签名和公证，严格 `codesign --verify --deep --strict` 未通过，不能作为生产发布包。
