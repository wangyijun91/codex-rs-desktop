use std::sync::Arc;

use codex_core_api::CodexThread;
use codex_core_api::EventMsg;
use tokio::sync::mpsc;

use crate::protocol::RuntimeMessage;

pub(crate) fn spawn(
    thread_id: String,
    thread: Arc<CodexThread>,
    output: mpsc::UnboundedSender<RuntimeMessage>,
) {
    tokio::spawn(async move {
        loop {
            let event = match thread.next_event().await {
                Ok(event) => event,
                Err(error) => {
                    tracing::warn!(thread_id, %error, "desktop runtime event stream ended");
                    break;
                }
            };
            let should_stop = matches!(event.msg, EventMsg::ShutdownComplete);
            if output
                .send(RuntimeMessage::Event {
                    thread_id: thread_id.clone(),
                    event,
                })
                .is_err()
            {
                break;
            }
            if should_stop {
                break;
            }
        }
    });
}
