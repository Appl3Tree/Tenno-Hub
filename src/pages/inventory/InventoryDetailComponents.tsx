import type { ReactNode } from "react";
import { CollectionModeButton } from "../../components/collection/CollectionLedgerShell";
import { WorkspacePillButton, WorkspaceSegmentedButton } from "../../components/workspace/WorkspaceChrome";
import { wikiUrl, type TagFilterState } from "./inventoryFormatters";


export function StatBox({
  label,
  value,
  color = "text-slate-200",
}: {
  label: string;
  value: string | number;
  color?: string;
}) {
  return (
    <div className="rounded-[20px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-4 py-3">
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
        {label}
      </div>
      <div className={["text-base font-semibold leading-tight", color].join(" ")}>{value}</div>
    </div>
  );
}
export function Label({
  children,
  color = "text-slate-400",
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
      className="shrink-0 text-slate-600 hover:text-slate-300 transition-colors"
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
  return <WorkspaceSegmentedButton active={props.active} onClick={props.onClick} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm">{props.label}</WorkspaceSegmentedButton>;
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
          ? "border-cyan-700/60 bg-cyan-950/24 text-cyan-100 shadow-[0_0_0_1px_rgba(8,145,178,0.16)]"
          : "border-slate-800/80 bg-slate-950/18 text-slate-300 hover:border-slate-700 hover:bg-slate-900/55",
      ].join(" ")}
    >
      <span className="text-sm font-semibold">{props.label}</span>
      <span
        className={[
          "h-2.5 w-2.5 rounded-full transition-all duration-200",
          props.active
            ? "bg-cyan-300 shadow-[0_0_10px_rgba(103,232,249,0.45)]"
            : "bg-slate-700 group-hover:bg-slate-500",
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
          ? "border-amber-700/45 bg-amber-950/18 text-amber-100 shadow-[0_0_0_1px_rgba(180,83,9,0.12)]"
          : "border-slate-800/80 bg-slate-950/16 text-slate-300 hover:border-slate-700 hover:bg-slate-900/55",
      ].join(" ")}
    >
      <span
        className={[
          "h-2.5 w-2.5 shrink-0 rounded-full transition-colors",
          props.active ? "bg-amber-300 shadow-[0_0_10px_rgba(252,211,77,0.45)]" : "bg-slate-700 group-hover:bg-slate-500",
        ].join(" ")}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold leading-tight">{props.label}</span>
      </span>
      <span className={["shrink-0 text-[11px] font-medium uppercase tracking-[0.14em]", props.active ? "text-amber-200/80" : "text-slate-500 group-hover:text-slate-400"].join(" ")}>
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
      ? "border-emerald-800/40 bg-emerald-950/20 text-emerald-200"
      : props.tone === "protected"
        ? "border-amber-800/40 bg-amber-950/20 text-amber-200"
        : "border-slate-800 bg-slate-900/70 text-slate-300";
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
          ? "bg-slate-100 text-slate-900 border-slate-100"
          : state === "exclude"
            ? "bg-rose-950/30 text-rose-200 border-rose-800/70"
            : "bg-slate-950/40 text-slate-200 border-slate-700 hover:bg-slate-900",
      ].join(" ")}
      onClick={props.onClick}
    >
      <span className={state === "exclude" ? "line-through decoration-rose-300/70" : undefined}>
        {props.label}
      </span>
    </button>
  );
}
