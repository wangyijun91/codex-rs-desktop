# 探索与验证过程

## 1. 文档目的

本文记录从开源 `codex-rs` 源码出发构建 Codex Desktop 的探索、取舍和验证方法，重点回答三个问题：

1. 如何在不使用官方客户端编译产物的前提下复现桌面产品行为；
2. 如何让产品拥有直接基于 `codex-core` 的自有 runtime，而不是套用 `app-server`；
3. 如何持续对照官方客户端，区分已经验证的等价行为、视觉近似和仍未闭环的功能。

本文基于 2026-08-19 当前工作区。由于该目录当前不是 Git 仓库，文档以文件路径和验证命令定位源码快照，不使用提交号。

## 2. 硬性约束

### 2.1 来源约束

- 可以研究和复用 OpenAI 开源 Codex 项目的源码。
- 官方 Codex Desktop 只能作为黑盒视觉和交互参考。
- 不复制、链接、解包或重新分发官方客户端编译产物。
- 最终产品必须由本项目源码和 vendored 开源 `codex-rs` 统一编译。

### 2.2 架构约束

- 产品必须包含自己的 Rust runtime。
- runtime 必须直接调用 `codex-rs` 核心能力。
- Electron 主进程不能通过启动 `codex app-server` 再做代理的方式工作。
- macOS、Linux、Windows 使用各自平台原生编译出的 runtime。

### 2.3 对齐约束

- UI 不只追求风格相似，还需要逐项核对布局、尺寸、颜色、窗口行为和交互状态。
- 功能不能仅做静态页面；核心对话、线程、审批和持久化必须贯通到 Rust。
- 无法从当前源码证明的能力必须标注为“部分实现”或“待验证”。

## 3. 探索路线

### 3.1 先建立源码边界

首先将上游开源 Rust workspace 纳入 `vendor/codex-rs`，并新增 `desktop-runtime` workspace member。探索时重点检查了：

- `codex-core-api` 暴露的 `ThreadManager`、`CodexThread`、`ConfigBuilder`、`AuthManager` 和事件类型；
- `codex-thread-store` 的线程列表、读取、归档、删除和元数据接口；
- Skills、Plugins、模型列表、认证状态和本地状态数据库的现成能力；
- `app-server` 与 `core` 的职责边界。

结论是：桌面产品不需要借用 app-server 作为业务中间层。`codex-core-api` 已经提供了构造和驱动线程所需的核心接口，因此可以新增一个窄协议的产品 runtime，把桌面特有命令直接映射到核心对象。

### 3.2 验证直接 runtime 的可行性

最小 runtime 探索包含以下步骤：

1. 使用 `ConfigBuilder` 读取真实 Codex 配置和 `CODEX_HOME`；
2. 初始化认证、state DB、环境管理器和 thread store；
3. 构造 `ThreadManager`；
4. 通过 `start_thread` 创建 `CodexThread`；
5. 订阅 `next_event()` 并把原生 `Event` 转发给桌面层；
6. 使用 `start_turn_if_idle`、`Op::Interrupt` 和审批 `Op` 驱动会话；
7. 退出时对已加载线程执行 `shutdown_and_wait`。

该探索最终沉淀为 `vendor/codex-rs/desktop-runtime`。它没有 `codex-app-server` 进程或 crate 依赖，产品命令也没有走 app-server RPC。需要精确区分的是：`codex-core-api` 上游本身依赖并重新导出少量共享的 `codex-app-server-protocol` 类型，所以不能表述为“最终依赖图完全不含任何 app-server-protocol 代码”；可以确认的是桌面产品边界建立在 core API 和自定义 JSONL 上。

### 3.3 选择桌面通信边界

Electron 与 Rust 之间最终选择 stdin/stdout 上的 JSONL：

- 每个请求一行 JSON，包含 `id`、`command`、`payload`；
- 每个响应一行 JSON，通过 `id` 对应请求；
- core 事件作为没有请求对应关系的 `kind: "event"` 消息主动推送；
- stderr 只用于 runtime 诊断，不参与协议。

选择这个边界的原因：

