export function toYMD(d: Date): string {
    if (Number.isNaN(d.getTime())) throw new RangeError("Invalid time value");
    const year = String(d.getFullYear()).padStart(4, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}
