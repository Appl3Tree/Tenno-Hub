import { describe, expect, it } from "vitest";
import { getRegionResourceProfile as region } from "../regionResources";

describe("regional resource profiles", () => {
    it("does not apply a host planet's pool inside a social hub or resource-free activity", () => {
        expect(region("planet:deimos").ambient.some(row => row.name === "Nano Spores")).toBe(true);
        expect(region("planet:deimos", "node:hub/deimos/sanctum-anatomica")).toMatchObject({ ambientDisposition: "none", ambient: [], conditional: [] });
        expect(region("region:tau_natahgasa")).toMatchObject({ ambientDisposition: "none", ambient: [], conditional: [] });
        expect(region("region:sanctuary", "node:mr/sanctuary/elite-sanctuary-onslaught").ambientDisposition).toBe("none");
        expect(region("region:earth_proxima", "node:mr/earth/free-flight").ambientDisposition).toBe("none");
        expect(region("region:not-mapped").ambientDisposition).toBe("unverified");
    });

    it("keeps Proxima debris, ship pools and planet ground pickups distinct", () => {
        const earth = region("region:earth_proxima");
        expect(earth.ambient.map(row => row.name)).toEqual(["Titanium", "Asterite", "Nullstones"]);
        expect(earth.conditional).toContainEqual(expect.objectContaining({ name: "Ferrite", condition: expect.stringContaining("ground enemies") }));
        expect(earth.conditional.map(row => row.name)).not.toContain("Aucrux Capacitors");
        const veil = region("region:veil_proxima");
        expect(veil.conditional.map(row => row.name)).toEqual(expect.arrayContaining(["Aucrux Capacitors", "Gallos Rods"]));
        expect(veil.conditional.map(row => row.name)).not.toContain("Ferrite");
        expect(veil.note).toContain("no corresponding ground regional pool");
    });

    it("does not assign both Talents to either Uranus Proxima pursuit", () => {
        const wytch = region("region:uranus_proxima", "node:mr/uranus-proxima/the-kuva-wytch");
        const angel = region("region:uranus_proxima", "node:mr/uranus-proxima/scorias-angel");
        expect(wytch.ambientDisposition).toBe("unverified");
        expect(wytch.conditional.map(row => row.name)).toEqual(["Emerald Talent", "Railjack resources"]);
        expect(angel.conditional.map(row => row.name)).toEqual(["Crimson Talent", "Railjack resources"]);
    });

    it("separates Spiral surface gathering, side activities and the Circuit", () => {
        const surface = region("region:duviri", "node:duviri/experience");
        const loneStory = region("region:duviri", "node:duviri/lone_story");
        const circuit = region("region:duviri", "node:mr/duviri/the-circuit");
        expect(surface.ambient.map(row => row.name)).toContain("Silphsela");
        expect(surface.conditional).toContainEqual(expect.objectContaining({ name: "Kullervo's Bane", condition: expect.stringContaining("Anger, Fear or Sorrow") }));
        expect(loneStory.conditional.map(row => row.name)).not.toContain("Enigma Gyrum");
        expect(circuit).toMatchObject({ ambientDisposition: "none", ambient: [] });
        expect(circuit.conditional.map(row => row.name)).toContain("Rune Marrow");
    });

    it("distinguishes special Tau triggers from ordinary Fornax or Perita pickups", () => {
        const fornax = region("region:tau_fornax");
        expect(fornax.ambient.map(resource => resource.name)).toContain("Universal Amniotika");
        expect(fornax.ambient.map(resource => resource.name)).not.toContain("Hive-Drowned Core");
        expect(fornax.conditional).toContainEqual(expect.objectContaining({ name: "Hive-Drowned Core", condition: expect.stringContaining("Black Rain") }));
        const perita = region("region:tau_perita", "node:mr/perita/garnet");
        expect(perita.ambient.map(resource => resource.name)).toEqual(["Distilled Lashali"]);
        expect(perita.conditional).toContainEqual(expect.objectContaining({ name: "Rare Specimens", condition: expect.stringContaining("Garnet guarantees"), sourceIds: ["data:node/perita/garnet"] }));
        const ooid = region("region:tau_perita", "node:mr/perita/ooid");
        expect(ooid.conditional.find(resource => resource.name === "Rare Specimens")?.condition).not.toContain("guarantees");
    });

    it("keeps Dark Refractory launcher, modes and Recall-specific payouts separate", () => {
        const dark = "region:dark_refractory_deimos";
        expect(region(dark).ambientDisposition).toBe("none");
        const descend = region(dark, "node:mr/dark-refractory-deimos/descend");
        expect(descend.ambient.map(resource => resource.name)).toEqual(["Ignia", "Maphica"]);
        const recall = region(dark, "node:mr/dark-refractory-deimos/recall-dactolyst");
        expect(recall.ambient.map(resource => resource.name)).toEqual(["Agnovidisc", "Laudavi", "Servoris"]);
        expect(recall.conditional.map(resource => resource.name)).toEqual(["Ren Hypercore"]);
        expect(region(dark, "node:mr/dark-refractory-deimos/the-guilty").ambientDisposition).toBe("none");
    });
});
