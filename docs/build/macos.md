# macOS 编译、构建与安装指南

本文说明如何在 macOS 上从本项目源码编译 `codex-rs` 核心 runtime，并构建
Electron 目录包、DMG 和 ZIP。命令均以仓库根目录为当前目录。

## 1. 当前状态和边界

- 当前源码具备 macOS 原生构建路径。`pnpm runtime:build` 会编译
  `vendor/codex-rs/desktop-runtime`，并把本机构架构的二进制复制到
  `runtime/bin/codex-desktop-runtime`。
- 本机已经完成 macOS arm64 开发目录包和 bundled runtime 隔离验证。这个产物
  使用默认 Electron 图标，没有 Developer ID 签名或 Apple notarization，不能当作
  正式发行包。
- GitHub Actions 已配置 `macos-14` 构建矩阵，但 CI 当前只做类型检查、测试、Rust
  check 和打包，不做安装器启动、真实 runtime 回归、签名或公证验证。
- 构建脚本没有传 Cargo `--target`，也没有生成 Universal 二进制。因此应在目标
  架构的 macOS 机器上构建并测试。不要把 arm64 目录包直接发给 Intel Mac，也不要
  把仅通过 Electron Builder 的交叉打包选项当作 runtime 交叉编译的证明。
- packaged 应用从包内 `Contents/Resources/runtime/codex-desktop-runtime` 启动自有
  runtime。`codex app-server` 不是运行时依赖；`CODEX_DESKTOP_RUNTIME_PATH` 只在
  未打包的开发模式生效。

项目没有声明自己的 macOS 最低系统版本；正式发布前应按 Electron 37.3.1 的支持
  矩阵和实际目标机补充验证。CI 的参考构建环境是 macOS 14。

## 2. 版本和主机要求

| 项目 | 项目锁定或参考值 |
| --- | --- |
| Node.js | 22.x |
| pnpm | 11.21.0（`package.json` 的 `packageManager`） |
| Rust | 1.95.0（`vendor/codex-rs/rust-toolchain.toml`） |
| Electron | 37.3.1 |
| electron-builder | 26.x（当前依赖为 `^26.0.12`） |
| 构建架构 | 当前宿主机架构；本机已验证 arm64 |

建议至少准备 20 GiB 可用空间。Cargo 的 `vendor/codex-rs/target` 是可再生缓存，
首次完整 release 构建可能达到十几 GiB；它不应进入安装包。

安装并确认 Apple 命令行工具：

```sh
xcode-select --install
xcode-select -p
```

准备 Git、Node.js 22、Rustup 和网络访问。Node 22 可以由组织现有版本管理器提供，
但不要混用系统 Node 版本。确认版本：

```sh
node --version       # 期望 v22.x
corepack --version
rustc --version
cargo --version
uname -m             # arm64 或 x86_64
```

如果机器还没有固定的 Rust toolchain：

```sh
rustup toolchain install 1.95.0 --profile minimal
rustup component add rustfmt clippy rust-src --toolchain 1.95.0
```

## 3. 获取源码和安装依赖

```sh
cd /path/to/codex-rs-desktop
corepack enable
corepack prepare pnpm@11.21.0 --activate
pnpm --version
pnpm install --frozen-lockfile
```

为 vendored workspace 设置目录级 Rust 版本，避免使用其他项目的默认工具链：

```sh
cd vendor/codex-rs
rustup override set 1.95.0
rustup show active-toolchain
cd ../..
```

`--frozen-lockfile` 会拒绝自动修改 `pnpm-lock.yaml`。如果依赖安装失败，先确认
pnpm 精确为 11.21.0、Node 为 22.x，再重新执行；不要为了绕过错误删除锁文件或
执行无锁定的升级安装。

## 4. 检查源码和 runtime

推荐在构建前执行完整检查：

```sh
pnpm typecheck
pnpm test
pnpm runtime:check
pnpm check
```

