import { describe, expect, it } from "vitest";
import type { ThreadSummary } from "../../shared/protocol";
import { reduceCoreEvent } from "./core-events";

function thread(): ThreadSummary {
  return {
    id: "thread-1",
    preview: "",
    name: null,
    cwd: "/tmp/project",
    createdAt: 1,
    updatedAt: 1,
    turns: [{ id: "turn-1", status: "inProgress", items: [] }],
  };
}

describe("reduceCoreEvent", () => {
  it("appends streamed agent message deltas to one item", () => {
    const first = reduceCoreEvent(thread(), {
      id: "event-1",
      msg: {
        type: "agent_message_content_delta",
        turn_id: "turn-1",
        item_id: "agent-1",
        delta: "Hello",
      },
    }).thread;
    const second = reduceCoreEvent(first, {
      id: "event-2",
      msg: {
        type: "agent_message_content_delta",
        turn_id: "turn-1",
        item_id: "agent-1",
        delta: " world",
      },
    }).thread;

    expect(second.turns?.[0].items).toEqual([
      { type: "agentMessage", id: "agent-1", text: "Hello world" },
    ]);
  });

  it("decodes command output chunks", () => {
    const reduced = reduceCoreEvent(thread(), {
      id: "event-1",
      msg: {
        type: "exec_command_output_delta",
        call_id: "command-1",
        chunk: btoa("line one\n"),
      },
    }).thread;

    expect(reduced.turns?.[0].items[0]).toMatchObject({
      type: "commandExecution",
      id: "command-1",
      status: "inProgress",
      aggregatedOutput: "line one\n",
    });
  });

  it("surfaces command approvals with the native identifiers", () => {
    const reduced = reduceCoreEvent(thread(), {
      id: "event-1",
      msg: {
        type: "exec_approval_request",
        call_id: "call-1",
        turn_id: "turn-1",
        command: ["git", "status", "--short"],
        reason: "Inspect the working tree",
      },
    });

    expect(reduced.approval).toEqual({
      id: "call-1",
      threadId: "thread-1",
      turnId: "turn-1",
      kind: "command",
      title: "Run this command?",
      command: "git status --short",
      reason: "Inspect the working tree",
      params: expect.any(Object),
    });
  });
});
