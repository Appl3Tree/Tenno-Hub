import { VOID_SURPLUS_REWARDS } from "../../domain/items/voidSurplus";
import { DossierDeferredThumb } from "../dossier/DossierDeferredThumb";

const VOID_SURPLUS_MEDIA_HINTS: Readonly<Record<string, { catalogId?: string; name: string }>> = {
    "2X Forma": { name: "Forma" },
    "10X Aya": { name: "Aya" },
    "Orokin Catalyst Blueprint": { name: "Orokin Catalyst Blueprint" },
    "Orokin Reactor Blueprint": { name: "Orokin Reactor Blueprint" },
    "Exilus Warframe Adapter": { name: "Exilus Warframe Adapter" },
    "Exilus Weapon Adapter": { name: "Exilus Weapon Adapter" },
    "Credit Booster": { name: "Credit Booster" },
    "Resource Booster": { name: "Resource Booster" },
    "Resource Drop Chance Booster": { name: "Resource Drop Chance Booster" },
    "Affinity Booster": { name: "Affinity Booster" },
    "Mod Drop Chance Booster": { name: "Mod Drop Chance Booster" },
    "10X Universal Medallions": { name: "Universal Medallion" },
    "Omni Forma": { name: "Omni Forma" },
    "1000X Ducats": { name: "Orokin Ducats" },
    "15000 Endo": { catalogId: "currency:endo", name: "Endo" },
    "35000X Kuva": { name: "Kuva" },
    "Legendary Core": { name: "Legendary Core" },
};

/** The complete published table includes timed effects and currency payouts
 * that do not have a verified inventory identity. */
export function VoidSurplusRewards() {
    return <details className="mt-2">
        <summary className="cursor-pointer">Void Surplus reward table</summary>
        <p className="mt-1">One purchase per Baro visit costs 50,000 Credits. Each purchase rolls one table reward.</p>
        <ul className="mt-2 space-y-1">
            {VOID_SURPLUS_REWARDS.map(([key, label, quantity, chance]) => {
                const hint = VOID_SURPLUS_MEDIA_HINTS[key];
                return (
                    <li key={key} className="flex items-center gap-2">
                        <DossierDeferredThumb
                            catalogId={hint?.catalogId}
                            name={hint?.name ?? label}
                            size="xs"
                        />
                        <span>
                            {quantity.toLocaleString()} × {label} · {(chance * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%
                        </span>
                    </li>
                );
            })}
        </ul>
        <p className="mt-2">Ki’Teer Nobilis Signa can also be awarded once. Its 5% base chance increases by 4 percentage points per opened Void Surplus.</p>
        <a className="underline" href="https://www.warframe.com/en/patch-notes/pc/39-0-0" target="_blank" rel="noreferrer">Official update notes</a>
        {" · "}<a className="underline" href="https://www.warframe.com/droptables" target="_blank" rel="noreferrer">Official drop tables</a>
    </details>;
}
