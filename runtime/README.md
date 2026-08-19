# Codex Desktop runtime

`pnpm runtime:build` compiles `vendor/codex-rs/desktop-runtime` and places the
current platform binary in `runtime/bin`. Desktop packages include that binary
through `build.extraResources`.

The runtime links the vendored `codex-core` source directly. It does not spawn,
proxy, or communicate with `codex app-server`.