- Rust runtime 保持产品自有、可单独测试；
- Electron 崩溃和 Rust 业务逻辑之间有清晰进程边界；
- 不需要开放 TCP 端口，也不需要 app-server transport；
- JSONL 足以支持请求/响应和高频增量事件；
- Windows、Linux、macOS 都支持同一套 stdio 模型。

### 3.4 建立前端最小闭环

前端探索按以下顺序推进：

1. Preload 暴露最小 `DesktopApi`，Renderer 不直接拥有 Node.js；
2. Zustand store 负责 runtime 连接、线程列表、导航和当前线程；
3. `core-events.ts` 将原生 core 事件归并为稳定的 `Turn`/`ThreadItem`；
4. Thread 视图渲染用户消息、Agent Markdown、推理、命令、文件修改和 MCP 调用；
5. Composer 接入工作区选择、模型、推理强度、审批策略和图片；
6. 审批弹窗把用户决定回传到原线程；
7. 最后补齐重命名、归档和删除后的持久化及导航清理。

该顺序确保视觉工作建立在真实事件流上，而不是先制作无法接入 runtime 的静态聊天页面。

## 4. 官方客户端黑盒对照方法

### 4.1 对照原则

官方客户端只用于观察，不进入项目构建输入。每一轮对齐遵循：

```text
固定视口和窗口状态
  → 捕获官方参考与本地截图
  → 归一化到 CSS 像素
  → 测量布局、颜色和状态差异
  → 修改源码
  → 重跑功能及窄屏回归
  → 记录仍未解决的差异
```

Retina 截图需要先按设备缩放因子换算。此前用于主页和 Settings 的官方截图是 2× 物理像素，测量时统一还原为 1090×760 CSS px；窗口外黑色区域不参与差异判断。

### 4.2 已确认的关键视觉基线

以下数据用于当前 CSS 基线：

| 区域 | 对照结果 |
| --- | --- |
| 默认窗口 | 1090×760 CSS px |
| 标题栏 | 48px |
| 默认侧栏 | 275px |
| 折叠侧栏 | 58px |
| 主背景 | `#181818` |
| 侧栏活动态基色 | 约 `#3a3a39` |
| 主页标题 | 约 28px，常规字重 |
| 建议卡区域 | 约 710px 宽，四列，12px 间距 |
| 建议卡 | 约 106px 高，15px 圆角 |
| 中央 Composer | 约 738px 宽、100px 高 |
| Composer 发送按钮 | 28×28px |
| Settings 导航栏 | 275px |
| Configuration 卡片 | 深色面板、16px 圆角、五行配置 |

字体实际渲染仍会受系统字体版本、字形 hinting 和窗口合成影响，因此验收以布局与字形边界接近为主，而不是要求逐像素完全相等。

### 4.3 行为差异如何进入迭代

对照过程中发现并修复的典型差异：

- 点击主页建议卡后，官方会隐藏整行建议卡；本地改为仅在 draft 为空时显示。
- 建议卡填入文字后，Composer 需要自动获得焦点。
- 官方中央 Composer 聚焦后边框基本不变；本地针对 centered 模式取消额外高亮。
- macOS traffic lights 的横向位置调整到 `x: 17`。
- Settings 从普通内容页改为独立双栏壳层，并补齐 Configuration 与 Archived chats 对照状态。
- 线程 More 菜单从纯展示补齐到持久化 Rename、Archive、Delete。

这类差异必须同时检查视觉和状态流。例如 Archive 不仅要关闭弹窗，还必须删除 Recents 项、清理历史导航、取消对应审批并回到 New chat。

## 5. 迭代阶段与产出

### 阶段 A：工程骨架

- 建立 Electron main、preload、React renderer。
- 配置 Vite 和 TypeScript project references。
- 建立浏览器 mock，允许不启动 Rust 进行 UI 迭代。

### 阶段 B：自有 Rust runtime

- 将 `desktop-runtime` 加入 `codex-rs` workspace。
- 接入配置、认证、模型、线程、事件和本地持久化。
- 实现 JSONL 请求/响应/事件协议。
- 确认没有 app-server 进程和协议边界。

### 阶段 C：核心对话能力

