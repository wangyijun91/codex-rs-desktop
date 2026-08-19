import { ChevronLeft, ChevronRight, PanelLeft, PanelRight, Square, Minus, X } from "lucide-react";
import { desktop } from "../lib/desktop";
import { useAppStore } from "../state/app-store";
import { IconButton } from "./IconButton";

export function Titlebar() {
  const { goBack, goForward, historyIndex, history, toggleSidebar, sidebarCollapsed } = useAppStore();
  const isMac = desktop.platform === "darwin";

  return (
    <header className={`titlebar ${isMac ? "titlebar--mac" : ""}`}>
      <div className="titlebar-navigation no-drag">
        <IconButton label={sidebarCollapsed ? "Show sidebar" : "Hide sidebar"} onClick={toggleSidebar}>
          <PanelLeft size={17} />
        </IconButton>
        <IconButton label="Back" disabled={historyIndex <= 0} onClick={goBack}>
          <ChevronLeft size={18} />
        </IconButton>
        <IconButton label="Forward" disabled={historyIndex >= history.length - 1} onClick={goForward}>
          <ChevronRight size={18} />
        </IconButton>
      </div>
      {isMac && (
        <div className="titlebar-actions no-drag">
          <IconButton label="Toggle sidebar" onClick={toggleSidebar}>
            <PanelRight size={17} />
          </IconButton>
        </div>
      )}
      {!isMac && (
        <div className="window-controls no-drag">
          <button type="button" aria-label="Minimize" onClick={() => desktop.window.minimize()}><Minus size={15} /></button>
          <button type="button" aria-label="Maximize" onClick={() => desktop.window.maximize()}><Square size={13} /></button>
          <button type="button" aria-label="Close" className="window-close" onClick={() => desktop.window.close()}><X size={16} /></button>
        </div>
      )}
    </header>
  );
}
