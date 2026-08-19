use codex_core_api::Event;
use serde::Deserialize;
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RuntimeRequest {
    pub id: u64,
    pub command: String,
    #[serde(default)]
    pub payload: Value,
}

#[derive(Debug, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum RuntimeMessage {
    Response {
        id: u64,
        ok: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        result: Option<Value>,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<RuntimeError>,
    },
    Event {
        thread_id: String,
        event: Event,
    },
}

#[derive(Debug, Serialize)]
pub(crate) struct RuntimeError {
    pub code: &'static str,
    pub message: String,
}

impl RuntimeMessage {
    pub(crate) fn success(id: u64, result: Value) -> Self {
        Self::Response {
            id,
            ok: true,
            result: Some(result),
            error: None,
        }
    }

    pub(crate) fn failure(id: u64, code: &'static str, error: impl std::fmt::Display) -> Self {
        Self::Response {
            id,
            ok: false,
            result: None,
            error: Some(RuntimeError {
                code,
                message: error.to_string(),
            }),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StartThreadPayload {
    pub cwd: String,
    pub model: Option<String>,
    pub reasoning_effort: Option<String>,
    pub approval_policy: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ResumeThreadPayload {
    pub thread_id: String,
    pub cwd: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RenameThreadPayload {
    pub thread_id: String,
    pub name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StartTurnPayload {
    pub thread_id: String,
    pub text: String,
    #[serde(default)]
    pub local_image_paths: Vec<PathBuf>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ThreadIdPayload {
    pub thread_id: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ListSkillsPayload {
    pub cwd: Option<String>,
    #[serde(default)]
    pub force_reload: bool,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ListPluginsPayload {
    pub cwd: Option<String>,
    #[serde(default)]
    pub force_reload: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ApprovalPayload {
    pub thread_id: String,
    pub approval_id: String,
    pub turn_id: Option<String>,
    pub decision: Value,
    pub kind: ApprovalKind,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ApprovalKind {
    Command,
    Patch,
}

#[cfg(test)]
#[path = "protocol_tests.rs"]
mod tests;
