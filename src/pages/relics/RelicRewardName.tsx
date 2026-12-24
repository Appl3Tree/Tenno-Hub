import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import type { RelicEntry, RelicRarity, RelicReward } from "../../domain/catalog/relicCatalog";
import { getSearchDetailRefForCatalogId } from "../../domain/search/catalogDetailRef";
import { buildSearchDetailHash } from "../../domain/search/searchDetailHash";
import {
    compareDucatValue,
    comparePlatValue,
    resolveRelicRewardDucats,
    type RelicRewardPriceLookup,
} from "../../domain/logic/relicEfficiency";
import { formatPlatPrice, lookupMarketPrice, useMarketPrices } from "../../lib/warframeMarket";

const RARITIES: readonly RelicRarity[] = ["Common", "Uncommon", "Rare"];
const RARITY_COLORS: Record<RelicRarity, string> = {
    Common: "text-[color:var(--wf-text-muted)]",
    Uncommon: "text-[color:var(--wf-info)]",
    Rare: "text-[color:var(--wf-accent-gold)]",
};

export function RelicRewardLink({
    reward,
    label,
    className = "",
}: {
    reward: RelicReward;
    label?: ReactNode;
    className?: string;
}) {
    const ref = reward.catalogId ? getSearchDetailRefForCatalogId(reward.catalogId as CatalogId) : null;
    const prefix = reward.quantity && reward.quantity > 1 ? `${reward.quantity}× ` : "";
    const content = (
        <>
            {prefix}
            {label ?? reward.itemName}
        </>
    );

    if (!ref) {
        return <span className={className}>{content}</span>;
    }

    return (
        <button
            type="button"
            onClick={() => {
                window.location.hash = buildSearchDetailHash(ref);
            }}
            className={`min-h-9 min-w-0 truncate text-left underline-offset-2 transition-colors hover:text-[color:var(--wf-accent-text)] hover:underline ${className}`}
        >
            {content}
        </button>
    );
}

