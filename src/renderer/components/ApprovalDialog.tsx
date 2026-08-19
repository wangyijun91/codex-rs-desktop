import * as Dialog from "@radix-ui/react-dialog";
import { ShieldAlert, TerminalSquare, X } from "lucide-react";
import { useAppStore, type ApprovalChoice } from "../state/app-store";
import { IconButton } from "./IconButton";

export function ApprovalDialog() {
  const approval = useAppStore((state) => state.approval);
  const resolveApproval = useAppStore((state) => state.resolveApproval);

  const decide = (choice: ApprovalChoice) => {
    void resolveApproval(choice);
  };

  return (
    <Dialog.Root open={Boolean(approval)} onOpenChange={(open) => !open && decide("abort")}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        {approval && (
          <Dialog.Content className="dialog-content approval-dialog" onEscapeKeyDown={(event) => event.preventDefault()}>
            <div className="dialog-heading">
              <div className="approval-title">
                <span className="approval-icon"><ShieldAlert size={20} /></span>
                <div><Dialog.Title>{approval.title}</Dialog.Title><Dialog.Description>Codex needs your approval to continue.</Dialog.Description></div>
              </div>
              <IconButton label="Deny and close" onClick={() => decide("abort")}><X size={17} /></IconButton>
            </div>
            {approval.command && (
              <div className="approval-command">
                <div><TerminalSquare size={15} /><span>Command</span></div>
                <pre>{approval.command}</pre>
              </div>
            )}
            {approval.reason && <p className="approval-reason">{approval.reason}</p>}
            <div className="dialog-actions approval-actions">
              <button type="button" className="secondary-button" onClick={() => decide("denied")}>Deny</button>
              {approval.kind === "command" && <button type="button" className="secondary-button" onClick={() => decide("approved_for_session")}>Allow for session</button>}
              <button type="button" className="primary-button" autoFocus onClick={() => decide("approved")}>Allow</button>
            </div>
          </Dialog.Content>
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

