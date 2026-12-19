export function readField(value: unknown, key: string): unknown {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    return (value as Record<string, unknown>)[key];
}

export function getRawLotusPath(raw: unknown): string | null {
    const path = readField(readField(raw, "rawLotus"), "path");
    return typeof path === "string" ? path : null;
}
