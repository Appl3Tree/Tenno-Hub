import { VOID_SURPLUS_REWARDS } from "../../domain/items/voidSurplus";

/** The complete published table includes timed effects and currency payouts
 * that do not have a verified inventory identity. */
export function VoidSurplusRewards() {
    return <details className="mt-2">
        <summary className="cursor-pointer">Void Surplus reward table</summary>
        <p className="mt-1">One purchase per Baro visit costs 50,000 Credits. Each purchase rolls one table reward.</p>
        <ul className="mt-2 space-y-1">
            {VOID_SURPLUS_REWARDS.map(([key, label, quantity, chance]) => <li key={key}>
                {quantity.toLocaleString()} × {label} · {(chance * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%
            </li>)}
        </ul>
        <p className="mt-2">Ki’Teer Nobilis Signa can also be awarded once. Its 5% base chance increases by 4 percentage points per opened Void Surplus.</p>
        <a className="underline" href="https://www.warframe.com/en/patch-notes/pc/39-0-0" target="_blank" rel="noreferrer">Official update notes</a>
        {" · "}<a className="underline" href="https://www.warframe.com/droptables" target="_blank" rel="noreferrer">Official drop tables</a>
    </details>;
}
