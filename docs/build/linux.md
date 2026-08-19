# Linux 编译、构建与安装指南

本文说明如何在 Linux 主机上从当前源码构建 Codex Desktop 的原生 runtime、未解包目录包以及 AppImage/DEB 安装包。命令以仓库根目录为当前目录，适用于 x86_64（amd64）和 aarch64 等与构建主机相同的 Linux 架构。

## 1. 当前状态与边界

- 当前 CI 的 Linux 构建基线是 Ubuntu 22.04（见 .github/workflows/build.yml）。这证明了构建链路已配置，但不等于所有发行版都已完成运行和安装验证。
- package.json 配置的 Linux 目标是 AppImage 和 deb。pnpm build:dir 产生未解包目录包，便于先验证文件和 runtime。
- 正常构建是原生构建：Rust ELF、Electron 和安装器应在目标 Linux 架构或 ABI 等价环境生成。macOS/Windows 上不能把本机产物直接当作 Linux 发行版安装包。
- runtime 是直接链接 vendored codex-rs/codex-core 的自有进程，通过 Electron 主进程的 JSONL stdin/stdout 通信；不会启动或代理 codex app-server。
- 当前工作区没有在每一种 Linux 发行版、Wayland/X11 组合或 UOS 1070 上做实机验收。UOS 的单独步骤和未验证项见 UOS 1070 amd64 指南。

## 2. 前置条件

### 2.1 工具链版本

建议固定到仓库已验证的版本：

| 组件 | 版本/要求 |
| --- | --- |
| Node.js | 22.x |
| pnpm | 11.21.0（package.json 的 packageManager） |
| Rust | 1.95.0；vendor/codex-rs/rust-toolchain.toml 还声明 rustfmt、clippy、rust-src |
| Electron | 37.3.1（由 lockfile 安装） |
| electron-builder | 26.x（由 lockfile 安装） |
| Cargo 网络 | 首次构建需要访问 crates.io，或准备好可用的 Cargo registry 镜像/缓存 |

pnpm-lock.yaml 和 vendor/codex-rs/Cargo.lock 必须与源码一起使用。不要在发布构建中执行会改写 lockfile 的普通 pnpm install 或 cargo update。

### 2.2 操作系统与原生依赖

在 Ubuntu/Debian 类系统上，可先安装常见编译和 Electron 运行库。发行版的包名可能不同，应以目标发行版仓库为准：

~~~sh
sudo apt update
sudo apt install -y \
  ca-certificates curl git build-essential gcc g++ make pkg-config \
  python3 openssl libssl-dev \
  libgtk-3-0 libnss3 libasound2 libgbm1 libxss1 libxtst6 \
  libdrm2 libnotify4 libsecret-1-0 xdg-utils
~~~

Electron 37 在某些发行版还需要 libatk-bridge2.0-0、libatspi2.0-0、libxkbcommon0、libxcomposite1、libxdamage1、libxfixes3、libxrandr2 等库；启动失败时用 ldd 和系统包查询补齐，不要把另一台机器的 .so 文件复制到安装目录。

Codex 的 Linux 命令沙箱优先使用 bubblewrap，并在 helper 内施加 seccomp/no_new_privs；建议安装系统 bubblewrap：

~~~sh
sudo apt install -y bubblewrap
command -v bwrap
bwrap --version
~~~

当前 package.json 的 extraResources 只显式复制 codex-desktop-runtime 和许可证，没有声明 codex-resources/bwrap。因此不能假定每个安装包都带有独立的 bwrap；运行受限命令前必须检查系统 bwrap、user namespace 和内核策略。缺少这些能力时应记录为平台阻塞项，不要把 --no-sandbox 当作生产修复。

## 3. 获取源码和准备工具链

~~~sh
git clone <仓库地址> codex-rs-desktop
cd codex-rs-desktop

corepack enable
corepack prepare pnpm@11.21.0 --activate
node --version
pnpm --version

rustup toolchain install 1.95.0 --profile minimal
rustup component add rustfmt clippy rust-src --toolchain 1.95.0
rustup override set 1.95.0
rustc --version
cargo --version
~~~

如果系统没有 rustup，可按组织的工具链管理规范安装等效的 Rust 1.95.0。不要让系统旧版 Cargo 读取这个 workspace；rust-toolchain.toml 只在 rustup 可识别时自动生效。

记录构建机信息，便于以后比较 ABI：

