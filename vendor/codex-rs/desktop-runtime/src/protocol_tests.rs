use super::ApprovalKind;
use super::RuntimeMessage;
use super::RuntimeRequest;
use codex_core_api::Event;
use codex_core_api::EventMsg;

#[test]
fn parses_runtime_request_payload() {
    let request: RuntimeRequest = serde_json::from_str(
        r#"{"id":7,"command":"approval.resolve","payload":{"kind":"command"}}"#,
    )
    .expect("request should parse");

    assert_eq!(request.id, 7);
    assert_eq!(request.command, "approval.resolve");
    assert_eq!(request.payload["kind"], "command");
}

#[test]
fn approval_kind_uses_camel_case_wire_values() {
    let kind: ApprovalKind = serde_json::from_str(r#""patch""#).expect("kind should parse");
    assert!(matches!(kind, ApprovalKind::Patch));
}

#[test]
fn event_message_uses_camel_case_fields() {
    let message = RuntimeMessage::Event {
        thread_id: "thread-1".to_string(),
        event: Event {
            id: "event-1".to_string(),
            msg: EventMsg::ShutdownComplete,
        },
    };

    let value = serde_json::to_value(message).expect("event should serialize");
    assert_eq!(value["kind"], "event");
    assert_eq!(value["threadId"], "thread-1");
    assert!(value.get("thread_id").is_none());
}

#[test]
fn start_turn_payload_keeps_images_optional_for_text_only_clients() {
    let payload: super::StartTurnPayload =
        serde_json::from_str(r#"{"threadId":"thread-1","text":"hello"}"#)
            .expect("text-only payload should parse");

    assert_eq!(payload.thread_id, "thread-1");
    assert_eq!(payload.text, "hello");
    assert!(payload.local_image_paths.is_empty());
}

#[test]
fn start_turn_payload_decodes_local_image_paths() {
    let payload: super::StartTurnPayload = serde_json::from_str(
        r#"{"threadId":"thread-1","text":"describe","localImagePaths":["/tmp/one.PNG","C:\\tmp\\two.webp"]}"#,
    )
    .expect("image payload should parse");

    assert_eq!(payload.local_image_paths.len(), 2);
    assert_eq!(
        payload.local_image_paths[0].to_string_lossy(),
        "/tmp/one.PNG"
    );
}

#[test]
fn rename_thread_payload_uses_camel_case_fields() {
    let payload: super::RenameThreadPayload = serde_json::from_str(
        r#"{"threadId":"11111111-1111-4111-8111-111111111111","name":"New name"}"#,
    )
    .expect("rename payload should parse");

    assert_eq!(payload.thread_id, "11111111-1111-4111-8111-111111111111");
    assert_eq!(payload.name, "New name");
}
