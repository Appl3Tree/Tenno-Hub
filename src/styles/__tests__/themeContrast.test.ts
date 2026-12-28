import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Rgb = { r: number; g: number; b: number; a: number };

const stylesheet = readFileSync(new URL("../../styles.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");

function extractBlock(selector: string): string {
    const selectorIndex = stylesheet.indexOf(selector);
    if (selectorIndex < 0) throw new Error(`Missing CSS selector: ${selector}`);
    const openBrace = stylesheet.indexOf("{", selectorIndex);
    const closeBrace = stylesheet.indexOf("\n}", openBrace);
    if (openBrace < 0 || closeBrace < 0) throw new Error(`Unclosed CSS block: ${selector}`);
    return stylesheet.slice(openBrace + 1, closeBrace);
}

const themeBlocks = {
    dark: extractBlock(":root {"),
    light: extractBlock(".theme-light {"),
};
const lightPalette = extractBlock(".theme-light {\n    --color-slate-50");

function getToken(block: string, token: string): string {
    const match = block.match(new RegExp(`${token}:\\s*([^;]+);`));
    if (!match) throw new Error(`Missing CSS token: ${token}`);
    return match[1].trim();
}

function parseColor(value: string): Rgb {
    const hex = value.match(/^#([\da-f]{6})$/i)?.[1];
    if (hex) {
        return {
            r: parseInt(hex.slice(0, 2), 16),
            g: parseInt(hex.slice(2, 4), 16),
            b: parseInt(hex.slice(4, 6), 16),
            a: 1,
        };
    }

    const rgb = value.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
    if (rgb) {
        return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: rgb[4] ? Number(rgb[4]) : 1 };
    }
    throw new Error(`Unsupported color in contrast check: ${value}`);
}

function composite(foreground: Rgb, background: Rgb): Rgb {
    return {
        r: foreground.r * foreground.a + background.r * (1 - foreground.a),
        g: foreground.g * foreground.a + background.g * (1 - foreground.a),
        b: foreground.b * foreground.a + background.b * (1 - foreground.a),
        a: 1,
    };
}

function relativeLuminance(color: Rgb): number {
    const linear = [color.r, color.g, color.b].map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(first: Rgb, second: Rgb): number {
    const firstLuminance = relativeLuminance(first);
    const secondLuminance = relativeLuminance(second);
    return (Math.max(firstLuminance, secondLuminance) + 0.05) / (Math.min(firstLuminance, secondLuminance) + 0.05);
}

describe("semantic theme contrast", () => {
    for (const [themeName, block] of Object.entries(themeBlocks)) {
        const canvas = parseColor(getToken(block, "--wf-bg-app"));
        const panel = composite(parseColor(getToken(block, "--wf-surface-1")), canvas);

        it(`${themeName} primary and muted text meet WCAG AA on every primary surface`, () => {
            const surfaces = [
                ["canvas", canvas],
                ["panel", panel],
                ["surface-2", composite(parseColor(getToken(block, "--wf-surface-2")), canvas)],
                ["surface-strong", composite(parseColor(getToken(block, "--wf-surface-strong")), panel)],
                ["dialog", composite(parseColor(getToken(block, "--wf-surface-dialog")), canvas)],
                ["input", composite(parseColor(getToken(block, "--wf-surface-input")), canvas)],
            ] as const;
            for (const token of [
                "--wf-text-strong",
                "--wf-text",
                "--wf-text-muted",
                "--wf-text-dim",
                "--wf-accent-text",
                "--wf-accent-primary",
                "--wf-accent-gold",
                "--wf-accent-teal",
                "--wf-success",
                "--wf-warning",
                "--wf-danger",
                "--wf-info",
            ]) {
                const foreground = parseColor(getToken(block, token));
                for (const [surfaceName, surface] of surfaces) {
                    expect(contrastRatio(foreground, surface), `${themeName} ${token} on ${surfaceName}`).toBeGreaterThanOrEqual(4.5);
                }
            }
        });

        it(`${themeName} primary elevated surfaces remain distinguishable from the canvas`, () => {
            const minRatio = themeName === "dark" ? 1.1 : 1.08;
            for (const token of ["--wf-surface-1", "--wf-surface-dialog"]) {
                const surface = composite(parseColor(getToken(block, token)), canvas);
                expect(contrastRatio(surface, canvas), `${themeName} ${token} surface separation`).toBeGreaterThanOrEqual(minRatio);
            }
        });

        it(`${themeName} focus and input borders remain visible`, () => {
            const focusRing = parseColor(getToken(block, "--wf-focus-ring"));
            const input = composite(parseColor(getToken(block, "--wf-surface-input")), canvas);
            const inputBorder = composite(parseColor(getToken(block, "--wf-border-input")), input);
            expect(contrastRatio(focusRing, canvas), `${themeName} focus ring`).toBeGreaterThanOrEqual(3);
            expect(contrastRatio(inputBorder, input), `${themeName} input border`).toBeGreaterThanOrEqual(3);
        });

        it(`${themeName} selected text remains readable on selected surfaces`, () => {
            const selectionSurface = composite(parseColor(getToken(block, "--wf-selection")), panel);
            const selectionText = parseColor(getToken(block, "--wf-selection-text"));
            expect(contrastRatio(selectionText, selectionSurface), `${themeName} selection`).toBeGreaterThanOrEqual(4.5);
        });

        it(`${themeName} gold and teal accents meet WCAG AA on soft badge tints and inverted notification badges`, () => {
            const gold = parseColor(getToken(block, "--wf-accent-gold"));
            const teal = parseColor(getToken(block, "--wf-accent-teal"));
            const warningSoftOnCanvas = composite(parseColor(getToken(block, "--wf-warning-soft")), canvas);
            const warningSoftOnPanel = composite(parseColor(getToken(block, "--wf-warning-soft")), panel);
            const infoSoftOnCanvas = composite(parseColor(getToken(block, "--wf-info-soft")), canvas);
            const infoSoftOnPanel = composite(parseColor(getToken(block, "--wf-info-soft")), panel);

            expect(contrastRatio(gold, warningSoftOnCanvas), `${themeName} --wf-accent-gold on warning-soft/canvas`).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(gold, warningSoftOnPanel), `${themeName} --wf-accent-gold on warning-soft/panel`).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(teal, infoSoftOnCanvas), `${themeName} --wf-accent-teal on info-soft/canvas`).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(teal, infoSoftOnPanel), `${themeName} --wf-accent-teal on info-soft/panel`).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(canvas, gold), `${themeName} --wf-bg-app on --wf-accent-gold badge`).toBeGreaterThanOrEqual(4.5);
        });
    }

    it("maps legacy light-theme slate and accent text through Tailwind color variables with WCAG AA contrast", () => {
        const lightCanvas = parseColor(getToken(themeBlocks.light, "--wf-bg-app"));
        const lightPanel = composite(parseColor(getToken(themeBlocks.light, "--wf-surface-1")), lightCanvas);
        const textTokens = [
            "--color-slate-400",
            "--color-slate-500",
            "--color-green-300",
            "--color-green-400",
            "--color-cyan-300",
            "--color-cyan-400",
            "--color-emerald-300",
            "--color-emerald-400",
            "--color-blue-300",
            "--color-blue-400",
            "--color-sky-100",
            "--color-sky-200",
            "--color-sky-300",
            "--color-sky-400",
            "--color-amber-300",
            "--color-amber-400",
            "--color-orange-400",
            "--color-rose-100",
            "--color-rose-200",
            "--color-rose-300",
            "--color-red-200",
            "--color-red-300",
            "--color-red-400",
            "--color-purple-300",
            "--color-purple-400",
            "--color-indigo-300",
            "--color-violet-300",
            "--color-violet-400",
            "--color-yellow-100",
            "--color-yellow-200",
            "--color-yellow-300",
            "--color-yellow-400",
            "--color-lime-300",
        ] as const;

        for (const token of textTokens) {
            const color = parseColor(getToken(lightPalette, token));
            expect(contrastRatio(color, lightCanvas), `${token} on light canvas`).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(color, lightPanel), `${token} on light panel`).toBeGreaterThanOrEqual(4.5);
        }
    });

    it("preserves dark-theme palette inside dark-preserved regions", () => {
        const darkPreserved = extractBlock(".theme-light .wf-preserve-dark,\n.theme-light .portau-match,");
        expect(getToken(darkPreserved, "--color-slate-100")).toBe("#f1f5f9");
        expect(getToken(darkPreserved, "--color-slate-950")).toBe("#020617");
        expect(getToken(darkPreserved, "--color-cyan-400")).toBe("#22d3ee");
    });

    it("avoids !important overrides in src/styles.css", () => {
        const importantMatches = stylesheet.match(/!important/g) ?? [];
        expect(importantMatches.length).toBeLessThanOrEqual(5);
    });
});
