import { useEffect, useRef, useState, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Archive as ArchiveIcon,
  ExternalLink,
  FolderOpen,
  MoreHorizontal,
  Pencil,
  Share2,
  Trash2,
  X,
} from "lucide-react";
import { useAppStore } from "../state/app-store";
import { desktop } from "../lib/desktop";
import { Composer } from "./Composer";
import { IconButton } from "./IconButton";
import { ThreadItemView } from "./ThreadItems";

export function ThreadView() {
  const {
    activeThread,
    isSending,
    renameThread,
    archiveThread,
    deleteThread,
  } = useAppStore();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<"rename" | "archive" | "delete" | null>(null);
  const itemCount = activeThread?.turns?.reduce((count, turn) => count + turn.items.length, 0) ?? 0;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [itemCount]);

  useEffect(() => {
    setRenameOpen(false);
    setArchiveOpen(false);
    setDeleteOpen(false);
    setDialogError(null);
    setPendingAction(null);
  }, [activeThread?.id]);

  if (!activeThread) {
    return <div className="thread-loading"><span className="loading-ring" />Loading conversation…</div>;
  }

  const title = activeThread.name || activeThread.preview || "New conversation";
  const openRenameDialog = () => {
    setRenameValue(activeThread.name || title);
    setDialogError(null);
    setRenameOpen(true);
  };
  const submitRename = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!renameValue.trim()) {
      setDialogError("Conversation name cannot be empty.");
      return;
    }
    setPendingAction("rename");
    setDialogError(null);
    try {
      await renameThread(activeThread.id, renameValue);
      setRenameOpen(false);
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : String(error));
    } finally {
      setPendingAction(null);
    }
  };
  const runArchive = async () => {
    setPendingAction("archive");
    setDialogError(null);
    try {
      await archiveThread(activeThread.id);
      setArchiveOpen(false);
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : String(error));
    } finally {
      setPendingAction(null);
    }
  };
  const runDelete = async () => {
    setPendingAction("delete");
    setDialogError(null);
    try {
      await deleteThread(activeThread.id);
      setDeleteOpen(false);
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : String(error));
    } finally {
      setPendingAction(null);
    }
  };

  return (
    <main className="thread-view">
      <div className="content-header">
        <div className="thread-heading">
          <h1>{title}</h1>
          <span title={activeThread.cwd}>{activeThread.cwd.split(/[\\/]/).filter(Boolean).pop()}</span>
        </div>
        <div className="header-actions">
          <IconButton label="Open project" onClick={() => desktop.shell.openPath(activeThread.cwd)}><ExternalLink size={17} /></IconButton>
          <IconButton label="Reveal in file manager" onClick={() => desktop.shell.showItemInFolder(activeThread.cwd)}><FolderOpen size={17} /></IconButton>
          <IconButton label="Share conversation"><Share2 size={17} /></IconButton>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <IconButton label="More options"><MoreHorizontal size={19} /></IconButton>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="menu-content thread-options-menu" side="bottom" align="end" sideOffset={7}>
                <DropdownMenu.Item className="menu-item thread-option" onSelect={openRenameDialog}>
                  <Pencil size={15} /><span>Rename</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  className="menu-item thread-option"
                  disabled={isSending || pendingAction !== null}
                  onSelect={() => {
                    setDialogError(null);
                    setArchiveOpen(true);
                  }}
                >
                  <ArchiveIcon size={15} /><span>Archive</span>
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="menu-separator" />
                <DropdownMenu.Item
                  className="menu-item thread-option thread-option--danger"
                  disabled={isSending || pendingAction !== null}
                  onSelect={() => {
                    setDialogError(null);
                    setDeleteOpen(true);
                  }}
                >
                  <Trash2 size={15} /><span>Delete</span>
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </div>
      <div className="thread-scroll" ref={scrollRef}>
        <div className="thread-content">
          {activeThread.turns?.flatMap((turn) =>
            turn.items.map((item) => <ThreadItemView item={item} key={`${turn.id}:${item.id ?? item.type}`} />),
          )}
          {isSending && <div className="working-indicator"><span className="loading-ring" />Working</div>}
          {!activeThread.turns?.length && <div className="empty-thread">Start a conversation in this project.</div>}
        </div>
      </div>
      <Composer />
      <Dialog.Root open={renameOpen} onOpenChange={(open) => pendingAction !== "rename" && setRenameOpen(open)}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog-content thread-lifecycle-dialog">
            <div className="dialog-heading">
              <div>
                <Dialog.Title>Rename conversation</Dialog.Title>
                <Dialog.Description>Choose a name for this conversation.</Dialog.Description>
              </div>
              <Dialog.Close asChild><IconButton label="Close" disabled={pendingAction === "rename"}><X size={17} /></IconButton></Dialog.Close>
            </div>
            <form onSubmit={submitRename}>
              <label className="form-field">
                <span>Name</span>
                <input
                  autoFocus
                  value={renameValue}
                  onChange={(event) => setRenameValue(event.target.value)}
                  aria-invalid={dialogError ? true : undefined}
                />
              </label>
              {dialogError && <div className="dialog-error" role="alert">{dialogError}</div>}
              <div className="dialog-actions">
                <Dialog.Close asChild><button type="button" className="secondary-button" disabled={pendingAction === "rename"}>Cancel</button></Dialog.Close>
                <button type="submit" className="primary-button" disabled={!renameValue.trim() || pendingAction === "rename"}>
                  {pendingAction === "rename" ? "Renaming…" : "Rename"}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root open={archiveOpen} onOpenChange={(open) => pendingAction !== "archive" && setArchiveOpen(open)}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog-content thread-lifecycle-dialog">
            <div className="dialog-heading">
              <div>
                <Dialog.Title>Archive conversation?</Dialog.Title>
                <Dialog.Description>This removes the conversation from Recents and moves it to Archived chats.</Dialog.Description>
              </div>
              <Dialog.Close asChild><IconButton label="Close" disabled={pendingAction === "archive"}><X size={17} /></IconButton></Dialog.Close>
            </div>
            {dialogError && <div className="dialog-error" role="alert">{dialogError}</div>}
            <div className="dialog-actions">
              <Dialog.Close asChild><button type="button" className="secondary-button" disabled={pendingAction === "archive"}>Cancel</button></Dialog.Close>
              <button type="button" className="primary-button" disabled={pendingAction === "archive"} onClick={() => void runArchive()}>
                {pendingAction === "archive" ? "Archiving…" : "Archive"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root open={deleteOpen} onOpenChange={(open) => pendingAction !== "delete" && setDeleteOpen(open)}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog-content thread-lifecycle-dialog">
            <div className="dialog-heading">
              <div>
                <Dialog.Title>Delete conversation?</Dialog.Title>
                <Dialog.Description>This permanently deletes the conversation and cannot be undone.</Dialog.Description>
              </div>
              <Dialog.Close asChild><IconButton label="Close" disabled={pendingAction === "delete"}><X size={17} /></IconButton></Dialog.Close>
            </div>
            {dialogError && <div className="dialog-error" role="alert">{dialogError}</div>}
            <div className="dialog-actions">
              <Dialog.Close asChild><button type="button" className="secondary-button" disabled={pendingAction === "delete"}>Cancel</button></Dialog.Close>
              <button type="button" className="danger-button" disabled={pendingAction === "delete"} onClick={() => void runDelete()}>
                {pendingAction === "delete" ? "Deleting…" : "Delete"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </main>
  );
}
