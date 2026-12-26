const OFFICIAL_HOSTS = Object.freeze({
    pc: "api.warframe.com",
    ps: "api-ps4.warframe.com",
    xb: "api-xb1.warframe.com",
    swi: "api-swi.warframe.com",
    mob: "api-mob.warframe.com",
    and: "api-and.warframe.com",
});

const PLAYER_ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;
const WARFRAME_USER_DATA_URL = "https://www.warframe.com/api/user-data";
const WARFRAME_COOKIE_URLS = ["https://www.warframe.com/", "https://warframe.com/"];
const COOKIE_PERMISSION = { permissions: ["cookies"] };
const CONSENT_KEY = "profileSyncConsent";
const AUTO_ATTEMPTS_KEY = "profileSyncAutoAttempts";
const ACCOUNT_DISCOVERY_KEY = "account-discovery";
const AUTO_COOLDOWN_MS = 15 * 60 * 1000;
const FETCH_OPTIONS = {
    method: "GET",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
    headers: { Accept: "application/json" },
};

const MESSAGE = {
    ping: "tenno-hub:ping",
    detect: "tenno-hub:detect-account-id",
    fetch: "tenno-hub:fetch-official-profile",
    status: "tenno-hub:get-consent-status",
    enable: "tenno-hub:set-consent",
    revoke: "tenno-hub:revoke-consent",
};
const MESSAGE_TYPES = new Set(Object.values(MESSAGE));

function failure(code, error) {
    return { ok: false, code, error };
}

const CONSENT_REQUIRED = failure("CONSENT_REQUIRED", "Open the Tenno Hub Profile Sync extension and select Allow profile sync.");
const ACCOUNT_CHANGED = failure("CONSENT_REQUIRED", "The Warframe Account ID changed. Open the extension to allow profile sync again.");

function normalizePlatform(raw) {
    if (raw == null) return "pc";
    if (typeof raw !== "string") return null;
    const value = raw.trim().toLowerCase();
    if (value === "pc" || value === "") return "pc";
    if (value === "ps" || value === "ps4" || value === "ps5" || value === "playstation") return "ps";
    if (value === "xb" || value === "xb1" || value === "xbsx" || value === "xbox") return "xb";
    if (value === "swi" || value === "switch") return "swi";
    if (value === "mob" || value === "mobile") return "mob";
    if (value === "and" || value === "android") return "and";
    return null;
}

function accountId(raw) {
    if (typeof raw !== "string") return null;
    const id = raw.trim();
    return PLAYER_ID_PATTERN.test(id) ? id : null;
}

function isAllowedSite(sender, allowedOrigins) {
    if (sender?.frameId !== 0 || typeof sender.url !== "string") return false;
    try {
        const url = new URL(sender.url);
        return allowedOrigins.has(url.origin)
            && !url.username && !url.password
            && (sender.origin === undefined || sender.origin === url.origin)
            && (url.pathname === "/Tenno-Hub" || url.pathname.startsWith("/Tenno-Hub/"));
    } catch {
        return false;
    }
}

// Only fields read by parseProfileViewingData, readProfileObservations and the
// equipped observation readers. Check leaf types too: a known key is not a
// reason to forward an arbitrary object (e.g. a cookie or login record).
const MAX_ROWS = 100_000;
const isRecord = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const text = (value) => typeof value === "string" && value.length <= 512 ? value : undefined;
const number = (value) => Number.isFinite(value) ? value : undefined;
const flag = (value) => typeof value === "boolean" ? value : undefined;
const fields = (reader, ...keys) => Object.fromEntries(keys.map((key) => [key, reader]));

function recordOf(schema) {
    const entries = Object.entries(schema);
    return (value) => {
        if (!isRecord(value)) return undefined;
        let result;
        for (const [key, read] of entries) {
            if (!Object.hasOwn(value, key)) continue;
            const field = read(value[key]);
            if (field !== undefined) (result ??= {})[key] = field;
        }
        return result;
    };
}

function arrayOf(read, max = MAX_ROWS) {
    return (value) => {
        if (!Array.isArray(value)) return undefined;
        const result = [];
        const end = Math.min(value.length, max);
        for (let i = 0; i < end; i++) {
            const item = read(value[i]);
            if (item !== undefined) result.push(item);
        }
        return result;
    };
}

