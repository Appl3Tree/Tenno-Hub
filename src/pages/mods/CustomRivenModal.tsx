import { useMemo, useState, useRef, useEffect, useId } from "react";
import { getWeaponCatalog } from "../../domain/catalog/weaponCatalog";
import {
  CURRENT_RIVEN_STAT_MULTIPLIER,
  CUSTOM_RIVEN_STAT_DEFS,
  formatRivenStatValue,
  generateCustomRivenName,
  getCustomRivenStatDef,
  getCustomRivenStatDefsForWeapon,
  normalizeCustomRivenStats,
  normalizeRivenWeaponFamilyKey,
  type CustomRivenRecord as CustomRivenInventoryRecord,
  type CustomRivenStatValue,
} from "../../domain/rivens";
import ALL_RAW from "../../data/_generated/weapons-lean.auto.json";
import { makeRivenId, POLARITIES, polImg } from "./rivenModalHelpers";
import { InfoHint } from "../../ui/components/InfoHint";
import { useAccessibleDialog } from "../../ui/hooks/useAccessibleDialog";
import { CatalogThumb } from "../../components/media/CatalogThumb";

function getSupplementalRivenWeapons() {
  const out = new Map<string, ReturnType<typeof getWeaponCatalog>[number]>();
  for (const raw of ALL_RAW as Array<Record<string, unknown>>) {
    const name = String(raw.name ?? "");
    const uniqueName = String(raw.uniqueName ?? "");
    const disposition = Number(raw.omegaAttenuation ?? 0);
    const category = String(raw.category ?? "");
    const type = String(raw.type ?? "");
    const lowerUniqueName = uniqueName.toLowerCase();

    const looksLikeKitgunChamber =
      category === "Misc" &&
      disposition > 0 &&
      (lowerUniqueName.includes("/barrel/") || lowerUniqueName.includes("/barrels/")) &&
      (lowerUniqueName.includes("/solarisunited/") || lowerUniqueName.includes("/infested/"));

    if (!looksLikeKitgunChamber || !name) continue;

    const weaponCategory =
      type.toLowerCase() === "rifle" || type.toLowerCase() === "primary"
        ? "Primary"
        : "Secondary";

    out.set(uniqueName, {
      uniqueName,
      name,
      category: weaponCategory,
      weaponType: weaponCategory === "Primary" ? "Rifle" : "Pistol",
      modCompat: weaponCategory === "Primary" ? "Rifle" : "Pistol",
      damage: {
        total: 0,
        impact: 0,
        puncture: 0,
        slash: 0,
        heat: 0,
        cold: 0,
        electricity: 0,
        toxin: 0,
        blast: 0,
        radiation: 0,
        gas: 0,
        magnetic: 0,
        viral: 0,
        corrosive: 0,
        void: 0,
        tau: 0,
        true: 0,
      },
      critChance: 0,
      critMultiplier: 1.5,
      statusChance: 0,
      fireRate: 1,
      magazineSize: 1,
      ammoCostPerShot: 1,
      hasExplicitMagazineSize: false,
      reloadTime: 0,
      multishot: 1,
      trigger: "Auto",
      chargeTime: null,
      polarities: [],
      canOverLevel: false,
      baseSlotCount: 8,
      disposition,
      attacks: [],
      tags: [],
      isProgenitorWeapon: false,
    });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}


function formatCustomRivenStatsLabel(stats: CustomRivenStatValue[]): string {
  return stats
    .filter((stat) => stat.value !== 0)
    .map((stat) => {
      const definition = getCustomRivenStatDef(stat.stat);
      if (!definition) return `${stat.value > 0 ? "+" : ""}${stat.value.toFixed(1)} ${stat.stat}`;
      return formatRivenStatValue(definition, stat.value);
    })
    .join("  ·  ");
}


export function CustomRivenModal({
  open,
  initial,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: CustomRivenInventoryRecord | null;
  onClose: () => void;
  onSave: (record: CustomRivenInventoryRecord) => void;
}) {
  if (!open) return null;
  const modalKey = initial ? `${initial.id}:${initial.updatedAtIso}` : "new";
  return <CustomRivenModalInner key={modalKey} initial={initial} onClose={onClose} onSave={onSave} />;
}

function CustomRivenModalInner({
  initial,
  onClose,
  onSave,
}: {
  initial: CustomRivenInventoryRecord | null;
  onClose: () => void;
  onSave: (record: CustomRivenInventoryRecord) => void;
}) {
  const eligibleWeapons = useMemo(
    () => {
      const combined = new Map<string, ReturnType<typeof getWeaponCatalog>[number]>();
      for (const weapon of getWeaponCatalog().filter((entry) => !entry.isExalted && entry.disposition > 0)) {
        combined.set(weapon.uniqueName, weapon);
      }
      for (const weapon of getSupplementalRivenWeapons()) {
        if (!combined.has(weapon.uniqueName)) combined.set(weapon.uniqueName, weapon);
      }
      return [...combined.values()].sort((a, b) => a.name.localeCompare(b.name));
    },
    [],
  );
  const initialStats = initial && initial.stats.length > 0 ? normalizeCustomRivenStats(initial) : null;
  const defaultWeapon = eligibleWeapons[0] ?? null;
  const [weaponUniqueName, setWeaponUniqueName] = useState(
    () => initial?.sourceWeaponUniqueName ?? defaultWeapon?.uniqueName ?? "",
  );
  const [weaponQuery, setWeaponQuery] = useState(
    () => initial?.sourceWeaponName ?? defaultWeapon?.name ?? "",
  );
  const [weaponPickerOpen, setWeaponPickerOpen] = useState(false);
  const [customName, setCustomName] = useState<string | null>(() => (initial ? initial.name : null));
  const [drain, setDrain] = useState(() => initial?.drain ?? 16);
  const [polarity, setPolarity] = useState(() => initial?.polarity ?? "");
  const [polarityPickerOpen, setPolarityPickerOpen] = useState(false);
  const [stats, setStats] = useState<CustomRivenStatValue[]>(() =>
    initialStats
      ? initialStats.map((stat) => ({ ...stat, stat: getCustomRivenStatDef(stat.stat)?.key ?? stat.stat }))
      : [{ stat: "damage", value: 0 }, { stat: "criticalChance", value: 0 }],
  );
  const [statQueries, setStatQueries] = useState<string[]>(() =>
    initialStats
      ? initialStats.map((stat) => getCustomRivenStatDef(stat.stat)?.label ?? stat.stat)
      : ["Damage", "Critical Chance"],
  );
  const [openStatPickerIndex, setOpenStatPickerIndex] = useState<number | null>(null);
  const [statSigns, setStatSigns] = useState<Array<1 | -1>>(() =>
    (initialStats ? initialStats.map((stat) => (stat.value < 0 ? -1 : 1)) : [1, 1]) as Array<1 | -1>,
  );
  const dialogTitleId = useId();
  const weaponInputId = useId();
  const rivenNameInputId = useId();
  const statsGroupLabelId = useId();
  const capacityInputId = useId();
  const polarityButtonId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const weaponPickerRef = useRef<HTMLDivElement | null>(null);
  const polarityPickerRef = useRef<HTMLDivElement | null>(null);
  const statPickerRefs = useRef<Array<HTMLDivElement | null>>([]);

  const selectedWeapon = useMemo(
    () => eligibleWeapons.find((weapon) => weapon.uniqueName === weaponUniqueName) ?? null,
    [eligibleWeapons, weaponUniqueName],
  );
  const filteredWeapons = useMemo(() => {
    const query = weaponQuery.trim().toLowerCase();
    if (!query) return eligibleWeapons.slice(0, 40);
    const direct = eligibleWeapons.filter((weapon) => weapon.name.toLowerCase().includes(query));
    return direct.slice(0, 40);
  }, [eligibleWeapons, weaponQuery]);
  const availableStats = getCustomRivenStatDefsForWeapon(selectedWeapon);
  const selectedWeaponName = selectedWeapon?.name ?? "";
  const generatedName = useMemo(
    () => (selectedWeaponName ? generateCustomRivenName(selectedWeaponName, stats) : ""),
    [selectedWeaponName, stats],
  );
  const effectiveName = customName !== null ? customName : generatedName;
  const saveDisabled = !selectedWeapon || !effectiveName.trim() || stats.filter((stat) => stat.value !== 0).length === 0;

  useEffect(() => {
    if (!weaponPickerOpen) return;
    function handlePointerDown(event: MouseEvent) {
      if (!weaponPickerRef.current?.contains(event.target as Node)) setWeaponPickerOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [weaponPickerOpen]);

  useEffect(() => {
    if (!polarityPickerOpen) return;
    function handlePointerDown(event: MouseEvent) {
      if (!polarityPickerRef.current?.contains(event.target as Node)) setPolarityPickerOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [polarityPickerOpen]);

  useEffect(() => {
    if (openStatPickerIndex === null) return;
    const activeIndex = openStatPickerIndex;
    function handlePointerDown(event: MouseEvent) {
      const activeRef = statPickerRefs.current[activeIndex];
      if (!activeRef?.contains(event.target as Node)) setOpenStatPickerIndex(null);
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [openStatPickerIndex]);

  function updateStat(index: number, next: Partial<CustomRivenStatValue>) {
    setStats((prev) =>
      prev.map((stat, i) => {
        if (i !== index) return stat;
        const updated = { ...stat, ...next };
        const definition = getCustomRivenStatDef(updated.stat);
        if (definition && !definition.canBeNegative && updated.value < 0) updated.value = Math.abs(updated.value);
        return updated;
      }),
    );
  }

  function updateStatQuery(index: number, query: string) {
    setStatQueries((prev) => prev.map((entry, i) => (i === index ? query : entry)));
  }

  function updateStatSign(index: number, nextSign: 1 | -1) {
    setStatSigns((prev) => prev.map((sign, i) => (i === index ? nextSign : sign)));
    setStats((prev) =>
      prev.map((stat, i) => {
        if (i !== index) return stat;
        const definition = getCustomRivenStatDef(stat.stat);
        if (!definition || !definition.canBeNegative || definition.unit === "multiplier") return stat;
        return { ...stat, value: stat.value === 0 ? 0 : Math.abs(stat.value) * nextSign };
      }),
    );
  }

  function addStat() {
    const used = new Set(stats.map((stat) => getCustomRivenStatDef(stat.stat)?.key ?? stat.stat));
    const fallback = availableStats.find((definition) => !used.has(definition.key))?.key ?? availableStats[0]?.key ?? CUSTOM_RIVEN_STAT_DEFS[0]?.key ?? "damage";
    if (stats.length < 4) {
      setStats((prev) => [...prev, { stat: fallback, value: 0 }]);
      setStatQueries((prev) => [...prev, getCustomRivenStatDef(fallback)?.label ?? fallback]);
      setStatSigns((prev) => [...prev, 1]);
    }
  }

  function removeStat(index: number) {
    setStats((prev) => prev.filter((_, i) => i !== index));
    setStatQueries((prev) => prev.filter((_, i) => i !== index));
    setStatSigns((prev) => prev.filter((_, i) => i !== index));
    setOpenStatPickerIndex((prev) => {
      if (prev === null) return null;
      if (prev === index) return null;
      return prev > index ? prev - 1 : prev;
    });
  }

  function handleSave() {
    if (!selectedWeapon || !effectiveName.trim()) return;
    const now = new Date().toISOString();
    onSave({
      id: initial?.id ?? makeRivenId(),
      name: effectiveName.trim(),
      sourceWeaponUniqueName: selectedWeapon.uniqueName,
      sourceWeaponName: selectedWeapon.name,
      sourceWeaponDisposition: CURRENT_RIVEN_STAT_MULTIPLIER,
      familyKey: normalizeRivenWeaponFamilyKey(selectedWeapon.name),
      polarity,
      drain: Math.max(0, Math.min(18, Math.floor(drain))),
      stats: stats.filter((stat) => stat.value !== 0),
      createdAtIso: initial?.createdAtIso ?? now,
      updatedAtIso: now,
    });
  }

  function selectWeapon(nextUniqueName: string) {
    const nextWeapon = eligibleWeapons.find((weapon) => weapon.uniqueName === nextUniqueName) ?? null;
    setWeaponUniqueName(nextUniqueName);
    setWeaponQuery(nextWeapon?.name ?? "");
    setWeaponPickerOpen(false);
  }

  const selectedPolarity = POLARITIES.find((entry) => entry.key === polarity) ?? null;
  const selectedPolarityIcon = selectedPolarity ? polImg(selectedPolarity.ap) : null;

  useAccessibleDialog({
    isOpen: true,
    onClose,
    dialogRef,
    initialFocusRef: closeButtonRef,
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <div className="wf-modal-backdrop absolute inset-0 backdrop-blur-sm" aria-hidden="true" onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={dialogTitleId}
        tabIndex={-1}
        className="wf-dialog relative max-h-[92dvh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] shadow-[var(--wf-shadow-overlay)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
      >
        <div className="border-b border-[color:var(--wf-warning)]/30 bg-[color:var(--wf-warning-soft)] px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--wf-warning)]">Owned Riven</div>
              <h2 id={dialogTitleId} className="mt-1 text-lg font-semibold text-[color:var(--wf-text-strong)]">{initial ? "Edit Riven" : "Add Riven"}</h2>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="min-h-11 sm:min-h-10 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
            >
              Close
            </button>
          </div>
        </div>
        <div className="space-y-4 px-4 py-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label htmlFor={weaponInputId} className="mb-1 block text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Weapon</label>
              <div ref={weaponPickerRef} className="relative">
                <input
                  id={weaponInputId}
                  type="text"
                  value={weaponQuery}
                  onChange={(e) => {
                    setWeaponQuery(e.target.value);
                    setWeaponPickerOpen(true);
                  }}
                  onFocus={() => setWeaponPickerOpen(true)}
                  placeholder="Search weapon..."
                  className="w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                />
                {weaponPickerOpen && (
                  <div className="wf-popover absolute z-10 mt-2 max-h-72 w-full overflow-y-auto rounded-xl border p-1">
                    {filteredWeapons.length > 0 ? (
                      filteredWeapons.map((weapon) => (
                        <button
                          key={weapon.uniqueName}
                          type="button"
                          onClick={() => selectWeapon(weapon.uniqueName)}
                          className={[
                            "flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                            weapon.uniqueName === weaponUniqueName
                              ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                              : "text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                          ].join(" ")}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <CatalogThumb catalogId={weapon.uniqueName} name={weapon.name} entityKind="item" size="xs" />
                            <span className="truncate">{weapon.name}</span>
                          </span>
                          <span className="shrink-0 text-[11px] text-[color:var(--wf-text-dim)]">Riven</span>
                        </button>
                      ))
                    ) : (
                      <div className="px-3 py-2 text-sm text-[color:var(--wf-text-dim)]">No matching weapons.</div>
                    )}
                  </div>
                )}
              </div>
              {selectedWeapon && (
                <div className="mt-1.5 flex items-center gap-2 text-[11px] text-[color:var(--wf-text-dim)]">
                  <CatalogThumb catalogId={selectedWeapon.uniqueName} name={selectedWeapon.name} entityKind="item" size="sm" />
                  <span>Applies to all variants of {selectedWeapon.name}.</span>
                  <InfoHint label="Riven disposition details">Current Riven stat rolls use the weapon's current disposition. Older saved Rivens are normalized from their saved value.</InfoHint>
                </div>
              )}
            </div>
            <div>
              <label htmlFor={rivenNameInputId} className="mb-1 block text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Riven Name</label>
              <div className="flex gap-2">
                <input
                  id={rivenNameInputId}
                  type="text"
                  value={effectiveName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder={selectedWeapon ? generatedName || `${selectedWeapon.name} Crita-Visiata` : "Optional Riven name"}
                  className="w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                />
                <button
                  type="button"
                  onClick={() => setCustomName(null)}
                  disabled={!generatedName}
                  className="shrink-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-[11px] text-[color:var(--wf-text)] hover:text-[color:var(--wf-text-strong)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                >
                  Generate
                </button>
              </div>
              <div className="mt-1 flex items-center gap-2 text-[11px] text-[color:var(--wf-text-dim)]">
                <span>Name is optional.</span>
                <InfoHint label="Riven name helper">Generate a name from the selected stats when you want one.</InfoHint>
              </div>
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-[minmax(0,1.4fr)_260px_220px]">
            <div role="group" aria-labelledby={statsGroupLabelId}>
              <div id={statsGroupLabelId} className="mb-1 block text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Stats</div>
              <div className="space-y-2">
                {stats.map((stat, index) => (
                  <div key={index} className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,190px)_40px] sm:gap-3">
                    <div ref={(node) => { statPickerRefs.current[index] = node; }} className="relative">
                      <input
                        type="text"
                        aria-label={`Stat ${index + 1} type`}
                        value={statQueries[index] ?? (getCustomRivenStatDef(stat.stat)?.label ?? stat.stat)}
                        onChange={(e) => {
                          updateStatQuery(index, e.target.value);
                          setOpenStatPickerIndex(index);
                        }}
                        onFocus={() => setOpenStatPickerIndex(index)}
                        placeholder="Search stat..."
                        className="w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-xs text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                      />
                      {openStatPickerIndex === index && (
                        <div className="wf-popover absolute z-10 mt-2 max-h-60 w-full overflow-y-auto rounded-xl border p-1">
                          {availableStats
                            .filter((definition) => definition.label.toLowerCase().includes((statQueries[index] ?? "").trim().toLowerCase()))
                            .slice(0, 30)
                            .map((definition) => (
                              <button
                                key={definition.key}
                                type="button"
                                onClick={() => {
                                  updateStat(index, { stat: definition.key });
                                  updateStatQuery(index, definition.label);
                                  setOpenStatPickerIndex(null);
                                }}
                                className={[
                                  "flex w-full items-center rounded-lg px-3 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                  stat.stat === definition.key ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]" : "text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                                ].join(" ")}
                              >
                                {definition.label}
                              </button>
                            ))}
                          {availableStats.filter((definition) => definition.label.toLowerCase().includes((statQueries[index] ?? "").trim().toLowerCase())).length === 0 && (
                            <div className="px-3 py-2 text-xs text-[color:var(--wf-text-dim)]">No matching stats.</div>
                          )}
                        </div>
                      )}
                    </div>
                    {(() => {
                      const definition = getCustomRivenStatDef(stat.stat);
                      const showSignToggle = Boolean(definition && definition.canBeNegative && definition.unit !== "multiplier");
                      const sign = statSigns[index] ?? (stat.value < 0 ? -1 : 1);
                      const isNegative = sign < 0;
                      return (
                        <div className="flex gap-2">
                          {showSignToggle && (
                            <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]">
                              <button
                                type="button"
                                onClick={() => updateStatSign(index, 1)}
                                className={[
                                  "px-2 py-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--wf-focus-ring)]",
                                  !isNegative ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]" : "text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                                ].join(" ")}
                                aria-label={`Positive stat ${index + 1}`}
                                aria-pressed={!isNegative}
                              >
                                +
                              </button>
                              <button
                                type="button"
                                onClick={() => updateStatSign(index, -1)}
                                className={[
                                  "border-l border-[color:var(--wf-border-subtle)] px-2 py-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--wf-focus-ring)]",
                                  isNegative ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]" : "text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                                ].join(" ")}
                                aria-label={`Negative stat ${index + 1}`}
                                aria-pressed={isNegative}
                              >
                                -
                              </button>
                            </div>
                          )}
                          <input
                            type="number"
                            aria-label={`Stat ${index + 1} value`}
                            step={definition?.unit === "multiplier" ? "0.01" : "0.1"}
                            value={showSignToggle ? Math.abs(stat.value) : stat.value}
                            onChange={(e) => {
                              const numericValue = Number(e.target.value) || 0;
                              updateStat(index, {
                                value: showSignToggle ? numericValue * sign : numericValue,
                              });
                            }}
                            className="min-w-0 flex-1 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-xs text-right text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                          />
                        </div>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => removeStat(index)}
                      disabled={stats.length <= 1}
                      aria-label={`Remove stat ${index + 1}`}
                      className="min-h-11 sm:min-h-9 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-danger)] disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex items-center gap-2 text-[11px] text-[color:var(--wf-text-dim)]">
                <span>Enter the values shown in-game.</span>
                <InfoHint label="Faction multiplier help">For faction stats, enter a multiplier such as 1.55 for ×1.55. Other stats use their displayed value.</InfoHint>
              </div>
              {stats.length < 4 && (
                <button type="button" onClick={addStat} className="mt-2 rounded-sm text-[11px] font-medium text-[color:var(--wf-accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">
                  + Add stat
                </button>
              )}
            </div>
            <div>
              <label htmlFor={capacityInputId} className="mb-1 block text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Capacity</label>
              <input
                id={capacityInputId}
                type="number"
                min={0}
                max={18}
                value={drain}
                onChange={(e) => setDrain(Number(e.target.value) || 0)}
                className="w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
              />
              <div className="mt-3">
                <label htmlFor={polarityButtonId} className="mb-1 block text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Polarity</label>
                <div ref={polarityPickerRef} className="relative">
                  <button
                    id={polarityButtonId}
                    type="button"
                    aria-expanded={polarityPickerOpen}
                    onClick={() => setPolarityPickerOpen((prev) => !prev)}
                    className="flex w-full items-center justify-between rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                  >
                    <span className="flex items-center gap-2">
                      {selectedPolarityIcon ? (
                        <img src={selectedPolarityIcon} alt={selectedPolarity?.label ?? "Polarity"} className="h-4 w-4 object-contain pol-icon" />
                      ) : (
                        <span className="text-[color:var(--wf-text-dim)]">○</span>
                      )}
                      <span>{selectedPolarity?.label ?? "None"}</span>
                    </span>
                    <span className="text-[color:var(--wf-text-muted)]" aria-hidden="true">{polarityPickerOpen ? "▴" : "▾"}</span>
                  </button>
                  {polarityPickerOpen && (
                    <div className="wf-popover absolute z-10 mt-2 w-full rounded-xl border p-1">
                      <button
                        type="button"
                        onClick={() => {
                          setPolarity("");
                          setPolarityPickerOpen(false);
                        }}
                        className={[
                          "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                          polarity === "" ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]" : "text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                        ].join(" ")}
                      >
                        <span className="text-[color:var(--wf-text-dim)]">○</span>
                        <span>None</span>
                      </button>
                      {POLARITIES.map((entry) => {
                        const icon = polImg(entry.ap);
                        return (
                          <button
                            key={entry.key}
                            type="button"
                            onClick={() => {
                              setPolarity(entry.key);
                              setPolarityPickerOpen(false);
                            }}
                            className={[
                              "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                              polarity === entry.key ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]" : "text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                            ].join(" ")}
                          >
                            {icon ? (
                              <img src={icon} alt={entry.label} className="h-4 w-4 object-contain pol-icon" />
                            ) : (
                              <span className="text-[color:var(--wf-text-dim)]">○</span>
                            )}
                            <span>{entry.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
              <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Preview</div>
              <div className="mt-2 flex items-center gap-2.5">
                {selectedWeapon ? (
                  <CatalogThumb
                    name={effectiveName.trim() || selectedWeapon.name}
                    customWeaponId={selectedWeapon.uniqueName}
                    customWeaponName={selectedWeapon.name}
                    size="sm"
                  />
                ) : null}
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{effectiveName.trim() || "Unnamed Riven"}</div>
                  <div className="mt-0.5 truncate text-[11px] text-[color:var(--wf-text-dim)]">{selectedWeapon?.name ?? "Select a weapon"}</div>
                </div>
              </div>
              {generatedName && generatedName !== effectiveName.trim() && (
                <div className="mt-1 text-[11px] text-[color:var(--wf-text-dim)]">Suggested: {generatedName}</div>
              )}
              <div className="mt-2 text-[11px] leading-relaxed text-[color:var(--wf-text)]">
                {stats.some((stat) => stat.value !== 0) ? formatCustomRivenStatsLabel(stats) : "No stats entered yet."}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[color:var(--wf-border-subtle)] pt-4">
            <button type="button" onClick={onClose} className="min-h-11 sm:min-h-10 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">Cancel</button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saveDisabled}
              className="min-h-11 sm:min-h-10 rounded-lg border border-[color:var(--wf-accent-gold)]/50 bg-[color:var(--wf-warning-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-warning)] hover:brightness-110 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
            >
              {initial ? "Save Riven" : "Add Riven"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default CustomRivenModal;

