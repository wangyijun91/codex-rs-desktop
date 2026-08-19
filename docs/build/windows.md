# Windows 编译、构建与安装指南

本文说明如何在 Windows 主机上编译本项目的 Rust runtime，并生成 Electron 目录
包、NSIS 安装器和 ZIP。命令示例使用 PowerShell，仓库根目录是当前目录。

## 1. 当前状态和边界

- 源码和 Electron Builder 已配置 Windows 原生目标。`pnpm runtime:build` 在
  Windows 上编译并复制 `runtime/bin/codex-desktop-runtime.exe`。
- GitHub Actions 的 `windows-2022` job 已执行依赖安装、TypeScript 检查、Vitest、
  Rust check 和 `pnpm build`，并上传 `release/*`。CI 尚未执行安装器安装/卸载、
  packaged runtime handshake、真实线程回归、Windows Defender/SmartScreen 评估或
  代码签名验证。
- 当前仓库没有 Windows 代码签名证书配置。未签名 NSIS/ZIP 可能触发 SmartScreen，
  这不是 runtime 编译失败的证据。
- `scripts/build-runtime.mjs` 不传 Cargo `--target`，只生成构建机本机架构的二进制。
  推荐在目标 Windows x64 主机或 Windows CI 上构建。不能从 macOS 直接得到可依赖的
  原生 `.exe`：即使 Electron Builder 能生成跨平台目录，项目的 Rust runtime、
  MSVC 链接器和最终安装器仍需要 Windows 构建环境验证。
- packaged 应用只使用 `resources/runtime/codex-desktop-runtime.exe`。开发环境的
  `CODEX_DESKTOP_RUNTIME_PATH` 不会覆盖已打包应用，也不应把 `codex app-server`
  作为替代进程加入安装包。

项目没有自定义 Windows 最低版本声明；正式发布前应按 Electron 37.3.1 的支持矩阵、
Windows 更新级别和实际目标机完成安装与启动回归。CI 的参考系统为 Windows Server
2022 runner。

## 2. 版本和构建主机要求

| 项目 | 项目锁定或参考值 |
| --- | --- |
| Windows | 建议 Windows 10/11 x64；CI 使用 `windows-2022` |
| Node.js | 22.x |
| pnpm | 11.21.0（`package.json` 的 `packageManager`） |
| Rust | 1.95.0（`vendor/codex-rs/rust-toolchain.toml`） |
| Rust host | 推荐 `x86_64-pc-windows-msvc` |
| Electron | 37.3.1 |
| electron-builder | 26.x（当前依赖为 `^26.0.12`） |

准备以下系统组件：

- Git for Windows；
- Node.js 22 和 Corepack；
- Rustup，并选择 MSVC toolchain；
- Visual Studio 2022 Build Tools 或 Visual Studio，勾选“Desktop development with
  C++”、MSVC、Windows SDK 和 C++ 构建工具；
- 可访问 npm/pnpm registry、Cargo registry 的网络，或组织配置的镜像；
- 至少 20 GiB 可用空间。`vendor/codex-rs/target` 是可再生的 Cargo 缓存，首次
  release 构建可能占用十几 GiB。

在 PowerShell 中确认架构和版本：

```powershell
node --version          # 期望 v22.x
corepack --version
rustc --version
cargo --version
$env:PROCESSOR_ARCHITECTURE
rustc -vV               # 检查 host 是否为 x86_64-pc-windows-msvc
```

若没有固定的 Rust toolchain：

```powershell
rustup toolchain install 1.95.0 --profile minimal
rustup component add rustfmt clippy rust-src --toolchain 1.95.0-x86_64-pc-windows-msvc
```

在普通 PowerShell 中找不到 `link.exe` 时，改用“Developer PowerShell for VS 2022”
或先运行对应的 `VsDevCmd.bat`，使 MSVC 和 Windows SDK 环境变量生效。

## 3. 获取源码和安装依赖

```powershell
Set-Location 'C:\path\to\codex-rs-desktop'
corepack enable
corepack prepare pnpm@11.21.0 --activate
pnpm --version
pnpm install --frozen-lockfile
```

为 vendored Rust workspace 设置目录级 toolchain：

```powershell
Set-Location vendor\codex-rs
rustup override set 1.95.0
rustup show active-toolchain
Set-Location ..\..
```

`--frozen-lockfile` 要求 `pnpm-lock.yaml` 与 `package.json` 一致。遇到安装错误时，
先核对 Node/pnpm 版本和代理证书，再重试；不要删除锁文件或无意更新依赖。

