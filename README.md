# Codex Desktop

Cross-platform Electron desktop client backed by a bundled Rust runtime built
from the vendored open-source `codex-rs` workspace.

## Architecture

The Electron main process launches `codex-desktop-runtime` as a private child
process and exchanges newline-delimited JSON over stdin/stdout. The runtime
links `codex-core` and `codex-protocol` directly from `vendor/codex-rs`.

There is no `codex app-server` process, proxy, or app-server protocol boundary.
Packaged applications always use the runtime shipped in their resources. The
`CODEX_DESKTOP_RUNTIME_PATH` override exists only for local development and
diagnostics.

## Prerequisites

- Node.js 22
- pnpm 11.21.0
- Rust 1.95.0 (also pinned by `vendor/codex-rs/rust-toolchain.toml`)
- Native Electron Builder prerequisites for the host platform

Build installers on their target operating system. The Rust runtime and the
Electron package are both native artifacts, so a normal build does not produce
installers for a different operating system.

## Development

```sh
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` first builds the debug-independent release runtime and then starts
Vite and Electron. For renderer-only work, `pnpm dev:ui` uses the browser mock
without starting the Rust process.

Useful checks:

```sh
pnpm typecheck
pnpm test
pnpm runtime:check
pnpm check
```

## Packaging

```sh
pnpm build
```

The unified build performs these steps in order:

1. Compile `vendor/codex-rs/desktop-runtime` with Cargo in release mode.
2. Copy only `codex-desktop-runtime` (or its Windows `.exe`) to `runtime/bin`.
3. Type-check and build the renderer, Electron main process, and preload bridge.
4. Verify all package inputs, then create the native installer in `release/`.

Use `pnpm build:dir` for an unpacked application. CI runs the same build on
macOS, Linux, and Windows. The upstream Codex license and notice are included
under the packaged application's `resources/licenses` directory.

Detailed platform-specific build, installation, troubleshooting, and acceptance
steps are in [`docs/build/`](docs/build/). The UOS Desktop 1070 amd64 guide is
explicitly a target-platform validation procedure: the current repository has
the Linux x86_64 source path, but does not yet claim UOS certification without
native build and runtime evidence.
