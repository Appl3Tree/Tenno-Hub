import { CatalogThumb } from "../media/CatalogThumb";
import {
    extractInvasionRewardEntries,
    resolveInvasionRewardInventory,
    type InvasionParentWeaponStatus,
    type InvasionRewardEntry,
    type InvasionRewardInventoryLike,
    type InvasionRewardMasteryLike,
} from "../../domain/logic/invasionRewards";
import type { InvasionReward } from "../../lib/worldStateCache";

export interface InvasionRewardInventoryBadgesProps {
    entry: InvasionRewardEntry;
    inventory?: InvasionRewardInventoryLike | null;
    mastery?: InvasionRewardMasteryLike | null;
}

export interface InvasionRewardStatusPillsProps {
    ownedCount: number | null | undefined;
    parentWeaponStatus?: InvasionParentWeaponStatus;
    tooltip?: string;
}

export function InvasionRewardStatusPills({
    ownedCount,
    parentWeaponStatus = null,
    tooltip,
}: InvasionRewardStatusPillsProps) {
    const showCount = typeof ownedCount === "number";
    const showWeaponTag = parentWeaponStatus !== null;

    if (!showCount && !showWeaponTag) return null;

    return (
        <span className="inline-flex shrink-0 flex-wrap items-center gap-1">
            {showCount && (
                <span
                    title={tooltip}
                    className={
                        ownedCount === 0
                            ? "inline-flex items-center rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-px font-mono text-[10px] leading-tight tabular-nums text-[color:var(--wf-text-dim)]"
                            : "inline-flex items-center rounded border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-1.5 py-px font-mono text-[10px] font-medium leading-tight tabular-nums text-[color:var(--wf-text-muted)]"
                    }
                >
                    Have {ownedCount.toLocaleString()}
                </span>
            )}
            {parentWeaponStatus === "mastered" && (
                <span
                    title={tooltip}
                    className="inline-flex items-center rounded border border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] px-1.5 py-px text-[10px] font-semibold leading-tight text-[color:var(--wf-success)]"
                >
                    Mastered
                </span>
            )}
            {parentWeaponStatus === "owned" && (
                <span
                    title={tooltip}
                    className="inline-flex items-center rounded border border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] px-1.5 py-px text-[10px] font-semibold leading-tight text-[color:var(--wf-info)]"
                >
                    Owned
                </span>
            )}
        </span>
    );
}

export function InvasionRewardInventoryBadges({
    entry,
    inventory,
    mastery,
}: InvasionRewardInventoryBadgesProps) {
    const status = resolveInvasionRewardInventory(entry, inventory, mastery);
    return (
        <InvasionRewardStatusPills
            ownedCount={status.ownedCount}
            parentWeaponStatus={status.parentWeaponStatus}
            tooltip={status.tooltip}
        />
    );
}

export interface InvasionRewardListProps {
    reward: InvasionReward | null | undefined;
    fallbackLabel?: string;
    inventory?: InvasionRewardInventoryLike | null;
    mastery?: InvasionRewardMasteryLike | null;
    align?: "left" | "right";
    /** Compact inline rendering inside a faction pill (Dashboard & Notification Bell). */
    variant?: "card" | "pill";
    resolveFallbackThumb?: (itemName: string) => { name: string; catalogId?: string } | null;
}

export function InvasionRewardList({
    reward,
    fallbackLabel,
    inventory,
    mastery,
    align = "left",
    variant = "card",
    resolveFallbackThumb,
}: InvasionRewardListProps) {
    const entries = extractInvasionRewardEntries(reward);

    if (entries.length === 0) {
        if (!fallbackLabel) return null;
        return variant === "pill" ? (
            <strong className="text-[color:var(--wf-text-strong)]">{fallbackLabel}</strong>
        ) : (
            <span className="min-w-0 break-words">{fallbackLabel}</span>
        );
    }

    if (variant === "pill") {
        return (
            <>
                {entries.map((entry, idx) => {
                    const fallbackThumb = !entry.catalogId && resolveFallbackThumb
                        ? resolveFallbackThumb(entry.itemName)
                        : null;
                    const thumbCatalogId = entry.catalogId ?? fallbackThumb?.catalogId;
                    const thumbName = fallbackThumb?.name ?? entry.itemName;
                    return (
                        <span
                            key={`${entry.catalogId ?? entry.itemName}-${idx}`}
                            className="inline-flex max-w-full flex-wrap items-center gap-1.5"
                        >
                            {idx > 0 && <span className="text-[color:var(--wf-text-dim)]">·</span>}
                            <CatalogThumb catalogId={thumbCatalogId} name={thumbName} size="xs" />
                            <strong className="text-[color:var(--wf-text-strong)]">{entry.label}</strong>
                            <InvasionRewardInventoryBadges
                                entry={entry}
                                inventory={inventory}
                                mastery={mastery}
                            />
                        </span>
                    );
                })}
            </>
        );
    }

    const isRight = align === "right";
    return (
        <div className={`mt-1 flex flex-col gap-1 ${isRight ? "items-end" : "items-start"}`}>
            {entries.map((entry, idx) => {
                const fallbackThumb = !entry.catalogId && resolveFallbackThumb
                    ? resolveFallbackThumb(entry.itemName)
                    : null;
                const thumbCatalogId = entry.catalogId ?? fallbackThumb?.catalogId;
                const thumbName = fallbackThumb?.name ?? entry.itemName;
                return (
                    <div
                        key={`${entry.catalogId ?? entry.itemName}-${idx}`}
                        className={`flex max-w-full flex-wrap items-center gap-1.5 leading-tight text-amber-300/80 ${
                            isRight ? "justify-end" : "justify-start"
                        }`}
                    >
                        {!isRight && <CatalogThumb catalogId={thumbCatalogId} name={thumbName} size="xs" />}
                        <span className="min-w-0 break-words">{entry.label}</span>
                        <InvasionRewardInventoryBadges
                            entry={entry}
                            inventory={inventory}
                            mastery={mastery}
                        />
                        {isRight && <CatalogThumb catalogId={thumbCatalogId} name={thumbName} size="xs" />}
                    </div>
                );
            })}
        </div>
    );
}
