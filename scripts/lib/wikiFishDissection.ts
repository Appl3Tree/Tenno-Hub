import { parseWikitextTables, type WikiPageObservation } from "./onlineAcquisitionCorpus";

const SIZES = ["Small", "Medium", "Large"] as const;
const GRADES = ["Basic", "Adorned", "Magnificent"] as const;

export interface WikiFishDissectionCell {
    grade: (typeof SIZES | typeof GRADES)[number];
    sizeCode: string;
    product: string;
    quantity: number;
    locator: string;
    excerpt: string;
}

/** Read the species page's size-column quantities without any client data or shipped routes. */
export function readWikiFishSpeciesDissection(
    page: Pick<WikiPageObservation, "fullAcquisitionSections">,
): WikiFishDissectionCell[] {
    const lead = page.fullAcquisitionSections.find(section => section.headingPath === "Lead");
    if (!lead) return [];
    let parsed: WikiFishDissectionCell[] | undefined;
    for (const table of parseWikitextTables(lead.wikitext, lead.locator)) {
        const regular = table.headers[0] === "Small";
        const grades = regular ? SIZES : GRADES;
        if (table.headers.length !== grades.length || grades.some((grade, index) => table.headers[index] !== grade)) continue;
        for (const row of table.rows) {
            // Standing rows in Eidolon and Orb Vallis tables do not contain part tokens.
            if (!row.rawCells.some(cell => cell.includes("{{Resource|"))) continue;
            if (parsed || row.rawCells.length !== grades.length) return [];
            parsed = [];
            for (const [index, grade] of grades.entries()) {
                const sizeCode = (regular ? "SML" : "BAM").charAt(index);
                const seen = new Set<string>();
                for (const rawToken of row.rawCells[index]!.split(/<br\s*\/?>|\r?\n/i)) {
                    const excerpt = rawToken.trim();
                    if (!excerpt) continue;
                    const token = /^\{\{Resource\|([^{}|]+)\}\}\s*x([1-9]\d*)$/.exec(excerpt);
                    const product = token?.[1]?.trim();
                    const quantity = Number(token?.[2]);
                    if (!product || !Number.isSafeInteger(quantity) || seen.has(product)) return [];
                    seen.add(product);
                    parsed.push({ product, quantity, grade, sizeCode,
                        locator: `${row.locator}.column[${grade}].part[${product}]`, excerpt });
                }
                if (!seen.size) return [];
            }
        }
    }
    return parsed ?? [];
}
