import { useMemo, useState } from "react";
import {
  Anchor,
  Archive,
  ArrowLeft,
  Bot,
  Box,
  AppWindow,
  ExternalLink,
  Folder,
  GitBranch,
  GitFork,
  Keyboard,
  Minus,
  Monitor,
  MousePointer2,
  PackageOpen,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Sun,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { desktop } from "../lib/desktop";
import { useAppStore } from "../state/app-store";

type SettingsSection = "Personal" | "Integrations" | "Coding" | "Archived";
type SettingsTab =
  | "general"
  | "appearance"
  | "configuration"
  | "personalization"
  | "pets"
  | "keyboard"
  | "account"
  | "plugins"
  | "browser"
  | "computerUse"
  | "hooks"
  | "git"
  | "environments"
  | "worktrees"
  | "archivedChats";

interface SettingsNavItem {
  id: SettingsTab;
  label: string;
  section: SettingsSection;
  icon: LucideIcon;
}

const settingsItems: SettingsNavItem[] = [
  { id: "general", label: "General", section: "Personal", icon: Settings },
  { id: "appearance", label: "Appearance", section: "Personal", icon: Sun },
  { id: "configuration", label: "Configuration", section: "Personal", icon: ShieldCheck },
  { id: "personalization", label: "Personalization", section: "Personal", icon: SlidersHorizontal },
  { id: "pets", label: "Pets", section: "Personal", icon: Bot },
  { id: "keyboard", label: "Keyboard shortcuts", section: "Personal", icon: Keyboard },
  { id: "account", label: "Account", section: "Personal", icon: UserRound },
  { id: "plugins", label: "Plugins", section: "Integrations", icon: PackageOpen },
  { id: "browser", label: "Browser", section: "Integrations", icon: AppWindow },
  { id: "computerUse", label: "Computer use", section: "Integrations", icon: MousePointer2 },
  { id: "hooks", label: "Hooks", section: "Coding", icon: Anchor },
  { id: "git", label: "Git", section: "Coding", icon: GitBranch },
  { id: "environments", label: "Environments", section: "Coding", icon: Monitor },
  { id: "worktrees", label: "Worktrees", section: "Coding", icon: GitFork },
  { id: "archivedChats", label: "Archived chats", section: "Archived", icon: Archive },
];

const sections: SettingsSection[] = ["Personal", "Integrations", "Coding", "Archived"];

const sandboxOptions = [
  { value: "read-only", label: "Read only" },
  { value: "workspace-write", label: "Workspace write" },
  { value: "danger-full-access", label: "Full access" },
];

const webSearchOptions = [
  { value: "disabled", label: "Disabled" },
  { value: "cached", label: "Cached" },
  { value: "live", label: "Live" },
];

const outputDetailOptions = [
  { value: "model-default", label: "Model default" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

const reasoningSummaryOptions = [
  { value: "auto", label: "Auto" },
  { value: "concise", label: "Concise" },
  { value: "detailed", label: "Detailed" },
  { value: "none", label: "None" },
];

function WindowControls() {
  if (desktop.platform === "darwin") return null;
  return (
    <div className="settings-window-controls no-drag">
      <button type="button" aria-label="Minimize" onClick={() => desktop.window.minimize()}><Minus size={15} /></button>
      <button type="button" aria-label="Maximize" onClick={() => desktop.window.maximize()}><Square size={13} /></button>
      <button type="button" aria-label="Close" onClick={() => desktop.window.close()}><X size={16} /></button>
    </div>
  );
}

function GeneralSettings() {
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
    <>
      <section className="settings-detail-section">
        <h2>Project</h2>
        <div className="setting-row">
          <div><strong>Default project</strong><span>{cwd || "Not selected"}</span></div>
          <button type="button" className="secondary-button" onClick={() => void chooseWorkspace()}><Folder size={15} />Choose</button>
        </div>
      </section>
      <section className="settings-detail-section">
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
      <section className="settings-detail-section">
        <h2>Account</h2>
        <div className="setting-row">
          <div><strong>{account?.name || account?.email || "Local Codex"}</strong><span>{account?.planType || account?.authMode || "Not signed in"}</span></div>
          <span className="connection-state"><span className={connection.state === "connected" ? "online" : ""} />{connection.state}</span>
        </div>
      </section>
      <section className="settings-detail-section">
        <h2>Runtime</h2>
        <div className="setting-row">
          <div><strong>Codex Rust runtime</strong><span>{connection.state === "connected" ? connection.codexHome || "Embedded" : "Unavailable"}</span></div>
          <code>{connection.state === "connected" ? connection.version || "dev" : "-"}</code>
        </div>
      </section>
    </>
  );
}

interface ConfigurationSettingProps {
  label: string;
  description: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange(value: string): void;
}

const configurationControlWidths: Record<string, number> = {
  "Ask every time": 124,
  "On request": 116,
  "On failure": 108,
  "Never ask": 104,
  "Read only": 108,
  Cached: 94,
  "Model default": 133,
  Auto: 74,
};

function ConfigurationSetting({ label, description, value, options, onChange }: ConfigurationSettingProps) {
  const selectedLabel = options.find((option) => option.value === value)?.label ?? value;
  const controlWidth = configurationControlWidths[selectedLabel] ?? 110;
  return (
    <label className="settings-configuration-row">
      <span className="settings-configuration-copy">
        <strong>{label}</strong>
        <span>{description}</span>
      </span>
      <select
        aria-label={label}
        value={value}
        style={{ width: `${controlWidth}px` }}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

function ConfigurationSettings() {
  const connection = useAppStore((state) => state.connection);
  const approvalPolicy = useAppStore((state) => state.approvalPolicy);
  const setApprovalPolicy = useAppStore((state) => state.setApprovalPolicy);
  const [configScope, setConfigScope] = useState("user");
  const [sandbox, setSandbox] = useState("read-only");
  const [webSearch, setWebSearch] = useState("cached");
  const [outputDetail, setOutputDetail] = useState("model-default");
  const [reasoningSummary, setReasoningSummary] = useState("auto");
  const codexHome = connection.state === "connected" ? connection.codexHome : undefined;
  const separator = codexHome?.endsWith("/") || codexHome?.endsWith("\\")
    ? ""
    : desktop.platform === "win32" ? "\\" : "/";
  const configPath = codexHome ? `${codexHome}${separator}config.toml` : undefined;

  return (
    <section className="settings-configuration" aria-labelledby="settings-agent-defaults">
      <h2 id="settings-agent-defaults">Agent defaults</h2>
      <div className="settings-configuration-toolbar">
        <select
          className="settings-config-scope"
          aria-label="Configuration scope"
          value={configScope}
          onChange={(event) => setConfigScope(event.target.value)}
        >
          <option value="user">User config</option>
          <option value="project">Project config</option>
        </select>
        <button
          type="button"
          className="settings-open-config"
          disabled={!configPath}
          onClick={() => configPath && void desktop.shell.openPath(configPath)}
        >
          Open config.toml <ExternalLink size={14} />
        </button>
      </div>
      <div className="settings-configuration-card">
        <ConfigurationSetting
          label="Approval policy"
          description="Choose when ChatGPT asks for approval"
          value={approvalPolicy}
          options={[
            { value: "untrusted", label: "Ask every time" },
            { value: "on-request", label: "On request" },
            { value: "on-failure", label: "On failure" },
            { value: "never", label: "Never ask" },
          ]}
          onChange={setApprovalPolicy}
        />
        <ConfigurationSetting
          label="Sandbox settings"
          description="Choose how much ChatGPT can do when running commands"
          value={sandbox}
          options={sandboxOptions}
          onChange={setSandbox}
        />
        <ConfigurationSetting
          label="Web search"
          description="Choose how ChatGPT accesses the web"
          value={webSearch}
          options={webSearchOptions}
          onChange={setWebSearch}
        />
        <ConfigurationSetting
          label="Output detail"
          description="Choose how much detail ChatGPT includes in responses"
          value={outputDetail}
          options={outputDetailOptions}
          onChange={setOutputDetail}
        />
        <ConfigurationSetting
          label="Reasoning summary"
          description="Choose how ChatGPT summarizes its reasoning"
          value={reasoningSummary}
          options={reasoningSummaryOptions}
          onChange={setReasoningSummary}
        />
      </div>
    </section>
  );
}

function ArchivedChatsSettings() {
  return (
    <section className="settings-archived-panel" role="status">
      <p>Could not load archived chats</p>
    </section>
  );
}

function SettingsDetail({ tab }: { tab: SettingsTab }) {
  const navigate = useAppStore((state) => state.navigate);
  const item = settingsItems.find((candidate) => candidate.id === tab) ?? settingsItems[0];
  if (tab === "general") return <GeneralSettings />;
  if (tab === "plugins") {
    return (
      <section className="settings-detail-section settings-link-section">
        <Box size={22} />
        <div><strong>Plugin catalog</strong><span>Manage installed and available Codex plugins.</span></div>
        <button type="button" className="secondary-button" onClick={() => navigate({ type: "plugins" })}>Open plugins</button>
      </section>
    );
  }
  if (tab === "configuration") return <ConfigurationSettings />;
  if (tab === "archivedChats") return <ArchivedChatsSettings />;
  return (
    <div className="settings-empty-detail">
      <item.icon size={28} />
      <h2>{item.label}</h2>
    </div>
  );
}

export function SettingsPage() {
  const goBack = useAppStore((state) => state.goBack);
  const newChat = useAppStore((state) => state.newChat);
  const [active, setActive] = useState<SettingsTab>("general");
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLowerCase();
  const visible = useMemo(
    () => settingsItems.filter((item) => !normalizedQuery || item.label.toLowerCase().includes(normalizedQuery)),
    [normalizedQuery],
  );
  const activeItem = settingsItems.find((item) => item.id === active) ?? settingsItems[0];

  return (
    <main className="settings-shell">
      <div className="settings-drag-region"><WindowControls /></div>
      <aside className="settings-navigation">
        <button
          type="button"
          className="settings-back no-drag"
          onClick={() => {
            goBack();
            if (useAppStore.getState().view.type === "settings") newChat();
          }}
        >
          <ArrowLeft size={18} /><span>Back to app</span>
        </button>
        <label className="settings-search no-drag">
          <Search size={17} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search settings..." />
        </label>
        <nav className="settings-nav-scroll no-drag" aria-label="Settings">
          {sections.map((section) => {
            const items = visible.filter((item) => item.section === section);
            if (!items.length) return null;
            return (
              <section className="settings-nav-section" key={section}>
                <h2>{section}</h2>
                {items.map((item) => (
                  <button type="button" className={active === item.id ? "active" : undefined} onClick={() => setActive(item.id)} key={item.id}>
                    <item.icon size={17} /><span>{item.label}</span>
                  </button>
                ))}
              </section>
            );
          })}
        </nav>
      </aside>
      <section className="settings-content">
        <div className="settings-content-inner">
          <header className={`settings-page-heading${active === "configuration" ? " settings-page-heading--configuration" : active === "archivedChats" ? " settings-page-heading--archived" : ""}`}>
            <h1>{activeItem.label}</h1>
            {active === "configuration" && (
              <p>
                Configure permissions, web access, and agent responses for new chats{" "}
                <button
                  type="button"
                  onClick={() => void desktop.shell.openExternal("https://developers.openai.com/codex/config-reference/")}
                >
                  Learn more
                </button>
              </p>
            )}
          </header>
          <SettingsDetail tab={active} />
        </div>
      </section>
    </main>
  );
}