`pnpm check` 已包含 typecheck、Vitest 和 `cargo check --locked`，前面三条命令
可以单独运行以便定位失败原因。可选的静态检查为：

```sh
pnpm lint
```

编译 release runtime：

```sh
pnpm runtime:build
```

该命令实际执行 `cargo build --locked --manifest-path vendor/codex-rs/Cargo.toml
-p codex-desktop-runtime --release`，随后清理并重建 `runtime/bin`，只复制当前
平台的 runtime。调试构建（不用于发行包）可以使用：

```sh
node scripts/build-runtime.mjs --debug
```

检查产物类型、权限和基本握手：

```sh
file runtime/bin/codex-desktop-runtime
ls -l runtime/bin/codex-desktop-runtime

TEST_CODEX_HOME="$(mktemp -d)"
printf '%s\n' \
  '{"id":1,"command":"runtime.initialize","payload":{}}' \
  | CODEX_HOME="$TEST_CODEX_HOME" ./runtime/bin/codex-desktop-runtime
rm -rf "$TEST_CODEX_HOME"
```

`file` 应显示与构建机匹配的 Mach-O 架构（例如 arm64）。握手响应应为 JSON，且
包含 runtime 版本、`codexHome`、平台和架构。这个命令只验证初始化，不代表已经
完成登录、模型请求或完整线程回归。

## 5. 前端和 Electron 构建

只构建前端和 Electron 主进程时：

```sh
pnpm build:frontend
```

推荐使用统一目录包流程，它会重新编译 runtime、构建前端、验证打包输入，并调用
Electron Builder：

```sh
pnpm build:dir
```

生成发行目标（DMG 和 ZIP）：

```sh
pnpm build
```

`pnpm build` 的顺序是：

1. `pnpm runtime:build`，从当前源码构建 release runtime。
2. `pnpm build:frontend`，生成 `dist` 和 `dist-electron`。
3. `pnpm package`，运行 `scripts/verify-package-inputs.mjs` 后调用
   Electron Builder。

不要把单独的 `pnpm package` 当作完整构建。它只检查现有的
`runtime/bin/codex-desktop-runtime` 是否存在，可能会打包旧的二进制；需要从源码
刷新 runtime 时必须使用 `pnpm build` 或 `pnpm build:dir`。

产物写入 `release/`。目录包通常类似：

```text
release/mac-arm64/Codex Desktop.app
```

实际目录名会随 Electron Builder 版本和宿主架构变化，使用以下命令确认：

```sh
find release -maxdepth 4 -name '*.app' -print
find release -maxdepth 1 -type f -print | sort
```

配置中的目标是：

- macOS：DMG、ZIP；
- 目录包：`--dir` 生成的 macOS `.app`；
- 应用 ID：`dev.codex.desktop`；
- runtime：复制到 `Contents/Resources/runtime/`；
- Codex 许可证和声明：复制到 `Contents/Resources/licenses/`。

### 5.1 控制 Cargo 缓存位置

构建脚本默认使用 `vendor/codex-rs/target`。如需把缓存放到专用磁盘，可在当前
shell 设置 `CARGO_TARGET_DIR`；绝对路径按原样使用，相对路径相对于
`vendor/codex-rs`：

```sh
export CARGO_TARGET_DIR=/Volumes/build-cache/codex-rs-target
pnpm runtime:build
```

清理 Cargo 缓存时只针对该 workspace：

```sh
cargo clean --manifest-path vendor/codex-rs/Cargo.toml
```

或删除确认过的目录 `vendor/codex-rs/target`。清理后下一次
`pnpm runtime:check` 或 `pnpm build` 会重新下载/编译依赖，耗时和磁盘峰值都会
明显增加。`release/`、`dist/` 和 `runtime/bin/` 是构建输出，若需完全重做应先
确认没有要保留的本地产物再单独清理它们。

## 6. 打包输入和 bundled runtime 验证