export function RelicRewardName({ relic, className }: { relic: RelicEntry; className: string }) {
    const id = useId();
    const nameRef = useRef<HTMLSpanElement>(null);
    const tooltipRef = useRef<HTMLDivElement>(null);
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    const [dismissed, setDismissed] = useState(false);
    const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
    const open = (hovered || focused) && !dismissed;
    const [tier, code] = relic.key.trim().toLowerCase().split(/\s+/);
    const relicId = tier && code ? `data:relic/${tier}/${code}` : relic.key;
    const marketIndex = useMarketPrices();
    const rewardLookup: RelicRewardPriceLookup = (reward) =>
        lookupMarketPrice(marketIndex, { catalogId: reward.catalogId, name: reward.itemName });
    const ducatSummary = open ? compareDucatValue(relic.rewards, rewardLookup) : null;
    const platSummary = open && marketIndex ? comparePlatValue(relic.rewards, rewardLookup) : null;

    useLayoutEffect(() => {
        if (!open) return;
        const placeTooltip = () => {
            const name = nameRef.current?.getBoundingClientRect();
            const tooltip = tooltipRef.current;
            if (!name || !tooltip) return;
            const gap = 10;
            const margin = 8;
            const right = name.right + gap;
            const left = right + tooltip.offsetWidth <= window.innerWidth - margin
                ? right
                : name.left - tooltip.offsetWidth - gap >= margin
                    ? name.left - tooltip.offsetWidth - gap
                    : Math.max(margin, Math.min(name.left, window.innerWidth - tooltip.offsetWidth - margin));
            const top = Math.max(margin, Math.min(name.top, window.innerHeight - tooltip.offsetHeight - margin));
            setPosition({ left, top });
        };
        placeTooltip();
        window.addEventListener("resize", placeTooltip);
        window.addEventListener("scroll", placeTooltip, true);
        return () => {
            window.removeEventListener("resize", placeTooltip);
            window.removeEventListener("scroll", placeTooltip, true);
        };
    }, [open]);

    return (
        <>
            <span
                ref={nameRef}
                className={className}
                tabIndex={0}
                aria-describedby={open ? id : undefined}
                onMouseEnter={() => { setHovered(true); setDismissed(false); }}
                onMouseLeave={() => setHovered(false)}
                onFocus={() => { setFocused(true); setDismissed(false); }}
                onBlur={() => setFocused(false)}
                onKeyDown={(event) => { if (event.key === "Escape") setDismissed(true); }}
            >
                {relic.displayName}
            </span>
            {open && createPortal(
                <div
                    ref={tooltipRef}
                    id={id}
                    role="tooltip"
                    className="pointer-events-none fixed z-[1000] w-80 max-w-[calc(100vw-16px)] rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] p-3 text-xs text-[color:var(--wf-text)] shadow-[var(--wf-shadow-overlay)]"
                    style={{ left: position?.left ?? 0, top: position?.top ?? 0, visibility: position ? "visible" : "hidden" }}
                >
                    <div className="flex items-center gap-2">
                        <CatalogThumb catalogId={relicId} name={relic.displayName} size="xs" />
                        <div className="min-w-0 flex-1">
                            <div className="truncate font-semibold text-[color:var(--wf-text-strong)]">{relic.displayName}</div>
                            <div className="flex flex-wrap items-center gap-x-2 text-[10px] text-[color:var(--wf-text-muted)]">
                                <span>Intact drop chances</span>
                                {ducatSummary ? (
                                    <span className="font-mono text-[color:var(--wf-accent-gold)]">
                                        ~{ducatSummary.intact.toFixed(0)}D / Rad ~{ducatSummary.radiant.toFixed(0)}D
                                    </span>
                                ) : null}
                                {platSummary ? (
                                    <span className="font-mono text-[color:var(--wf-accent-text)]">
                                        ~{formatPlatPrice(platSummary.intact)} / Rad ~{formatPlatPrice(platSummary.radiant)}
                                    </span>
                                ) : null}
                            </div>
                        </div>
                    </div>
                    <div className="mt-2 space-y-2">
                        {RARITIES.map((rarity) => {
                            const rewards = relic.rewards.filter((reward) => reward.rarity === rarity);
                            if (!rewards.length) return null;
                            return (
                                <div key={rarity}>
                                    <div className={`font-semibold ${RARITY_COLORS[rarity]}`}>{rarity}</div>
                                    <div className="mt-1 space-y-1">
                                        {rewards.map((reward, index) => {
                                            const isForma = /forma\s+blueprint/i.test(reward.itemName);
                                            const ducats = isForma ? 0 : resolveRelicRewardDucats(reward, rewardLookup);
                                            const price = !isForma && marketIndex
                                                ? lookupMarketPrice(marketIndex, { catalogId: reward.catalogId, name: reward.itemName })
                                                : null;
                                            return (
                                                <div key={`${reward.itemName}-${index}`} className="flex items-center justify-between gap-2 pl-1">
                                                    <span className="flex min-w-0 items-center gap-1.5">
                                                        <CatalogThumb catalogId={reward.catalogId} name={reward.itemName} batchCount={reward.quantity} size="xs" />
                                                        <span className="min-w-0 truncate">{reward.itemName}</span>
                                                    </span>
                                                    <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums">
                                                        {ducats > 0 ? <span className="text-[color:var(--wf-accent-gold)]">{ducats}D</span> : null}
                                                        {price && price.avgPrice !== null ? (
                                                            <span className="text-[color:var(--wf-accent-text)]">~{formatPlatPrice(price.avgPrice)}</span>
                                                        ) : null}
                                                        <span className="text-[color:var(--wf-text-muted)]">{reward.chance.toFixed(2)}%</span>
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>,
                document.body,
            )}
        </>
    );
}