## 4. 检查源码和编译 runtime

构建前执行：

```powershell
pnpm typecheck
pnpm test
pnpm runtime:check
pnpm check
```

`pnpm check` 已包含前三项的核心检查。可选 ESLint：

```powershell
pnpm lint
```

编译当前 Windows 架构的 release runtime：

```powershell
pnpm runtime:build
```

该命令执行 Cargo locked release build，然后将
`vendor\codex-rs\target\release\codex-desktop-runtime.exe` 复制到：

```text
runtime\bin\codex-desktop-runtime.exe
```

调试构建可执行：

```powershell
node scripts/build-runtime.mjs --debug
```

检查文件、哈希和最小 JSONL 握手：

```powershell
Get-ChildItem runtime\bin
Get-Item runtime\bin\codex-desktop-runtime.exe | Format-List FullName,Length,LastWriteTime
Get-FileHash runtime\bin\codex-desktop-runtime.exe -Algorithm SHA256

$testHome = Join-Path $env:TEMP ('codex-desktop-home-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $testHome | Out-Null
$env:CODEX_HOME = $testHome
$request = '{"id":1,"command":"runtime.initialize","payload":{}}'
$request | & .\runtime\bin\codex-desktop-runtime.exe
Remove-Item Env:CODEX_HOME -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $testHome -Recurse -Force
```

如果需要重复上述握手，在同一个 PowerShell 进程重新创建并设置隔离目录：

```powershell
$testHome = Join-Path $env:TEMP ('codex-desktop-home-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $testHome | Out-Null
$env:CODEX_HOME = $testHome
$request | & .\runtime\bin\codex-desktop-runtime.exe
Remove-Item Env:CODEX_HOME -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $testHome -Recurse -Force
```

响应应为包含版本、`codexHome`、平台和架构的 JSON。它只证明 runtime 能初始化，
不代表登录、网络模型调用、审批或线程生命周期已经通过。

## 5. 前端和 Electron 打包

只生成前端和 Electron bundle：

```powershell
pnpm build:frontend
```

推荐的完整目录包流程：

```powershell
pnpm build:dir
```

生成 NSIS 安装器和 ZIP：

```powershell
pnpm build
```

`pnpm build` 依次执行 release runtime 编译、前端构建、打包输入验证和
Electron Builder。`pnpm package` 本身不会重新编译 Rust runtime，只验证
`runtime\bin\codex-desktop-runtime.exe` 已存在；需要刷新 runtime 时必须使用
`pnpm build` 或 `pnpm build:dir`。

默认输出目录是 `release\`，典型内容包括：

```text
release\win-unpacked\                       # --dir 目录包
release\Codex Desktop Setup 0.1.0.exe       # NSIS 安装器，文件名可能变化
release\Codex Desktop 0.1.0.zip             # ZIP，文件名可能变化
```

实际文件名以当前版本和 Electron Builder 输出为准：

```powershell
Get-ChildItem release -Recurse -File |
  Select-Object FullName,Length,LastWriteTime
```

### 5.1 控制或清理 Cargo 缓存

默认缓存为 `vendor\codex-rs\target`。可以把它移到专用磁盘：

```powershell
$env:CARGO_TARGET_DIR = 'D:\build-cache\codex-rs-target'
pnpm runtime:build
Remove-Item Env:CARGO_TARGET_DIR
```

只清理 Rust workspace 的可再生缓存：

```powershell
cargo clean --manifest-path vendor\codex-rs\Cargo.toml
```

也可以在确认路径后删除 `vendor\codex-rs\target`。清理后第一次
`pnpm runtime:check` 或 `pnpm build` 会重新编译所有依赖，可能花费较长时间和大量
磁盘；不要删除 `vendor\codex-rs` 源码或 `runtime\bin` 中仍需打包的二进制。

## 6. 检查目录包中的 bundled runtime

先确认目录包路径：

```powershell
$appDir = (Get-ChildItem release -Directory -Recurse |
  Where-Object { $_.Name -eq 'win-unpacked' } |
  Select-Object -First 1).FullName
$appDir
```

检查 Electron 主包、runtime 和许可证：

```powershell
Test-Path (Join-Path $appDir 'resources\app.asar')
$runtimePath = Join-Path $appDir 'resources\runtime\codex-desktop-runtime.exe'
$licensePath = Join-Path $appDir 'resources\licenses\CODEX-LICENSE'
$noticePath = Join-Path $appDir 'resources\licenses\CODEX-NOTICE'
Get-Item $runtimePath,$licensePath,$noticePath |
  Select-Object FullName,Length
