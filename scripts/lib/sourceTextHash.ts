import { createHash } from "node:crypto";

/** Hash source text consistently across Git's LF and CRLF checkouts. */
export function sha256SourceText(text: string): string {
    return createHash("sha256").update(text.replace(/\r\n/g, "\n"), "utf8").digest("hex");
}
