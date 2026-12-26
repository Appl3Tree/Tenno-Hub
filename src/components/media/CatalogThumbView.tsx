import { memo, useEffect, useState } from "react";
import type { CatalogMediaTreatment, ResolvedCatalogMedia } from "../../domain/catalog/catalogMedia";
import { buildBuiltinMediaUrl, SIZE_CLASSES, SIZE_PX, type CatalogThumbSize } from "./catalogThumbAssets";

const warmLoadedUrls = new Set<string>();

const REFINEMENT_RING_CLASS: Partial<Record<CatalogMediaTreatment, string>> = {
    relic_intact: "border-[color:var(--wf-border-subtle)]",
    relic_exceptional: "border-emerald-400/55 ring-1 ring-emerald-400/20",
    relic_flawless: "border-sky-400/60 ring-1 ring-sky-400/25",
    relic_radiant: "border-amber-400/75 ring-1 ring-amber-400/35",
};

export function BlueprintBackdropSvg() {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 64 64"
            className="pointer-events-none absolute inset-0 h-full w-full"
            preserveAspectRatio="xMidYMid slice"
        >
            <rect width="64" height="64" fill="#0b2444" />
            <path
                d="M0 16H64M0 32H64M0 48H64M16 0V64M32 0V64M48 0V64"
                fill="none"
                stroke="rgba(125,211,252,0.17)"
                strokeWidth="0.7"
            />
            <circle cx="32" cy="32" r="22" fill="none" stroke="rgba(125,211,252,0.24)" strokeWidth="0.9" strokeDasharray="3 2" />
            <path
                d="M 4 12 L 4 4 L 12 4 M 52 4 L 60 4 L 60 12 M 60 52 L 60 60 L 52 60 M 12 60 L 4 60 L 4 52"
                fill="none"
                stroke="rgba(125,211,252,0.6)"
                strokeWidth="1.3"
            />
        </svg>
    );
}

export function SpoilerLockSvg() {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className="h-1/2 w-1/2 text-[color:var(--wf-text-dim)]"
        >
            <rect x="5" y="11" width="14" height="9" rx="2" />
            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
    );
}


function FailedThumbOnlineRecovery({ onRecover }: { onRecover: () => void }) {
    useEffect(() => {
        window.addEventListener("online", onRecover);
        return () => window.removeEventListener("online", onRecover);
    }, [onRecover]);
    return null;
}

export interface CatalogThumbViewProps {
    resolved: ResolvedCatalogMedia;
    alt?: string;
    size?: CatalogThumbSize;
    fit?: "contain" | "cover";
    eager?: boolean;
    className?: string;
}

