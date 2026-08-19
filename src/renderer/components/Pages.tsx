import { useState, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  CalendarClock,
  Check,
  ChevronDown,
  CircleDot,
  Clock3,
  Bug,
  Badge,
  Folder,
  GitPullRequest,
  Hammer,
  ListFilter,
  PackageOpen,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Telescope,
  Trash2,
  X,
} from "lucide-react";
import type { PluginInfo, SkillInfo } from "../../shared/protocol";
import { desktop } from "../lib/desktop";
import { useAppStore } from "../state/app-store";
import { Composer } from "./Composer";
import { IconButton } from "./IconButton";

function projectName(path: string) {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
}

export function NewChatPage() {
  const [draft, setDraft] = useState("");

  return (
    <main className="new-chat-page">
      <div className="new-chat-content">
        <div className="new-chat-mark" aria-hidden="true">
          <Badge size={62} strokeWidth={1.45} />
          <span>&gt;_</span>
        </div>
        <h1>What should we build?</h1>
        {!draft.trim() && (
          <div className="new-chat-suggestions">
            <button type="button" className="suggestion-card" onClick={() => setDraft("Explore")}>
              <Telescope size={18} strokeWidth={1.8} /><span>Explore and understand code</span>
            </button>
            <button type="button" className="suggestion-card" onClick={() => setDraft("Build")}>
              <Hammer size={18} strokeWidth={1.8} /><span>Build a new feature, app, or tool</span>
            </button>
            <button type="button" className="suggestion-card" onClick={() => setDraft("Review")}>
              <RefreshCw size={18} strokeWidth={1.8} /><span>Review code and suggest changes</span>
            </button>
            <button type="button" className="suggestion-card" onClick={() => setDraft("Fix")}>
              <Bug size={18} strokeWidth={1.8} /><span>Fix issues and failures</span>
            </button>
          </div>
        )}
        <Composer centered value={draft} onValueChange={setDraft} />
      </div>
    </main>
  );
}

function CatalogTabs({ active }: { active: "plugins" | "skills" }) {
  const navigate = useAppStore((state) => state.navigate);
  return (
    <div className="catalog-tabs" role="tablist" aria-label="Extensions">
      <button
        type="button"
        role="tab"
        aria-selected={active === "plugins"}
        className={active === "plugins" ? "active" : undefined}
        onClick={() => navigate({ type: "plugins" })}
      >
        Plugins
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={active === "skills"}
        className={active === "skills" ? "active" : undefined}
        onClick={() => navigate({ type: "skills" })}
      >
        Skills
      </button>
    </div>
  );
}