Get-FileHash $runtimePath -Algorithm SHA256
```

`after-pack.mjs` 会强制检查 `resources\app.asar`、runtime、许可证和声明，并把
Electron 的顶层 `LICENSE` 规范化为 `LICENSE.electron.txt`。目录包中的 runtime
必须是 Windows `.exe`，不能复用 macOS Mach-O 或 Linux ELF 文件。

可检查当前文件是否有 Authenticode 签名：

```powershell
Get-AuthenticodeSignature $runtimePath | Format-List Status,SignerCertificate,Path
Get-AuthenticodeSignature (Get-ChildItem release -Filter '*.exe' -File |
  Select-Object -First 1).FullName |
  Format-List Status,SignerCertificate,Path
```

当前仓库没有证书，`Status` 为 `NotSigned` 是预期结果。

## 7. 安装和启动

### 7.1 NSIS 安装器

双击 `release\*Setup*.exe`，按安装器提示选择用户级或系统级安装位置。安装位置
需要写权限；系统级安装可能要求管理员确认。安装完成后从开始菜单启动
“Codex Desktop”。也可以在 PowerShell 中启动安装器以观察错误：

```powershell
Start-Process -FilePath (Get-ChildItem release -Filter '*Setup*.exe' -File |
  Select-Object -First 1).FullName -Wait