- 初始化、线程列表、创建和恢复。
- Turn 启动和中断。
- 流式 Agent 消息、推理、计划和命令输出。
- 命令和 patch 审批。
- 模型、推理强度、审批策略和图片输入。

### 阶段 D：产品功能与生命周期

- Skills 和 Plugins catalog 读取。
- 线程持久化重命名。
- 线程及 Agent 子树归档、删除。
- Renderer 导航和缓存同步。
- Settings Configuration 和 Archived chats 参考页。

### 阶段 E：视觉对齐

- 主页 1090×760 基线。
- Sidebar、Titlebar、建议卡、项目选择器、Composer。
- Settings 独立壳层和窄屏布局。
- 560px、480px 等窄屏无横向溢出检查。

### 阶段 F：统一构建和打包

- release runtime 编译并复制到 `runtime/bin`。
- Renderer、main、preload 构建。
- package inputs 预检查。
- Electron Builder 原生打包。
- macOS packaged app 强制 bundled runtime 验证。

## 6. 验证证据

### 6.1 自动化检查

当前已执行并通过：

| 检查 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `pnpm test` | 4 个测试文件、14 项测试通过 |
| `cargo fmt --package codex-desktop-runtime -- --check` | 通过；stable rustfmt 对一个 nightly-only 配置给出警告 |
| `cargo check --locked ... -p codex-desktop-runtime` | 通过 |
| `cargo test --locked ... -p codex-desktop-runtime` | 12 项测试通过 |
| `pnpm build:dir` | 通过，生成 macOS arm64 开发目录包 |

前端测试覆盖：

- runtime 打包路径选择；
- 图片扩展名、去重和跨平台路径；
- Agent 消息增量、命令输出解码和审批事件；
- 图片 Turn；
- 线程重命名、归档、删除后的状态同步。

Rust 测试覆盖：

- JSONL wire 字段和 camelCase；
- 图片输入及空输入校验；
- 生命周期参数校验；
- Skills/Plugins catalog 到桌面契约的转换。

### 6.2 runtime 生命周期实测

使用隔离 `CODEX_HOME` 完成过以下链路：

```text
runtime.initialize
  → thread.start
  → turn.start
  → thread.rename
  → threads.list 验证名称持久化
  → thread.archive
  → thread.delete
```

该链路用于确认行为不只存在于 Zustand mock，而是落入 `ThreadManager`、`ThreadStore` 和 state DB。

### 6.3 packaged runtime 强制性验证

macOS 目录包使用隔离 `CODEX_HOME`，同时设置一个无效的：

```text
CODEX_DESKTOP_RUNTIME_PATH=/invalid/should-be-ignored
```

应用仍然成功启动：

```text
Codex Desktop.app/Contents/Resources/runtime/codex-desktop-runtime
```

隔离目录中产生了 Codex state、logs、goals、memories、queue 等数据库文件。这验证了：

- packaged 模式忽略开发 runtime override；
- 应用确实启动 bundled runtime；
- runtime 能初始化真实 Codex 本地状态；
- 没有回退到 app-server。

该目录包仍使用默认 Electron 图标，没有 Developer ID 签名和 notarization；严格 codesign 验证未通过，因此只能作为本地开发验收产物，不能视为正式可分发版本。

### 6.4 浏览器与视觉验证

Renderer-only 预览用于高频 UI 对照，已检查：

- 1090×760 默认桌面尺寸；
- 560×760 和 480px 宽窄屏；
- 无横向溢出；
- 无页面脚本错误；
- 建议卡、Composer、More 菜单、Settings 导航和确认弹窗交互。

浏览器 mock 只证明 Renderer 行为。涉及文件系统、认证、真实线程或持久化的结论必须以 Electron/runtime 测试为准。

## 7. 当前差异与风险清单

### 7.1 功能差异