打包后不要只检查应用能否显示窗口，还要确认 runtime 没有从开发目录泄漏进去：

```sh
APP_PATH="$(find release -maxdepth 4 -name '*.app' -print -quit)"
test -n "$APP_PATH"
test -r "$APP_PATH/Contents/Resources/app.asar"
test -x "$APP_PATH/Contents/Resources/runtime/codex-desktop-runtime"
test -r "$APP_PATH/Contents/Resources/licenses/CODEX-LICENSE"
test -r "$APP_PATH/Contents/Resources/licenses/CODEX-NOTICE"
file "$APP_PATH/Contents/Resources/runtime/codex-desktop-runtime"
```

`after-pack.mjs` 还会检查 `app.asar`、runtime、许可证和声明，并删除
`default_app.asar`。正式验收应检查 runtime 架构与应用架构一致。

当前本地包没有正式签名，因此以下检查可能失败，这是已知限制，不要把失败结果
误判为 runtime 构建失败：

```sh
codesign --display --verbose=4 "$APP_PATH" || true
codesign --verify --deep --strict --verbose=2 "$APP_PATH" || true
spctl --assess --type execute --verbose=4 "$APP_PATH" || true
```

## 7. 安装、启动和开发运行

### 7.1 本地目录包

可以在 Finder 中将 `.app` 拖到 `Applications`，或者使用用户级目录：

```sh
mkdir -p "$HOME/Applications"
ditto "$APP_PATH" "$HOME/Applications/Codex Desktop.app"
open "$HOME/Applications/Codex Desktop.app"
```

如果安装到系统级 `/Applications`，使用 Finder 或具备相应权限的复制操作。应用
启动后应在设置或状态区域显示 runtime 已连接；Electron 主进程会以当前用户 home
为工作目录启动 bundled runtime。

未签名的本地包可能被 Gatekeeper 阻止。优先在“系统设置”中确认是否允许打开，或
只对自己构建且可信的测试副本移除 quarantine 属性：

```sh
xattr -dr com.apple.quarantine "$HOME/Applications/Codex Desktop.app"
open "$HOME/Applications/Codex Desktop.app"
```

移除 quarantine 不能替代 Developer ID 签名和 notarization，也不应作为正式发布
流程。

### 7.2 开发模式

```sh
pnpm dev
```

该命令先构建 release runtime，再启动 Vite 和 Electron。开发模式默认从
`runtime/bin/codex-desktop-runtime` 取 runtime；只有未打包时才允许使用
`CODEX_DESKTOP_RUNTIME_PATH` 覆盖路径。例如：

```sh
export CODEX_DESKTOP_RUNTIME_PATH="$PWD/runtime/bin/codex-desktop-runtime"
pnpm dev
```

浏览器 UI mock 可用 `pnpm dev:ui`，但它不启动真实 Rust runtime，不能用于认证、
文件系统、线程持久化或 sandbox 验收。

## 8. 安装后的验收清单

在隔离的 `CODEX_HOME` 下至少验证以下流程。不要把生产账户目录作为破坏性测试
目录：

```sh
MACOS_TEST_CODEX_HOME="$(mktemp -d)"
export CODEX_HOME="$MACOS_TEST_CODEX_HOME"
```

- 应用启动后 `runtime.initialize` 成功，状态从 connecting 变为 connected。
- 选择一个存在且可写的工作目录，创建线程并发送文本；确认流式事件、停止和正常
  退出均可用。
- 恢复已有线程，重命名、归档和删除后重新加载线程列表。
- 附加受支持的本地图片，确认图片输入和纯图片 turn 不报路径或权限错误。
- 触发命令或 patch 审批，验证允许、拒绝和 session 级决定能回到对应线程。
- 退出并重新打开应用，确认 `CODEX_HOME` 中的线程元数据仍可读取。
- 使用一个无效的 `CODEX_DESKTOP_RUNTIME_PATH` 启动已打包 `.app`，确认 packaged
  模式仍使用 `Contents/Resources/runtime/` 中的二进制；这个 override 只应影响
  开发模式。