const objectId = recordOf({ $oid: text });
const idField = (value) => text(value) ?? objectId(value);
const longNumber = recordOf({ $numberLong: text });
const dateBox = recordOf({ $date: (value) => text(value) ?? number(value) ?? longNumber(value) });
const dateField = (value) => text(value) ?? number(value) ?? dateBox(value);
const itemXp = recordOf({ ItemType: text, XP: number });
const polaritySlots = arrayOf(recordOf({ Slot: number, Value: text }), 12);
const equippedItem = recordOf({
    ...fields(text, "ItemType", "FocusLens", "SkillTree"),
    ...fields(number, "XP", "Polarized", "Features"),
    ItemId: objectId,
    InfestationDate: dateField,
    Polarity: (value) => {
        if (!Array.isArray(value) || value.length > 12) return undefined;
        const slots = polaritySlots(value);
        return slots.length === value.length ? slots : undefined;
    },
});
const presetSelection = recordOf({ ItemId: objectId, mod: number });
const equipmentSlots = { Suits: "s", LongGuns: "l", Pistols: "p", Melee: "m", SpaceGuns: "h" };

function projectInventory(inventory, preset) {
    if (!isRecord(inventory)) return undefined;
    const result = {};
    let remaining = MAX_ROWS;
    for (const group of Object.keys(inventory).slice(0, 256)) {
        const rows = inventory[group];
        if (!Array.isArray(rows)) continue;
        const slot = Object.hasOwn(equipmentSlots, group) ? equipmentSlots[group] : undefined;
        const selectedId = preset?.[slot]?.ItemId?.$oid;
        // For other groups the importer needs only a sequence of XP entries,
        // not the names of the groups or inventory instance IDs.
        const key = slot ? group : "XPInfo";
        const count = Math.min(rows.length, remaining);
        for (let i = 0; i < count; i++) {
            const row = rows[i];
            const projected = selectedId && row?.ItemId?.$oid === selectedId ? equippedItem(row) : itemXp(row);
            if (projected) (result[key] ??= []).push(projected);
        }
        remaining -= count;
        if (!remaining) break;
    }
    return result;
}

const profileFields = recordOf({
    ...fields(text, "DisplayName", "accountId", "GuildName", "TitleType"),
    ...fields(flag, "UnlockedOperator", "UnlockedAlignment", "DeathSquadable", "Harvestable"),
    ...fields(number, "PlayerLevel", "GuildTier", "GuildClass", "GuildXp", "DailyFocus",
        "DailyAffiliation", "DailyAffiliationPvp", "DailyAffiliationLibrary", "DailyAffiliationCetus",
        "DailyAffiliationQuills", "DailyAffiliationSolaris", "DailyAffiliationVox", "DailyAffiliationVentkids",
        "DailyAffiliationEntrati", "DailyAffiliationNecraloid", "DailyAffiliationZariman", "DailyAffiliationCavia",
        "DailyAffiliationHex", "DailyAffiliationGlaive", "DailyAffiliationTaufornax", "DailyAffiliationKahl"),
    AccountId: idField,
    GuildId: idField,
    AllianceId: (value) => value === null ? null : idField(value),
    Created: dateField,
    XpCacheExpiryDate: dateField,
    Alignment: recordOf({ Alignment: number, Wisdom: number }),
    PlatformNames: arrayOf(text, 1000),
    DeathMarks: arrayOf(text, 1000),
    LoadOutPreset: recordOf({
        ...fields(text, "n", "name", "FocusSchool"),
        ...fields(presetSelection, ...Object.values(equipmentSlots)),
    }),
    Affiliations: arrayOf(recordOf({ Tag: text, Title: number, Standing: number })),
    Missions: arrayOf(recordOf({ Tag: text, Completes: number, Tier: number })),
    ChallengeProgress: arrayOf(recordOf({ Name: text, Progress: number, Completed: flag, completed: flag })),
    PlayerSkills: recordOf(fields(number,
        "LPS_PILOTING", "LPS_GUNNERY", "LPS_ENGINEERING", "LPS_TACTICAL", "LPS_COMMAND", "LPP_SPACE",
        "LPS_DRIFT_RIDING", "LPS_DRIFT_OPPORTUNITY", "LPS_DRIFT_COMBAT", "LPS_DRIFT_ENDURANCE", "LPS_DRIFT_AGILITY", "LPP_DRIFTER")),
    Mods: arrayOf(recordOf({ ItemType: text, ItemCount: number })),
});