| 功能 | 当前状态 | 说明 |
| --- | --- | --- |
| 核心对话与线程 | 已实现 | 直接使用 core runtime |
| Rename/Archive/Delete | 已实现 | 包含持久化及 Renderer 状态清理 |
| Skills/Plugins 列表 | 已实现 | 从真实 manager 读取 |
| 插件安装/升级 | 部分实现 | 当前页面主要展示 catalog；按钮没有完整安装命令 |
| Archived chats 加载 | UI 占位 | 当前呈现官方错误态，没有归档列表 runtime 命令 |
| Scheduled | UI 占位 | 任务只保存在 React 本地状态 |
| Pull requests | UI 占位 | 尚未接入 GitHub 或 Codex 后端 |
| Settings Configuration | 部分实现 | Approval policy 进入 store；其他选项主要是 UI 状态，尚未写入 `config.toml` |
| 其余 Settings 标签 | 多数为占位 | 只有 General、Configuration、Plugins 跳转等部分有真实内容 |

### 7.2 视觉和平台差异

- macOS vibrancy、窗口激活/非激活材质变化尚未完全复现。
- 字体、图标和品牌标记仍可能存在细微差异。
- 应用仍使用默认 Electron 图标。
- macOS 本地包没有 Developer ID 签名。
- Linux、Windows 构建矩阵已配置，但当前记录没有目标平台安装和真实 runtime 执行结果。
- 当前脚本只编译 runner 的本机 CPU 架构，没有覆盖 macOS/Linux/Windows 的完整 arm64+x64 组合。
- 统信 UOS Desktop 1070 amd64 尚无本机或 CI 实测证据。现有 Linux 路径理论上覆盖 x86_64/amd64，但 glibc、Electron 系统库、桌面会话、FUSE、user namespace、bubblewrap/Landlock 策略仍需在 UOS 目标机单独验证。
- 高 DPI、IME、屏幕阅读器和系统缩放仍需专项回归。

### 7.3 工程风险

- Rust workspace 很大，完整 release 首次构建耗时长，`target` 缓存可增长到十几 GiB。
- JSONL 当前没有协议版本协商；Rust 与 TypeScript 契约需要同步维护。
- Runtime 请求没有通用超时；线程关闭仅在生命周期删除时使用 10 秒超时。
- Renderer 的事件 reducer 对未知 core 事件选择忽略，新增上游事件时需要补适配。
- `threads.list` 固定读取最近 100 个未归档线程，没有分页、搜索和归档列表。
- `isSending` 和审批是全局单值，不适合未来并行运行多个线程或同时出现多个审批。
- 新线程 event forwarder 在 `thread.start` 返回前已经启动；若极早事件先于响应到达，Renderer 可能因还没有线程摘要而忽略它。
- `Pages.tsx` 内仍有一个未被 `App.tsx` 使用的旧 Settings 导出，后续应清理以减少歧义。

## 8. 后续每轮对齐的标准流程

1. 固定官方客户端版本、平台、视口、缩放和窗口焦点状态。
2. 记录具体操作序列，而不是只保存结果截图。
3. 捕获官方和本地相同状态。
4. 归一化物理像素到 CSS 像素。
5. 按“窗口 → 布局 → 字体 → 颜色 → hover/focus → 动画”顺序定位差异。
6. 修改最小源码范围。
7. 运行 `pnpm typecheck` 和 `pnpm test`。
8. 涉及 runtime 时运行 Cargo check/test。
9. 涉及打包路径时运行 `pnpm build:dir` 和 bundled runtime 隔离验证。
10. 更新本文差异表，并明确是否达到“已实现”定义。

## 9. 阶段性验收标准

“几乎完全复刻”不能只由主页截图决定。建议最终验收同时满足：

- 核心线程、Turn、审批、工具事件、历史恢复和错误路径均可重复运行；
- 所有官方可见主导航页面都有真实或明确受限的业务行为；
- Settings 对 Codex 配置的读写一致，不停留在 React 本地状态；
- macOS、Linux、Windows 都有目标平台原生构建、启动和安装记录；
- UOS Desktop 1070 amd64 需要额外具备原生编译、`ldd`/`readelf` ABI 检查、Electron 窗口启动、runtime handshake、线程生命周期、sandbox、AppImage 或 DEB 安装/卸载以及重启持久化记录；任一项缺失都只能标记为部分兼容或待验证；
- 标准视口和常见窄屏的视觉差异有量化报告；
- 官方客户端编译产物不进入源码、构建缓存或安装包；
- 清理构建缓存后能仅凭锁文件和源码重新产出应用。