~~~sh
uname -a
uname -m
cat /etc/os-release
ldd --version | head -n 1
getconf GNU_LIBC_VERSION
~~~

## 4. 安装 JavaScript 依赖

~~~sh
pnpm install --frozen-lockfile
~~~

如果 Electron 下载被代理或镜像阻断，先配置组织批准的 npm/Electron 镜像，再重试；不要把系统自带的 Electron 可执行文件覆盖 node_modules/electron/dist。安装完成后应能看到：

~~~sh
test -x node_modules/.bin/electron-builder
test -x node_modules/.bin/vite
test -x node_modules/.bin/tsc
~~~

## 5. 检查、测试和缓存

推荐在构建前执行完整检查：

~~~sh
pnpm typecheck
pnpm test
pnpm runtime:check
cargo fmt --package codex-desktop-runtime \
  --manifest-path vendor/codex-rs/Cargo.toml -- --check
~~~

pnpm check 是上述 TypeScript、Vitest 和 Cargo check 的组合：

~~~sh
pnpm check
~~~

Cargo 的 vendor/codex-rs/target 是可再生的编译缓存，不属于运行时或安装包。源码或依赖变更后需要释放磁盘时，可以定向清理：

~~~sh
cargo clean --manifest-path vendor/codex-rs/Cargo.toml
~~~

也可以把缓存放到有足够空间的专用盘（路径应为绝对路径）：

~~~sh
export CARGO_TARGET_DIR=/build-cache/codex-rs-target
~~~

scripts/build-runtime.mjs 会使用 CARGO_TARGET_DIR，并把最终二进制仍复制到仓库的 runtime/bin。清理后第一次 pnpm runtime:build 会重新编译大量依赖，耗时和磁盘占用都会暂时增加；不要在编译仍运行时删除 target。

## 6. 构建流程

### 6.1 单独构建 runtime

~~~sh
pnpm runtime:build
~~~

脚本执行 cargo build --locked -p codex-desktop-runtime --release，然后把当前平台的 ELF 复制到：

    runtime/bin/codex-desktop-runtime

检查它是当前 Linux 架构的可执行文件：

~~~sh
file runtime/bin/codex-desktop-runtime
test -x runtime/bin/codex-desktop-runtime
ldd runtime/bin/codex-desktop-runtime
~~~

ldd 输出中不应出现 not found。注意，runtime 的动态库依赖和 Electron 的动态库依赖是两组检查，二者都要通过。

### 6.2 构建前端和 Electron 主进程

~~~sh
pnpm build:frontend
~~~

这一步产生 dist/、dist-electron/。它不会重新编译 Rust runtime。

### 6.3 生成未解包目录包

~~~sh
pnpm build:dir
~~~

该命令会重新运行 runtime 构建、前端构建和 electron-builder --dir。常见目录为：

    release/linux-unpacked/

目录名和 Electron Builder 版本有关，请以 find release -maxdepth 2 -type d -print 为准。目录包适合先做启动、runtime handshake 和 sandbox 验证，不适合作为最终分发格式。

### 6.4 生成 AppImage 和 DEB

~~~sh
pnpm build
~~~

pnpm build 的顺序是：release runtime -> 前端/Electron bundle -> 包输入检查 -> electron-builder。输出位于 release/，通常包含一个 .AppImage 和一个 .deb，文件名会包含产品名、版本和架构；不要在脚本中硬编码具体文件名。

pnpm package 只验证已经存在的 dist/、dist-electron/ 和 runtime/bin 后打包。如果此前的 runtime 是旧架构或旧源码，单独运行 pnpm package 会把旧文件装入包；发布前使用完整的 pnpm build。

## 7. 构建产物检查

~~~sh
find release -maxdepth 2 -type f -print | sort
file runtime/bin/codex-desktop-runtime

unpacked_runtime="release/linux-unpacked/resources/runtime/codex-desktop-runtime"
if test -f "$unpacked_runtime"; then
  file "$unpacked_runtime"
  test -x "$unpacked_runtime"
  ldd "$unpacked_runtime"
fi
~~~

after-pack.mjs 会检查 resources/app.asar、resources/runtime/codex-desktop-runtime 以及许可证文件。如果该检查失败，先修复构建输入，不要手工把文件塞进安装包。

验证 DEB 的元数据和文件列表：

~~~sh
deb_path="$(find release -maxdepth 1 -type f -name '*.deb' -print -quit)"
test -n "$deb_path"
dpkg-deb -f "$deb_path" Package Version Architecture
dpkg-deb -c "$deb_path" | grep -E 'resources/(app.asar|runtime/codex-desktop-runtime|licenses/)'
~~~