const statsRows = (...keys) => arrayOf(recordOf({ type: text, ...fields(number, ...keys) }));
const raceFields = recordOf({ highScore: number });
const statsFields = recordOf({
    GuildName: text,
    ...fields(number, "CiphersFailed", "CiphersSolved", "CipherTime", "DestroyCount", "FishCount", "Deaths",
        "Rating", "HealCount", "Income", "InvasionEventCorpusScore", "InvasionEventGrineerScore", "MeleeKills",
        "MissionsDumped", "MissionsFailed", "MissionsInterrupted", "MissionsQuit", "MissionsCompleted",
        "TimePlayedSec", "PickupCount", "PlayerLevel", "Rank", "ReviveCount", "PvpGamesPendingMask",
        "PvpPveGamesPendingMask", "FomorianEventScore", "OlliesCrashCourseScore"),
    Weapons: statsRows("equipTime", "headshots", "hits", "assists", "kills", "xp", "fired"),
    Enemies: statsRows("executions", "headshots", "assists", "kills", "deaths", "captures"),
    Scans: statsRows("scans"),
    Abilities: statsRows("used"),
    Missions: statsRows("highScore"),
    PVP: statsRows("suitDeaths", "suitKills", "weaponKills"),
    Races: (value) => {
        if (!isRecord(value)) return undefined;
        const result = Object.create(null);
        for (const key of Object.keys(value).slice(0, MAX_ROWS)) {
            const score = key.length <= 512 ? raceFields(value[key]) : undefined;
            if (score?.highScore !== undefined) result[key] = score;
        }
        return result;
    },
});

function projectProfile(payload) {
    if (!isRecord(payload)) return null;
    const root = Array.isArray(payload.Results) && payload.Results.length ? payload.Results[0] : payload;
    const profile = profileFields(root);
    if (!profile || !profile.DisplayName?.trim() || profile.PlayerLevel === undefined) return null;
    const result = { Results: [profile] };
    const inventory = projectInventory(root.LoadOutInventory, profile.LoadOutPreset);
    if (inventory) profile.LoadOutInventory = inventory;
    else if (root !== payload && isRecord(payload.LoadOutInventory)) {
        result.LoadOutInventory = projectInventory(payload.LoadOutInventory);
    }
    const stats = statsFields(payload.Stats);
    if (stats) result.Stats = stats;
    return result;
}

async function lookupAccount(extension, signal) {
    try {
        const res = await fetch(WARFRAME_USER_DATA_URL, { ...FETCH_OPTIONS, credentials: "include", signal });
        if (signal.aborted) return CONSENT_REQUIRED;
        if (res.ok) {
            const payload = await res.json();
            const id = accountId(payload?.user_id) ?? accountId(payload?.gid);
            if (id) return { ok: true, playerId: id, source: "warframe-user-data" };
        }
    } catch {
        // A failed website lookup may use the separately authorized fallback.
    }

    if (signal.aborted) return CONSENT_REQUIRED;
    if (!await extension.permissions.contains(COOKIE_PERMISSION)) {
        return failure("COOKIE_PERMISSION_REQUIRED", "Enter your Warframe Account ID manually, or enable the cookie fallback in the extension.");
    }
    for (const url of WARFRAME_COOKIE_URLS) {
        if (signal.aborted) return CONSENT_REQUIRED;
        try {
            const cookie = await extension.cookies.get({ url, name: "gid" });
            const id = accountId(cookie?.value);
            if (id) return { ok: true, playerId: id, source: "warframe-gid-cookie" };
        } catch {
            // The browser may deny access to a host where the user didn't grant site access.
        }
    }
    return failure("ACCOUNT_NOT_FOUND", "Sign in to https://www.warframe.com in this browser or enter your Warframe Account ID manually.");
}

