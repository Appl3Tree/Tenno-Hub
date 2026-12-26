import { createHash } from "node:crypto";

/** Hash source text consistently across Git's LF and CRLF checkouts. */
export function sha256SourceText(text: string | Buffer): string {
    const normalized = (typeof text === "string" ? text : text.toString("utf8")).replace(/\r\n/g, "\n");
    return createHash("sha256").update(normalized, "utf8").digest("hex");
}