验证 AppImage 的架构和可提取内容：

~~~sh
appimage_path="$(find release -maxdepth 1 -type f -name '*.AppImage' -print -quit)"
test -n "$appimage_path"
file "$appimage_path"
chmod +x "$appimage_path"
~~~

如果目标机没有 FUSE，可在临时目录使用 AppImage 自带的提取模式（具体参数取决于 AppImage runtime）：

~~~sh
"$appimage_path" --appimage-extract
find squashfs-root -path '*resources/runtime/codex-desktop-runtime' -type f -print
~~~

不要把 squashfs-root 当作正式安装目录，也不要因为 FUSE 缺失就关闭 Electron 或 Codex 的安全沙箱。

## 8. 开发启动和生产启动

开发模式会先编译 runtime，再启动 Vite/Electron：

~~~sh
pnpm dev
~~~

只做浏览器渲染器开发时可以使用：

~~~sh
pnpm dev:ui
~~~

它不会启动 Rust runtime，不能作为完整功能验收。

目录包启动方式取决于 electron-builder 的可执行文件名。先定位后启动：

~~~sh
find release/linux-unpacked -maxdepth 2 -type f -perm -111 -print
~~~

通常可执行文件在 release/linux-unpacked/codex-desktop。推荐用显式的隔离数据目录做首次验收：

~~~sh
test_home="$(mktemp -d)"
CODEX_HOME="$test_home" release/linux-unpacked/codex-desktop
~~~

退出应用后可检查 test_home 中的线程和状态数据，再按需删除该临时目录。不要在不确认路径的情况下对已有 ~/.codex 执行递归删除。

## 9. 安装

### 9.1 AppImage

AppImage 本身不写入系统包数据库，适合用户目录运行：

~~~sh
appimage_path="$(find release -maxdepth 1 -type f -name '*.AppImage' -print -quit)"
mkdir -p "$HOME/Applications"
cp "$appimage_path" "$HOME/Applications/Codex-Desktop.AppImage"
chmod +x "$HOME/Applications/Codex-Desktop.AppImage"
"$HOME/Applications/Codex-Desktop.AppImage"
~~~

桌面菜单集成需要 AppImageLauncher 或手工 .desktop 文件；本项目当前不生成发行版级桌面集成脚本。若系统拒绝挂载 AppImage，优先改用 DEB，或仅在临时目录使用 --appimage-extract-and-run 诊断。

卸载 AppImage 只需退出应用并删除该文件及用户自行创建的 .desktop 快捷方式；CODEX_HOME 中的登录信息和线程数据默认保留。

### 9.2 DEB

使用实际生成的文件路径安装，不要让 glob 意外匹配多个版本：

~~~sh
deb_path="$(find release -maxdepth 1 -type f -name '*.deb' -print -quit)"
test -n "$deb_path"
sudo apt install "$deb_path"
~~~

安装前可查看包名：

~~~sh
dpkg-deb -f "$deb_path" Package Version Architecture
~~~

安装后从桌面应用菜单启动最可靠。项目没有承诺安装一个名为 codex-desktop 的 CLI；若需要定位文件，用包数据库：

~~~sh
pkg_name="$(dpkg-deb -f "$deb_path" Package)"
dpkg -L "$pkg_name"
~~~

卸载应用（保留用户配置）：

~~~sh
sudo apt remove "$pkg_name"
~~~

如需同时清理系统级配置，可使用 sudo apt purge "$pkg_name"，但这不会自动删除用户目录中的 CODEX_HOME。只有在确认数据不再需要时，才手工移除对应的 CODEX_HOME 子目录。

## 10. Runtime 和安全沙箱验收

### 10.1 JSONL handshake

在不启动 Electron 的情况下，先确认 bundled runtime 能初始化：

~~~sh
runtime="release/linux-unpacked/resources/runtime/codex-desktop-runtime"
test -x "$runtime"
printf '%s\n' '{"id":1,"command":"runtime.initialize","payload":{}}' | "$runtime"
~~~

输出应包含一个成功响应，并报告 Linux 平台和架构。若只输出错误，保存完整 stderr/stdout 后再排查配置、动态库和 CODEX_HOME。

### 10.2 bwrap、namespace 和 Landlock

~~~sh
command -v bwrap || true
bwrap --version || true