function CatalogShell({
  active,
  title,
  subtitle,
  query,
  setQuery,
  children,
}: {
  active: "plugins" | "skills";
  title: string;
  subtitle: string;
  query: string;
  setQuery(value: string): void;
  children: React.ReactNode;
}) {
  const refreshCatalogs = useAppStore((state) => state.refreshCatalogs);
  return (
    <main className="catalog-page page-scroll">
      <div className="catalog-toolbar">
        <CatalogTabs active={active} />
        <div className="catalog-actions">
          <IconButton label="Refresh" onClick={() => void refreshCatalogs()}><RefreshCw size={17} /></IconButton>
          <IconButton label="Catalog settings"><Settings2 size={17} /></IconButton>
          <button type="button" className="catalog-add"><Plus size={16} /><span>Add</span><ChevronDown size={14} /></button>
        </div>
      </div>
      <div className="page-container page-container--wide">
        <div className="page-heading">
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        <label className="catalog-search">
          <Search size={18} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Search ${active}`}
          />
        </label>
        {children}
      </div>
    </main>
  );
}

function pluginTitle(plugin: PluginInfo) {
  return plugin.displayName || plugin.name;
}

function PluginRow({ plugin }: { plugin: PluginInfo }) {
  const location = plugin.marketplacePath;
  return (
    <article className="catalog-row">
      <div className="catalog-icon"><PackageOpen size={21} /></div>
      <div className="catalog-item-copy">
        <div className="catalog-item-title">
          <strong>{pluginTitle(plugin)}</strong>
          {plugin.category && <span>{plugin.category}</span>}
        </div>
        <p>{plugin.description || "Codex plugin"}</p>
      </div>
      <button
        type="button"
        className="secondary-button compact-button"
        disabled={!location}
        onClick={() => location && void desktop.shell.openPath(location)}
      >
        {plugin.installed ? "Open" : "Install"}
      </button>
    </article>
  );
}

export function PluginsPage() {
  const plugins = useAppStore((state) => state.plugins);
  const [query, setQuery] = useState("");
  const filtered = plugins.filter((plugin) =>
    `${pluginTitle(plugin)} ${plugin.description ?? ""} ${plugin.category ?? ""}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const installed = filtered.filter((plugin) => plugin.installed);
  const available = filtered.filter((plugin) => !plugin.installed);

  return (
    <CatalogShell
      active="plugins"
      title="Plugins"
      subtitle="Work with Codex across your favorite tools"
      query={query}
      setQuery={setQuery}
    >
      {installed.length > 0 && (
        <section className="catalog-section">
          <div className="section-heading"><h2>Installed</h2><Settings2 size={17} /></div>
          <div className="catalog-list">{installed.map((plugin) => <PluginRow key={plugin.name} plugin={plugin} />)}</div>
        </section>
      )}
      <section className="catalog-section">
        <div className="section-heading"><h2>{installed.length ? "Explore" : "Plugins"}</h2><ListFilter size={17} /></div>
        {available.length > 0 ? (
          <div className="catalog-list">{available.map((plugin) => <PluginRow key={plugin.name} plugin={plugin} />)}</div>
        ) : (
          <EmptyCatalog icon={<PackageOpen size={23} />} title={query ? "No matching plugins" : "No plugins available"} />
        )}
      </section>
    </CatalogShell>
  );
}

function SkillRow({ skill }: { skill: SkillInfo }) {
  return (
    <article className="catalog-row">
      <div className="catalog-icon catalog-icon--skill"><Sparkles size={20} /></div>
      <div className="catalog-item-copy">
        <div className="catalog-item-title">
          <strong>{skill.name}</strong>
          {skill.scope && <span>{skill.scope}</span>}
        </div>
        <p>{skill.description || "Codex skill"}</p>
      </div>
      <span className={`state-label ${skill.enabled === false ? "state-label--muted" : ""}`}>
        <CircleDot size={13} />
        {skill.enabled === false ? "Disabled" : "Enabled"}
      </span>
      {skill.path && (
        <button type="button" className="secondary-button compact-button" onClick={() => void desktop.shell.openPath(skill.path!)}>
          Open
        </button>
      )}
    </article>
  );
}

export function SkillsPage() {
  const skills = useAppStore((state) => state.skills);
  const [query, setQuery] = useState("");
  const filtered = skills.filter((skill) =>
    `${skill.name} ${skill.description ?? ""} ${skill.scope ?? ""}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <CatalogShell
      active="skills"
      title="Skills"
      subtitle="Give Codex repeatable workflows and specialized context"
      query={query}
      setQuery={setQuery}
    >
      <section className="catalog-section">
        <div className="section-heading"><h2>Your skills</h2><Settings2 size={17} /></div>
        {filtered.length > 0 ? (
          <div className="catalog-list">{filtered.map((skill) => <SkillRow key={`${skill.scope}:${skill.name}`} skill={skill} />)}</div>
        ) : (
          <EmptyCatalog icon={<Sparkles size={23} />} title={query ? "No matching skills" : "No skills found"} />
        )}
      </section>
    </CatalogShell>
  );
}

function EmptyCatalog({ icon, title }: { icon: React.ReactNode; title: string }) {
  return <div className="compact-empty"><span>{icon}</span><p>{title}</p></div>;
}

interface ScheduleItem {
  id: string;
  prompt: string;
  cwd: string;
  cadence: string;
  enabled: boolean;
}

function ScheduleDialog({ onCreate }: { onCreate(item: ScheduleItem): void }) {
  const currentCwd = useAppStore((state) => state.cwd);
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [cwd, setCwd] = useState(currentCwd ?? "");
  const [cadence, setCadence] = useState("Every weekday at 9:00 AM");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!prompt.trim() || !cwd) return;
    onCreate({ id: crypto.randomUUID(), prompt: prompt.trim(), cwd, cadence, enabled: true });
    setPrompt("");
    setOpen(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button type="button" className="primary-button"><Plus size={15} />New task</button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content schedule-dialog">
          <div className="dialog-heading">
            <div><Dialog.Title>New scheduled task</Dialog.Title><Dialog.Description>Run a Codex prompt on a recurring schedule.</Dialog.Description></div>
            <Dialog.Close asChild><IconButton label="Close"><X size={17} /></IconButton></Dialog.Close>
          </div>
          <form onSubmit={submit}>
            <label className="form-field">
              <span>Prompt</span>
              <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} rows={4} autoFocus placeholder="Review recent changes" />
            </label>
            <label className="form-field">
              <span>Project</span>
              <button
                type="button"
                className="field-button"
                onClick={async () => {
                  const selected = await desktop.shell.selectDirectory();
                  if (selected) setCwd(selected);
                }}
              >
                <Folder size={15} /><span>{cwd ? projectName(cwd) : "Choose project"}</span>
              </button>
            </label>
            <label className="form-field">
              <span>Schedule</span>
              <select value={cadence} onChange={(event) => setCadence(event.target.value)}>
                <option>Every weekday at 9:00 AM</option>
                <option>Every day at 9:00 AM</option>
                <option>Every Monday at 9:00 AM</option>
                <option>Every month on the 1st</option>
              </select>
            </label>
            <div className="dialog-actions">
              <Dialog.Close asChild><button type="button" className="secondary-button">Cancel</button></Dialog.Close>
              <button type="submit" className="primary-button" disabled={!prompt.trim() || !cwd}>Create</button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ScheduledPage() {
  const [items, setItems] = useState<ScheduleItem[]>([]);
  return (
    <main className="standard-page page-scroll">
      <div className="page-container">
        <div className="page-heading page-heading--actions">
          <div><h1>Scheduled</h1><p>Automate recurring work in your projects</p></div>
          <ScheduleDialog onCreate={(item) => setItems((current) => [item, ...current])} />
        </div>
        {items.length ? (
          <div className="schedule-list">
            {items.map((item) => (
              <article className="schedule-row" key={item.id}>
                <button
                  type="button"
                  className={`switch ${item.enabled ? "active" : ""}`}
                  aria-label={item.enabled ? "Disable task" : "Enable task"}
                  aria-pressed={item.enabled}
                  onClick={() => setItems((current) => current.map((value) => value.id === item.id ? { ...value, enabled: !value.enabled } : value))}
                ><span /></button>
                <div className="schedule-copy"><strong>{item.prompt}</strong><span><Clock3 size={13} />{item.cadence}</span><span><Folder size={13} />{projectName(item.cwd)}</span></div>
                <IconButton label="Delete task" onClick={() => setItems((current) => current.filter((value) => value.id !== item.id))}><Trash2 size={16} /></IconButton>
              </article>
            ))}
          </div>
        ) : (
          <div className="page-empty"><span><CalendarClock size={28} /></span><h2>No scheduled tasks</h2><p>Create a task to run Codex automatically.</p></div>
        )}
      </div>
    </main>
  );
}

export function PullRequestsPage() {
  const [filter, setFilter] = useState("Open");
  return (
    <main className="standard-page page-scroll">
      <div className="page-container">
        <div className="page-heading page-heading--actions">
          <div><h1>Pull requests</h1><p>Review and follow work from your repositories</p></div>
          <button type="button" className="secondary-button">Connect GitHub</button>
        </div>
        <div className="filter-bar">
          <div className="segmented-control">
            {["Open", "Merged", "Closed"].map((value) => (
              <button type="button" className={filter === value ? "active" : undefined} onClick={() => setFilter(value)} key={value}>{value}</button>
            ))}
          </div>
          <IconButton label="Filter"><ListFilter size={16} /></IconButton>
        </div>
        <div className="page-empty"><span><GitPullRequest size={28} /></span><h2>No {filter.toLowerCase()} pull requests</h2><p>Pull requests linked to Codex work appear here.</p></div>
      </div>
    </main>
  );
}

export function SettingsPage() {
  const {
    connection,
    account,
    cwd,
    models,
    selectedModel,
    reasoningEffort,
    approvalPolicy,
    setModel,
    setReasoningEffort,
    setApprovalPolicy,
    chooseWorkspace,
  } = useAppStore();
  const selected = models.find((model) => model.id === selectedModel || model.model === selectedModel);
  const efforts = selected?.supportedReasoningEfforts ?? [];

  return (
    <main className="standard-page settings-page page-scroll">
      <div className="page-container page-container--settings">
        <div className="page-heading"><h1>Settings</h1><p>Configure Codex for this desktop app</p></div>
        <section className="settings-section">
          <h2>General</h2>
          <div className="setting-row">
            <div><strong>Default project</strong><span>{cwd || "Not selected"}</span></div>
            <button type="button" className="secondary-button" onClick={() => void chooseWorkspace()}><Folder size={15} />Choose</button>
          </div>
        </section>
        <section className="settings-section">
          <h2>Agent</h2>
          <label className="setting-row">
            <div><strong>Model</strong><span>Used for new conversations</span></div>
            <select value={selectedModel ?? ""} onChange={(event) => setModel(event.target.value)}>
              {models.map((model) => <option key={model.id} value={model.model || model.id}>{model.displayName || model.model}</option>)}
            </select>
          </label>
          <label className="setting-row">
            <div><strong>Reasoning effort</strong><span>Controls how deeply Codex reasons</span></div>
            <select value={reasoningEffort} onChange={(event) => setReasoningEffort(event.target.value)}>
              {(efforts.length ? efforts : [{ reasoningEffort: "low" }, { reasoningEffort: "medium" }, { reasoningEffort: "high" }, { reasoningEffort: "xhigh" }]).map((effort) => (
                <option value={effort.reasoningEffort} key={effort.reasoningEffort}>{effort.reasoningEffort}</option>
              ))}
            </select>
          </label>
          <label className="setting-row">
            <div><strong>Approvals</strong><span>Choose when Codex asks before acting</span></div>
            <select value={approvalPolicy} onChange={(event) => setApprovalPolicy(event.target.value)}>
              <option value="untrusted">Ask every time</option>
              <option value="on-request">On request</option>
              <option value="on-failure">On failure</option>
              <option value="never">Never ask</option>
            </select>
          </label>
        </section>
        <section className="settings-section">
          <h2>Account</h2>
          <div className="setting-row">
            <div><strong>{account?.name || account?.email || "Local Codex"}</strong><span>{account?.planType || account?.authMode || "Not signed in"}</span></div>
            <span className="connection-state"><span className={connection.state === "connected" ? "online" : ""} />{connection.state}</span>
          </div>
        </section>
        <section className="settings-section">
          <h2>Runtime</h2>
          <div className="setting-row">
            <div><strong>Codex Rust runtime</strong><span>{connection.state === "connected" ? connection.codexHome || "Embedded" : "Unavailable"}</span></div>
            <code>{connection.state === "connected" ? connection.version || "dev" : "-"}</code>
          </div>
        </section>
      </div>
    </main>
  );
}
