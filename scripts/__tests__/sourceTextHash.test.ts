import { describe, expect, it } from "vitest";
import { sha256SourceText } from "../lib/sourceTextHash";

describe("source text checksums", () => {
    it("is independent of checkout line endings and still detects content changes", () => {
        expect(sha256SourceText("a\r\nb\r\n")).toBe(sha256SourceText("a\nb\n"));
        expect(sha256SourceText(Buffer.from("a\r\nb\r\n", "utf8"))).toBe(sha256SourceText("a\nb\n"));
        expect(sha256SourceText("a\nb\n")).not.toBe(sha256SourceText("a\nc\n"));
    });
});
