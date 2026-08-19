#![recursion_limit = "256"]

mod catalog;
mod protocol;
mod runtime;
mod thread_events;

use codex_core_api::Arg0DispatchPaths;
use codex_core_api::arg0_dispatch_or_else;

fn main() -> anyhow::Result<()> {
    arg0_dispatch_or_else(run_main)
}

async fn run_main(arg0_paths: Arg0DispatchPaths) -> anyhow::Result<()> {
    runtime::run(arg0_paths).await
}
