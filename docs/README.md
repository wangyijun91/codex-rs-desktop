# Codex Desktop 技术文档

本目录记录 Codex Desktop 当前源码快照的探索过程、最终实现方案和核心源码架构。文档面向继续开发、代码审查、跨平台打包和功能对齐，不把临时截图、官方客户端编译产物或聊天上下文当作长期事实来源。

## 文档索引

| 文档 | 说明 |
| --- | --- |
| [探索与验证过程](./exploration-and-validation.md) | 需求约束、源码探索、官方客户端黑盒对照方法、迭代记录、测试证据和剩余差异 |
| [最终实现方案](./final-implementation.md) | 产品架构决策、自有 runtime、通信协议、统一构建、跨平台策略、安全边界和功能完成度 |
| [源码架构与核心模块](./source-architecture.md) | 目录结构、Rust/Electron/Renderer 模块职责、关键调用链、状态流、测试入口和扩展方法 |

跨平台构建和安装：

| 指南 | 适用平台 |
| --- | --- |
| [macOS](./build/macos.md) | macOS arm64/x64 的本机构建、目录包、DMG/ZIP、签名和安装 |
| [Windows](./build/windows.md) | Windows 目标架构本机构建、NSIS/ZIP 和安装验收；当前 CI runner 为 x64 |
| [Linux](./build/linux.md) | Linux x86_64/amd64 的 AppImage、DEB、sandbox 和依赖检查 |
| [统信 UOS 1070 amd64](./build/uos-1070-amd64.md) | UOS Desktop 1070 的原生构建、ABI/sandbox 检查和实机验收 |

## 当前结论

- 桌面应用使用 Electron + React，并携带从 vendored `codex-rs` 源码编译出的原生 Rust runtime。
- Rust runtime 直接链接 `codex-core-api`、`codex-thread-store`、Plugins 和 Skills 相关 crate，不启动或代理 `codex app-server`，桌面通信边界也不使用 app-server RPC。上游 `core-api` 仍可能传递共享的 app-server-protocol 数据类型，这不等同于运行 app-server。
- 开发、检查、前端构建、runtime 编译和 Electron 打包已经形成统一命令链。
- macOS arm64 已完成本地开发目录包和 bundled runtime 验证；该包尚未正式签名和公证。Linux、Windows 已配置 CI 构建矩阵，但仍需要各目标平台的安装、窗口行为和原生执行实测。
- 统信 UOS Desktop 1070 amd64 当前属于“源码层面具备 Linux x86_64 构建路径、目标平台待验证”，不是已认证兼容版本。当前没有 UOS runner、UOS 实机或等价 ABI 环境的构建和安装证据；必须按 [UOS 指南](./build/uos-1070-amd64.md) 完成原生编译、动态库、Electron 窗口、runtime handshake、sandbox 以及 AppImage/DEB 回归后，才能升级兼容性结论。
- 核心对话闭环已经打通；Pull requests、Scheduled、部分 Settings 和插件安装仍包含展示层或占位实现，不能视为完整业务闭环。

## 状态术语

- **已实现**：源码中存在完整调用链，并有单元测试、集成验证或打包运行证据。
- **部分实现**：可交互或可展示，但持久化、后端命令或平台验证尚不完整。
- **UI 占位**：只用于视觉和导航对齐，没有对应业务服务。
- **已配置待验证**：已有构建或适配代码，但当前工作区没有目标平台实机结果。

## 事实来源优先级

遇到文档与实现不一致时，按以下顺序判断：

1. 当前源码和锁文件；
2. 自动化测试；
3. 可重复执行的打包或 runtime 验证；
4. 本目录中的设计说明；
5. 临时截图和人工观察记录。

## 常用验证命令

```sh
pnpm typecheck
pnpm test
pnpm runtime:check
pnpm build:dir
```

Rust runtime 的更细检查：

```sh
cargo fmt --package codex-desktop-runtime --manifest-path vendor/codex-rs/Cargo.toml -- --check
cargo test --locked --manifest-path vendor/codex-rs/Cargo.toml -p codex-desktop-runtime
```

`vendor/codex-rs/target` 是 Cargo 可再生缓存，不属于源码和安装包。完整清理后第一次 Rust 构建会明显变慢：

```sh
cargo clean --manifest-path vendor/codex-rs/Cargo.toml
```

目标平台的完整流程（包括安装和验收）见 [`docs/build/`](./build/) 下的四份指南。Linux、Windows 和 UOS 不应直接复用 macOS 的 runtime 二进制；Rust 和 Electron 都应在目标平台或 ABI 等价环境构建。

## 文档维护规则

- 增减 runtime 命令时，同步更新最终方案中的命令表和源码架构中的调用链。
- 将 UI 占位接入真实业务后，同步更新功能完成度，不能只修改“当前结论”。
- 新增平台打包验证时，记录操作系统、架构、产物类型和实际运行结果。
- 视觉对齐数据应记录 CSS 像素、视口和窗口状态，避免把 Retina 物理像素直接用于布局。
- 不在文档中嵌入或分发官方客户端编译产物。
