import { useState, type ReactNode } from "react";
import { useTrackerStore } from "../../store/store";
import { useWorldStateData, useWorldStateNow } from "../../lib/useWorldStateData";
import { EMPTY_NODE_COMPLETED } from "./starChartMapData";
import { IntrinsicsPanel } from "./StarChartProximaView";

type DuviriExperience = {
  id: string;
  nodeId: string;
  legacyNodeIds?: readonly string[];
  countsTowardStarChart?: boolean;
  label: string;
  description: string;
  color: {
    base: string;
    border: string;
    glow: string;
    text: string;
  };
  icon: ReactNode;
};

const DUVIRI_EXPERIENCES: readonly DuviriExperience[] = [
  {
    id: "duviri_isleweaver",
    nodeId: "node:duviri/isleweaver",
    countsTowardStarChart: false,
    label: "Isleweaver",
    description: "Special Undercroft encounter facing Neci Rusalka (tracked separately from the 3 Star Chart Duviri modes).",
    color: {
      base: "#9b4dca",
      border: "rgba(180,100,255,0.45)",
      glow: "rgba(130,50,200,0.35)",
      text: "#d8b4fe",
    },
    icon: (
      <svg viewBox="0 0 24 24" className="w-8 h-8" fill="none" aria-hidden="true">
        <path
          d="M12 3L4 9v6l8 6 8-6V9L12 3z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M12 3v18M4 9l8 6 8-6"
          stroke="currentColor"
          strokeWidth="1"
          strokeOpacity="0.5"
        />
      </svg>
    ),
  },
  {
    id: "duviri_circuit",
    nodeId: "node:mr/duviri/the-circuit",
    legacyNodeIds: ["node:duviri/circuit"],
    label: "The Circuit",
    description: "Run endless Warframe-only rounds for weekly Warframes and Incarnons.",
    color: {
      base: "#e6a817",
      border: "rgba(230,168,23,0.45)",
      glow: "rgba(200,140,20,0.35)",
      text: "#fde68a",
    },
    icon: (
      <svg viewBox="0 0 24 24" className="w-8 h-8" fill="none" aria-hidden="true">
        <polygon
          points="12,2 15.5,9 23,10 17.5,15.5 19,23 12,19.5 5,23 6.5,15.5 1,10 8.5,9"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    id: "duviri_experience",
    nodeId: "node:duviri/experience",
    legacyNodeIds: ["node:mr/duviri/the-duviri-experience"],
    label: "The Duviri Experience",
    description: "Play the full Spiral story with Decrees and open-world side objectives.",
    color: {
      base: "#64748b",
      border: "rgba(148,163,184,0.40)",
      glow: "rgba(100,130,170,0.30)",
      text: "#cbd5e1",
    },
    icon: (
      <svg viewBox="0 0 24 24" className="w-8 h-8" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M12 3C12 3 7 8 7 12s5 9 5 9"
          stroke="currentColor"
          strokeWidth="1"
          strokeOpacity="0.5"
        />
        <path
          d="M12 3C12 3 17 8 17 12s-5 9-5 9"
          stroke="currentColor"
          strokeWidth="1"
          strokeOpacity="0.5"
        />
        <path
          d="M3 12h18"
          stroke="currentColor"
          strokeWidth="1"
          strokeOpacity="0.5"
        />
      </svg>
    ),
  },
  {
    id: "duviri_lone_story",
    nodeId: "node:duviri/lone_story",
    legacyNodeIds: ["node:mr/duviri/the-lone-story"],
    label: "The Lone Story",
    description: "Run the Spiral story straight through with no side objectives.",
    color: {
      base: "#0ea5e9",
      border: "rgba(56,189,248,0.40)",
      glow: "rgba(14,165,233,0.30)",
      text: "#7dd3fc",
    },
    icon: (
      <svg viewBox="0 0 24 24" className="w-8 h-8" fill="none" aria-hidden="true">
        <path
          d="M12 22s-8-6-8-12a8 8 0 1 1 16 0c0 6-8 12-8 12z"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <circle cx="12" cy="10" r="3" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    ),
  },
];

function isExperienceCompleted(
  exp: DuviriExperience,
  nodeCompletedMap: Record<string, boolean>,
): boolean {
  if (nodeCompletedMap[exp.nodeId]) return true;
  if (!exp.legacyNodeIds) return false;
  return exp.legacyNodeIds.some((legacyId) => Boolean(nodeCompletedMap[legacyId]));
}

function formatSpiralMood(state: string): string {
  const cleaned = state.trim();
  if (!cleaned) return "";
  const formatted = cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
  return /spiral$/i.test(formatted) ? formatted : `${formatted} Spiral`;
}

function formatExpiryCountdown(expiry: string | undefined, now: number): string | null {
  if (!expiry) return null;
  const targetMs = Date.parse(expiry);
  if (!Number.isFinite(targetMs)) return null;
  const diffSec = Math.max(0, Math.floor((targetMs - now) / 1000));
  if (diffSec === 0) return "Rotating";
  const hours = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hours > 0) return `${hours}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function DuviriArchway({
  exp,
  isCompleted,
  onToggle,
}: {
  exp: DuviriExperience;
  isCompleted: boolean;
  onToggle: () => void;
}) {
  const { color } = exp;

  return (
    <button
      type="button"
      aria-pressed={isCompleted}
      onClick={onToggle}
      className="group relative flex w-full flex-col items-center rounded-2xl text-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
    >
      <div
        className="relative w-full transition-all duration-200 group-hover:scale-[1.02]"
        style={{
          borderRadius: "50% 50% 6px 6px / 32px 32px 6px 6px",
          border: `1px solid ${isCompleted ? "rgba(52,211,153,0.6)" : color.border}`,
          background: isCompleted
            ? "linear-gradient(180deg, rgba(6,20,14,0.95) 0%, rgba(4,30,20,0.92) 100%)"
            : "linear-gradient(180deg, rgba(8,12,28,0.96) 0%, rgba(5,8,20,0.92) 100%)",
          boxShadow: isCompleted
            ? "0 0 28px rgba(52,211,153,0.20), inset 0 0 40px rgba(52,211,153,0.06)"
            : `0 0 28px ${color.glow}, inset 0 0 40px ${color.glow}`,
          paddingTop: "48px",
          paddingBottom: "24px",
          paddingLeft: "16px",
          paddingRight: "16px",
        }}
      >
        <div
          className="absolute inset-x-4 top-0 h-px"
          style={{
            background: isCompleted
              ? "linear-gradient(90deg, transparent, rgba(52,211,153,0.6), transparent)"
              : `linear-gradient(90deg, transparent, ${color.border}, transparent)`,
            borderRadius: "50%",
            top: "6px",
          }}
        />

        <div
          className="mx-auto mb-4 flex items-center justify-center rounded-full"
          style={{
            width: "56px",
            height: "56px",
            background: isCompleted
              ? "rgba(6,40,24,0.80)"
              : "rgba(10,14,34,0.80)",
            border: `1px solid ${isCompleted ? "rgba(52,211,153,0.40)" : color.border}`,
            color: isCompleted ? "#34d399" : color.text,
          }}
        >
          {exp.icon}
        </div>

        <div
          className="text-sm font-bold uppercase tracking-widest mb-2 leading-tight"
          style={{ color: isCompleted ? "#34d399" : color.text }}
        >
          {exp.label}
        </div>

        <div className="text-[11px] leading-relaxed text-[#94a3b8] px-1">
          {exp.description}
        </div>

        {isCompleted && (
          <div className="mt-4 inline-flex items-center gap-1 rounded-full border border-emerald-800/60 bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
            <svg viewBox="0 0 12 12" className="w-2.5 h-2.5" fill="none" aria-hidden="true">
              <path
                d="M2 6l3 3 5-5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Complete
          </div>
        )}

        <div
          className="absolute bottom-2 left-2 w-4 h-4 opacity-30"
          style={{
            borderLeft: `1px solid ${color.text}`,
            borderBottom: `1px solid ${color.text}`,
          }}
        />
        <div
          className="absolute bottom-2 right-2 w-4 h-4 opacity-30"
          style={{
            borderRight: `1px solid ${color.text}`,
            borderBottom: `1px solid ${color.text}`,
          }}
        />
      </div>

      <div
        className="mt-2 text-[11px] font-medium uppercase tracking-widest"
        style={{ color: isCompleted ? "#6ee7b7" : "rgba(148,163,184,0.7)" }}
      >
        {isCompleted ? "✓ Done" : "Click to mark"}
      </div>
    </button>
  );
}

function StarChartDuviriView({ onBack, isUnlocked, isInModal = false }: { onBack: () => void; isUnlocked: boolean; isInModal?: boolean }) {
  const setNodeCompleted = useTrackerStore((s) => s.setNodeCompleted);
  const nodeCompletedMap = useTrackerStore(
    (s) => s.state.missions?.nodeCompleted ?? EMPTY_NODE_COMPLETED,
  );
  const worldState = useWorldStateData();
  const now = useWorldStateNow();
  const [showIntrinsics, setShowIntrinsics] = useState(false);

  const trackedDuviriExperiences = DUVIRI_EXPERIENCES.filter((exp) => exp.countsTowardStarChart !== false);
  const completedCount = trackedDuviriExperiences.filter((exp) =>
    isExperienceCompleted(exp, nodeCompletedMap),
  ).length;

  const duviriCycle = worldState?.duviriCycle ?? null;
  const spiralMood = duviriCycle?.state ? formatSpiralMood(duviriCycle.state) : null;
  const spiralCountdown = formatExpiryCountdown(duviriCycle?.expiry, now);
  const normalCircuitChoices = duviriCycle?.choices.find(
    (group) => group.category === "normal" || group.categoryKey?.toUpperCase().includes("NORMAL"),
  )?.choices ?? [];
  const steelPathCircuitChoices = duviriCycle?.choices.find(
    (group) => group.category === "hard" || group.categoryKey?.toUpperCase().includes("HARD"),
  )?.choices ?? [];

  if (!isUnlocked) return null;

  return (
    <div className={isInModal ? "flex h-full min-h-0 flex-col" : "flex h-[72vh] min-h-[560px] flex-col"}>
      {showIntrinsics && (
        <IntrinsicsPanel
          mode="duviri"
          onClose={() => setShowIntrinsics(false)}
        />
      )}
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-[color:var(--wf-border-subtle)] flex-shrink-0">
        <button
          type="button"
          className="min-h-10 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
          onClick={onBack}
        >
          ← Back to Star Chart
        </button>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
            Duviri Paradox
          </div>
          <div className="text-xs text-[color:var(--wf-text-muted)]">
            {completedCount}/{trackedDuviriExperiences.length} Star Chart modes complete
          </div>
        </div>
        <button
          type="button"
          className="min-h-10 rounded-lg border border-purple-700/60 bg-purple-950/30 px-3 py-1.5 text-xs text-purple-300 hover:bg-purple-950/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
          onClick={() => setShowIntrinsics(true)}
        >
          Duviri Intrinsics
        </button>
      </div>

      <div
        className="wf-preserve-dark flex-1 overflow-auto"
        style={{
          background:
            "radial-gradient(ellipse at 50% 0%, rgba(40,30,80,0.40) 0%, rgba(2,6,23,0) 70%), rgb(2,6,23)",
        }}
      >
        <div className="flex flex-col items-center px-4 pt-6 pb-3 text-center">
          <div className="mb-1 text-[11px] uppercase tracking-[0.26em] text-[#94a3b8]">
            {spiralMood ? "Current Spiral" : "The Spiral"}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="text-lg font-semibold tracking-wide text-[#e2e8f0]">
              {spiralMood ?? "Duviri"}
            </span>
            {spiralCountdown && (
              <span className="rounded-full border border-violet-500/40 bg-violet-950/50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-violet-200">
                {spiralCountdown}
              </span>
            )}
          </div>
          <div className="mt-1 text-xs text-[#94a3b8]">
            Choose your path through the Undercroft
          </div>

          {(normalCircuitChoices.length > 0 || steelPathCircuitChoices.length > 0) && (
            <div className="mt-4 grid w-full max-w-4xl grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
              {normalCircuitChoices.length > 0 && (
                <div className="rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                    Normal Circuit · Warframes
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {normalCircuitChoices.map((choice) => (
                      <span
                        key={`normal-${choice}`}
                        className="rounded-full border border-sky-700/50 bg-sky-950/40 px-2.5 py-0.5 text-[11px] font-medium text-sky-200"
                      >
                        {choice}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {steelPathCircuitChoices.length > 0 && (
                <div className="rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                    Steel Path Circuit · Incarnon Genesis
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {steelPathCircuitChoices.map((choice) => (
                      <span
                        key={`sp-${choice}`}
                        className="rounded-full border border-amber-700/50 bg-amber-950/40 px-2.5 py-0.5 text-[11px] font-medium text-amber-200"
                      >
                        {choice}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 px-4 pb-6 pt-2 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          {DUVIRI_EXPERIENCES.map((exp) => {
            const completed = isExperienceCompleted(exp, nodeCompletedMap);
            return (
              <DuviriArchway
                key={exp.id}
                exp={exp}
                isCompleted={completed}
                onToggle={() => {
                  const nextCompleted = !completed;
                  setNodeCompleted(exp.nodeId, nextCompleted);
                  if (!nextCompleted && exp.legacyNodeIds) {
                    for (const legacyId of exp.legacyNodeIds) {
                      if (nodeCompletedMap[legacyId]) {
                        setNodeCompleted(legacyId, false);
                      }
                    }
                  }
                }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
export { StarChartDuviriView };
