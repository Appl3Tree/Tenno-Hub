import { getFoundryCount } from "../../domain/items/foundryInventory";
import { dispatchTrackerAction, useTrackerUserState } from "../../store/storeBridge";

const BUTTON = "inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-subtle)] px-3 text-xs font-semibold hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-9";

export function FoundryControls({ catalogId, batchQuantity = 1, itemName }: {
    catalogId: string;
    batchQuantity?: number;
    itemName?: string;
}) {
    const count = useTrackerUserState(state => getFoundryCount(state.inventory.foundryCounts, catalogId));
    const removed = Math.min(batchQuantity, count);
    const addLabel = count ? "Add to Foundry" : "Track in Foundry";
    const adjust = (delta: number) => dispatchTrackerAction(store => store.adjustFoundryCount(catalogId, delta));

    return <div role="group" aria-label={itemName ? `Foundry tracking for ${itemName}` : "Foundry tracking"} className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
            <output className="font-medium tabular-nums text-[color:var(--wf-text-strong)]">{count.toLocaleString()} in Foundry</output>
            <button type="button" className={`${BUTTON} text-[color:var(--wf-accent-text)]`} onClick={() => adjust(batchQuantity)}>
                {addLabel}{batchQuantity > 1 ? ` (+${batchQuantity.toLocaleString()})` : ""}
            </button>
            {count > 0 && <>
                <button type="button" className={BUTTON} onClick={() => adjust(-removed)}>
                    Remove {removed.toLocaleString()} from Foundry
                </button>
                <button type="button" className={`${BUTTON} text-[color:var(--wf-success)]`}
                    onClick={() => dispatchTrackerAction(store => store.claimFoundryItem(catalogId))}>
                    Claim {count.toLocaleString()} to Owned
                </button>
            </>}
        </div>
        <p className="text-xs text-[color:var(--wf-text-muted)]">
            Record builds started in Warframe, then claim here after collecting them in-game. Tracking does not change ingredient or Credit counts.
        </p>
    </div>;
}