export const CatalogThumbView = memo(function CatalogThumbView({
    resolved,
    alt,
    size = "sm",
    fit = "contain",
    eager = false,
    className = "",
}: CatalogThumbViewProps) {
    const imgUrl = resolved.treatment === "svg_builtin"
        ? buildBuiltinMediaUrl(resolved.builtinKey)
        : size === "xl"
            ? (resolved.detailUrl ?? resolved.thumbUrl)
            : resolved.thumbUrl;

    const srcSet =
        resolved.treatment !== "svg_builtin" &&
        resolved.thumbUrl &&
        resolved.detailUrl &&
        resolved.detailUrl !== resolved.thumbUrl &&
        (size === "lg" || size === "xl")
            ? `${resolved.thumbUrl} 1x, ${resolved.detailUrl} 2x`
            : undefined;

    const renderKey = `${resolved.canonicalId ?? ""}|${resolved.assetKey ?? ""}|${resolved.treatment}|${resolved.badge ?? ""}|${resolved.builtinKey ?? ""}`;
    const [loadState, setLoadState] = useState<{
        key: string;
        loaded: boolean;
        retryCount: number;
        failed: boolean;
    }>({
        key: renderKey,
        loaded: false,
        retryCount: 0,
        failed: false,
    });

    const effectiveRetry = loadState.key === renderKey ? loadState.retryCount : 0;
    const srcWithRetry =
        imgUrl && effectiveRetry > 0
            ? `${imgUrl}${imgUrl.includes("?") ? "&" : "?"}r=${effectiveRetry}`
            : imgUrl;
    const isWarmCached = Boolean(srcWithRetry && warmLoadedUrls.has(srcWithRetry));
    const effectiveLoaded = isWarmCached || (loadState.key === renderKey ? loadState.loaded : false);
    const effectiveFailed = loadState.key === renderKey ? loadState.failed : false;

    const isBlueprint =
        resolved.treatment === "blueprint_product" || resolved.treatment === "blueprint_part";
    const isRiven = resolved.treatment === "riven_card";
    const isSpoiler = resolved.status === "spoiler_concealed";
    const dimensionPx = SIZE_PX[size];
    const normalizedAlt = typeof alt === "string" ? alt.trim() : "";
    const isDecorative = normalizedAlt.length === 0;
    const accessibleLabel = isSpoiler
        ? isDecorative
            ? ""
            : "Spoiler-protected catalog entry"
        : isDecorative
            ? ""
            : isBlueprint
                ? `${normalizedAlt} (Blueprint)`
                : normalizedAlt;

    const showBadge = Boolean(resolved.badge && size !== "xs" && !isSpoiler);
    const frameTreatmentClasses = isSpoiler
        ? "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-2)]"
        : isBlueprint
            ? "border-sky-400/60"
            : isRiven
                ? "border-purple-400/70 ring-1 ring-purple-400/25"
                : REFINEMENT_RING_CLASS[resolved.treatment] ?? "border-[color:var(--wf-border-strong)]/70";
    const specimenWellStyle = isSpoiler
        ? undefined
        : isBlueprint
            ? { background: "radial-gradient(circle at 50% 38%, #12345e 0%, #081a34 100%)" }
            : isRiven
                ? { background: "radial-gradient(circle at 50% 38%, #341456 0%, #120624 100%)" }
                : { background: "radial-gradient(circle at 50% 38%, #1d2c46 0%, #0a101d 100%)" };
    const isFocusSvg = Boolean(resolved.builtinKey?.startsWith("focus:"));
    const imgFilterStyle = isFocusSvg
        ? { filter: "invert(1) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.85))" }
        : isBlueprint
            ? { filter: "drop-shadow(0 1px 2px rgba(0, 0, 0, 0.9)) drop-shadow(0 0 2.5px rgba(125, 211, 252, 0.42))" }
            : { filter: "drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.72)) drop-shadow(0 0 1px rgba(226, 232, 240, 0.42))" };

    return (
        <span
            data-catalog-thumb=""
            data-media-status={resolved.status}
            data-media-treatment={resolved.treatment}
            data-media-asset={resolved.assetKey ?? ""}
            aria-hidden={isDecorative ? "true" : undefined}
            role={!isDecorative && (!srcWithRetry || effectiveFailed || isSpoiler) ? "img" : undefined}
            aria-label={!isDecorative && (!srcWithRetry || effectiveFailed || isSpoiler) ? accessibleLabel : undefined}
            style={specimenWellStyle}
            className={[
                "relative inline-flex aspect-square shrink-0 items-center justify-center overflow-hidden border select-none",
                SIZE_CLASSES[size],
                frameTreatmentClasses,
                className,
            ].join(" ")}
        >
            {isBlueprint ? <BlueprintBackdropSvg /> : null}
            {isSpoiler ? (
                <SpoilerLockSvg />
            ) : srcWithRetry && !effectiveFailed ? (
                <img
                    key={renderKey}
                    src={srcWithRetry}
                    srcSet={effectiveRetry === 0 ? srcSet : undefined}
                    alt={accessibleLabel}
                    width={dimensionPx}
                    height={dimensionPx}
                    loading={eager ? "eager" : "lazy"}
                    decoding="async"
                    onLoad={() => {
                        if (srcWithRetry) warmLoadedUrls.add(srcWithRetry);
                        if (!isWarmCached) {
                            setLoadState({
                                key: renderKey,
                                loaded: true,
                                retryCount: effectiveRetry,
                                failed: false,
                            });
                        }
                    }}
                    onError={() => {
                        if (effectiveRetry < 1 && typeof window !== "undefined") {
                            window.setTimeout(() => {
                                setLoadState({
                                    key: renderKey,
                                    loaded: false,
                                    retryCount: effectiveRetry + 1,
                                    failed: false,
                                });
                            }, 900);
                        } else {
                            setLoadState({
                                key: renderKey,
                                loaded: false,
                                retryCount: effectiveRetry,
                                failed: true,
                            });
                        }
                    }}
                    style={imgFilterStyle}
                    className={[
                        "relative z-[1] h-full w-full",
                        isWarmCached ? "" : "transition-opacity duration-75",
                        fit === "cover" ? "object-cover" : "object-contain",
                        isBlueprint ? "p-[10%]" : "p-[5%]",
                        effectiveLoaded ? "opacity-100" : "opacity-0",
                    ].join(" ")}
                />
            ) : resolved.status === "loading" ? (
                <span style={{ backgroundColor: "rgba(203, 213, 225, 0.55)" }} className="h-2.5 w-2.5 rounded-full" />
            ) : (
                <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    style={{ color: "#cbd5e1" }}
                    className="relative z-[1] h-1/2 w-1/2"
                >
                    <path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z" />
                    <path d="M12 12 4 7.5M12 12l8-4.5M12 12v9" />
                </svg>
            )}

            {showBadge ? (
                <span
                    aria-hidden="true"
                    style={{
                        backgroundColor: "rgba(6, 12, 24, 0.92)",
                        color: "#f8fafc",
                        borderTop: "1px solid rgba(148, 163, 184, 0.38)",
                        borderLeft: "1px solid rgba(148, 163, 184, 0.38)",
                    }}
                    className={[
                        "pointer-events-none absolute bottom-0 right-0 z-[2] rounded-tl px-1 py-px font-mono font-bold leading-none tracking-tight shadow-sm",
                        size === "sm" ? "text-[7px]" : size === "md" ? "text-[8px]" : "text-[9px]",
                    ].join(" ")}
                >
                    {resolved.badge}
                </span>
            ) : null}

            {resolved.treatment === "blueprint_part" && size !== "xs" && !isSpoiler ? (
                <span
                    aria-hidden="true"
                    style={{
                        backgroundColor: "rgba(56, 189, 248, 0.92)",
                        color: "#06101f",
                    }}
                    className="pointer-events-none absolute left-0.5 top-0.5 z-[2] rounded px-0.5 text-[7px] font-bold uppercase leading-tight"
                >
                    BP
                </span>
            ) : null}
            {resolved.treatment === "beast_claws" && size !== "xs" && !isSpoiler ? (
                <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    style={{
                        backgroundColor: "rgba(41, 18, 5, 0.9)",
                        color: "#fcd34d",
                    }}
                    className="pointer-events-none absolute left-0.5 top-0.5 z-[2] h-3 w-3 rounded p-0.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                >
                    <path d="M3 13 8 3M7 13 12 3M11 13 14 7" />
                </svg>
            ) : null}
            {effectiveFailed ? (
                <FailedThumbOnlineRecovery
                    onRecover={() => setLoadState({ key: renderKey, loaded: false, retryCount: 0, failed: false })}
                />
            ) : null}
        </span>
    );
});
