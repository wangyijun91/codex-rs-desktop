import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleDot,
  FileCode2,
  Globe,
  Image,
  LoaderCircle,
  TerminalSquare,
  Wrench,
} from "lucide-react";
import type { ThreadItem, UserInput } from "../../shared/protocol";
import { desktop } from "../lib/desktop";

function userInputText(content: UserInput[]) {
  return content
    .map((item) => (item.type === "text" ? item.text : item.type === "localImage" ? item.path : "Image"))
    .join("\n");
}

function Markdown({ children }: { children: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        a({ href, children: label }) {
          return (
            <a
              href={href}
              onClick={(event) => {
                if (!href) return;
                event.preventDefault();
                void desktop.shell.openExternal(href);
              }}
            >
              {label}
            </a>
          );
        },
      }}
    >
      {children}
    </ReactMarkdown>
  );
}

function ReasoningItem({ item }: { item: Extract<ThreadItem, { type: "reasoning" }> }) {
  const [expanded, setExpanded] = useState(false);
  const summary = item.summary.filter(Boolean).join("\n");
  const details = item.content.filter(Boolean).join("\n");
  return (
    <div className="activity-item reasoning-item">
      <button type="button" className="activity-heading" onClick={() => setExpanded((value) => !value)}>
        {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        <span>{summary || "Thinking"}</span>
      </button>
      {expanded && details && <div className="activity-content"><Markdown>{details}</Markdown></div>}
    </div>
  );
}

function CommandItem({ item }: { item: Extract<ThreadItem, { type: "commandExecution" }> }) {
  const [expanded, setExpanded] = useState(false);
  const running = item.status === "inProgress";
  return (
    <div className="activity-item tool-item">
      <button type="button" className="activity-heading" onClick={() => setExpanded((value) => !value)}>
        {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        <TerminalSquare size={15} />
        <span className="activity-label">Ran</span>
        <code>{item.command || "command"}</code>
        <span className="activity-status">
          {running ? <LoaderCircle className="spin" size={14} /> : item.exitCode === 0 || item.exitCode == null ? <Check size={14} /> : <CircleAlert size={14} />}
        </span>
      </button>
      {expanded && (
        <div className="command-output">
          <div className="command-meta">{item.cwd}</div>
          <pre>{item.aggregatedOutput || (running ? "Running…" : "No output")}</pre>
        </div>
      )}
    </div>
  );
}

function FileChangeItem({ item }: { item: Extract<ThreadItem, { type: "fileChange" }> }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="activity-item tool-item">
      <button type="button" className="activity-heading" onClick={() => setExpanded((value) => !value)}>
        {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        <FileCode2 size={15} />
        <span className="activity-label">Edited</span>
        <span>{item.changes.length} {item.changes.length === 1 ? "file" : "files"}</span>
      </button>
      {expanded && (
        <div className="file-changes">
          {item.changes.map((change) => (
            <div className="file-change" key={change.path}>
              <button type="button" onClick={() => desktop.shell.openPath(change.path)}>{change.path}</button>
              {change.diff && <pre>{change.diff}</pre>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function McpItem({ item }: { item: Extract<ThreadItem, { type: "mcpToolCall" }> }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="activity-item tool-item">
      <button type="button" className="activity-heading" onClick={() => setExpanded((value) => !value)}>
        {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        <Wrench size={15} />
        <span className="activity-label">Used</span>
        <span>{item.server} / {item.tool}</span>
      </button>
      {expanded && <pre className="json-output">{JSON.stringify(item.result ?? item.arguments, null, 2)}</pre>}
    </div>
  );
}

export function ThreadItemView({ item }: { item: ThreadItem }) {
  switch (item.type) {
    case "userMessage":
      return <div className="user-message">{userInputText(item.content)}</div>;
    case "agentMessage":
      return <div className="agent-message"><Markdown>{item.text}</Markdown></div>;
    case "reasoning":
      return <ReasoningItem item={item} />;
    case "plan":
      return <div className="plan-item"><CircleDot size={16} /><Markdown>{item.text}</Markdown></div>;
    case "commandExecution":
      return <CommandItem item={item} />;
    case "fileChange":
      return <FileChangeItem item={item} />;
    case "mcpToolCall":
      return <McpItem item={item} />;
    case "webSearch":
      return <div className="activity-item activity-heading"><Globe size={15} /><span>Searched the web</span></div>;
    case "imageView":
      return <div className="activity-item activity-heading"><Image size={15} /><span>Viewed {item.path}</span></div>;
    default:
      return null;
  }
}