if test -r /proc/sys/kernel/unprivileged_userns_clone; then
  cat /proc/sys/kernel/unprivileged_userns_clone
fi
if test -r /proc/sys/user/max_user_namespaces; then
  cat /proc/sys/user/max_user_namespaces
fi
uname -r
cat /sys/kernel/security/lsm 2>/dev/null || true
if test -r "/boot/config-$(uname -r)"; then
  grep -E 'CONFIG_(USER_NS|SECCOMP|SECCOMP_FILTER|SECURITY_LANDLOCK)' \
    "/boot/config-$(uname -r)" || true
fi
~~~

可用的最小 bwrap probe：

~~~sh
bwrap --unshare-user --unshare-net --ro-bind / / /bin/true
~~~

失败通常表示 user namespace、网络 namespace、容器策略或安全产品阻止了沙箱。内核配置和 LSM 列表只能辅助诊断，最终以应用内受限命令是否真正被隔离为准。应安装/配置发行版允许的 bubblewrap 并记录失败原因；不要为了让某个命令通过而永久使用 --no-sandbox 或放宽全盘权限。

### 10.3 功能回归顺序

在隔离 CODEX_HOME 下按以下顺序验证：

1. Electron 窗口可以启动，Renderer 资源没有 file:// 根路径错误。
2. runtime initialize 成功，应用显示正确的平台和架构。
3. 新建线程、发送一轮、接收流式事件，关闭后重新打开仍可恢复。
4. 目录选择、重命名、归档、删除和模型/Skills/Plugins 列表请求成功。
5. 触发需要审批的命令，确认审批事件可显示、允许和拒绝；确认 sandbox 拒绝不会被静默升级为全盘访问。
6. 在 AppImage 和 DEB 两种安装方式中至少各启动一次，并在重启后检查数据持久化。

## 11. 常见故障

| 现象 | 检查与处理 |
| --- | --- |
| GLIBC_x.y not found | 用 ldd --version 比较构建机/目标机；在目标机或更老的 ABI 环境重新编译，不要复制另一系统的 glibc。 |
| error while loading shared libraries | 分别对 Electron、runtime 执行 ldd，按发行版包名安装缺失库。 |
| Electron 窗口不出现 | 从终端启动并保存 stderr；检查 X11/Wayland 会话、GPU 驱动和 Electron 依赖。--disable-gpu 只能用于临时定位，不能作为发布参数。 |
| AppImage 报 FUSE/挂载错误 | 安装发行版 FUSE 支持，或优先使用 DEB；提取运行只用于诊断。 |
| sandbox 报 namespace/bwrap denied | 检查 bwrap、sysctl、容器/安全策略和 /proc；在目标平台修复能力后重试。不要关闭安全机制作为验收结果。 |
| runtime Permission denied | 检查 test -x runtime/bin/codex-desktop-runtime；从源码复制时保留可执行位。 |
| handshake 初始化失败 | 设置独立可写的 CODEX_HOME，检查网络/认证和配置文件权限；确认没有把 macOS/Windows runtime 放进 Linux 包。 |
| 打包缺少 runtime | 重新执行 pnpm runtime:build 或完整 pnpm build；pnpm package 不会替你编译缺失 runtime。 |
| 磁盘被 Cargo target 占满 | 停止正在运行的 Cargo 任务后执行 cargo clean --manifest-path vendor/codex-rs/Cargo.toml，并考虑 CARGO_TARGET_DIR。 |

## 12. Linux 发布前验收清单

- [ ] uname -m、file 和安装包架构一致。
- [ ] pnpm install --frozen-lockfile、pnpm check、pnpm build 在记录的主机上通过。
- [ ] runtime 的 ldd 无 not found，且资源包内 runtime 可执行。
- [ ] runtime.initialize、线程生命周期、流式事件和审批闭环通过。
- [ ] X11/Wayland 至少在目标桌面环境各验证一次，或明确记录未覆盖项。
- [ ] bwrap/user namespace/Landlock 能力已实测；失败时有平台阻塞记录。
- [ ] AppImage 可执行，DEB 可安装、启动和卸载；安装后重启仍可启动。
- [ ] CODEX_HOME 数据位置、权限和备份策略已向用户说明。
- [ ] 包含 resources/licenses/CODEX-LICENSE 和 CODEX-NOTICE，没有混入官方客户端编译产物。
- [ ] 正式发行版配置了 Linux 包签名、校验和、更新源和桌面入口（这些当前不由仓库自动完成）。
