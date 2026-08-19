import { useMemo, useState } from "react";
import {
  ChevronDown,
  CircleHelp,
  Clock3,
  Folder,
  GitPullRequest,
  Orbit,
  Search,
  Settings,
  SquarePen,
  type LucideIcon,
} from "lucide-react";
import clsx from "clsx";
import type { ThreadSummary } from "../../shared/protocol";
import { useAppStore, type View } from "../state/app-store";
import { IconButton } from "./IconButton";

function threadTitle(thread: ThreadSummary) {
  return thread.name?.trim() || thread.preview?.trim() || "New conversation";
}

function directoryName(path: string) {
  const normalized = path.replace(/[\\/]+$/, "");
  return normalized.split(/[\\/]/).pop() || normalized;
}

const navItems: Array<{ type: View["type"]; label: string; icon: LucideIcon }> = [
  { type: "pullRequests", label: "Pull requests", icon: GitPullRequest },
  { type: "scheduled", label: "Scheduled", icon: Clock3 },
  { type: "plugins", label: "Plugins", icon: Orbit },
];

export function Sidebar() {
  const {
    view,
    threads,
    sidebarCollapsed,
    account,
    cwd,
    newChat,
    navigate,
    openThread,
  } = useAppStore();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");

  const filteredThreads = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return threads;
    return threads.filter((thread) =>
      `${threadTitle(thread)} ${thread.cwd}`.toLowerCase().includes(normalized),
    );
  }, [query, threads]);

  const projects = cwd ? [cwd] : [];

  return (
    <aside className={clsx("sidebar", sidebarCollapsed && "sidebar--collapsed")}>
      <div className="sidebar-spacer" />
      <div className="brand-row">
        <button type="button" className="brand-button">
          <span>Codex</span>
          <ChevronDown size={15} />
        </button>
        <IconButton label="Search conversations" onClick={() => setSearching((value) => !value)}>
          <Search size={18} />
        </IconButton>
      </div>

      {searching && (
        <div className="sidebar-search">
          <Search size={15} />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search"
            aria-label="Search conversations"
          />
        </div>
      )}

      <nav className="primary-nav" aria-label="Primary">
        <button type="button" className={clsx("nav-item", "nav-item--new", view.type === "new" && "active")} onClick={newChat}>
          <SquarePen size={18} strokeWidth={1.7} />
          <span>New chat</span>
        </button>
        {navItems.map(({ type, label, icon: Icon }) => (
          <button
            type="button"
            key={type}
            className={clsx("nav-item", view.type === type && "active")}
            onClick={() => navigate({ type } as View)}
          >
            <Icon size={18} strokeWidth={1.7} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-scroll">
        <section className="sidebar-section">
          <div className="sidebar-section-title">Projects</div>
          {projects.length === 0 ? (
            <div className="sidebar-empty">No projects</div>
          ) : (
            projects.map((path) => (
              <button type="button" className="project-row" key={path} title={path}>
                <Folder size={16} />
                <span>{directoryName(path)}</span>
              </button>
            ))
          )}
        </section>

        <section className="sidebar-section recents">
          <div className="sidebar-section-title">Recents</div>
          {filteredThreads.map((thread) => (
            <button
              type="button"
              key={thread.id}
              title={threadTitle(thread)}
              className={clsx(
                "recent-row",
                view.type === "thread" && view.threadId === thread.id && "active",
              )}
              onClick={() => openThread(thread.id)}
            >
              <span className="recent-title">{threadTitle(thread)}</span>
              {typeof thread.status === "object" && thread.status?.type === "active" && (
                <span className="status-dot" aria-label="Running" />
              )}
            </button>
          ))}
          {filteredThreads.length === 0 && <div className="sidebar-empty">No conversations</div>}
        </section>
      </div>

      <footer className="account-row">
        <button type="button" className="account-button" onClick={() => navigate({ type: "settings" })}>
          <Settings size={17} />
          <span className="account-name">{account?.name || account?.email || "Local Codex"}</span>
        </button>
        <IconButton label="Help">
          <CircleHelp size={17} />
        </IconButton>
      </footer>
    </aside>
  );
}