function createDispatcher(extension) {
    const manifest = extension.runtime.getManifest();
    const bridge = manifest.content_scripts.find((script) => script.js.includes("content.js"));
    const allowedOrigins = new Set((bridge.include_globs ?? bridge.matches).map((pattern) => new URL(pattern).origin));
    const popupUrl = extension.runtime.getURL(manifest.action.default_popup);
    const storage = extension.storage.local;
    const inFlight = new Map();
    let consent;
    let revocationEpoch = 0;
    let stateQueue = Promise.resolve();

    // Serialize consent/binding changes and cooldown reservations, never DE
    // network waits. Pending requests are installed before releasing the queue.
    function stateTransaction(update) {
        const next = stateQueue.then(update);
        stateQueue = next.catch(() => {});
        return next;
    }

    async function loadConsent() {
        if (consent !== undefined) return;
        const saved = (await storage.get(CONSENT_KEY))[CONSENT_KEY];
        consent = saved?.enabled === true
            ? { controller: new AbortController(), playerId: accountId(saved.playerId)?.toLowerCase() }
            : null;
    }

    async function revoke() {
        consent?.controller.abort();
        consent = null;
        inFlight.clear();
        await storage.remove(CONSENT_KEY);
    }

    async function bind(grant, id) {
        if (grant.controller.signal.aborted) return CONSENT_REQUIRED;
        const normalized = id.toLowerCase();
        if (grant.playerId === normalized) return null;
        if (grant.playerId) {
            await revoke();
            return ACCOUNT_CHANGED;
        }
        await storage.set({ [CONSENT_KEY]: { enabled: true, playerId: normalized } });
        grant.playerId = normalized;
        return null;
    }

    async function reserveAutoAttempt(key) {
        // Unlike consent, cadence survives revocation; retain no plain account
        // identifier here. No import-success time is recorded by the worker.
        let bucket = key;
        if (key !== ACCOUNT_DISCOVERY_KEY) {
            const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
            bucket = btoa(String.fromCharCode(...new Uint8Array(digest)));
        }
        const attempts = (await storage.get(AUTO_ATTEMPTS_KEY))[AUTO_ATTEMPTS_KEY] ?? {};
        const now = Date.now();
        const retryAt = (attempts[bucket]?.lastAutoAttemptAt ?? -Infinity) + AUTO_COOLDOWN_MS;
        if (retryAt > now) return retryAt;
        for (const [hash, attempt] of Object.entries(attempts)) {
            if (attempt.lastAutoAttemptAt <= now - AUTO_COOLDOWN_MS) delete attempts[hash];
        }
        attempts[bucket] = { lastAutoAttemptAt: now };
        await storage.set({ [AUTO_ATTEMPTS_KEY]: attempts });
        return null;
    }

    async function detectAccount(grant) {
        const result = await lookupAccount(extension, grant.controller.signal);
        if (!result.ok) return result;
        return stateTransaction(async () => await bind(grant, result.playerId) ?? result);
    }

    async function fetchProfile(grant, platform, id) {
        const endpoint = `https://${OFFICIAL_HOSTS[platform]}/cdn/getProfileViewingData.php?playerId=${encodeURIComponent(id)}`;
        let response;
        try {
            response = await fetch(endpoint, { ...FETCH_OPTIONS, credentials: "omit", signal: grant.controller.signal });
        } catch {
            return failure("PROFILE_FETCH_FAILED", "Could not reach the official Warframe API.");
        }
        if (!response.ok) {
            return { ...failure("PROFILE_FETCH_FAILED", `Official Warframe API returned HTTP ${response.status}.`), status: response.status };
        }
        if (grant.controller.signal.aborted) return CONSENT_REQUIRED;
        let profile;
        try {
            profile = projectProfile(await response.json());
        } catch {
            return failure("INVALID_PROFILE", "The official Warframe API did not return valid profile JSON.");
        }
        if (!profile) return failure("INVALID_PROFILE", "The official Warframe response did not identify a player and Mastery Rank.");
        const root = profile.Results[0];
        const reportedId = accountId(root.AccountId?.$oid ?? root.AccountId) ?? accountId(root.accountId);
        if (reportedId && reportedId.toLowerCase() !== grant.playerId) {
            return stateTransaction(async () => {
                if (!grant.controller.signal.aborted) await revoke();
                return ACCOUNT_CHANGED;
            });
        }
        return { ok: true, status: response.status, raw: JSON.stringify(profile) };
    }

    async function prepareLookup(grant, key, trigger, platform, id) {
        const signal = grant.controller.signal;
        if (signal.aborted) return CONSENT_REQUIRED;

        const existing = inFlight.get(key);
        if (trigger === "auto" && !existing?.automatic) {
            const retryAt = await reserveAutoAttempt(key);
            if (retryAt !== null) {
                return { ...failure("AUTO_SYNC_COOLDOWN", "Automatic sync is limited to once every 15 minutes."), retryAt };
            }
            if (existing) existing.automatic = true;
        }
        if (signal.aborted) return CONSENT_REQUIRED;
        if (existing) return existing;

        const pending = key === ACCOUNT_DISCOVERY_KEY ? detectAccount(grant) : fetchProfile(grant, platform, id);
        const entry = {
            signal,
            automatic: trigger === "auto",
            pending: pending.finally(() => {
                if (inFlight.get(key) === entry) inFlight.delete(key);
            }),
        };
        inFlight.set(key, entry);
        return entry;
    }

    async function prepareProfile(grant, message, trigger) {
        const platform = normalizePlatform(message.platform);
        const id = accountId(message.playerId);
        if (!platform || !id) return failure("INVALID_REQUEST", "Invalid platform or Account ID.");
        const bindingError = await bind(grant, id);
        if (bindingError) return bindingError;
        return prepareLookup(grant, `${platform}:${grant.playerId}`, trigger, platform, id);
    }

    return async (message, sender) => {
        const fromPopup = sender?.url === popupUrl && !sender.tab;
        const fromSite = isAllowedSite(sender, allowedOrigins);
        if (!fromPopup && !fromSite) return failure("UNAUTHORIZED_SENDER", "Unauthorized extension message sender.");
        if (message.type === MESSAGE.enable && !fromPopup) {
            return failure("UNAUTHORIZED_SENDER", "Consent can only be changed in the extension popup.");
        }
        const isLookup = message.type === MESSAGE.fetch || message.type === MESSAGE.detect;
        if (isLookup && !fromSite) return failure("UNAUTHORIZED_SENDER", "Sync must be requested from the Tenno Hub page.");
        if (message.type === MESSAGE.ping) return { ok: true, version: manifest.version };

        const willRevoke = message.type === MESSAGE.revoke || (message.type === MESSAGE.enable && message.consented === false);
        if (willRevoke) {
            // Stop already authorized work before waiting for any storage write.
            revocationEpoch++;
            consent?.controller.abort();
        }
        const requestEpoch = revocationEpoch;
        try {
            const decision = await stateTransaction(async () => {
                if (willRevoke) {
                    await revoke();
                    return { ok: true, consented: false };
                }
                await loadConsent();
                const consented = !!consent && !consent.controller.signal.aborted;
                if (message.type === MESSAGE.status) return { ok: true, consented };
                if (message.type === MESSAGE.enable) {
                    if (message.consented !== true) return failure("INVALID_REQUEST", "Choose whether to allow profile sync.");
                    if (!consent) {
                        await storage.set({ [CONSENT_KEY]: { enabled: true } });
                        consent = { controller: new AbortController() };
                    }
                    return { ok: true, consented: true };
                }
                if (!consented || requestEpoch !== revocationEpoch) return CONSENT_REQUIRED;

                // Old clients have no trigger. Treat them as automatic so they
                // cannot accidentally bypass the worker's cooldown.
                const trigger = message.trigger === undefined ? "auto" : message.trigger;
                if (trigger !== "manual" && trigger !== "auto") return failure("INVALID_REQUEST", "Invalid sync trigger.");
                return message.type === MESSAGE.detect
                    ? prepareLookup(consent, ACCOUNT_DISCOVERY_KEY, trigger)
                    : prepareProfile(consent, message, trigger);
            });
            if (!decision.pending) return decision;
            const result = await decision.pending;
            return decision.signal.aborted && result.code !== "CONSENT_REQUIRED" ? CONSENT_REQUIRED : result;
        } catch {
            return failure("EXTENSION_STATE_UNAVAILABLE", "Could not access extension settings. Try again or use manual JSON import.");
        }
    };
}

const browserApi = globalThis.browser?.runtime?.onMessage ? globalThis.browser : null;
const extension = browserApi ?? globalThis.chrome;
if (extension?.runtime?.onMessage) {
    const dispatch = createDispatcher(extension);
    if (browserApi) {
        extension.runtime.onMessage.addListener((message, sender) => {
            if (MESSAGE_TYPES.has(message?.type)) return dispatch(message, sender);
            return undefined;
        });
    } else {
        extension.runtime.onMessage.addListener((message, sender, sendResponse) => {
            if (!MESSAGE_TYPES.has(message?.type)) return false;
            void dispatch(message, sender).then(sendResponse);
            return true;
        });
    }
}