```

未签名安装器可能显示 Windows Defender SmartScreen 警告。只有在确认文件来源、
哈希和构建记录可信时才选择继续；正式分发应使用组织的代码签名证书。

### 7.2 ZIP 目录包

ZIP 适合内部验收或没有安装器权限的环境：

```powershell
$zip = Get-ChildItem release -Filter '*.zip' -File | Select-Object -First 1
$installDir = Join-Path $env:LOCALAPPDATA 'Codex Desktop'
New-Item -ItemType Directory -Path $installDir -Force | Out-Null
Expand-Archive -LiteralPath $zip.FullName -DestinationPath $installDir -Force
```

解压后找到 `Codex Desktop.exe` 并运行。若 ZIP 顶层包含一个版本目录，应把
`$appDir` 对应的目录作为实际应用目录，而不是只复制一个可执行文件；Electron
资源和 bundled runtime 必须保持相对路径。

### 7.3 开发模式

```powershell
pnpm dev
```

`pnpm dev` 会先构建 release runtime，再启动 Vite 和 Electron。开发模式默认使用
`runtime\bin\codex-desktop-runtime.exe`，仅在未打包时接受 override：

```powershell
$env:CODEX_DESKTOP_RUNTIME_PATH = (Resolve-Path '.\runtime\bin\codex-desktop-runtime.exe').Path
pnpm dev
Remove-Item Env:CODEX_DESKTOP_RUNTIME_PATH -ErrorAction SilentlyContinue
```

`pnpm dev:ui` 只运行浏览器 UI mock，不启动 Rust runtime，不能用于 Windows 原生
文件选择器、认证、线程持久化或进程验证。

## 8. 安装后的验收清单

使用隔离的 Codex home 进行测试，避免污染真实用户配置：

```powershell
$isolatedHome = Join-Path $env:TEMP ('codex-desktop-e2e-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $isolatedHome | Out-Null
$env:CODEX_HOME = $isolatedHome
```

在已安装的应用中逐项确认：

- 应用窗口可以打开，runtime 状态从 connecting 变为 connected，`runtime.initialize`
  返回 Windows 和当前架构。
- 选择可写工作目录，创建线程、发送文本、接收流式事件、停止 turn，并正常退出。
- 恢复、重命名、归档和删除线程，再重启应用确认持久化状态。
- 添加受支持的本地图片，确认 Windows 路径分隔符和图片权限处理正确。
- 触发 command/patch approval，验证允许、拒绝和 session 级决定。
- 把 `CODEX_DESKTOP_RUNTIME_PATH` 设为不存在的路径后启动已打包应用，确认它仍从
  `resources\runtime\` 启动 bundled runtime；这个变量只应影响开发模式。
- 检查安装器创建的快捷方式、卸载入口和应用退出后没有遗留 runtime 子进程。
- 检查 runtime 哈希、许可证文件、`app.asar` 和安装目录内的相对路径。

清理测试环境变量和临时目录：

```powershell
Remove-Item Env:CODEX_HOME -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $isolatedHome -Recurse -Force
```

如果测试需要真实账号或网络模型，请另行准备测试账户；不要把凭据写入构建日志。

## 9. 卸载和用户数据

NSIS 安装通常会在“设置 > 应用 > 已安装的应用”以及开始菜单提供卸载入口。也可以
运行安装目录中的 `Uninstall Codex Desktop.exe`（实际文件名以安装器版本为准）。
卸载后重新启动或检查安装目录已被移除。

ZIP 目录包没有卸载器，退出应用后删除整个解压目录：

```powershell
Remove-Item -LiteralPath (Join-Path $env:LOCALAPPDATA 'Codex Desktop') -Recurse -Force
```

卸载应用不会自动删除 `%USERPROFILE%\.codex` 或显式设置的 `CODEX_HOME`；其中可能
包含认证、配置和线程数据。只有明确要清除本地数据时才手动删除，并先备份需要保留
的内容。不要把 `resources\runtime` 单独删除后继续运行应用。

## 10. 常见故障排查

### `link.exe`、MSVC 或 Windows SDK 找不到

在 Visual Studio Installer 中补齐“Desktop development with C++”、MSVC 和 Windows
SDK，然后使用 Developer PowerShell 重开终端。执行 `where.exe link`、`rustc -vV`
确认工具链为 `x86_64-pc-windows-msvc`。不要用 GNU toolchain 生成一个未经测试的
替代包。

### `pnpm` 命令不可用或版本不对

执行 `corepack enable`、`corepack prepare pnpm@11.21.0 --activate`，重新打开终端
后确认 `pnpm --version`。如果 PowerShell 的脚本执行策略阻止 shim，优先使用组织
批准的 `pnpm.cmd` 或 Developer PowerShell 解决，不要修改机器级安全策略来绕过构建
错误。

### runtime missing / `.exe` 不存在

执行 `pnpm runtime:build`，检查 `runtime\bin\codex-desktop-runtime.exe`。打包后
检查 `resources\runtime\codex-desktop-runtime.exe`，并确认 `pnpm package` 没有复用
旧的 `runtime/bin`。macOS/Linux 产物不能放到 Windows 目录。

### 应用启动后 runtime 初始化失败

先用隔离 `CODEX_HOME` 重试，检查用户目录、工作目录、认证文件和网络权限。可从
PowerShell 直接启动目录包中的 `Codex Desktop.exe` 并观察主进程输出；runtime 的
stderr 会由 Electron 以 `[codex-runtime]` 前缀记录。不要通过启动 `codex app-server`
替换产品 runtime。

### SmartScreen 或杀毒软件拦截

本项目当前没有 Authenticode 签名，内部测试包出现警告是预期风险。核对发布目录、
SHA-256 和构建来源后再放行；正式渠道应使用 EV/组织代码签名、时间戳和发布扫描，
并记录安全软件误报处理结果。

### 路径、权限或长路径问题

优先把仓库和解压目录放在较短、可写的本地路径，避免把应用放在只读网络盘。测试
包含空格、非 ASCII 和不同盘符的工作目录；runtime 会以 Electron 用户 home 为
工作目录。不要把安装目录中的 `app.asar` 解开后只复制单个 JS 文件运行。

### x64/ARM64 架构不匹配

执行：

```powershell
rustc -vV
Get-ComputerInfo -Property CsSystemType
```

当前构建没有显式 Cargo target 矩阵，优先在目标架构主机编译。仅改变 Electron
Builder 的 `--win` 或 `--x64` 参数并不能保证 Rust runtime、原生依赖和签名都匹配。

## 11. 正式签名和发布前工作

`package.json` 只声明 Windows 的 `nsis` 和 `zip` 目标，没有证书、时间戳或签名密钥。
正式发布需要在受控 Windows CI 中：

1. 准备代码签名证书和安全存储，私钥不得进入仓库或构建日志。
2. 按 electron-builder 的 Windows 签名配置向构建环境提供证书、密码和时间戳服务。
3. 对安装器、应用可执行文件和随包的 `codex-desktop-runtime.exe` 检查
   Authenticode 链及时间戳。
4. 在干净的 Windows 10/11 x64 虚拟机上安装、启动、升级、卸载，并验证 Defender、
   SmartScreen、快捷方式和数据保留策略。
5. 记录构建机版本、Rust/Electron 版本、runtime SHA-256、签名证书指纹和安装器
   产物，随后再上传发布渠道。

在签名、安装和真实 runtime 回归均有证据前，版本只能标记为 CI/内部验收产物，不能
宣称为已认证的 Windows 发行版。
