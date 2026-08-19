import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Folder,
  Hand,
  Image as ImageIcon,
  Paperclip,
  Plus,
  Square,
  X,
} from "lucide-react";
import { imageAttachmentName, normalizeImagePaths } from "../../shared/image-attachments";
import { desktop } from "../lib/desktop";
import { useAppStore } from "../state/app-store";
import { IconButton } from "./IconButton";

interface ChoiceOption {
  value: string;
  label: string;
  description?: string;
}

function ChoiceItems({
  value,
  options,
  onChange,
}: {
  value: string;
  options: ChoiceOption[];
  onChange(value: string): void;
}) {
  return (
    <>
      {options.map((option) => (
        <DropdownMenu.Item
          className="menu-item menu-item--select"
          key={option.value}
          onSelect={() => onChange(option.value)}
        >
          <span className="menu-check">{option.value === value && <Check size={14} />}</span>
          <span>
            <span className="menu-item-title">{option.label}</span>
            {option.description && <span className="menu-item-description">{option.description}</span>}
          </span>
        </DropdownMenu.Item>
      ))}
    </>
  );
}

function effortLabel(value: string) {
  if (value === "xhigh") return "Extra High";
  return value ? value[0].toUpperCase() + value.slice(1) : "Default";
}

function AddMenu({ disabled, onAttachImages }: { disabled: boolean; onAttachImages(): void }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button type="button" className="composer-add-button" aria-label="Add context" title="Add context" disabled={disabled}>
          <Plus size={20} strokeWidth={1.7} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu-content composer-add-menu" side="top" align="start" sideOffset={8}>
          <DropdownMenu.Item className="menu-item composer-add-item" onSelect={onAttachImages}>
            <Paperclip size={16} />
            <span>Attach images</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function ApprovalMenu({
  value,
  onChange,
}: {
  value: string;
  onChange(value: string): void;
}) {
  const options: ChoiceOption[] = [
    { value: "untrusted", label: "Ask every time" },
    { value: "on-request", label: "On request" },
    { value: "on-failure", label: "On failure" },
    { value: "never", label: "Never ask" },
  ];
  const triggerLabel = value === "never"
    ? "Full access"
    : value === "on-failure"
      ? "Ask on failure"
      : "Ask for approval";
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button type="button" className="composer-approval-trigger" aria-label="Approval policy">
          <Hand size={17} strokeWidth={1.7} />
          <span>{triggerLabel}</span>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu-content" side="top" align="start" sideOffset={8}>
          <DropdownMenu.Label className="menu-label">Approval policy</DropdownMenu.Label>
          <ChoiceItems value={value} options={options} onChange={onChange} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function ModelMenu({
  model,
  models,
  onModelChange,
  effort,
  efforts,
  onEffortChange,
}: {
  model: string;
  models: ChoiceOption[];
  onModelChange(value: string): void;
  effort: string;
  efforts: ChoiceOption[];
  onEffortChange(value: string): void;
}) {
  const modelLabel = models.find((option) => option.value === model)?.label ?? model;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button type="button" className="composer-model-trigger" aria-label="Model and reasoning effort">
          <span>{modelLabel}</span>
          <span>{effortLabel(effort)}</span>
          <ChevronDown size={13} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu-content composer-model-menu" side="top" align="end" sideOffset={8}>
          <DropdownMenu.Label className="menu-label">Model</DropdownMenu.Label>
          <ChoiceItems value={model} options={models} onChange={onModelChange} />
          <DropdownMenu.Separator className="menu-separator" />
          <DropdownMenu.Label className="menu-label">Reasoning effort</DropdownMenu.Label>
          <ChoiceItems value={effort} options={efforts} onChange={onEffortChange} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function Composer({
  centered = false,
  value,
  onValueChange,
}: {
  centered?: boolean;
  value?: string;
  onValueChange?(value: string): void;
}) {
  const {
    sendMessage,
    interruptTurn,
    isSending,
    models,
    selectedModel,
    setModel,
    reasoningEffort,
    setReasoningEffort,
    approvalPolicy,
    setApprovalPolicy,
    cwd,
    chooseWorkspace,
  } = useAppStore();
  const [internalText, setInternalText] = useState("");
  const [attachments, setAttachments] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const text = value ?? internalText;
  const setText = onValueChange ?? setInternalText;

  useEffect(() => {
    if (value !== undefined && value) textareaRef.current?.focus();
  }, [value]);

  const selected = models.find((model) => model.model === selectedModel || model.id === selectedModel);
  const modelOptions = models.length
    ? models.map((model) => ({
        value: model.model || model.id,
        label: model.displayName || model.model,
        description: model.description,
      }))
    : [{ value: selectedModel || "default", label: selectedModel || "Default model" }];
  const effortOptions: ChoiceOption[] = selected?.supportedReasoningEfforts?.map((effort) => ({
    value: effort.reasoningEffort,
    label: effortLabel(effort.reasoningEffort),
    description: effort.description,
  })) ?? [
    { value: "low", label: "Low", description: "Faster responses" },
    { value: "medium", label: "Medium", description: "Balanced reasoning" },
    { value: "high", label: "High", description: "Deeper reasoning" },
    { value: "xhigh", label: "Extra high", description: "Maximum reasoning" },
  ];

  const submit = async () => {
    const prompt = text.trim();
    if ((!prompt && attachments.length === 0) || isSending) return;
    const submittedAttachments = attachments;
    setText("");
    setAttachments([]);
    setError(null);
    try {
      await sendMessage(prompt, submittedAttachments);
    } catch (cause) {
      setText(prompt);
      setAttachments((current) => normalizeImagePaths([...submittedAttachments, ...current]));
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const attachImages = async () => {
    setError(null);
    try {
      const selectedImages = await desktop.shell.selectImages();
      setAttachments((current) => normalizeImagePaths([...current, ...selectedImages]));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <div className={`composer-wrap ${centered ? "composer-wrap--centered" : ""}`}>
      {centered && (
        <div className="composer-project-shell">
          <button type="button" className="composer-project-button" title={cwd ?? "Choose project"} onClick={chooseWorkspace}>
            <Folder size={17} />
            <span>{cwd ? cwd.split(/[\\/]/).filter(Boolean).pop() : "Choose project"}</span>
          </button>
        </div>
      )}
      <div className="composer" onClick={() => textareaRef.current?.focus()}>
        <textarea
          ref={textareaRef}
          value={text}
          rows={2}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Do anything"
          aria-label="Message Codex"
        />
        {attachments.length > 0 && (
          <div className="composer-attachments" aria-label="Image attachments">
            {attachments.map((path) => {
              const name = imageAttachmentName(path);
              return (
                <div className="composer-attachment" title={path} key={path}>
                  <ImageIcon size={15} />
                  <span>{name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${name}`}
                    onClick={() => setAttachments((current) => current.filter((entry) => entry !== path))}
                  >
                    <X size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <div className="composer-toolbar">
          <div className="composer-tools">
            <AddMenu disabled={isSending} onAttachImages={() => void attachImages()} />
            <ApprovalMenu value={approvalPolicy} onChange={setApprovalPolicy} />
          </div>
          <div className="composer-controls">
            <ModelMenu
              model={selectedModel ?? "default"}
              models={modelOptions}
              onModelChange={setModel}
              effort={reasoningEffort}
              efforts={effortOptions}
              onEffortChange={setReasoningEffort}
            />
            {isSending ? (
              <IconButton label="Stop" className="send-button send-button--stop" onClick={interruptTurn}>
                <Square size={12} fill="currentColor" />
              </IconButton>
            ) : (
              <IconButton
                label="Send"
                className="send-button"
                disabled={!text.trim() && attachments.length === 0}
                onClick={submit}
              >
                <ArrowUp size={17} strokeWidth={2.5} />
              </IconButton>
            )}
          </div>
        </div>
      </div>
      {error && <div className="composer-error">{error}</div>}
    </div>
  );
}
