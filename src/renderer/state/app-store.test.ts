import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ThreadSummary } from "../../shared/protocol";

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
}));

vi.mock("../lib/desktop", () => ({
  desktop: {
    runtime: {
      connect: vi.fn(),
      disconnect: vi.fn(),
      request: mocks.request,
      onEvent: vi.fn(() => () => {}),
      onStatus: vi.fn(() => () => {}),
    },
    shell: {
      selectDirectory: vi.fn(),
    },
  },
}));

import { useAppStore } from "./app-store";

function activeThread(): ThreadSummary {
  return {
    id: "thread-1",
    preview: "",
    name: null,
    cwd: "/tmp/project",
    createdAt: 1,
    updatedAt: 1,
    turns: [],
  };
}

beforeEach(() => {
  mocks.request.mockReset();
  const thread = activeThread();
  useAppStore.setState({
    activeThread: thread,
    threads: [thread],
    cwd: thread.cwd,
    isSending: false,
    view: { type: "thread", threadId: thread.id },
    history: [{ type: "new" }, { type: "thread", threadId: thread.id }],
    historyIndex: 1,
    notice: null,
    approval: null,
  });
});

describe("sendMessage", () => {
  it("passes local images to turn.start and mirrors them in the optimistic turn", async () => {
    mocks.request.mockResolvedValue({ turnId: "turn-1" });

    await useAppStore.getState().sendMessage("  describe these  ", [
      "/tmp/one.PNG",
      "/tmp/notes.txt",
      "/tmp/one.PNG",
      "C:\\tmp\\two.webp",
    ]);

    expect(mocks.request).toHaveBeenCalledWith("turn.start", {
      threadId: "thread-1",
      text: "describe these",
      localImagePaths: ["/tmp/one.PNG", "C:\\tmp\\two.webp"],
    });
    expect(useAppStore.getState().activeThread?.turns?.[0].items[0]).toEqual({
      type: "userMessage",
      id: "turn-1:user",
      content: [
        { type: "localImage", path: "/tmp/one.PNG" },
        { type: "localImage", path: "C:\\tmp\\two.webp" },
        { type: "text", text: "describe these" },
      ],
    });
  });

  it("keeps text-only turns compatible and permits image-only turns", async () => {
    mocks.request
      .mockResolvedValueOnce({ turnId: "turn-text" })
      .mockResolvedValueOnce({ turnId: "turn-image" });

    await useAppStore.getState().sendMessage("hello");
    useAppStore.setState({ isSending: false });
    await useAppStore.getState().sendMessage("", ["/tmp/screenshot.png"]);

    expect(mocks.request).toHaveBeenNthCalledWith(1, "turn.start", {
      threadId: "thread-1",
      text: "hello",
      localImagePaths: [],
    });
    expect(mocks.request).toHaveBeenNthCalledWith(2, "turn.start", {
      threadId: "thread-1",
      text: "",
      localImagePaths: ["/tmp/screenshot.png"],
    });
  });
});

describe("thread lifecycle", () => {
  it("renames the persisted thread and both local projections", async () => {
    mocks.request.mockResolvedValue({ name: "Release notes" });

    await useAppStore.getState().renameThread("thread-1", "  Release notes  ");

    expect(mocks.request).toHaveBeenCalledWith("thread.rename", {
      threadId: "thread-1",
      name: "Release notes",
    });
    expect(useAppStore.getState().threads[0].name).toBe("Release notes");
    expect(useAppStore.getState().activeThread?.name).toBe("Release notes");
  });

  it("archives the active thread and removes invalid navigation entries", async () => {
    const child = { ...activeThread(), id: "thread-child" };
    useAppStore.setState((state) => ({ threads: [...state.threads, child] }));
    mocks.request.mockResolvedValue({ archivedThreadIds: ["thread-child", "thread-1"] });

    await useAppStore.getState().archiveThread("thread-1");

    expect(mocks.request).toHaveBeenCalledWith("thread.archive", { threadId: "thread-1" });
    expect(useAppStore.getState()).toMatchObject({
      threads: [],
      activeThread: null,
      view: { type: "new" },
      history: [{ type: "new" }],
      historyIndex: 0,
    });
  });

  it("deletes an inactive thread without disturbing the current thread", async () => {
    const current = { ...activeThread(), id: "thread-current" };
    useAppStore.setState({
      threads: [activeThread(), current],
      activeThread: current,
      view: { type: "thread", threadId: current.id },
      history: [
        { type: "new" },
        { type: "thread", threadId: "thread-1" },
        { type: "thread", threadId: current.id },
      ],
      historyIndex: 2,
    });
    mocks.request.mockResolvedValue({ deletedThreadIds: ["thread-1"] });

    await useAppStore.getState().deleteThread("thread-1");

    expect(mocks.request).toHaveBeenCalledWith("thread.delete", { threadId: "thread-1" });
    expect(useAppStore.getState().threads.map((thread) => thread.id)).toEqual(["thread-current"]);
    expect(useAppStore.getState().activeThread?.id).toBe("thread-current");
    expect(useAppStore.getState().history).toEqual([
      { type: "new" },
      { type: "thread", threadId: "thread-current" },
    ]);
    expect(useAppStore.getState().historyIndex).toBe(1);
  });
});
