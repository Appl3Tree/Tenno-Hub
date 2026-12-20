import type { ReactNode } from "react";
import { CollectionModeButton } from "../../components/collection/CollectionLedgerShell";
import { WorkspacePillButton, WorkspaceSegmentedButton } from "../../components/workspace/WorkspaceChrome";
import { wikiUrl, type TagFilterState } from "./inventoryFormatters";


export function StatBox({
  label,
  value,
  color = "text-[color:var(--wf-text-strong)]",
}: {
  label: string;
  value: string | number;
  color?: string;
}) {
  return (
    <div className="rounded-[20px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-4 py-3">
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
        {label}
      </div>
      <div className={["text-base font-semibold leading-tight", color].join(" ")}>{value}</div>
    </div>
  );
}
export function Label({
  children,
  color = "text-[color:var(--wf-text-muted)]",
}: {
  children: ReactNode;
  color?: string;
}) {
  return (
    <div
      className={[
        "mb-3 text-[11px] font-semibold uppercase tracking-[0.18em]",
        color,
      ].join(" ")}
    >
      {children}
    </div>
  );
}


export function WikiLink({ name }: { name: string }) {
  return (
    <a
      href={wikiUrl(name)}
      target="_blank"
      rel="noopener noreferrer"
      title={`${name} on Warframe Wiki`}
      onClick={(e) => e.stopPropagation()}
      className="shrink-0 text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)] transition-colors"
      aria-label={`${name} wiki`}
    >
      <svg
        className="w-3 h-3"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        <polyline points="15 3 21 3 21 9" />
        <line x1="10" y1="14" x2="21" y2="3" />
      </svg>
    </a>
  );
}


export function TabButton(props: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <CollectionModeButton active={props.active} onClick={props.onClick}>
      {props.label}
    </CollectionModeButton>
  );
}

export function SubTabButton(props: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return <WorkspaceSegmentedButton active={props.active} onClick={props.onClick} className="rounded-lg border border-[color:var(--wf-border-subtle)] px-3 py-1.5 text-sm">{props.label}</WorkspaceSegmentedButton>;
}

export function PillButton(props: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return <WorkspacePillButton label={props.label} active={props.active} onClick={props.onClick} />;
}

export function SafeToSellModeButton(props: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={props.onClick}
      className={[
        "group flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition-all duration-200",
        props.active
          ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)] shadow-[0_0_0_1px_var(--wf-accent-border)]"
          : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
      ].join(" ")}
    >
      <span className="text-sm font-semibold">{props.label}</span>
      <span
        className={[
          "h-2.5 w-2.5 rounded-full transition-all duration-200",
          props.active
            ? "bg-[color:var(--wf-accent-primary)] shadow-[0_0_10px_var(--wf-accent-soft)]"
            : "bg-[color:var(--wf-border-strong)] group-hover:bg-[color:var(--wf-text-dim)]",
        ].join(" ")}
      />
    </button>
  );
}

export function SafeToSellRuleChip(props: {
  label: string;
  description: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      title={props.description}
      onClick={props.onClick}
      className={[
        "group flex min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-all duration-200",
        props.active
          ? "border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-text-strong)]"
          : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
      ].join(" ")}
    >
      <span
        className={[
          "h-2.5 w-2.5 shrink-0 rounded-full transition-colors",
          props.active ? "bg-[color:var(--wf-warning)]" : "bg-[color:var(--wf-border-strong)] group-hover:bg-[color:var(--wf-text-dim)]",
        ].join(" ")}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold leading-tight">{props.label}</span>
      </span>
      <span className={["shrink-0 text-[11px] font-medium uppercase tracking-[0.14em]", props.active ? "text-[color:var(--wf-warning)]" : "text-[color:var(--wf-text-dim)] group-hover:text-[color:var(--wf-text-muted)]"].join(" ")}>
        {props.active ? "Keep" : "Allow"}
      </span>
    </button>
  );
}

export function SafeToSellStatusPill(props: {
  tone: "safe" | "protected" | "neutral";
  children: ReactNode;
}) {
  const toneClass =
    props.tone === "safe"
      ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
      : props.tone === "protected"
        ? "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]";
  return <span className={["rounded-full border px-3 py-1.5 text-xs", toneClass].join(" ")}>{props.children}</span>;
}

export function FilterTagButton(props: {
  label: ReactNode;
  state?: TagFilterState;
  onClick: () => void;
  title?: string;
}) {
  const state = props.state;
  return (
    <button
      title={props.title}
      className={[
        "rounded-full px-3 py-1.5 text-sm border transition-colors",
        state === "include"
          ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
          : state === "exclude"
            ? "border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]"
            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
      ].join(" ")}
      onClick={props.onClick}
    >
      <span className={state === "exclude" ? "line-through decoration-rose-300/70" : undefined}>
        {props.label}
      </span>
    </button>
  );
}
