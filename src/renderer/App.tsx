import { useEffect } from "react";
import { AlertCircle, X } from "lucide-react";
import { ApprovalDialog } from "./components/ApprovalDialog";
import {
  NewChatPage,
  PluginsPage,
  PullRequestsPage,
  ScheduledPage,
  SkillsPage,
} from "./components/Pages";
import { Sidebar } from "./components/Sidebar";
import { SettingsPage } from "./components/SettingsPage";
import { ThreadView } from "./components/ThreadView";
import { Titlebar } from "./components/Titlebar";
import { useAppStore } from "./state/app-store";

function CurrentPage() {
  const view = useAppStore((state) => state.view);
  switch (view.type) {
    case "thread":
      return <ThreadView />;
    case "pullRequests":
      return <PullRequestsPage />;
    case "scheduled":
      return <ScheduledPage />;
    case "plugins":
      return <PluginsPage />;
    case "skills":
      return <SkillsPage />;
    case "settings":
      return <SettingsPage />;
    default:
      return <NewChatPage />;
  }
}

export function App() {
  const initialize = useAppStore((state) => state.initialize);
  const initialized = useAppStore((state) => state.initialized);
  const connection = useAppStore((state) => state.connection);
  const notice = useAppStore((state) => state.notice);
  const dismissNotice = useAppStore((state) => state.dismissNotice);
  const newChat = useAppStore((state) => state.newChat);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  const view = useAppStore((state) => state.view);
  const settingsOpen = view.type === "settings";

  useEffect(() => {
    void initialize().catch(() => undefined);
  }, [initialize]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const modifier = event.metaKey || event.ctrlKey;
      if (modifier && event.key.toLowerCase() === "n") {
        event.preventDefault();
        newChat();
      }
      if (modifier && event.key.toLowerCase() === "b") {
        event.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [newChat, toggleSidebar]);

  return (
    <div className="app-shell">
      {!settingsOpen && <Sidebar />}
      <section className={`workspace${settingsOpen ? " workspace--settings" : ""}`}>
        {!settingsOpen && <Titlebar />}
        <div className="page-stage">
          {!initialized && connection.state !== "error" ? (
            <div className="startup-state"><span className="loading-ring" /><span>Starting Codex</span></div>
          ) : (
            <CurrentPage />
          )}
        </div>
      </section>
      {notice && (
        <div className="notice-toast" role="status">
          <AlertCircle size={17} />
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss" onClick={dismissNotice}><X size={15} /></button>
        </div>
      )}
      <ApprovalDialog />
    </div>
  );
}