- 检查 `file`、可执行权限、许可证文件和 runtime 架构；不要只以窗口出现作为
  通过标准。

验证完成后可以删除临时目录：

```sh
test -n "$MACOS_TEST_CODEX_HOME"
rm -rf -- "$MACOS_TEST_CODEX_HOME"
unset MACOS_TEST_CODEX_HOME CODEX_HOME CODEX_DESKTOP_RUNTIME_PATH
```

## 9. 卸载和数据处理

macOS 目录包、DMG 或 ZIP 本身没有统一的卸载器。退出应用后删除安装位置即可：

```sh
rm -rf "$HOME/Applications/Codex Desktop.app"
```

从系统 `/Applications` 删除时请在 Finder 中确认目标是本项目应用。卸载应用不应
自动删除 `CODEX_HOME`（默认通常为 `~/.codex`）中的认证、配置和线程数据；只有在
明确要清除全部本地数据时才手动删除，并先导出或备份需要保留的内容。

## 10. 常见故障排查

### `pnpm install --frozen-lockfile` 失败

确认 Node 22 和 pnpm 11.21.0，删除不完整的 `node_modules` 后重新安装。不要先
更新 lockfile；仓库要求锁定依赖可复现。

### `cargo` 找不到或链接失败

确认已安装 Rust 1.95.0、Xcode Command Line Tools，并在
`vendor/codex-rs` 执行了 `rustup override set 1.95.0`。用
`rustc -vV` 检查 host triple；不要把 Linux 或 Windows 生成的 runtime 放进
macOS `runtime/bin`。

### runtime not found / 无执行权限

重新执行 `pnpm runtime:build`，检查
`runtime/bin/codex-desktop-runtime` 是否存在且 `test -x` 通过。打包后检查
`Contents/Resources/runtime/`，不要使用旧目录包。脚本会在非 Windows 平台设置
executable bit。

### 应用被 Gatekeeper 拦截

当前仓库没有签名和公证配置，开发包被拦截是预期风险。仅对可信测试副本按上文
处理 quarantine；正式分发必须走 Developer ID、hardened runtime、notarytool 和
staple 验证。

### 应用窗口打开但 runtime 初始化失败

在隔离 `CODEX_HOME` 下重试，确认配置文件、认证状态、工作目录权限和网络。用终端
直接启动开发目录包可以看到主进程输出；runtime 的 stderr 会由 Electron 以
`[codex-runtime]` 前缀转发。不要通过启动 `codex app-server` 绕过错误。

### arm64/x86_64 架构不匹配

执行 `uname -m` 和 `file` 对照检查。当前脚本按宿主平台编译，不生成 Universal
包；应在目标架构构建，或另行设计并验证完整的 Cargo target、Electron target 和
签名流程后再发布。

## 11. 正式签名和发布前工作

当前 `package.json` 只配置 macOS 的 DMG/ZIP 目标和 runtime 二进制路径，没有提交
证书或 notarization 密钥。正式发布需要在受控 CI 中：

1. 准备 Developer ID Application 证书、钥匙串和 hardened runtime 所需权限。
2. 通过 Electron Builder 的签名配置或受保护环境变量提供证书，绝不把私钥提交到
   仓库。
3. 确保 `Contents/Resources/runtime/codex-desktop-runtime` 作为嵌套二进制被签名；
   `package.json` 的 `mac.binaries` 已声明该路径。
4. 使用 Apple notarization 服务上传 DMG/ZIP，完成 staple 后执行 `codesign`、
   `spctl` 和另一台干净 Mac 的安装启动测试。
5. 记录构建机架构、Electron 版本、runtime SHA-256、签名身份和公证票据。

在这些步骤完成并有目标机证据前，版本只能标记为本地开发验收包，不能宣称为已签名
的 macOS 发行版。
