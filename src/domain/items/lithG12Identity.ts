/** The two pinned Lith G12 definitions share a market identity and reward table.
 * Both paths may occur in imported inventory. */
const stem = "items:/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrime";
export const LITH_G12_PAIRS = ["Bronze", "Silver", "Gold", "Platinum"].map(suffix =>
    ({ primary: stem + "D" + suffix, alternate: stem + "E" + suffix }));
export function canonicalLithG12Id(id: string): string | undefined {
    return LITH_G12_PAIRS.find(pair => pair.alternate === id)?.primary;
}
