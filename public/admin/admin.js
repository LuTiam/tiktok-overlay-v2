const token = localStorage.getItem("token");
if (!token) {
    window.location.href = "/login/login.html";
}

const ADMIN_MUTE_STORAGE_KEY = "admin_alert_muted";
const MAX_ALERT_AUDIO_DATA_URL_LEN = 2_500_000;

const ALLOWED_FONTS = [
    "Kanit",
    "Itim",
    "Prompt",
    "Sarabun",
    "Mali",
    "Sriracha",
    "Pattaya",
    "Noto Sans Thai",
    "Chakra Petch",
    "system-ui"
];

function normalizeFont(font, fallback = "Kanit") {
    return ALLOWED_FONTS.includes(font) ? font : fallback;
}

const ALLOWED_LAYOUTS = ["glass", "capsule", "triangle"];

function normalizeLayout(layout) {
    if (layout === "wings") return "triangle";
    if (layout === "slide") return "capsule";
    return ALLOWED_LAYOUTS.includes(layout) ? layout : "glass";
}

const ALERT_ANIM_IN_MAP = {
    "slide-up": "alertInSlideUp",
    "slide-down": "alertInSlideDown",
    pop: "alertInPop",
    fade: "alertInFade",
    flip: "alertInFlip"
};

const ALERT_ANIM_OUT_MAP = {
    "slide-down": "alertOutSlideDown",
    "slide-up": "alertOutSlideUp",
    shrink: "alertOutShrink",
    fade: "alertOutFade",
    flip: "alertOutFlip"
};

function normalizeAlertAnimIn(v) {
    return Object.prototype.hasOwnProperty.call(ALERT_ANIM_IN_MAP, v) ? v : "slide-up";
}

function normalizeAlertAnimOut(v) {
    return Object.prototype.hasOwnProperty.call(ALERT_ANIM_OUT_MAP, v) ? v : "slide-down";
}

const ALERT_CATEGORIES = [
    { type: "gift", label: "ส่งของขวัญ", sampleText: "ส่ง Rose x5" },
    { type: "follow", label: "ผู้ติดตาม", sampleText: "เริ่มติดตามช่อง" },
    { type: "share", label: "แชร์", sampleText: "แชร์ไลฟ์แล้ว" },
    { type: "view", label: "แฟนตัวยง", sampleText: "แฟนตัวยงเข้าชม" },
    { type: "sub", label: "สมาชิก", sampleText: "สมัครสมาชิกแล้ว" }
];

const ALERT_CATEGORY_DEFAULTS = {
    gift: {
        enabled: true, duration: 4, font: "Itim", animIn: "pop", animOut: "slide-down",
        colorTitle: "#ff5c93", colorName: "#ffffff", colorAccent: "#ff5c93", colorBg: "#17141c",
        bgOpacity: 70, scale: 100, showBorder: true, showGiftImage: true, showCoins: true,
        soundMode: "fanfare", soundVolume: 80, customSoundName: "", customSoundData: ""
    },
    follow: {
        enabled: true, duration: 4, font: "Kanit", animIn: "slide-up", animOut: "fade",
        colorTitle: "#38bdf8", colorName: "#ffffff", colorAccent: "#38bdf8", colorBg: "#111827",
        bgOpacity: 72, scale: 100, showBorder: true, soundMode: "default", soundVolume: 75,
        customSoundName: "", customSoundData: ""
    },
    share: {
        enabled: true, duration: 4, font: "Prompt", animIn: "slide-up", animOut: "slide-down",
        colorTitle: "#34d399", colorName: "#ffffff", colorAccent: "#34d399", colorBg: "#0f1c18",
        bgOpacity: 72, scale: 100, showBorder: true, soundMode: "coin", soundVolume: 75,
        customSoundName: "", customSoundData: ""
    },
    view: {
        enabled: true, duration: 5, font: "Kanit", animIn: "fade", animOut: "fade",
        colorTitle: "#fbbf24", colorName: "#ffffff", colorAccent: "#fbbf24", colorBg: "#1f1910",
        bgOpacity: 74, scale: 100, showBorder: true, soundMode: "arcade", soundVolume: 75,
        customSoundName: "", customSoundData: ""
    },
    sub: {
        enabled: true, duration: 5, font: "Itim", animIn: "flip", animOut: "shrink",
        colorTitle: "#c084fc", colorName: "#ffffff", colorAccent: "#c084fc", colorBg: "#1b1226",
        bgOpacity: 74, scale: 100, showBorder: true, soundMode: "sparkle", soundVolume: 85,
        customSoundName: "", customSoundData: ""
    }
};

const TIMER_DB_DEFAULTS = {
    seconds: 600,
    topLabel: "พักแป๊บนึงน้าา ~",
    subLabel: "หมดเวลาแล้วน้าา!",
    frame: "shape-card",
    theme: "theme-sakura",
    size: "size-small",
    font: "Kanit",
    smallFontScale: 100,
    digitScale: 100,
    bgOpacity: 88,
    textColor: "#ffffff",
    bgColor: "#ff5c93",
    borderColor: "#ffffff",
    showBorder: true,
    stickers: []
};

function loadAdminMutedState() {
    try {
        return localStorage.getItem(ADMIN_MUTE_STORAGE_KEY) === "1";
    } catch (_) {
        return false;
    }
}

function saveAdminMutedState(muted) {
    try {
        localStorage.setItem(ADMIN_MUTE_STORAGE_KEY, muted ? "1" : "0");
    } catch (_) {}
}

function createDefaultAlertCategory(type) {
    const preset = ALERT_CATEGORY_DEFAULTS[type] || ALERT_CATEGORY_DEFAULTS.gift;
    return { ...preset, type };
}

const state = {
    user: null,
    keyRevealed: false,
    metric: "like",
    alertType: "gift",
    alertMuted: loadAdminMutedState(),
    queue: [],
    timerSeconds: 600,
    timerRunning: false,
    timerInterval: null,
    lastLocalTimerSyncAt: 0,
    timerStickers: [],
    selectedTimerStickerId: null,
    knownGifts: [],
    giftSoundRules: {},
    engagement: {
        syncSharedStyle: true,
        combo: { enabled: false, anim: "slide", intervalSec: 6, layoutBg: true },
        like: {
            layout: "glass", topCount: 3, title: "อันดับกดใจ", titleAlign: "center", font: "Kanit",
            colorTitle: "#ffffff", colorNumber: "#ff5c93", colorName: "#ffffff", colorAccent: "#ff5c93",
            colorCardBg: "#17141c", bgOpacity: 0, scale: 100, showBorder: true
        },
        coin: {
            layout: "glass", topCount: 3, title: "อันดับเหรียญ", titleAlign: "center", font: "Kanit",
            colorTitle: "#ffffff", colorNumber: "#fbbf24", colorName: "#ffffff", colorAccent: "#ff5c93",
            colorCardBg: "#17141c", bgOpacity: 0, scale: 100, showBorder: true
        }
    },
    alerts: {
        gift: createDefaultAlertCategory("gift"),
        follow: createDefaultAlertCategory("follow"),
        share: createDefaultAlertCategory("share"),
        view: createDefaultAlertCategory("view"),
        sub: createDefaultAlertCategory("sub")
    },
    sounds: []
};

const demoRows = { like: [], coin: [] };
const simPresets = {
    like: [
        { name: "Viewer_A", add: 50, avatar: "" },
        { name: "Viewer_B", add: 40, avatar: "" },
        { name: "Viewer_C", add: 30, avatar: "" },
        { name: "Viewer_D", add: 25, avatar: "" },
        { name: "Viewer_E", add: 20, avatar: "" }
    ],
    coin: [
        { name: "Supporter_1", add: 100, avatar: "" },
        { name: "Supporter_2", add: 80, avatar: "" },
        { name: "Supporter_3", add: 60, avatar: "" },
        { name: "Supporter_4", add: 45, avatar: "" },
        { name: "Supporter_5", add: 30, avatar: "" }
    ]
};
const simCursor = { like: 0, coin: 0 };

const $ = (id) => document.getElementById(id);

let giftPickerOpen = false;
let comboTimerId = null;
let comboExitTimerId = null;
let comboActiveMetric = "like";
let alertRunnerTimerId = null;
let alertExitTimerId = null;
let isAlertExiting = false;
let activeAlertId = null;
let currentAlertAudio = null;
let alertAudioCtx = null;
const activeSynthNodes = new Set();
let adminWs = null;
let adminWsReconnectTimer = null;
let timerFeedbackTimerId = null;
const activeBumpRows = { like: new Map(), coin: new Map() };
const recentGiftDedupMap = new Map();

let pendingSoundFileData = null;
let pendingSoundFileName = null;

function pruneGiftDedupMap(now = Date.now()) {
    for (const [k, exp] of recentGiftDedupMap.entries()) {
        if (exp <= now) recentGiftDedupMap.delete(k);
    }
}

function isDuplicateAdminGiftEvent(ev = {}, fallback = {}) {
    const now = Date.now();
    pruneGiftDedupMap(now);

    const eventId = String(ev?.eventId || ev?.msgId || ev?.streakId || fallback?.eventId || "").trim();
    if (eventId) {
        const idKey = `id:${eventId}`;
        if (recentGiftDedupMap.has(idKey)) return true;
        recentGiftDedupMap.set(idKey, now + 4000);
    }

    const userKey = String(ev?.uniqueId || ev?.nickname || fallback?.user || "").trim().toLowerCase();
    const giftKey = String(ev?.giftId || ev?.giftName || fallback?.giftId || fallback?.giftName || "").trim().toLowerCase();
    const repeatCount = Math.max(1, Number(ev?.repeatCount ?? fallback?.repeatCount ?? 1) || 1);
    const coins = Number(ev?.coins ?? fallback?.giftCoins ?? fallback?.coins ?? 0) || 0;

    if (userKey && giftKey) {
        const sigKey = `sig:${userKey}|${giftKey}|${repeatCount}|${coins}`;
        if (recentGiftDedupMap.has(sigKey)) return true;
        recentGiftDedupMap.set(sigKey, now + 1500);
    }
    return false;
}

function resolveGiftIdFromInput(rawInput = "") {
    const clean = String(rawInput || "").trim();
    if (!clean) return "";
    const matched = state.knownGifts.find(
        (g) => String(g.id) === clean || String(g.name).toLowerCase() === clean.toLowerCase()
    );
    return matched ? String(matched.id) : clean;
}

function syncMainSoundCustomUi(giftId = "") {
    const mode = $("soundFile")?.value || "default";
    const isCustom = mode === "custom";
    const bar = $("soundCustomBar");
    const nameEl = $("soundFileName");
    const rule = giftId ? state.giftSoundRules?.[giftId] : null;

    if (bar) bar.hidden = !isCustom;
    if (!nameEl) return;

    const shownName = pendingSoundFileName || rule?.customSoundName || "";
    nameEl.textContent = shownName ? `ไฟล์: ${shownName}` : "ยังไม่ได้เลือกไฟล์";
}

async function copyTextSafe(text) {
    if (!text) return false;
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch (_) {}
    try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
    } catch (_) {
        return false;
    }
}

function initAdminMouseGlow() {
    const glow = $("adminMouseGlow");
    if (!glow) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce), (hover: none), (pointer: coarse)").matches) return;

    document.body.classList.add("has-mouse-glow");
    let tx = window.innerWidth * 0.5;
    let ty = window.innerHeight * 0.25;
    let cx = tx;
    let cy = ty;
    let rafId = null;

    const render = () => {
        cx += (tx - cx) * 0.14;
        cy += (ty - cy) * 0.14;
        glow.style.setProperty("--mx", `${cx.toFixed(1)}px`);
        glow.style.setProperty("--my", `${cy.toFixed(1)}px`);
        rafId = (Math.abs(tx - cx) > 0.5 || Math.abs(ty - cy) > 0.5)
            ? requestAnimationFrame(render)
            : null;
    };

    window.addEventListener("pointermove", (e) => {
        if (e.pointerType && e.pointerType !== "mouse") return;
        tx = e.clientX;
        ty = e.clientY;
        glow.classList.add("is-active");
        if (!rafId) rafId = requestAnimationFrame(render);
    }, { passive: true });

    const hide = () => glow.classList.remove("is-active");
    document.addEventListener("pointerleave", hide);
    window.addEventListener("blur", hide);
}

function getRowIdentityKey(rowOrItem) {
    if (!rowOrItem || typeof rowOrItem === "string") {
        return String(rowOrItem || "").trim().toLowerCase();
    }
    const raw = rowOrItem.key || rowOrItem.user || rowOrItem.uniqueId || rowOrItem.nickname || rowOrItem.name || "";
    return String(raw).trim().toLowerCase();
}

function getAlertAudioCtx() {
    if (!alertAudioCtx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        alertAudioCtx = new AudioCtx();
    }
    if (alertAudioCtx.state === "suspended") {
        alertAudioCtx.resume().catch(() => {});
    }
    return alertAudioCtx;
}

function stopSynthNodes() {
    const ctx = alertAudioCtx;
    const now = ctx ? ctx.currentTime : 0;
    for (const entry of Array.from(activeSynthNodes)) {
        activeSynthNodes.delete(entry);
        const { osc, gain, cleanupTimer } = entry;
        if (cleanupTimer) clearTimeout(cleanupTimer);
        try {
            if (gain && ctx) {
                gain.gain.cancelScheduledValues(now);
                gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value || 0.0001), now);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);
            }
        } catch (_) {}
        try {
            osc?.stop(now + 0.025);
        } catch (_) {}
        setTimeout(() => {
            try { osc?.disconnect(); } catch (_) {}
            try { gain?.disconnect(); } catch (_) {}
        }, 40);
    }
}

function playSynthTone(ctx, { freq, start, duration, type = "sine", volume = 0.2 }) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const stopAt = start + duration + 0.02;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);

    const entry = { osc, gain, cleanupTimer: null };
    activeSynthNodes.add(entry);

    const cleanup = () => {
        if (!activeSynthNodes.has(entry)) return;
        activeSynthNodes.delete(entry);
        try { osc.disconnect(); } catch (_) {}
        try { gain.disconnect(); } catch (_) {}
    };
    osc.onended = cleanup;
    entry.cleanupTimer = setTimeout(cleanup, Math.max(50, (stopAt - ctx.currentTime) * 1000 + 80));

    osc.start(start);
    osc.stop(stopAt);
}

function playSynthPreset(mode = "default", volumePct = 80) {
    stopSynthNodes();
    const ctx = getAlertAudioCtx();
    if (!ctx) return;
    const vol = Math.max(0, Math.min(1, Number(volumePct ?? 80) / 100));
    if (vol <= 0) return;
    const now = ctx.currentTime;

    if (mode === "fanfare") {
        [
            { freq: 523.25, t: 0.00, d: 0.14 },
            { freq: 659.25, t: 0.12, d: 0.14 },
            { freq: 783.99, t: 0.24, d: 0.14 },
            { freq: 1046.50, t: 0.36, d: 0.42 }
        ].forEach((n) => playSynthTone(ctx, { freq: n.freq, start: now + n.t, duration: n.d, type: "triangle", volume: vol * 0.28 }));
        return;
    }
    if (mode === "arcade") {
        [
            { freq: 587.33, t: 0.00, d: 0.08 },
            { freq: 783.99, t: 0.08, d: 0.08 },
            { freq: 987.77, t: 0.16, d: 0.08 },
            { freq: 1318.51, t: 0.24, d: 0.22 }
        ].forEach((n) => playSynthTone(ctx, { freq: n.freq, start: now + n.t, duration: n.d, type: "square", volume: vol * 0.12 }));
        return;
    }
    if (mode === "coin") {
        playSynthTone(ctx, { freq: 987.77, start: now, duration: 0.09, type: "sine", volume: vol * 0.28 });
        playSynthTone(ctx, { freq: 1318.51, start: now + 0.075, duration: 0.38, type: "sine", volume: vol * 0.30 });
        return;
    }
    if (mode === "sparkle") {
        [
            { freq: 783.99, t: 0.00, d: 0.22 },
            { freq: 987.77, t: 0.05, d: 0.24 },
            { freq: 1174.66, t: 0.10, d: 0.26 },
            { freq: 1567.98, t: 0.15, d: 0.32 },
            { freq: 1975.53, t: 0.21, d: 0.45 }
        ].forEach((n) => playSynthTone(ctx, { freq: n.freq, start: now + n.t, duration: n.d, type: "sine", volume: vol * 0.18 }));
        return;
    }
    playSynthTone(ctx, { freq: 880, start: now, duration: 0.35, type: "sine", volume: vol * 0.28 });
    playSynthTone(ctx, { freq: 1318.51, start: now + 0.09, duration: 0.55, type: "sine", volume: vol * 0.22 });
}

function probeAudioDurationSec(src) {
    return new Promise((resolve) => {
        if (!src) return resolve(0);
        const audio = new Audio();
        audio.preload = "metadata";
        const done = (sec) => {
            clearTimeout(t);
            audio.onloadedmetadata = null;
            audio.onerror = null;
            audio.src = "";
            resolve(sec);
        };
        const t = setTimeout(() => done(0), 2500);
        audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? audio.duration : 0);
        audio.onerror = () => done(0);
        audio.src = src;
    });
}

function ensureAlertsState() {
    if (!state.alerts || typeof state.alerts !== "object") state.alerts = {};
    for (const cat of ALERT_CATEGORIES) {
        const preset = createDefaultAlertCategory(cat.type);
        const saved = state.alerts[cat.type];
        state.alerts[cat.type] = {
            ...preset,
            ...(saved && typeof saved === "object" ? saved : {}),
            type: cat.type,
            font: normalizeFont(saved?.font, preset.font),
            animIn: normalizeAlertAnimIn(saved?.animIn),
            animOut: normalizeAlertAnimOut(saved?.animOut)
        };
    }
}

function getAlertCategoryMeta(type) {
    return ALERT_CATEGORIES.find((c) => c.type === type) || ALERT_CATEGORIES[0];
}

function getAlertCfg(type = state.alertType) {
    ensureAlertsState();
    return state.alerts[type] || state.alerts.gift;
}

function isStickerGift(gift) {
    const id = String(gift?.id || "").trim().toLowerCase();
    const name = String(gift?.name || "").trim().toLowerCase();
    const category = String(gift?.category || "").trim().toLowerCase();
    return category === "sticker" || id.startsWith("sub_") || name.includes("สติ๊กเกอร์");
}

function getRandomKnownGift() {
    const list = Array.isArray(state.knownGifts) ? state.knownGifts : [];
    const giftOnly = list.filter((g) => g && (g.id || g.name) && !isStickerGift(g));
    const pool = giftOnly.length ? giftOnly : list;
    if (!pool.length) return null;
    return pool[Math.floor(Math.random() * pool.length)];
}

function findKnownGift({ giftId = "", giftName = "" } = {}) {
    const idKey = String(giftId || "").trim().toLowerCase();
    const nameKey = String(giftName || "").trim().toLowerCase();
    const list = Array.isArray(state.knownGifts) ? state.knownGifts : [];
    if (idKey) {
        const byId = list.find((g) => String(g.id || "").trim().toLowerCase() === idKey);
        if (byId) return byId;
    }
    if (nameKey) {
        const byName = list.find((g) => String(g.name || "").trim().toLowerCase() === nameKey);
        if (byName) return byName;
    }
    return null;
}

function getDbGiftSoundRule({ giftId = "", giftName = "" } = {}) {
    const rules = state.giftSoundRules && typeof state.giftSoundRules === "object" ? state.giftSoundRules : {};
    const keys = [giftId, giftName].map((v) => String(v || "").trim().toLowerCase()).filter(Boolean);
    for (const [k, rule] of Object.entries(rules)) {
        if (!rule || typeof rule !== "object") continue;
        const ruleId = String(rule.giftId ?? k).trim().toLowerCase();
        const ruleName = String(rule.giftName ?? "").trim().toLowerCase();
        if (keys.includes(ruleId) || (ruleName && keys.includes(ruleName))) return rule;
    }
    return null;
}

function hasDbGiftSoundRule(item) {
    const rule = getDbGiftSoundRule(item);
    return Boolean(rule && rule.enabled !== false);
}

function getCustomSoundDataForItem(item) {
    const cfg = getAlertCfg(item?.type || "gift");
    if (item?.type === "gift") {
        const dbRule = getDbGiftSoundRule(item);
        if (dbRule && dbRule.enabled !== false) {
            if (dbRule.mode === "custom" && dbRule.customSoundData) {
                return String(dbRule.customSoundData);
            }
            return "";
        }
    }
    if (cfg?.soundMode === "custom" && cfg?.customSoundData) {
        return String(cfg.customSoundData);
    }
    return "";
}

function clampAlertDurationSec(value, fallback = 4) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return fallback;
    return Math.max(1, Math.min(60, Number(num.toFixed(2))));
}

async function resolveAlertDurationSec(item, fallbackSec) {
    const baseSec = clampAlertDurationSec(fallbackSec, 4);
    const customAudioSrc = getCustomSoundDataForItem(item);
    if (!customAudioSrc) {
        return baseSec;
    }
    const probed = await probeAudioDurationSec(customAudioSrc);
    if (Number.isFinite(probed) && probed > 0.2) {
        return clampAlertDurationSec(Math.ceil(probed * 10) / 10, baseSec);
    }
    return baseSec;
}

function syncAlertDurationHint() {
    const hint = $("alertDurationHint");
    if (!hint) return;
    const cfg = getAlertCfg(state.alertType);
    const hasCustom = cfg?.soundMode === "custom" && Boolean(cfg?.customSoundData);
    if (hasCustom) {
        hint.textContent = `โหมดเสียงที่เพิ่มเข้าเอง (${cfg.customSoundName || "custom"}): ใช้ความยาวจริงของไฟล์เสียงอัตโนมัติ`;
    } else {
        hint.textContent = `โหมดเสียงจากโค้ด (${cfg?.soundMode || "default"}): ใช้ระยะเวลาจากช่องด้านบน (${clampAlertDurationSec(cfg?.duration, 4)} วิ)`;
    }
}

function stopAlertAudio() {
    stopSynthNodes();
    if (currentAlertAudio) {
        try { currentAlertAudio.pause(); currentAlertAudio.currentTime = 0; } catch (_) {}
        currentAlertAudio = null;
    }
}

function syncAlertMuteButton() {
    const btn = $("alertMuteBtn");
    if (!btn) return;
    const muted = Boolean(state.alertMuted);
    btn.classList.toggle("is-muted", muted);
    btn.setAttribute("aria-pressed", String(muted));
    btn.title = muted ? "เปิดเสียงแจ้งเตือน (เฉพาะหน้า Admin)" : "ปิดเสียงแจ้งเตือน (เฉพาะหน้า Admin)";
    const icon = btn.querySelector(".material-symbols-outlined");
    if (icon) icon.textContent = muted ? "volume_off" : "volume_up";
}

function playSoundSource({ mode = "default", volumePct = 80, customSoundData = "" } = {}) {
    stopAlertAudio();
    if (state.alertMuted) return;
    const vol = Math.max(0, Math.min(1, Number(volumePct ?? 80) / 100));
    if (vol <= 0) return;

    if (mode === "custom" && customSoundData) {
        try {
            const audio = new Audio(customSoundData);
            audio.volume = vol;
            currentAlertAudio = audio;
            audio.play().catch(() => {});
        } catch (_) {}
        return;
    }
    playSynthPreset(mode, volumePct);
}

function playAlertSoundForItem(item) {
    if (!item) return;
    if (state.alertMuted) { stopAlertAudio(); return; }

    if (item.type === "gift") {
        const dbRule = getDbGiftSoundRule(item);
        if (dbRule) {
            if (dbRule.enabled === false) { stopAlertAudio(); return; }
            const dbVol = Number(dbRule.volume ?? 0.8);
            playSoundSource({
                mode: dbRule.mode || "default",
                volumePct: dbVol <= 1 ? dbVol * 100 : dbVol,
                customSoundData: dbRule.customSoundData || ""
            });
            return;
        }
    }

    const cfg = getAlertCfg(item.type);
    if (cfg.enabled === false) return;
    playSoundSource({
        mode: cfg.soundMode || "default",
        volumePct: cfg.soundVolume ?? 80,
        customSoundData: cfg.customSoundData || ""
    });
}

function parseGiftCountFromText(text = "") {
    const m = String(text || "").match(/x\s*(\d+)/i);
    return m ? Math.max(1, Number(m[1]) || 1) : 1;
}

async function enqueueAlertItem({
    type = "gift", user = "Test_User", text = "", avatar = "",
    giftId = "", giftName = "", giftImage = "", coins = 0, giftCoins = 0, repeatCount = 1, duration
}) {
    const cfg = getAlertCfg(type);
    if (cfg.enabled === false) return;

    const meta = getAlertCategoryMeta(type);
    const matchedGift = type === "gift" ? findKnownGift({ giftId, giftName }) : null;
    const count = Math.max(1, Number(repeatCount || parseGiftCountFromText(text) || 1));
    const unitCoins = Number(giftCoins || matchedGift?.coins || 0);
    const totalCoins = Number(coins || (unitCoins > 0 ? unitCoins * count : 0));

    const itemDraft = {
        type,
        user,
        text: text || meta.sampleText,
        avatar,
        giftId: matchedGift?.id || giftId || "",
        giftName: matchedGift?.name || giftName || "",
        giftImage: giftImage || matchedGift?.image || "",
        coins: totalCoins > 0 ? totalCoins : 0
    };

    const resolvedDuration = await resolveAlertDurationSec(itemDraft, duration ?? cfg.duration ?? 4);

    state.queue.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ...itemDraft,
        duration: resolvedDuration
    });
    pumpAlertQueue();
}

async function enqueueGiftAlerts({
    user = "Test_User", avatar = "", giftId = "", giftName = "", giftImage = "",
    giftCoins = 0, coins = 0, repeatCount = 1, duration, skipDedup = false
}) {
    const cfg = getAlertCfg("gift");
    if (cfg.enabled === false) return;

    const count = Math.max(1, Math.min(20, Number(repeatCount || 1)));
    const matchedGift = findKnownGift({ giftId, giftName });
    const resolvedName = matchedGift?.name || giftName || "Rose";
    const unitCoins = Number(giftCoins || matchedGift?.coins || 0);
    const perItemCoins = coins > 0 && count > 1 ? Math.round(Number(coins) / count) : Number(coins || unitCoins || 0);

    if (!skipDedup && isDuplicateAdminGiftEvent({}, {
        user, giftId: matchedGift?.id || giftId, giftName: resolvedName,
        giftCoins: unitCoins, coins, repeatCount: count
    })) {
        return;
    }

    for (let i = 0; i < count; i += 1) {
        await enqueueAlertItem({
            type: "gift", user, text: `ส่ง ${resolvedName} x1`, avatar,
            giftId: matchedGift?.id || giftId || "", giftName: resolvedName,
            giftImage: giftImage || matchedGift?.image || "",
            coins: perItemCoins > 0 ? perItemCoins : 0, repeatCount: 1, duration: duration ?? cfg.duration
        });
    }
}

function syncAlertChipColors() {
    ensureAlertsState();
    document.querySelectorAll("#alertTypeChips .chip").forEach((btn) => {
        const cfg = state.alerts[btn.dataset.type];
        if (cfg?.colorAccent) btn.style.setProperty("--chip-color", cfg.colorAccent);
    });
}

function stopAlertRunner() {
    clearTimeout(alertRunnerTimerId);
    clearTimeout(alertExitTimerId);
    alertRunnerTimerId = null;
    alertExitTimerId = null;
    isAlertExiting = false;
    activeAlertId = null;
    stopAlertAudio();
}

function triggerAlertCardAnim(animType, direction = "in") {
    const card = $("alertPreviewCard");
    if (!card) return;
    const map = direction === "out" ? ALERT_ANIM_OUT_MAP : ALERT_ANIM_IN_MAP;
    const keyframe = map[animType] || (direction === "out" ? "alertOutSlideDown" : "alertInSlideUp");
    const cssVar = direction === "out" ? "--alert-anim-out" : "--alert-anim-in";
    const cls = direction === "out" ? "is-exiting" : "is-entering";

    card.style.setProperty(cssVar, keyframe);
    card.classList.remove("is-entering", "is-exiting");
    void card.offsetWidth;
    card.classList.add(cls);
}

function pumpAlertQueue() {
    const head = state.queue[0];
    if (!head) { stopAlertRunner(); renderQueue(); renderAlertPanel(); return; }
    if (isAlertExiting) { renderQueue(); return; }
    if (activeAlertId === head.id && alertRunnerTimerId) { renderQueue(); renderAlertPanel(); return; }

    clearTimeout(alertRunnerTimerId);
    clearTimeout(alertExitTimerId);
    activeAlertId = head.id;
    const duration = clampAlertDurationSec(head.duration, 4);
    const exitMs = 320;

    renderQueue();
    renderAlertPanel(true);
    playAlertSoundForItem(head);

    alertRunnerTimerId = setTimeout(() => {
        alertRunnerTimerId = null;
        if (state.queue[0]?.id !== head.id) { activeAlertId = null; pumpAlertQueue(); return; }
        const cfg = getAlertCfg(head.type);
        isAlertExiting = true;
        stopAlertAudio();
        triggerAlertCardAnim(normalizeAlertAnimOut(cfg.animOut), "out");

        alertExitTimerId = setTimeout(() => {
            alertExitTimerId = null;
            isAlertExiting = false;
            if (state.queue[0]?.id === head.id) state.queue.shift();
            activeAlertId = null;
            pumpAlertQueue();
        }, exitMs);
    }, Math.max(400, duration * 1000 - exitMs));
}

function parseMetricNum(val) {
    return Number(String(val ?? "0").replace(/[^\d.-]/g, "")) || 0;
}

function isMetricCurrentlyVisible(metric) {
    return ensureComboState().enabled ? comboActiveMetric === metric : state.metric === metric;
}

function pulseMetricRow(metric, targetKeyOrName) {
    if (!isMetricCurrentlyVisible(metric)) return;
    const listEl = ensureComboState().enabled
        ? (metric === "like" ? $("previewList") : $("previewListSecondary"))
        : $("previewList");
    if (!listEl) return;

    const cleanTarget = getRowIdentityKey(targetKeyOrName);
    const rows = Array.from(listEl.querySelectorAll(".preview-row"));
    const match = cleanTarget
        ? rows.find((row) => {
            const rowKey = getRowIdentityKey(row.dataset.key || "");
            const rowName = getRowIdentityKey(row.dataset.name || row.querySelector(".preview-name")?.textContent || "");
            return rowKey === cleanTarget || rowName === cleanTarget;
        })
        : rows[0];
    if (!match) return;

    const bucket = activeBumpRows[metric] || activeBumpRows.like;
    const bumpKey = getRowIdentityKey(match.dataset.key || match.dataset.name || "");
    bucket.set(bumpKey, Date.now() + 1000);

    match.classList.remove("is-bump");
    void match.offsetWidth;
    match.classList.add("is-bump");

    match.getAnimations().forEach((anim) => { if (anim.animationName !== "rowBumpFlash") anim.cancel(); });
    match.animate(
        [{ transform: "translateX(0) scale(1)" }, { transform: "translateX(4px) scale(1.03)" }, { transform: "translateX(0) scale(1)" }],
        { duration: 180, easing: "ease-out" }
    );

    const valEl = match.querySelector(".preview-val");
    if (valEl) {
        valEl.getAnimations().forEach((anim) => anim.cancel());
        valEl.animate([{ transform: "scale(1)" }, { transform: "scale(1.16)" }, { transform: "scale(1)" }], { duration: 200, easing: "ease-out" });
    }
}

function simulateMetric(metric) {
    const presets = simPresets[metric] || simPresets.like;
    const preset = presets[simCursor[metric] % presets.length];
    simCursor[metric] += 1;

    const rows = demoRows[metric];
    const presetKey = getRowIdentityKey(preset.name);
    const existing = rows.find((r) => getRowIdentityKey(r) === presetKey);
    if (existing) existing.val = (parseMetricNum(existing.val) + preset.add).toLocaleString("en-US");
    else rows.push({ key: presetKey, name: preset.name, val: preset.add.toLocaleString("en-US"), avatar: preset.avatar });
    rows.sort((a, b) => parseMetricNum(b.val) - parseMetricNum(a.val));

    if (ensureComboState().enabled) {
        syncComboLayers();
        requestAnimationFrame(() => pulseMetricRow(metric, presetKey));
        return;
    }
    if (state.metric === metric) {
        renderEngagementPreview();
        requestAnimationFrame(() => pulseMetricRow(metric, presetKey));
    }
}

function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;").replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function hexToRgba(hex, opacityPct) {
    const clean = (hex || "#17141c").replace("#", "");
    const r = parseInt(clean.slice(0, 2), 16) || 23;
    const g = parseInt(clean.slice(2, 4), 16) || 20;
    const b = parseInt(clean.slice(4, 6), 16) || 28;
    const alpha = Math.max(0, Math.min(1, Number(opacityPct || 0) / 100));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function normalizeAlign(value) {
    return ["left", "center", "right"].includes(value) ? value : "center";
}

function applyTitleAlign(box, align) {
    const titleEl = box?.querySelector(".preview-title");
    if (!titleEl) return;
    const normalized = normalizeAlign(align);
    titleEl.dataset.align = normalized;
    titleEl.style.justifyContent = normalized === "left" ? "flex-start" : normalized === "right" ? "flex-end" : "center";
    titleEl.style.textAlign = normalized;
}

function setStatus(el, msg, isError = false, autoHideMs = 0) {
    if (!el) return;
    clearTimeout(el._hideTimer);
    el._hideTimer = null;
    el.textContent = msg;
    el.classList.toggle("error", isError);
    el.classList.remove("is-fading");

    if (msg && autoHideMs > 0) {
        const fadeMs = 260;
        const holdMs = Math.max(0, autoHideMs - fadeMs);
        el._hideTimer = setTimeout(() => {
            el.classList.add("is-fading");
            el._hideTimer = setTimeout(() => {
                el.textContent = "";
                el.classList.remove("error", "is-fading");
                el._hideTimer = null;
            }, fadeMs);
        }, holdMs);
    }
}

async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
        ...options,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(options.headers || {}) }
    });
    if (res.status === 401) {
        localStorage.removeItem("token");
        window.location.href = "/login/login.html";
        throw new Error("Unauthorized");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
}

function renderKey() {
    const key = state.user?.overlay_key || "";
    const el = $("overlayKey");
    if (el) el.textContent = state.keyRevealed ? key || "-" : "••••••••••••••••";
    const icon = $("toggleKeyBtn")?.querySelector(".material-symbols-outlined");
    if (icon) icon.textContent = state.keyRevealed ? "visibility_off" : "visibility";
}

function getOverlayUrl(type) {
    const key = encodeURIComponent(state.user?.overlay_key || "");
    return `${window.location.origin}/overlays/${type}/overlay-${type}.html?key=${key}`;
}

function mapConnectorLeaderboardRows(list = [], metric = "like") {
    return (Array.isArray(list) ? list : []).map((item, idx) => {
        const rawCount = metric === "coin" ? Number(item?.count ?? item?.coins ?? 0) : Number(item?.count ?? item?.likes ?? 0);
        const name = String(item?.nickname || item?.user || item?.uniqueId || `ผู้ชม ${idx + 1}`);
        const rawId = item?.userId || item?.uniqueId || item?.user || name;
        return {
            key: getRowIdentityKey({ key: rawId, name }),
            name,
            val: rawCount.toLocaleString("en-US"),
            avatar: String(item?.profilePictureUrl || item?.avatar || "")
        };
    });
}

function applyTikTokStatusBadge(statusPayload = {}) {
    const badge = $("connBadge");
    if (!badge) return;
    const st = String(statusPayload?.status || "offline");
    const msg = String(statusPayload?.message || "รอการเชื่อมต่อ");
    const user = ($("tiktokUsername")?.value || "").trim().replace(/^@+/, "");
    badge.classList.toggle("live", st === "online");
    badge.textContent = st === "online" ? (user ? `เชื่อมต่อแล้ว: @${user}` : msg) : (msg || "รอการเชื่อมต่อ");
}

function collectBumpedKeys(prevRows, nextRows) {
    const prevMap = new Map((prevRows || []).map((r) => [getRowIdentityKey(r), parseMetricNum(r.val)]));
    const bumped = [];
    const seen = new Set();
    for (const r of nextRows || []) {
        const key = getRowIdentityKey(r);
        if (!key || seen.has(key)) continue;
        if (parseMetricNum(r.val) > (prevMap.get(key) ?? 0)) { seen.add(key); bumped.push(key); }
    }
    return bumped;
}

function pulseMetricRows(metric, keysOrNames = []) {
    const uniqueKeys = [...new Set((Array.isArray(keysOrNames) ? keysOrNames : [keysOrNames]).map((k) => getRowIdentityKey(k)).filter(Boolean))];
    for (const key of uniqueKeys) pulseMetricRow(metric, key);
}

function startAdminTimerInterval() {
    clearInterval(state.timerInterval);
    state.timerInterval = setInterval(() => {
        if (state.timerSeconds > 0) {
            state.timerSeconds -= 1;
            renderTimer();
        } else {
            state.timerRunning = false;
            clearInterval(state.timerInterval);
            renderTimer();
        }
    }, 1000);
}

async function syncTimerRuntime(extra = {}) {
    const running = Boolean(state.timerRunning);
    const remainingSeconds = Math.max(0, Math.floor(Number(state.timerSeconds) || 0));
    const endAt = running ? Date.now() + remainingSeconds * 1000 : null;
    state.lastLocalTimerSyncAt = Date.now();

    try {
        await apiFetch("/api/timer/sync", {
            method: "POST",
            body: JSON.stringify({
                running,
                remainingSeconds,
                seconds: remainingSeconds,
                endAt,
                topLabel: $("timerLabelTop")?.value ?? "",
                subLabel: $("timerLabelSub")?.value ?? "",
                ...extra
            })
        });
    } catch (_) {}
}

function applyTimerSettingsFromDb(timerCfg = {}, fallbackTheme = "") {
    const src = timerCfg && typeof timerCfg === "object" ? timerCfg : {};
    const merged = {
        seconds: Number.isFinite(Number(src.seconds))
            ? Math.max(0, Math.floor(Number(src.seconds)))
            : TIMER_DB_DEFAULTS.seconds,
        topLabel: String(src.topLabel ?? src.top_label ?? src.label ?? TIMER_DB_DEFAULTS.topLabel),
        subLabel: String(src.subLabel ?? src.sub_label ?? src.subText ?? TIMER_DB_DEFAULTS.subLabel),
        frame: String(src.frame ?? src.shape ?? TIMER_DB_DEFAULTS.frame),
        theme: String(src.theme ?? fallbackTheme ?? TIMER_DB_DEFAULTS.theme),
        size: String(src.size ?? TIMER_DB_DEFAULTS.size),
        font: normalizeFont(src.font ?? TIMER_DB_DEFAULTS.font, "Kanit"),
        smallFontScale: Number(src.smallFontScale ?? src.small_font_scale ?? src.fontScale ?? TIMER_DB_DEFAULTS.smallFontScale),
        digitScale: Number(src.digitScale ?? src.digit_scale ?? src.digitFontScale ?? TIMER_DB_DEFAULTS.digitScale),
        bgOpacity: Number(src.bgOpacity ?? src.bg_opacity ?? TIMER_DB_DEFAULTS.bgOpacity),
        textColor: String(src.textColor ?? src.text_color ?? TIMER_DB_DEFAULTS.textColor),
        bgColor: String(src.bgColor ?? src.bg_color ?? src.colorBg ?? TIMER_DB_DEFAULTS.bgColor),
        borderColor: String(src.borderColor ?? src.border_color ?? src.colorBorder ?? TIMER_DB_DEFAULTS.borderColor),
        showBorder: src.showBorder ?? src.show_border ?? TIMER_DB_DEFAULTS.showBorder,
        stickers: Array.isArray(src.stickers) ? src.stickers : TIMER_DB_DEFAULTS.stickers
    };

    state.timerSeconds = merged.seconds;
    if ($("timerLabelTop")) $("timerLabelTop").value = merged.topLabel;
    if ($("timerLabelSub")) $("timerLabelSub").value = merged.subLabel;
    if ($("timerFrame")) $("timerFrame").value = merged.frame;
    if ($("timerTheme")) $("timerTheme").value = merged.theme;
    if ($("timerSize")) $("timerSize").value = merged.size;
    if ($("timerFont")) $("timerFont").value = merged.font;
    if ($("timerSmallScale")) $("timerSmallScale").value = merged.smallFontScale;
    if ($("timerDigitScale")) $("timerDigitScale").value = merged.digitScale;
    if ($("timerBgOpacity")) $("timerBgOpacity").value = merged.bgOpacity;
    if ($("timerTextColor")) $("timerTextColor").value = merged.textColor;
    if ($("timerBgColor")) $("timerBgColor").value = merged.bgColor;
    if ($("timerBorderColor")) $("timerBorderColor").value = merged.borderColor;
    if ($("timerShowBorder")) $("timerShowBorder").checked = merged.showBorder !== false;

    state.timerStickers = merged.stickers
        .map((st, idx) => normalizeTimerSticker(st, idx))
        .filter(Boolean);
    state.selectedTimerStickerId = state.timerStickers[0]?.id || null;

    renderTimer({ syncStickersFromRatio: true });
}

async function reloadTimerSettingsFromDb() {
    const res = await apiFetch("/api/settings");
    if (res.user?.overlay_key) {
        state.user = { ...(state.user || {}), overlay_key: res.user.overlay_key };
        renderKey();
    }
    const s = res.settings || {};
    if (s.tiktok_username && $("tiktokUsername")) {
        $("tiktokUsername").value = s.tiktok_username;
    }
    applyTimerSettingsFromDb(s.settings?.timer || {}, s.theme || "");
    return res;
}

function handleAdminWsMessage(payload) {
    if (!payload || typeof payload !== "object") return;
    if (payload.type === "tiktokStatus") { applyTikTokStatusBadge(payload); return; }

    if (payload.type === "timerSync" && payload.timer) {
        const t = payload.timer;
        const syncedAt = Number(t.syncedAt || 0);
        const isEchoOfOwnSync = syncedAt > 0 && Math.abs(Date.now() - syncedAt) < 500 && (Date.now() - state.lastLocalTimerSyncAt) < 1200;
        if (isEchoOfOwnSync) return;

        const rawEndAt = Number(t.endAt);
        const running = Boolean(t.running);
        const rem = running && Number.isFinite(rawEndAt) && rawEndAt > 0
            ? Math.max(0, Math.ceil((rawEndAt - Date.now()) / 1000))
            : Math.max(0, Math.floor(Number(t.remainingSeconds ?? t.seconds ?? state.timerSeconds) || 0));

        state.timerSeconds = rem;
        state.timerRunning = running && rem > 0;
        if (t.topLabel !== undefined && $("timerLabelTop")) $("timerLabelTop").value = String(t.topLabel);
        if (t.subLabel !== undefined && $("timerLabelSub")) $("timerLabelSub").value = String(t.subLabel);
        if (t.theme && $("timerTheme")) $("timerTheme").value = String(t.theme);
        if (Array.isArray(t.stickers)) {
            state.timerStickers = t.stickers.map((st, idx) => normalizeTimerSticker(st, idx)).filter(Boolean);
        }
        clearInterval(state.timerInterval);
        if (state.timerRunning) startAdminTimerInterval();
        renderTimer({ syncStickersFromRatio: true });
        return;
    }

    if (payload.type === "state" || payload.type === "leaderboard") {
        let bumpedLikes = [];
        let bumpedCoins = [];
        if (Array.isArray(payload.topLikers)) {
            const nextRows = mapConnectorLeaderboardRows(payload.topLikers, "like");
            bumpedLikes = collectBumpedKeys(demoRows.like, nextRows);
            demoRows.like = nextRows;
        }
        if (Array.isArray(payload.topGifters)) {
            const nextRows = mapConnectorLeaderboardRows(payload.topGifters, "coin");
            bumpedCoins = collectBumpedKeys(demoRows.coin, nextRows);
            demoRows.coin = nextRows;
        }
        renderEngagementPreview();
        requestAnimationFrame(() => { pulseMetricRows("like", bumpedLikes); pulseMetricRows("coin", bumpedCoins); });
        return;
    }

    if ((payload.type === "giftLeaderboard" || payload.type === "gift") && Array.isArray(payload.topGifters)) {
        const nextRows = mapConnectorLeaderboardRows(payload.topGifters, "coin");
        const bumpedCoins = collectBumpedKeys(demoRows.coin, nextRows);
        demoRows.coin = nextRows;
        renderEngagementPreview();
        requestAnimationFrame(() => pulseMetricRows("coin", bumpedCoins));
        return;
    }

    if (payload.type === "resetLikes") { demoRows.like = []; activeBumpRows.like.clear(); renderEngagementPreview(); return; }
    if (payload.type === "resetGifts") { demoRows.coin = []; activeBumpRows.coin.clear(); renderEngagementPreview(); return; }

    if (payload.type === "knownGift" && payload.giftEvent) {
        const g = payload.giftEvent;
        const id = String(g.id ?? g.name ?? "").trim();
        if (id) {
            const idx = state.knownGifts.findIndex((item) => String(item.id) === id);
            const normalized = { id, name: String(g.name ?? id), coins: Number(g.coins ?? 0), image: g.image || null };
            if (idx >= 0) state.knownGifts[idx] = { ...state.knownGifts[idx], ...normalized };
            else state.knownGifts.push(normalized);
            state.knownGifts = sortGiftsByCoins(state.knownGifts, "asc");
            renderGiftSelect();
        }
        return;
    }

    if (payload.type === "alertEvent" && payload.eventData) {
        const ev = payload.eventData;
        const kind = String(ev.eventType || ev.type || "follow").toLowerCase();
        const mappedType =
            kind === "gift" ? "gift"
            : kind === "share" ? "share"
            : (kind === "superfan" || kind === "view") ? "view"
            : (kind === "subscribe" || kind === "sub") ? "sub"
            : "follow";

        if (mappedType === "gift") {
            const rep = Math.max(1, Number(ev.repeatCount || 1));
            console.log("[ADMIN WS GIFT]", {
                user: ev.nickname || ev.uniqueId,
                gift: ev.giftName,
                repeatCount: rep,
                repeatEnd: ev.repeatEnd,
                groupId: ev.groupId,
                coins: ev.coins,
                msgId: ev.msgId
            });
            enqueueGiftAlerts({
                user: ev.nickname || ev.uniqueId || "Viewer",
                avatar: ev.profilePictureUrl || "",
                giftId: ev.giftId || "",
                giftName: ev.giftName || "Gift",
                giftImage: ev.giftImage || "",
                giftCoins: Number(ev.coins || 0),
                repeatCount: rep,
                skipDedup: true
            });
        } else {
            const sampleMap = {
                follow: "เริ่มติดตามช่อง",
                share: "แชร์ไลฟ์แล้ว",
                view: "แฟนตัวยงเข้าชม",
                sub: "สมัครสมาชิกแล้ว"
            };
            enqueueAlertItem({
                type: mappedType,
                user: ev.nickname || ev.uniqueId || "Viewer",
                text: sampleMap[mappedType],
                avatar: ev.profilePictureUrl || ""
            });
        }
    }
}

function connectAdminWebSocket() {
    const key = String(state.user?.overlay_key || "").trim();
    if (!key) return;
    clearTimeout(adminWsReconnectTimer);
    if (adminWs && (adminWs.readyState === WebSocket.OPEN || adminWs.readyState === WebSocket.CONNECTING)) return;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/?key=${encodeURIComponent(key)}`);
    adminWs = ws;
    ws.onmessage = (event) => { try { handleAdminWsMessage(JSON.parse(String(event.data))); } catch (_) {} };
    ws.onclose = () => { if (adminWs === ws) adminWs = null; adminWsReconnectTimer = setTimeout(connectAdminWebSocket, 3000); };
}

async function syncInitialTikTokStatus() {
    try {
        const res = await apiFetch("/api/tiktok/status");
        if (res?.status) applyTikTokStatusBadge(res.status);
    } catch (_) {}
}

function ensureComboState() {
    if (!state.engagement.combo || typeof state.engagement.combo !== "object") {
        state.engagement.combo = { enabled: false, anim: "slide", intervalSec: 6, layoutBg: true };
    }
    state.engagement.combo.anim = ["slide", "flip", "fade"].includes(state.engagement.combo.anim) ? state.engagement.combo.anim : "slide";
    state.engagement.combo.intervalSec = Math.max(2, Math.min(60, Number(state.engagement.combo.intervalSec || 6)));
    if (typeof state.engagement.combo.layoutBg !== "boolean") state.engagement.combo.layoutBg = true;
    return state.engagement.combo;
}

function syncComboUiState() {
    const enabled = Boolean($("comboEnabled")?.checked);
    $("comboControls")?.classList.toggle("is-disabled", !enabled);
    $("comboLayoutBgRow")?.classList.toggle("is-disabled", !enabled);
    if ($("comboLayoutBg")) $("comboLayoutBg").disabled = !enabled;
}

function applyBoardStyle(box, cfg, isComboOverlay = false, metric = state.metric, comboLayoutBg = true) {
    if (!box || !cfg) return;
    const isCoin = metric === "coin";
    const showBorder = cfg.showBorder !== false;
    box.dataset.layout = normalizeLayout(cfg.layout);
    box.dataset.metric = isCoin ? "coin" : "like";
    box.dataset.comboLayoutBg = isComboOverlay ? (comboLayoutBg ? "on" : "off") : "on";
    box.style.setProperty("--preview-font", normalizeFont(cfg.font));
    box.style.setProperty("--preview-title", cfg.colorTitle || cfg.colorName || "#ffffff");
    box.style.setProperty("--preview-number", cfg.colorNumber);
    box.style.setProperty("--preview-name", cfg.colorName);
    box.style.setProperty("--preview-accent", cfg.colorAccent);
    box.style.setProperty("--bump-accent", isCoin ? "#fbbf24" : (cfg.colorAccent || "#ff5c93"));
    box.style.setProperty("--preview-bg", hexToRgba(cfg.colorCardBg, cfg.bgOpacity));
    box.style.setProperty("--preview-scale", isComboOverlay ? 1 : cfg.scale / 100);
    box.style.setProperty("--preview-border", showBorder ? `1px solid ${cfg.colorAccent || "rgba(255, 255, 255, 0.16)"}` : "1px solid transparent");
    box.style.setProperty("--preview-border-color", cfg.colorAccent || "rgba(255, 255, 255, 0.18)");
    box.classList.toggle("no-border", !showBorder);
    applyTitleAlign(box, cfg.titleAlign);
}

function formatBoardValue(metric, value) {
    const text = String(value ?? "").trim();
    if (!text) return "";
    const icon = metric === "coin" ? "🪙" : "❤️";
    return (text.endsWith("🪙") || text.endsWith("❤️")) ? text : `${text} ${icon}`;
}

function formatRankBadge(index) {
    if (index === 0) return { label: "🥇", isMedal: true };
    if (index === 1) return { label: "🥈", isMedal: true };
    if (index === 2) return { label: "🥉", isMedal: true };
    return { label: `#${index + 1}`, isMedal: false };
}

function renderAvatarHtml(row) {
    const src = String(row?.avatar || row?.avatarUrl || row?.profilePictureUrl || "").trim();
    const initial = escapeHtml((String(row?.name || "?").trim()[0] || "?").toUpperCase());
    if (!src) return `<span class="preview-avatar-fallback" aria-hidden="true">${initial}</span>`;
    return `<img class="preview-avatar" src="${escapeHtml(src)}" alt="${escapeHtml(row?.name || "avatar")}" loading="lazy" onerror="this.outerHTML='<span class=\\'preview-avatar-fallback\\' aria-hidden=\\'true\\'>${initial}</span>'" />`;
}

function renderBoardRows(listEl, rows, topCount, metric = "like") {
    if (!listEl) return;
    const sliced = (rows || []).slice(0, topCount);
    const bucket = activeBumpRows[metric];
    const now = Date.now();
    if (bucket) { for (const [k, exp] of bucket.entries()) { if (exp <= now) bucket.delete(k); } }

    listEl.innerHTML = sliced.length
        ? sliced.map((r, i) => {
            const rank = formatRankBadge(i);
            const rowKey = getRowIdentityKey(r);
            const bumpCls = bucket && (bucket.get(rowKey) || 0) > now ? " is-bump" : "";
            return `<li class="preview-row${bumpCls}" data-key="${escapeHtml(rowKey)}" data-name="${escapeHtml(r.name)}"><span class="preview-left"><span class="preview-rank ${rank.isMedal ? "medal" : ""}">${rank.label}</span>${renderAvatarHtml(r)}<span class="preview-name">${escapeHtml(r.name)}</span></span><span class="preview-val">${escapeHtml(formatBoardValue(metric, r.val))}</span></li>`;
        }).join("")
        : `<li class="empty">ยังไม่มีข้อมูล</li>`;
}

function syncComboLayers() {
    const stage = $("previewStage");
    const primary = $("previewBox");
    const secondary = $("previewBoxSecondary");
    if (!stage || !primary || !secondary) return;

    const combo = ensureComboState();
    const isCombo = Boolean(combo.enabled);
    stage.classList.toggle("is-combo", isCombo);
    stage.dataset.anim = combo.anim || "slide";
    stage.style.setProperty("--stage-scale", isCombo ? String((state.engagement[state.metric]?.scale || 100) / 100) : "1");

    secondary.hidden = !isCombo;
    if (!isCombo) {
        clearTimeout(comboExitTimerId);
        primary.classList.add("is-active");
        primary.classList.remove("is-exit");
        secondary.classList.remove("is-active", "is-exit");
        return;
    }

    $("previewTitle").textContent = state.engagement.like.title;
    if ($("previewTitleSecondary")) $("previewTitleSecondary").textContent = state.engagement.coin.title;
    applyBoardStyle(primary, state.engagement.like, true, "like", combo.layoutBg);
    applyBoardStyle(secondary, state.engagement.coin, true, "coin", combo.layoutBg);
    renderBoardRows($("previewList"), demoRows.like, state.engagement.like.topCount, "like");
    renderBoardRows($("previewListSecondary"), demoRows.coin, state.engagement.coin.topCount, "coin");

    const incoming = comboActiveMetric === "like" ? primary : secondary;
    const outgoing = comboActiveMetric === "like" ? secondary : primary;
    clearTimeout(comboExitTimerId);
    if (outgoing !== incoming && outgoing.classList.contains("is-active")) {
        outgoing.classList.remove("is-active");
        outgoing.classList.add("is-exit");
    } else {
        outgoing.classList.remove("is-active");
    }
    incoming.classList.remove("is-exit");
    void incoming.offsetWidth;
    requestAnimationFrame(() => incoming.classList.add("is-active"));
    comboExitTimerId = setTimeout(() => outgoing.classList.remove("is-exit"), 600);
}

function restartComboLoop() {
    clearInterval(comboTimerId);
    comboTimerId = null;
    const combo = ensureComboState();
    if (!combo.enabled) { comboActiveMetric = state.metric; syncComboLayers(); return; }
    comboTimerId = setInterval(() => { comboActiveMetric = comboActiveMetric === "like" ? "coin" : "like"; syncComboLayers(); }, combo.intervalSec * 1000);
}

function renderEngagementForm() {
    const cfg = state.engagement[state.metric];
    const combo = ensureComboState();
    $("syncSharedStyle").checked = Boolean(state.engagement.syncSharedStyle);
    if ($("comboEnabled")) $("comboEnabled").checked = Boolean(combo.enabled);
    if ($("comboLayoutBg")) $("comboLayoutBg").checked = Boolean(combo.layoutBg);
    if ($("comboAnim")) $("comboAnim").value = combo.anim;
    if ($("comboInterval")) $("comboInterval").value = combo.intervalSec;
    syncComboUiState();

    $("layoutStyle").value = normalizeLayout(cfg.layout);
    $("topCount").value = cfg.topCount;
    $("boardTitle").value = cfg.title;
    if ($("titleAlign")) $("titleAlign").value = normalizeAlign(cfg.titleAlign);
    $("fontFamily").value = normalizeFont(cfg.font);
    if ($("colorTitle")) $("colorTitle").value = cfg.colorTitle || cfg.colorName || "#ffffff";
    $("colorNumber").value = cfg.colorNumber;
    $("colorName").value = cfg.colorName;
    $("colorAccent").value = cfg.colorAccent;
    $("colorCardBg").value = cfg.colorCardBg;
    if ($("showBorder")) $("showBorder").checked = cfg.showBorder !== false;
    $("bgOpacity").value = cfg.bgOpacity;
    $("overlayScale").value = cfg.scale;
    $("bgOpacityVal").textContent = cfg.bgOpacity;
    $("overlayScaleVal").textContent = cfg.scale;
    renderEngagementPreview();
    restartComboLoop();
}

function readEngagementFormIntoState() {
    const target = state.engagement[state.metric];
    const combo = ensureComboState();
    target.layout = normalizeLayout($("layoutStyle").value);
    target.topCount = Math.max(1, Math.min(20, Number($("topCount").value || 3)));
    target.title = $("boardTitle").value.trim() || (state.metric === "like" ? "อันดับกดใจ" : "อันดับเหรียญ");
    target.titleAlign = normalizeAlign($("titleAlign")?.value);
    target.font = normalizeFont($("fontFamily").value);
    target.colorTitle = $("colorTitle")?.value || target.colorName || "#ffffff";
    target.colorNumber = $("colorNumber").value;
    target.colorName = $("colorName").value;
    target.colorAccent = $("colorAccent").value;
    target.colorCardBg = $("colorCardBg").value;
    target.showBorder = $("showBorder") ? Boolean($("showBorder").checked) : true;
    target.bgOpacity = Number($("bgOpacity").value || 0);
    target.scale = Number($("overlayScale").value || 100);

    if ($("comboEnabled")) combo.enabled = Boolean($("comboEnabled").checked);
    syncComboUiState();
    if ($("comboLayoutBg")) combo.layoutBg = Boolean($("comboLayoutBg").checked);
    if ($("comboAnim")) combo.anim = ["slide", "flip", "fade"].includes($("comboAnim").value) ? $("comboAnim").value : "slide";
    if ($("comboInterval")) combo.intervalSec = Math.max(2, Math.min(60, Number($("comboInterval").value || 6)));

    if (state.engagement.syncSharedStyle) {
        const other = state.engagement[state.metric === "like" ? "coin" : "like"];
        other.layout = target.layout; other.topCount = target.topCount; other.titleAlign = target.titleAlign;
        other.font = target.font; other.colorTitle = target.colorTitle; other.colorNumber = target.colorNumber;
        other.colorName = target.colorName; other.colorAccent = target.colorAccent; other.colorCardBg = target.colorCardBg;
        other.showBorder = target.showBorder; other.bgOpacity = target.bgOpacity; other.scale = target.scale;
    }
}

function renderEngagementPreview() {
    const cfg = state.engagement[state.metric];
    const box = $("previewBox");
    const combo = ensureComboState();
    $("previewMetricLabel").textContent = combo.enabled ? "กดใจ + เหรียญ (ซ้อนทับ)" : state.metric === "like" ? "กดใจ" : "เหรียญ";
    $("previewModeBadge").textContent = combo.enabled ? `Combo · ${combo.anim}` : state.engagement.syncSharedStyle ? "Sync" : "แยกตั้งค่า";

    if (combo.enabled) { syncComboLayers(); return; }
    $("previewTitle").textContent = cfg.title;
    applyBoardStyle(box, cfg, false, state.metric, true);
    renderBoardRows($("previewList"), demoRows[state.metric], cfg.topCount, state.metric);
    syncComboLayers();
}

function setAlertPreviewAvatar(avatarUrl, username = "") {
    const img = $("alertPreviewAvatar");
    const fallback = $("alertPreviewAvatarFallback");
    const cleanName = String(username || "").trim();
    const initial = cleanName ? cleanName.charAt(0).toUpperCase() : "T";
    if (fallback) { fallback.textContent = initial; fallback.hidden = false; }
    if (!img) return;
    const cleanUrl = String(avatarUrl || "").trim();
    if (cleanUrl) {
        img.src = cleanUrl; img.hidden = false;
        if (fallback) fallback.hidden = true;
        img.onerror = () => { img.hidden = true; if (fallback) fallback.hidden = false; };
    } else {
        img.removeAttribute("src"); img.hidden = true;
        if (fallback) fallback.hidden = false;
    }
}

function setAlertPreviewGiftImage(item, allowShow = true) {
    const giftImg = $("alertPreviewGiftImg");
    const resolvedUrl = allowShow && item?.type === "gift"
        ? String(item.giftImage || findKnownGift({ giftId: item.giftId, giftName: item.giftName })?.image || "").trim()
        : "";
    if (!giftImg) return;
    if (resolvedUrl) {
        giftImg.src = resolvedUrl; giftImg.alt = item.giftName || item.text || "gift"; giftImg.hidden = false;
        giftImg.onerror = () => { giftImg.hidden = true; };
    } else {
        giftImg.removeAttribute("src"); giftImg.hidden = true;
    }
}

function renderAlertPanel(animateEnter = false) {
    const selectedCfg = getAlertCfg(state.alertType);
    const isGiftSelected = state.alertType === "gift";
    const giftCfg = getAlertCfg("gift");

    $("alertEnabled").checked = selectedCfg.enabled !== false;
    $("alertDuration").value = selectedCfg.duration ?? 4;
    $("alertFont").value = normalizeFont(selectedCfg.font, "Itim");
    if ($("alertAnimIn")) $("alertAnimIn").value = normalizeAlertAnimIn(selectedCfg.animIn);
    if ($("alertAnimOut")) $("alertAnimOut").value = normalizeAlertAnimOut(selectedCfg.animOut);
    $("alertColorTitle").value = selectedCfg.colorTitle || "#ff5c93";
    $("alertColorName").value = selectedCfg.colorName || "#ffffff";
    $("alertColorAccent").value = selectedCfg.colorAccent || "#ff5c93";
    $("alertColorBg").value = selectedCfg.colorBg || "#17141c";
    if ($("alertShowBorder")) $("alertShowBorder").checked = selectedCfg.showBorder !== false;
    $("alertBgOpacity").value = selectedCfg.bgOpacity ?? 70;
    $("alertScale").value = selectedCfg.scale ?? 100;
    $("alertBgOpacityVal").textContent = selectedCfg.bgOpacity ?? 70;
    $("alertScaleVal").textContent = selectedCfg.scale ?? 100;

    if ($("giftAlertOptions")) $("giftAlertOptions").hidden = !isGiftSelected;
    if ($("testRepeatGiftBtn")) $("testRepeatGiftBtn").hidden = !isGiftSelected;
    if ($("giftAlertSoundBox")) $("giftAlertSoundBox").hidden = false;
    if ($("alertShowGiftImage")) $("alertShowGiftImage").checked = giftCfg.showGiftImage !== false;
    if ($("alertShowCoins")) $("alertShowCoins").checked = giftCfg.showCoins !== false;
    if ($("alertSoundMode")) $("alertSoundMode").value = selectedCfg.soundMode || "default";
    if ($("alertSoundVolume")) $("alertSoundVolume").value = selectedCfg.soundVolume ?? 80;
    if ($("alertSoundVolumeVal")) $("alertSoundVolumeVal").textContent = String(selectedCfg.soundVolume ?? 80);

    syncAlertDurationHint();
    syncAlertChipColors();
    syncAlertMuteButton();

    const card = $("alertPreviewCard");
    const activeItem = state.queue[0] || null;
    const dbBadge = $("alertSoundDbBadge");
    if (dbBadge) {
        const hasDb = activeItem?.type === "gift" && hasDbGiftSoundRule(activeItem);
        dbBadge.textContent = hasDb ? "ใช้เสียงจากฐานข้อมูล" : "ใช้เสียงตามหมวด";
        dbBadge.classList.toggle("live", hasDb);
    }

    if (!activeItem) {
        card.classList.add("is-idle"); card.classList.remove("is-entering", "is-exiting");
        $("alertPreviewTag").textContent = ""; $("alertPreviewUser").textContent = ""; $("alertPreviewSub").textContent = "";
        if ($("alertPreviewCoins")) { $("alertPreviewCoins").textContent = ""; $("alertPreviewCoins").hidden = true; }
        setAlertPreviewAvatar("", ""); setAlertPreviewGiftImage(null, false);
        return;
    }

    const itemCfg = getAlertCfg(activeItem.type);
    const itemMeta = getAlertCategoryMeta(activeItem.type);
    const showBorder = itemCfg.showBorder !== false;
    const showGiftImg = activeItem.type === "gift" && giftCfg.showGiftImage !== false;
    const showCoins = activeItem.type === "gift" && giftCfg.showCoins !== false;

    card.classList.remove("is-idle");
    card.style.setProperty("--alert-font", normalizeFont(itemCfg.font, "Itim"));
    card.style.setProperty("--alert-title", itemCfg.colorTitle);
    card.style.setProperty("--alert-name", itemCfg.colorName);
    card.style.setProperty("--alert-accent", itemCfg.colorAccent);
    card.style.setProperty("--alert-bg", hexToRgba(itemCfg.colorBg, itemCfg.bgOpacity));
    card.style.setProperty("--alert-scale", (itemCfg.scale || 100) / 100);
    card.style.setProperty("--alert-border", showBorder ? `2px solid ${itemCfg.colorAccent || "rgba(255, 255, 255, 0.16)"}` : "2px solid transparent");
    card.classList.toggle("no-border", !showBorder);

    if (animateEnter) triggerAlertCardAnim(normalizeAlertAnimIn(itemCfg.animIn), "in");

    const coinsEl = $("alertPreviewCoins");
    const totalCoins = activeItem.type === "gift" ? Number(activeItem.coins || 0) : 0;
    if (coinsEl) {
        if (showCoins && totalCoins > 0) { coinsEl.textContent = `🪙 ${totalCoins.toLocaleString("en-US")} เหรียญ`; coinsEl.hidden = false; }
        else { coinsEl.textContent = ""; coinsEl.hidden = true; }
    }

    $("alertPreviewTag").textContent = itemMeta.label;
    $("alertPreviewUser").textContent = activeItem.user;
    $("alertPreviewSub").textContent = activeItem.text;
    setAlertPreviewAvatar(activeItem.avatar, activeItem.user);
    setAlertPreviewGiftImage(activeItem, showGiftImg);
}

function renderQueue() {
    const giftCfg = getAlertCfg("gift");
    $("queueCount").textContent = state.queue.length;
    $("queueList").innerHTML = state.queue.length
        ? state.queue.map((q, idx) => {
            const meta = getAlertCategoryMeta(q.type);
            const cfg = getAlertCfg(q.type);
            const thumb = q.type === "gift" && giftCfg.showGiftImage !== false && q.giftImage
                ? `<img class="queue-gift-thumb" src="${escapeHtml(q.giftImage)}" alt="${escapeHtml(q.giftName || q.text)}" loading="lazy" />` : "";
            const coinsBadge = q.type === "gift" && giftCfg.showCoins !== false && Number(q.coins || 0) > 0
                ? ` · 🪙 ${Number(q.coins).toLocaleString("en-US")} เหรียญ` : "";
            const soundTag = q.type === "gift" && hasDbGiftSoundRule(q) ? " · [DB Sound]" : ` · [${cfg.soundMode || "default"}]`;
            return `<li class="queue-item"><span class="queue-left">${thumb}<span>#${idx + 1} <strong style="color:${escapeHtml(cfg.colorAccent)}">[${escapeHtml(meta.label)}]</strong> ${escapeHtml(q.user)} — ${escapeHtml(q.text)}${escapeHtml(coinsBadge)}${escapeHtml(soundTag)} (${q.duration}s)</span></span><button type="button" class="btn ghost sm" data-remove-q="${escapeHtml(q.id)}">ลบ</button></li>`;
        }).join("")
        : `<li class="empty">ไม่มีรายการรอแสดงผล</li>`;
}

function formatClock(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = String(Math.floor(s / 3600)).padStart(2, "0");
    const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
    const r = String(s % 60).padStart(2, "0");
    return `${h}:${m}:${r}`;
}

function triggerTimerFeedback(type) {
    const card = $("timerPreviewCard");
    if (!card) return;
    clearTimeout(timerFeedbackTimerId);
    card.classList.remove("is-time-add", "is-time-sub");
    void card.offsetWidth;
    if (type === "add") card.classList.add("is-time-add");
    if (type === "sub") card.classList.add("is-time-sub");
    timerFeedbackTimerId = setTimeout(() => card.classList.remove("is-time-add", "is-time-sub"), 480);
}

function getTimerCardMetrics() {
    const card = $("timerPreviewCard");
    const layer = $("timerStickerLayer");
    if (!card || !layer) return null;

    const cardRect = card.getBoundingClientRect();
    const layerRect = layer.getBoundingClientRect();
    if (!cardRect.width || !cardRect.height || !layerRect.width || !layerRect.height) return null;

    return {
        cardW: cardRect.width,
        cardH: cardRect.height,
        cardLeft: cardRect.left - layerRect.left,
        cardTop: cardRect.top - layerRect.top
    };
}

function syncStickerCardRelativeCoords(sticker) {
    if (!sticker) return;
    const m = getTimerCardMetrics();
    if (!m) return;

    sticker.rx = Number(((sticker.x - m.cardLeft) / m.cardW).toFixed(4));
    sticker.ry = Number(((sticker.y - m.cardTop) / m.cardH).toFixed(4));
    sticker.refWidth = Math.round(m.cardW);
    sticker.refHeight = Math.round(m.cardH);
}

function syncStickerPixelsFromRatio(sticker) {
    if (!sticker) return;
    const m = getTimerCardMetrics();
    if (!m) return;

    const hasRelative = typeof sticker.rx === "number" && Number.isFinite(sticker.rx)
        && typeof sticker.ry === "number" && Number.isFinite(sticker.ry);
    if (hasRelative) {
        sticker.x = m.cardLeft + sticker.rx * m.cardW;
        sticker.y = m.cardTop + sticker.ry * m.cardH;
    } else if (sticker.refWidth > 0 && sticker.refHeight > 0) {
        sticker.x = m.cardLeft + (sticker.x / sticker.refWidth) * m.cardW;
        sticker.y = m.cardTop + (sticker.y / sticker.refHeight) * m.cardH;
    }
}

function normalizeTimerSticker(raw, index = 0) {
    if (!raw || typeof raw !== "object") return null;
    const src = String(raw.src || raw.dataUrl || raw.image || "").trim();
    if (!src) return null;

    const refW = Number(raw.refWidth ?? raw.stageWidth ?? 0);
    const refH = Number(raw.refHeight ?? raw.stageHeight ?? 0);
    const hasRelative = typeof raw.rx === "number" && Number.isFinite(raw.rx)
        && typeof raw.ry === "number" && Number.isFinite(raw.ry);

    const x = Number.isFinite(Number(raw.x)) ? Number(raw.x) : 70 + index * 18;
    const y = Number.isFinite(Number(raw.y)) ? Number(raw.y) : 50 + index * 18;

    const sticker = {
        id: String(raw.id || `sticker-${Date.now()}-${index}`),
        name: String(raw.name || `Sticker ${index + 1}`),
        src,
        x,
        y,
        rx: hasRelative ? Number(raw.rx) : undefined,
        ry: hasRelative ? Number(raw.ry) : undefined,
        refWidth: refW > 0 ? refW : undefined,
        refHeight: refH > 0 ? refH : undefined,
        scale: Math.max(0.25, Math.min(3, Number(raw.scale ?? 1) || 1)),
        rotate: Number.isFinite(Number(raw.rotate)) ? Number(raw.rotate) : 0
    };

    const m = getTimerCardMetrics();
    if (m) {
        if (hasRelative) {
            sticker.x = m.cardLeft + sticker.rx * m.cardW;
            sticker.y = m.cardTop + sticker.ry * m.cardH;
        } else if (refW > 0 && refH > 0) {
            sticker.x = m.cardLeft + (sticker.x / refW) * m.cardW;
            sticker.y = m.cardTop + (sticker.y / refH) * m.cardH;
            syncStickerCardRelativeCoords(sticker);
        }
    }

    return sticker;
}

function renderTimerStickers({ syncFromRatio = false } = {}) {
    const layer = $("timerStickerLayer");
    const listEl = $("timerStickerList");
    const stickers = Array.isArray(state.timerStickers) ? state.timerStickers : [];
    const total = stickers.length;

    if (syncFromRatio && getTimerCardMetrics()) {
        stickers.forEach((st) => syncStickerPixelsFromRatio(st));
    }

    if (layer) {
        layer.innerHTML = stickers.map((st, idx) => {
            const selected = st.id === state.selectedTimerStickerId;
            const zIndex = selected ? total + 20 : total - idx + 5;
            return `
                <div class="timer-sticker-node ${selected ? "is-selected" : ""}"
                     data-sticker-id="${escapeHtml(st.id)}"
                     style="z-index:${zIndex};transform: translate(${Math.round(st.x)}px, ${Math.round(st.y)}px) rotate(${Number(st.rotate || 0)}deg) scale(${Number(st.scale || 1)});">
                    <button type="button" class="sticker-handle rotate" data-handle="rotate" title="หมุน"></button>
                    <img src="${escapeHtml(st.src)}" alt="${escapeHtml(st.name)}" draggable="false" />
                    <button type="button" class="sticker-handle resize" data-handle="resize" title="ย่อ/ขยาย"></button>
                </div>
            `;
        }).join("");
    }

    if (listEl) {
        listEl.innerHTML = stickers.length
            ? stickers.map((st, idx) => {
                const selected = st.id === state.selectedTimerStickerId;
                const isTop = idx === 0;
                const isBottom = idx === stickers.length - 1;
                return `
                    <li class="timer-sticker-item ${selected ? "is-selected" : ""}" data-select-sticker="${escapeHtml(st.id)}">
                        <div class="timer-sticker-meta">
                            <img src="${escapeHtml(st.src)}" alt="${escapeHtml(st.name)}" />
                            <div>
                                <strong>${escapeHtml(st.name)}</strong>
                                <div class="timer-sticker-coords">
                                    X: ${Math.round(st.x)} · Y: ${Math.round(st.y)} · Scale: ${Math.round((st.scale || 1) * 100)}% · ${Math.round(st.rotate || 0)}°
                                </div>
                            </div>
                        </div>
                        <div class="timer-sticker-actions">
                            <button type="button" class="btn ghost sm" data-move-top-sticker="${escapeHtml(st.id)}" title="เลื่อนขึ้นบนสุด" ${isTop ? "disabled" : ""}>↑</button>
                            <button type="button" class="btn ghost sm" data-move-down-sticker="${escapeHtml(st.id)}" title="เลื่อนลำดับลง" ${isBottom ? "disabled" : ""}>↓</button>
                            <button type="button" class="btn danger sm" data-remove-sticker="${escapeHtml(st.id)}">ลบ</button>
                        </div>
                    </li>
                `;
            }).join("")
            : `<li class="empty">ยังไม่มีรูปตกแต่งบนตัวจับเวลา</li>`;
    }
}

function bindTimerStickerInteractions() {
    const layer = $("timerStickerLayer");
    const board = $("timerCheckerboard");
    const listEl = $("timerStickerList");
    if (!layer || !board) return;

    let dragState = null;

    layer.addEventListener("pointerdown", (e) => {
        const node = e.target instanceof Element ? e.target.closest(".timer-sticker-node") : null;
        if (!node) return;
        const id = node.dataset.stickerId;
        const sticker = state.timerStickers.find((s) => s.id === id);
        if (!sticker) return;

        e.preventDefault();
        state.selectedTimerStickerId = id;
        renderTimerStickers();

        const handle = e.target instanceof Element ? e.target.dataset.handle : "";
        const boardRect = board.getBoundingClientRect();
        const nodeRect = node.getBoundingClientRect();
        const centerX = nodeRect.left + nodeRect.width / 2;
        const centerY = nodeRect.top + nodeRect.height / 2;

        dragState = {
            id,
            mode: handle === "rotate" ? "rotate" : handle === "resize" ? "resize" : "move",
            startX: e.clientX,
            startY: e.clientY,
            origX: sticker.x,
            origY: sticker.y,
            origScale: sticker.scale || 1,
            origRotate: sticker.rotate || 0,
            boardWidth: boardRect.width,
            boardHeight: boardRect.height,
            centerX,
            centerY,
            startAngle: Math.atan2(e.clientY - centerY, e.clientX - centerX)
        };
    });

    window.addEventListener("pointermove", (e) => {
        if (!dragState) return;
        const sticker = state.timerStickers.find((s) => s.id === dragState.id);
        if (!sticker) return;

        if (dragState.mode === "move") {
            sticker.x = Math.max(-80, Math.min(dragState.boardWidth - 20, dragState.origX + (e.clientX - dragState.startX)));
            sticker.y = Math.max(-80, Math.min(dragState.boardHeight - 20, dragState.origY + (e.clientY - dragState.startY)));
        } else if (dragState.mode === "resize") {
            const delta = ((e.clientX - dragState.startX) + (e.clientY - dragState.startY)) * 0.006;
            sticker.scale = Math.max(0.25, Math.min(3, Number((dragState.origScale + delta).toFixed(2))));
        } else if (dragState.mode === "rotate") {
            const curAngle = Math.atan2(e.clientY - dragState.centerY, e.clientX - dragState.centerX);
            sticker.rotate = Math.round(dragState.origRotate + ((curAngle - dragState.startAngle) * 180) / Math.PI);
        }
        syncStickerCardRelativeCoords(sticker);
        renderTimerStickers();
    });

    window.addEventListener("pointerup", () => { dragState = null; });

    listEl?.addEventListener("click", (e) => {
        const target = e.target instanceof Element ? e.target : null;
        if (!target) return;

        const topBtn = target.closest("[data-move-top-sticker]");
        if (topBtn) {
            const idx = state.timerStickers.findIndex((s) => s.id === topBtn.getAttribute("data-move-top-sticker"));
            if (idx > 0) {
                const [picked] = state.timerStickers.splice(idx, 1);
                state.timerStickers.unshift(picked);
                state.selectedTimerStickerId = picked.id;
                renderTimerStickers();
            }
            return;
        }

        const downBtn = target.closest("[data-move-down-sticker]");
        if (downBtn) {
            const idx = state.timerStickers.findIndex((s) => s.id === downBtn.getAttribute("data-move-down-sticker"));
            if (idx >= 0 && idx < state.timerStickers.length - 1) {
                const [picked] = state.timerStickers.splice(idx, 1);
                state.timerStickers.splice(idx + 1, 0, picked);
                state.selectedTimerStickerId = picked.id;
                renderTimerStickers();
            }
            return;
        }

        const removeBtn = target.closest("[data-remove-sticker]");
        if (removeBtn) {
            const removeId = removeBtn.getAttribute("data-remove-sticker");
            state.timerStickers = state.timerStickers.filter((s) => s.id !== removeId);
            if (state.selectedTimerStickerId === removeId) state.selectedTimerStickerId = state.timerStickers[0]?.id || null;
            renderTimerStickers();
            return;
        }

        const row = target.closest("[data-select-sticker]");
        if (row) { state.selectedTimerStickerId = row.dataset.selectSticker; renderTimerStickers(); }
    });

    if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(() => {
            if ($("panel-timer")?.classList.contains("active") && state.timerStickers.length) {
                renderTimerStickers({ syncFromRatio: true });
            }
        });
        ro.observe(board);
    }
}

function renderTimer({ syncStickersFromRatio = false } = {}) {
    const display = $("timerDisplay");
    const topEl = $("timerPreviewTop");
    const subEl = $("timerPreviewSub");
    const card = $("timerPreviewCard");
    const toggleBtn = $("timerToggleBtn");

    if (display) display.textContent = formatClock(state.timerSeconds);
    if (topEl) topEl.textContent = $("timerLabelTop")?.value || "";
    if (subEl) { subEl.textContent = $("timerLabelSub")?.value || ""; subEl.hidden = state.timerSeconds > 0; }

    const smallScale = Number($("timerSmallScale")?.value || 100);
    const digitScale = Number($("timerDigitScale")?.value || 100);
    const bgOpacity = Number($("timerBgOpacity")?.value ?? 88);
    const textColor = $("timerTextColor")?.value || "#ffffff";
    const bgColor = $("timerBgColor")?.value || "#ff5c93";
    const borderColor = $("timerBorderColor")?.value || "#ffffff";
    const showBorder = $("timerShowBorder") ? Boolean($("timerShowBorder").checked) : true;
    const font = normalizeFont($("timerFont")?.value || "Kanit");
    const theme = $("timerTheme")?.value || "theme-sakura";
    const frame = $("timerFrame")?.value || "shape-card";
    const size = $("timerSize")?.value || "size-small";

    if ($("timerSmallScaleVal")) $("timerSmallScaleVal").textContent = smallScale;
    if ($("timerDigitScaleVal")) $("timerDigitScaleVal").textContent = digitScale;
    if ($("timerBgOpacityVal")) $("timerBgOpacityVal").textContent = bgOpacity;

    if (card) {
        const keepAdd = card.classList.contains("is-time-add");
        const keepSub = card.classList.contains("is-time-sub");
        card.className = `timer-preview-card ${frame} ${theme} ${size}`;
        if (keepAdd) card.classList.add("is-time-add");
        if (keepSub) card.classList.add("is-time-sub");
        card.classList.toggle("is-time-expired", state.timerSeconds <= 0 && !state.timerRunning);
        card.classList.toggle("no-border", !showBorder);

        card.style.setProperty("--timer-bg-alpha", String(bgOpacity / 100));
        card.style.setProperty("--timer-bg-color", bgColor);
        card.style.setProperty("--timer-bg-rgba", hexToRgba(bgColor, bgOpacity));
        card.style.setProperty("--timer-border-color", borderColor);
        card.style.setProperty("--timer-border", showBorder ? `2px solid ${borderColor}` : "2px solid transparent");
        card.style.setProperty("--timer-small-scale", String(smallScale / 100));
        card.style.setProperty("--timer-digit-scale", String(digitScale / 100));
        card.style.setProperty("--timer-font", font);
        card.style.setProperty("--timer-text-color", textColor);
    }
    if (toggleBtn) toggleBtn.textContent = state.timerRunning ? "⏸ หยุดชั่วคราว" : "▶ เริ่มนับ";
    requestAnimationFrame(() => renderTimerStickers({ syncFromRatio: syncStickersFromRatio }));
}

function mapModeToSoundFile(mode) {
    if (mode === "fanfare") return "synth:fanfare";
    if (mode === "arcade") return "synth:arcade";
    if (mode === "coin") return "synth:coin";
    if (mode === "sparkle") return "synth:sparkle";
    if (mode === "custom") return "custom";
    return "synth:chime";
}

function mapFileToMode(file) {
    const lower = String(file || "").toLowerCase();
    if (lower === "fanfare" || lower.includes("fanfare")) return "fanfare";
    if (lower === "arcade" || lower.includes("arcade")) return "arcade";
    if (lower === "coin" || lower.includes("coin")) return "coin";
    if (lower === "sparkle" || lower.includes("sparkle")) return "sparkle";
    if (lower === "custom" || lower.endsWith(".mp3") || lower.endsWith(".m4a") || lower.endsWith(".wav") || lower.endsWith(".ogg")) return "custom";
    return "default";
}

function sortGiftsByCoins(items, direction = "asc") {
    const dir = direction === "desc" ? -1 : 1;
    return [...(items || [])].sort((a, b) => {
        const coinsA = Number(a?.coins ?? 0);
        const coinsB = Number(b?.coins ?? 0);
        if (coinsA !== coinsB) return (coinsA - coinsB) * dir;
        return String(a?.name || a?.id || "").localeCompare(String(b?.name || b?.id || ""), "th", { sensitivity: "base" });
    });
}

function getGiftCatalog() { return sortGiftsByCoins(state.knownGifts, "asc"); }

function setGiftPickerOpen(open) {
    giftPickerOpen = Boolean(open);
    const menu = $("giftPickerMenu");
    const trigger = $("giftPickerTrigger");
    if (!menu || !trigger) return;
    menu.hidden = !giftPickerOpen;
    trigger.setAttribute("aria-expanded", String(giftPickerOpen));
    if (giftPickerOpen) {
        const search = $("soundGiftSearch");
        if (search) { search.value = ""; renderGiftPickerList(""); setTimeout(() => search.focus(), 0); }
    }
}

function renderGiftPickerList(query = "") {
    const listEl = $("giftPickerList");
    if (!listEl) return;
    const q = String(query || "").trim().toLowerCase();
    const selectedId = String($("soundGiftSelect")?.value || "");
    const catalog = getGiftCatalog().filter((g) => !q || String(g.name || "").toLowerCase().includes(q) || String(g.id || "").toLowerCase().includes(q) || String(g.coins ?? "").toLowerCase().includes(q));
    if (!catalog.length) { listEl.innerHTML = `<li class="empty">ไม่พบข้อมูลของขวัญ</li>`; return; }
    listEl.innerHTML = catalog.map((g) => {
        const id = String(g.id);
        const isSelected = id === selectedId;
        const thumb = g.image ? `<img class="gift-picker-thumb" src="${escapeHtml(g.image)}" alt="${escapeHtml(g.name)}" loading="lazy" />` : `<div class="gift-picker-thumb"></div>`;
        return `<li class="gift-picker-item ${isSelected ? "active" : ""}" role="option" aria-selected="${isSelected}" data-gift-id="${escapeHtml(id)}">${thumb}<div class="gift-picker-meta"><span class="gift-picker-name">${escapeHtml(g.name || id)}</span><span class="gift-picker-sub">ID: ${escapeHtml(id)} • ${Number(g.coins ?? 0)} เหรียญ</span></div></li>`;
    }).join("");
}

function renderGiftSelect() {
    const sel = $("soundGiftSelect");
    const label = $("giftPickerLabel");
    const catalog = getGiftCatalog();
    const currentId = String(sel?.value || "");
    if (sel) {
        sel.innerHTML = `<option value="">-- เลือกของขวัญ --</option>`;
        for (const g of catalog) { const opt = document.createElement("option"); opt.value = String(g.id); opt.textContent = g.coins ? `${g.name} (${g.coins})` : g.name; sel.appendChild(opt); }
        if (currentId) sel.value = currentId;
    }
    const matched = catalog.find((g) => String(g.id) === currentId);
    if (label) label.textContent = matched ? `${matched.name} (ID: ${matched.id} • ${Number(matched.coins ?? 0)} เหรียญ)` : "-- เลือกของขวัญ --";
    renderGiftPickerList($("soundGiftSearch")?.value || "");
}

function bindGiftPickerEvents() {
    const picker = $("giftPicker"), trigger = $("giftPickerTrigger"), search = $("soundGiftSearch"), listEl = $("giftPickerList"), sel = $("soundGiftSelect");
    trigger?.addEventListener("click", (e) => { e.stopPropagation(); setGiftPickerOpen(!giftPickerOpen); });
    search?.addEventListener("input", () => renderGiftPickerList(search.value));
    listEl?.addEventListener("click", (e) => {
        const item = e.target instanceof Element ? e.target.closest("[data-gift-id]") : null;
        if (!item) return;
        const pickedId = item.getAttribute("data-gift-id") || "";
        if (sel) sel.value = pickedId;
        pendingSoundFileData = null;
        pendingSoundFileName = null;
        const rule = state.giftSoundRules?.[pickedId];
        if (rule && $("soundFile")) {
            $("soundFile").value = rule.mode === "custom" ? "custom" : mapModeToSoundFile(rule.mode);
            if ($("soundVolume")) {
                const vol = Number(rule.volume ?? 0.8);
                const pct = vol <= 1 ? Math.round(vol * 100) : Math.round(vol);
                $("soundVolume").value = String(pct);
                if ($("soundVolumeVal")) $("soundVolumeVal").textContent = String(pct);
            }
            if ($("soundEnabled")) $("soundEnabled").checked = rule.enabled !== false;
        }
        renderGiftSelect();
        syncMainSoundCustomUi(pickedId);
        setGiftPickerOpen(false);
    });
    document.addEventListener("click", (e) => { if (giftPickerOpen && picker && !picker.contains(e.target)) setGiftPickerOpen(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && giftPickerOpen) setGiftPickerOpen(false); });
}

function renderSounds() {
    const q = $("soundSearch").value.trim().toLowerCase();
    const giftImageMap = new Map(state.knownGifts.map((g) => [String(g.id).toLowerCase(), g.image || null]));
    const giftNameImageMap = new Map(state.knownGifts.map((g) => [String(g.name || "").toLowerCase(), g.image || null]));
    const list = state.sounds.filter((s) => String(s.name || "").toLowerCase().includes(q) || String(s.id || "").toLowerCase().includes(q));
    $("soundList").innerHTML = list.length
        ? list.map((s) => {
            const realIndex = state.sounds.indexOf(s);
            const imgSrc = s.image || giftImageMap.get(String(s.id || "").toLowerCase()) || giftNameImageMap.get(String(s.name || "").toLowerCase()) || null;
            const thumbHtml = imgSrc ? `<img class="sound-thumb" src="${escapeHtml(imgSrc)}" alt="${escapeHtml(s.name)}" loading="lazy" />` : `<div class="sound-thumb"></div>`;
            return `<li class="sound-item"><div class="sound-left">${thumbHtml}<div><strong>${escapeHtml(s.name)}</strong><div class="hint">${escapeHtml(s.file)} · ${s.volume}%${s.enabled === false ? " · ปิดอยู่" : ""}</div></div></div><div class="sound-actions"><button type="button" class="btn ghost sm" data-play-sound="${realIndex}">เล่น</button><button type="button" class="btn ghost sm" data-edit-sound="${realIndex}">แก้ไข</button><button type="button" class="btn danger sm" data-del-sound="${realIndex}">ลบ</button></div></li>`;
        }).join("")
        : `<li class="empty">ไม่พบรายการเสียงในฐานข้อมูล</li>`;
}

let editingSoundIndex = null, modalCustomSoundData = null, modalCustomSoundName = null;

function openEditSoundModal(index) {
    const s = state.sounds[index];
    if (!s) return;
    editingSoundIndex = index;
    modalCustomSoundData = s.customSoundData || null;
    modalCustomSoundName = s.customSoundName || null;

    const thumb = $("editSoundThumb");
    const matchedGift = findKnownGift({ giftId: s.id, giftName: s.name });
    const imgSrc = String(s.image || matchedGift?.image || "").trim();
    if (thumb) {
        if (imgSrc) { thumb.src = imgSrc; thumb.alt = s.name || s.id || "gift"; thumb.hidden = false; thumb.onerror = () => { thumb.removeAttribute("src"); thumb.hidden = true; }; }
        else { thumb.removeAttribute("src"); thumb.hidden = true; }
    }
    const vol = Math.max(0, Math.min(100, Number(s.volume ?? 80)));
    const mode = s.mode || mapFileToMode(s.file);
    $("editSoundTitle").textContent = s.name || s.id || "แก้ไขเสียงของขวัญ";
    if ($("editSoundSubtitle")) {
        const coins = Number(s.coins ?? matchedGift?.coins ?? 0);
        $("editSoundSubtitle").textContent = `ID: ${s.id || "-"}${coins > 0 ? ` · ${coins.toLocaleString("en-US")} เหรียญ` : ""}`;
    }
    $("editSoundMode").value = mode; $("editSoundVolume").value = vol; $("editSoundVolumeVal").textContent = `${vol}%`; $("editSoundEnabled").checked = s.enabled !== false;
    if ($("editSoundFile")) $("editSoundFile").value = "";
    if ($("editSoundStatus")) setStatus($("editSoundStatus"), "");
    if ($("editSoundFileName")) $("editSoundFileName").textContent = modalCustomSoundName ? `ไฟล์: ${modalCustomSoundName}` : (mode === "custom" ? (s.file ? `ไฟล์เดิม: ${s.file}` : "ยังไม่ได้เลือกไฟล์") : "ใช้เสียงตามโหมดที่เลือก");
    $("editSoundModal").hidden = false;
}

let pendingDeleteSound = null, isDeletingSound = false;

function openDeleteSoundModal(index) {
    const s = state.sounds[index];
    if (!s || isDeletingSound) return;
    pendingDeleteSound = { index, sound: s };
    if ($("deleteSoundTitle")) $("deleteSoundTitle").textContent = `ยืนยันการลบ: ${s.name || s.id}`;
    if ($("deleteSoundMessage")) $("deleteSoundMessage").textContent = `ต้องการลบกฎเสียงของ "${s.name || s.id}" ออกจากฐานข้อมูลใช่ไหม?`;
    if ($("confirmDeleteSoundBtn")) { $("confirmDeleteSoundBtn").disabled = false; $("confirmDeleteSoundBtn").textContent = "ยืนยันลบ"; }
    if ($("cancelDeleteSoundBtn")) $("cancelDeleteSoundBtn").disabled = false;
    if ($("deleteSoundModal")) { $("deleteSoundModal").classList.remove("is-loading"); $("deleteSoundModal").hidden = false; }
}

function closeDeleteSoundModal(force = false) {
    if (isDeletingSound && !force) return;
    pendingDeleteSound = null;
    if ($("deleteSoundModal")) { $("deleteSoundModal").classList.remove("is-loading"); $("deleteSoundModal").hidden = true; }
}

function closeEditSoundModal() {
    editingSoundIndex = null; modalCustomSoundData = null; modalCustomSoundName = null;
    if ($("editSoundFile")) $("editSoundFile").value = "";
    if ($("editSoundStatus")) setStatus($("editSoundStatus"), "");
    if ($("editSoundModal")) $("editSoundModal").hidden = true;
}

function normalizeGiftPayload(raw) {
    if (!raw || typeof raw !== "object") throw new Error("ไฟล์ JSON ไม่ถูกต้อง");
    const knownGifts = Array.isArray(raw.knownGifts)
        ? raw.knownGifts.filter((g) => g && (g.id !== undefined || g.name)).map((g) => ({ id: String(g.id ?? g.name), name: String(g.name ?? g.id ?? ""), coins: Number(g.coins ?? 0), image: g.image ?? null }))
        : [];
    const giftSoundRules = {};
    if (raw.giftSoundRules && typeof raw.giftSoundRules === "object") {
        for (const [key, rule] of Object.entries(raw.giftSoundRules)) {
            if (!rule || typeof rule !== "object") continue;
            const giftId = String(rule.giftId ?? key);
            const volRaw = Number(rule.volume ?? 0.8);
            giftSoundRules[giftId] = {
                giftId, giftName: rule.giftName ?? null, image: rule.image ?? null, enabled: rule.enabled !== false,
                mode: rule.mode ?? "default", volume: volRaw > 1 ? Math.max(0, Math.min(1, volRaw / 100)) : Math.max(0, Math.min(1, volRaw)),
                customSoundName: rule.customSoundName ?? null, customSoundData: rule.customSoundData ?? null
            };
        }
    } else if (Array.isArray(raw.sounds)) {
        for (const item of raw.sounds) {
            if (!item || (!item.name && !item.id)) continue;
            const giftId = String(item.id ?? item.name);
            const volRaw = Number(item.volume ?? 80);
            giftSoundRules[giftId] = {
                giftId, giftName: String(item.name ?? giftId), image: item.image ?? null, enabled: item.enabled !== false,
                mode: item.mode || mapFileToMode(item.file), volume: volRaw > 1 ? Math.max(0, Math.min(1, volRaw / 100)) : Math.max(0, Math.min(1, volRaw)),
                customSoundName: item.customSoundName ?? (mapFileToMode(item.file) === "custom" ? item.file : null), customSoundData: item.customSoundData ?? null
            };
        }
    }
    if (!knownGifts.length && !Object.keys(giftSoundRules).length) throw new Error("ไม่พบ knownGifts หรือ giftSoundRules ในไฟล์ JSON");
    return { knownGifts, giftSoundRules };
}

function syncSoundsFromGifts(knownGifts, giftSoundRules) {
    const imageById = new Map(knownGifts.map((g) => [String(g.id), g.image || null]));
    const nameById = new Map(knownGifts.map((g) => [String(g.id), g.name || String(g.id)]));
    const coinsById = new Map(knownGifts.map((g) => [String(g.id), Number(g.coins ?? 0)]));
    state.sounds = sortGiftsByCoins(Object.values(giftSoundRules || {}).map((r) => {
        const id = String(r.giftId);
        const vol = Number(r.volume ?? 0.8);
        return {
            id, name: r.giftName || nameById.get(id) || id, coins: Number(r.coins ?? coinsById.get(id) ?? 0),
            image: r.image || imageById.get(id) || null, mode: r.mode || "default",
            file: r.mode === "custom" ? (r.customSoundName || "custom") : mapModeToSoundFile(r.mode),
            volume: vol <= 1 ? Math.round(vol * 100) : Math.round(vol), enabled: r.enabled !== false,
            customSoundName: r.customSoundName || null, customSoundData: r.customSoundData || null
        };
    }), "asc");
}

async function loadGiftsFromDb() {
    try {
        const data = await apiFetch("/api/gifts");
        state.knownGifts = sortGiftsByCoins(Array.isArray(data.knownGifts) ? data.knownGifts : [], "asc");
        state.giftSoundRules = data.giftSoundRules && typeof data.giftSoundRules === "object" ? data.giftSoundRules : {};
        syncSoundsFromGifts(state.knownGifts, state.giftSoundRules);
        renderGiftSelect(); renderSounds();
        const currentGiftId = resolveGiftIdFromInput($("soundGiftCustom")?.value || $("soundGiftSelect")?.value || "");
        syncMainSoundCustomUi(currentGiftId);
        for (const item of state.queue) {
            if (item.type === "gift") {
                const matched = findKnownGift({ giftId: item.giftId, giftName: item.giftName });
                if (matched?.image && !item.giftImage) item.giftImage = matched.image;
                if (matched?.coins && !item.coins) item.coins = Number(matched.coins) * parseGiftCountFromText(item.text);
            }
        }
        renderQueue(); renderAlertPanel();
    } catch (err) {
        state.knownGifts = []; state.giftSoundRules = {}; state.sounds = [];
        renderGiftSelect(); renderSounds();
        setStatus($("soundStatus"), err.message || "โหลดข้อมูลของขวัญจากฐานข้อมูลไม่สำเร็จ", true);
    }
}

async function saveSettings(statusEl, label = "บันทึกเรียบร้อย", { verifyTimerFromDb = false } = {}) {
    ensureAlertsState();
    setStatus(statusEl, "กำลังบันทึก...");
    const stickersPayload = state.timerStickers.map((st) => {
        if (getTimerCardMetrics()) {
            syncStickerCardRelativeCoords(st);
        }
        return { ...st };
    });

    const alertsPayload = {};
    for (const cat of ALERT_CATEGORIES) {
        const src = state.alerts?.[cat.type] || createDefaultAlertCategory(cat.type);
        const hasValidAudio =
            typeof src.customSoundData === "string" &&
            src.customSoundData.length <= MAX_ALERT_AUDIO_DATA_URL_LEN;
        alertsPayload[cat.type] = {
            ...src,
            customSoundData: hasValidAudio ? src.customSoundData : ""
        };
    }

    try {
        await apiFetch("/api/settings", {
            method: "PUT",
            body: JSON.stringify({
                tiktok_username: ($("tiktokUsername")?.value || "").trim().replace(/^@+/, ""),
                theme: $("timerTheme")?.value || "theme-sakura",
                accent_color: state.engagement.like.colorAccent,
                settings: {
                    engagement: state.engagement,
                    alerts: alertsPayload,
                    timer: {
                        seconds: state.timerSeconds,
                        topLabel: $("timerLabelTop")?.value ?? "",
                        subLabel: $("timerLabelSub")?.value ?? "",
                        frame: $("timerFrame")?.value || "shape-card",
                        theme: $("timerTheme")?.value || "theme-sakura",
                        size: $("timerSize")?.value || "size-small",
                        font: normalizeFont($("timerFont")?.value || "Kanit"),
                        smallFontScale: Number($("timerSmallScale")?.value ?? 100),
                        digitScale: Number($("timerDigitScale")?.value ?? 100),
                        bgOpacity: Number($("timerBgOpacity")?.value ?? 88),
                        textColor: $("timerTextColor")?.value || "#ffffff",
                        bgColor: $("timerBgColor")?.value || "#ff5c93",
                        borderColor: $("timerBorderColor")?.value || "#ffffff",
                        showBorder: $("timerShowBorder") ? Boolean($("timerShowBorder").checked) : true,
                        stickers: stickersPayload
                    }
                }
            })
        });
        if (verifyTimerFromDb) {
            await reloadTimerSettingsFromDb();
        }
        setStatus(statusEl, label);
    } catch (err) {
        setStatus(statusEl, err.message || "บันทึกไม่สำเร็จ", true);
    }
}

// Tabs & Key
document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
        document.querySelectorAll(".nav-tab").forEach((b) => b.classList.remove("active"));
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        $(`panel-${btn.dataset.tab}`)?.classList.add("active");
        if (btn.dataset.tab === "timer") {
            requestAnimationFrame(() => renderTimerStickers({ syncFromRatio: true }));
        }
    });
});
$("toggleKeyBtn")?.addEventListener("click", () => { state.keyRevealed = !state.keyRevealed; renderKey(); });
$("copyKeyBtn")?.addEventListener("click", async () => {
    if (!state.user?.overlay_key) return;
    const ok = await copyTextSafe(state.user.overlay_key);
    setStatus($("globalToast"), ok ? "คัดลอก Overlay Key แล้ว" : "คัดลอกไม่สำเร็จ", !ok);
});
$("regenKeyBtn")?.addEventListener("click", async () => {
    if (!window.confirm("ออก Overlay Key ใหม่จะทำให้ลิงก์เก่าใน OBS ใช้ไม่ได้ทันที ยืนยันไหม?")) return;
    try {
        const data = await apiFetch("/api/settings/regenerate-key", { method: "POST" });
        state.user.overlay_key = data.overlay_key; state.keyRevealed = true; renderKey();
        if (adminWs) { try { adminWs.close(); } catch (_) {} adminWs = null; }
        connectAdminWebSocket();
        setStatus($("globalToast"), "ออก Overlay Key ใหม่แล้ว");
    } catch (err) { setStatus($("globalToast"), err.message || "ออก Key ใหม่ไม่สำเร็จ", true); }
});
document.querySelectorAll(".copy-overlay").forEach((btn) => {
    btn.addEventListener("click", async () => {
        const ok = await copyTextSafe(getOverlayUrl(btn.dataset.type));
        setStatus($("globalToast"), ok ? `คัดลอก ${btn.textContent}` : "คัดลอกลิงก์ไม่สำเร็จ", !ok);
    });
});
$("connectBtn")?.addEventListener("click", async () => {
    const user = $("tiktokUsername").value.trim().replace(/^@+/, "");
    if (!user) return setStatus($("globalToast"), "กรุณากรอก TikTok username", true);
    await saveSettings($("globalToast"), `บันทึกช่อง @${user} แล้ว`);
    connectAdminWebSocket();
    applyTikTokStatusBadge({ status: "checking", message: `กำลังเชื่อมต่อ @${user}...` });
    try {
        const result = await apiFetch("/api/tiktok/connect", { method: "POST", body: JSON.stringify({ username: user }) });
        applyTikTokStatusBadge(result);
        setStatus($("globalToast"), result.message || `เชื่อมต่อ @${user} แล้ว`, !result.ok, 3000);
    } catch (err) {
        applyTikTokStatusBadge({ status: "offline", message: err.message || "เชื่อมต่อไม่สำเร็จ" });
        setStatus($("globalToast"), err.message || "เชื่อมต่อไม่สำเร็จ", true, 4000);
    }
});
$("disconnectBtn")?.addEventListener("click", async () => {
    try {
        const result = await apiFetch("/api/tiktok/disconnect", { method: "POST" });
        applyTikTokStatusBadge(result);
        setStatus($("globalToast"), result.message || "ตัดการเชื่อมต่อแล้ว", false, 3000);
    } catch (err) { setStatus($("globalToast"), err.message || "ตัดการเชื่อมต่อไม่สำเร็จ", true, 3000); }
});

// Engagement
document.querySelectorAll(".sub-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
        document.querySelectorAll(".sub-tab").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.metric = btn.dataset.metric;
        renderEngagementForm();
    });
});
$("syncSharedStyle")?.addEventListener("change", (e) => { state.engagement.syncSharedStyle = e.target.checked; readEngagementFormIntoState(); renderEngagementPreview(); });
$("comboEnabled")?.addEventListener("change", (e) => { ensureComboState().enabled = Boolean(e.target.checked); syncComboUiState(); comboActiveMetric = state.metric; renderEngagementPreview(); restartComboLoop(); });
$("comboLayoutBg")?.addEventListener("change", (e) => { ensureComboState().layoutBg = Boolean(e.target.checked); renderEngagementPreview(); });
$("comboAnim")?.addEventListener("change", (e) => {
    const stage = $("previewStage");
    ensureComboState().anim = ["slide", "flip", "fade"].includes(e.target.value) ? e.target.value : "slide";
    $("previewBox")?.classList.remove("is-active", "is-exit");
    $("previewBoxSecondary")?.classList.remove("is-active", "is-exit");
    if (stage) stage.dataset.anim = ensureComboState().anim;
    renderEngagementPreview();
});
$("comboInterval")?.addEventListener("input", (e) => { ensureComboState().intervalSec = Math.max(2, Math.min(60, Number(e.target.value || 6))); restartComboLoop(); });
["layoutStyle", "topCount", "boardTitle", "titleAlign", "fontFamily", "colorTitle", "colorNumber", "colorName", "colorAccent", "colorCardBg", "bgOpacity", "overlayScale"].forEach((id) => {
    $(id)?.addEventListener("input", () => {
        readEngagementFormIntoState();
        $("bgOpacityVal").textContent = $("bgOpacity").value;
        $("overlayScaleVal").textContent = $("overlayScale").value;
        renderEngagementPreview();
    });
});
$("showBorder")?.addEventListener("change", () => { readEngagementFormIntoState(); renderEngagementPreview(); });
$("engagementForm")?.addEventListener("submit", (e) => { e.preventDefault(); readEngagementFormIntoState(); saveSettings($("engagementStatus"), "บันทึกการตั้งค่ากดใจ & เหรียญแล้ว"); });
$("simLikeBtn")?.addEventListener("click", () => simulateMetric("like"));
$("simCoinBtn")?.addEventListener("click", () => simulateMetric("coin"));
$("clearTempBtn")?.addEventListener("click", () => { demoRows.like = []; demoRows.coin = []; simCursor.like = 0; simCursor.coin = 0; activeBumpRows.like.clear(); activeBumpRows.coin.clear(); renderEngagementPreview(); setStatus($("engagementStatus"), "ล้างข้อมูลชั่วคราวแล้ว"); });
$("resetBoardBtn")?.addEventListener("click", () => { demoRows.like = []; demoRows.coin = []; simCursor.like = 0; simCursor.coin = 0; activeBumpRows.like.clear(); activeBumpRows.coin.clear(); renderEngagementPreview(); setStatus($("engagementStatus"), "รีเซ็ตอันดับแล้ว"); });
$("resetPermBtn")?.addEventListener("click", async () => {
    if (!window.confirm("รีเซ็ตข้อมูลถาวรใช่ไหม?")) return;
    demoRows.like = []; demoRows.coin = []; simCursor.like = 0; simCursor.coin = 0; activeBumpRows.like.clear(); activeBumpRows.coin.clear();
    renderEngagementPreview(); await saveSettings($("engagementStatus"), "รีเซ็ตถาวรเรียบร้อย");
});

// Alerts
document.querySelectorAll("#alertTypeChips .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
        document.querySelectorAll("#alertTypeChips .chip").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.alertType = btn.dataset.type;
        renderAlertPanel();
    });
});
["alertEnabled", "alertDuration", "alertFont", "alertColorTitle", "alertColorName", "alertColorAccent", "alertColorBg", "alertBgOpacity", "alertScale"].forEach((id) => {
    $(id)?.addEventListener("input", () => {
        const cfg = getAlertCfg(state.alertType);
        cfg.enabled = $("alertEnabled").checked;
        cfg.duration = clampAlertDurationSec($("alertDuration").value, 4);
        cfg.font = normalizeFont($("alertFont").value, "Itim");
        cfg.colorTitle = $("alertColorTitle").value; cfg.colorName = $("alertColorName").value;
        cfg.colorAccent = $("alertColorAccent").value; cfg.colorBg = $("alertColorBg").value;
        cfg.bgOpacity = Number($("alertBgOpacity").value || 70); cfg.scale = Number($("alertScale").value || 100);
        renderAlertPanel();
    });
});
$("alertAnimIn")?.addEventListener("change", (e) => { const cfg = getAlertCfg(state.alertType); cfg.animIn = normalizeAlertAnimIn(e.target.value); if (state.queue[0]) triggerAlertCardAnim(cfg.animIn, "in"); });
$("alertAnimOut")?.addEventListener("change", (e) => { const cfg = getAlertCfg(state.alertType); cfg.animOut = normalizeAlertAnimOut(e.target.value); if (state.queue[0]) triggerAlertCardAnim(cfg.animOut, "out"); });
$("alertShowBorder")?.addEventListener("change", () => { getAlertCfg(state.alertType).showBorder = Boolean($("alertShowBorder").checked); renderAlertPanel(); });
$("alertShowGiftImage")?.addEventListener("change", (e) => { getAlertCfg("gift").showGiftImage = Boolean(e.target.checked); renderQueue(); renderAlertPanel(); });
$("alertShowCoins")?.addEventListener("change", (e) => { getAlertCfg("gift").showCoins = Boolean(e.target.checked); renderQueue(); renderAlertPanel(); });
$("alertSoundMode")?.addEventListener("change", (e) => {
    const cfg = getAlertCfg(state.alertType);
    cfg.soundMode = e.target.value;
    syncAlertDurationHint();
});
$("alertSoundVolume")?.addEventListener("input", (e) => { const val = Number(e.target.value || 80); getAlertCfg(state.alertType).soundVolume = val; if ($("alertSoundVolumeVal")) $("alertSoundVolumeVal").textContent = String(val); });
$("alertSoundUploadBtn")?.addEventListener("click", () => $("alertSoundFileInput")?.click());
$("alertSoundFileInput")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
        const dataUrl = String(reader.result || "");
        if (dataUrl.length > MAX_ALERT_AUDIO_DATA_URL_LEN) {
            setStatus($("alertSoundStatus"), `ไฟล์ ${file.name} ใหญ่เกินไป (แนะนำไม่เกิน ~1.8MB)`, true);
            return;
        }
        const cfg = getAlertCfg(state.alertType);
        cfg.soundMode = "custom";
        cfg.customSoundName = file.name;
        cfg.customSoundData = dataUrl;
        if ($("alertSoundMode")) $("alertSoundMode").value = "custom";

        const durSec = await probeAudioDurationSec(dataUrl);
        syncAlertDurationHint();
        const durText = durSec > 0 ? ` (ยาว ~${durSec.toFixed(1)}s — แสดงผลตามความยาวไฟล์เสียง)` : "";
        setStatus($("alertSoundStatus"), `เพิ่มเสียงให้หมวด ${getAlertCategoryMeta(state.alertType).label}: ${file.name}${durText}`);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
});
$("alertSoundTestBtn")?.addEventListener("click", () => {
    const head = state.queue[0];
    if (head && head.type === "gift" && hasDbGiftSoundRule(head)) { playAlertSoundForItem(head); setStatus($("alertSoundStatus"), "มีเสียงในฐานข้อมูลแล้ว จึงใช้เสียงจากฐานข้อมูลแทน"); return; }
    const cfg = getAlertCfg(state.alertType);
    playSoundSource({ mode: cfg.soundMode || "default", volumePct: cfg.soundVolume ?? 80, customSoundData: cfg.customSoundData || "" });
    setStatus($("alertSoundStatus"), `ทดสอบเสียงหมวด ${getAlertCategoryMeta(state.alertType).label} (${cfg.soundMode || "default"})`);
});
$("alertMuteBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    state.alertMuted = !state.alertMuted;
    saveAdminMutedState(state.alertMuted);
    if (state.alertMuted) stopAlertAudio();
    else if (state.queue[0]) playAlertSoundForItem(state.queue[0]);
    syncAlertMuteButton();
});
$("testAlertBtn")?.addEventListener("click", async () => {
    const cfg = getAlertCfg(state.alertType);
    const meta = getAlertCategoryMeta(state.alertType);
    if (state.alertType === "gift") {
        const pickedGift = getRandomKnownGift();
        await enqueueGiftAlerts({ user: "Test_User", avatar: demoRows.like[0]?.avatar || demoRows.coin[0]?.avatar || "", giftId: pickedGift?.id || "", giftName: pickedGift?.name || "Rose", giftImage: pickedGift?.image || "", giftCoins: Number(pickedGift?.coins || 0), repeatCount: 1, duration: cfg.duration, skipDedup: true });
        setStatus($("alertStatus"), "เพิ่มคิวแจ้งเตือนของขวัญ 1 ครั้งแล้ว", false, 3000);
        return;
    }
    await enqueueAlertItem({ type: state.alertType, user: "Test_User", text: meta.sampleText, avatar: demoRows.like[0]?.avatar || demoRows.coin[0]?.avatar || "", repeatCount: 1, duration: cfg.duration });
    setStatus($("alertStatus"), `เพิ่มคิวแจ้งเตือน ${meta.label} 1 ครั้งแล้ว`, false, 3000);
});
$("testRepeatGiftBtn")?.addEventListener("click", async () => {
    if (state.alertType !== "gift") return;
    const cfg = getAlertCfg("gift");
    const pickedGift = getRandomKnownGift();
    await enqueueGiftAlerts({ user: "Test_User", avatar: demoRows.like[0]?.avatar || demoRows.coin[0]?.avatar || "", giftId: pickedGift?.id || "", giftName: pickedGift?.name || "Rose", giftImage: pickedGift?.image || "", giftCoins: Number(pickedGift?.coins || 0), repeatCount: 4, duration: cfg.duration, skipDedup: true });
    setStatus($("alertStatus"), "เพิ่มคิวของขวัญซ้ำกัน 4 ครั้งแล้ว", false, 3000);
});
$("clearQueueBtn")?.addEventListener("click", () => { state.queue = []; stopAlertRunner(); renderQueue(); renderAlertPanel(); });
$("queueList")?.addEventListener("click", (e) => {
    const btn = e.target instanceof Element ? e.target.closest("[data-remove-q]") : null;
    const id = btn?.getAttribute("data-remove-q");
    if (!id) return;
    const idx = state.queue.findIndex((x) => x.id === id);
    if (idx === -1) return;
    const wasHead = idx === 0;
    state.queue.splice(idx, 1);
    if (wasHead) { stopAlertRunner(); pumpAlertQueue(); } else renderQueue();
});
$("saveAlertBtn")?.addEventListener("click", () => saveSettings($("alertStatus"), "บันทึกการตั้งค่าแจ้งเตือนแล้ว"));

// Timer
document.querySelectorAll(".step-btn").forEach((btn) => btn.addEventListener("click", () => {
    const delta = Number(btn.dataset.delta) || 0;
    state.timerSeconds = Math.max(0, state.timerSeconds + delta);
    renderTimer({ syncStickersFromRatio: true });
    if (delta > 0) triggerTimerFeedback("add");
    if (delta < 0) triggerTimerFeedback("sub");
    syncTimerRuntime();
}));
$("timerToggleBtn")?.addEventListener("click", () => {
    state.timerRunning = !state.timerRunning;
    clearInterval(state.timerInterval);
    if (state.timerRunning) {
        $("timerPreviewCard")?.classList.remove("is-time-expired");
        startAdminTimerInterval();
    }
    renderTimer();
    syncTimerRuntime();
});
$("timerResetBtn")?.addEventListener("click", () => {
    state.timerRunning = false;
    clearInterval(state.timerInterval);
    state.timerSeconds = 600;
    renderTimer({ syncStickersFromRatio: true });
    triggerTimerFeedback("add");
    syncTimerRuntime();
});
$("timerClearZeroBtn")?.addEventListener("click", () => {
    state.timerRunning = false;
    clearInterval(state.timerInterval);
    state.timerSeconds = 0;
    renderTimer({ syncStickersFromRatio: true });
    syncTimerRuntime();
});
["timerLabelTop", "timerLabelSub", "timerFrame", "timerTheme", "timerSize", "timerFont", "timerSmallScale", "timerDigitScale", "timerBgOpacity", "timerTextColor", "timerBgColor", "timerBorderColor"].forEach((id) => {
    $(id)?.addEventListener("input", () => renderTimer({ syncStickersFromRatio: true }));
});
$("timerShowBorder")?.addEventListener("change", () => renderTimer({ syncStickersFromRatio: true }));
$("saveTimerBtn")?.addEventListener("click", async () => {
    await saveSettings($("timerStatus"), "บันทึกตัวนับเวลาลง DB แล้ว", { verifyTimerFromDb: true });
    await syncTimerRuntime();
});
$("reloadTimerDbBtn")?.addEventListener("click", async () => {
    try {
        await reloadTimerSettingsFromDb();
        setStatus($("timerStatus"), "โหลดค่าล่าสุดจาก DB แล้ว");
    } catch (err) {
        setStatus($("timerStatus"), err.message || "โหลดค่าจาก DB ไม่สำเร็จ", true);
    }
});

$("addTimerStickerBtn")?.addEventListener("click", () => $("timerStickerFileInput")?.click());
$("clearTimerStickersBtn")?.addEventListener("click", () => { state.timerStickers = []; state.selectedTimerStickerId = null; renderTimerStickers(); setStatus($("timerStatus"), "ลบรูปตกแต่งทั้งหมดแล้ว", false, 2500); });
$("timerStickerFileInput")?.addEventListener("change", (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    files.forEach((file, idx) => {
        const reader = new FileReader();
        reader.onload = () => {
            const sticker = normalizeTimerSticker({
                id: `sticker-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
                name: file.name,
                src: String(reader.result || ""),
                x: 70 + state.timerStickers.length * 18,
                y: 50 + state.timerStickers.length * 18,
                scale: 1,
                rotate: 0
            }, state.timerStickers.length);
            if (!sticker) return;
            syncStickerCardRelativeCoords(sticker);
            state.timerStickers.push(sticker);
            state.selectedTimerStickerId = sticker.id;
            renderTimerStickers();
        };
        reader.readAsDataURL(file);
    });
    e.target.value = "";
});

// Sounds (DB-only + Custom file on main form)
$("soundVolume")?.addEventListener("input", () => { $("soundVolumeVal").textContent = $("soundVolume").value; });
$("soundGiftCustom")?.addEventListener("input", () => {
    syncMainSoundCustomUi(resolveGiftIdFromInput($("soundGiftCustom")?.value || $("soundGiftSelect")?.value || ""));
});
$("soundFile")?.addEventListener("change", () => {
    const giftId = resolveGiftIdFromInput($("soundGiftCustom")?.value || $("soundGiftSelect")?.value || "");
    if ($("soundFile").value === "custom") {
        syncMainSoundCustomUi(giftId);
        if (!pendingSoundFileData && !state.giftSoundRules?.[giftId]?.customSoundData) {
            $("soundFileInput")?.click();
        }
    } else {
        pendingSoundFileData = null;
        pendingSoundFileName = null;
        syncMainSoundCustomUi(giftId);
    }
});
$("soundUploadBtn")?.addEventListener("click", () => $("soundFileInput")?.click());
$("soundFileInput")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
        pendingSoundFileName = file.name;
        pendingSoundFileData = String(reader.result || "");
        if ($("soundFile")) $("soundFile").value = "custom";
        syncMainSoundCustomUi(resolveGiftIdFromInput($("soundGiftCustom")?.value || $("soundGiftSelect")?.value || ""));
        setStatus($("soundStatus"), `เลือกไฟล์เสียงแล้ว: ${file.name}`, false, 2500);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
});
$("exportSoundsBtn")?.addEventListener("click", async () => {
    try {
        const dbData = await apiFetch("/api/gifts");
        const blob = new Blob([JSON.stringify({ knownGifts: Array.isArray(dbData.knownGifts) ? dbData.knownGifts : [], giftSoundRules: dbData.giftSoundRules && typeof dbData.giftSoundRules === "object" ? dbData.giftSoundRules : {} }, null, 2)], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a"); a.href = url; a.download = `gifts-data-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
        setStatus($("soundStatus"), "ดาวน์โหลดไฟล์ JSON จากฐานข้อมูลแล้ว");
    } catch (err) { setStatus($("soundStatus"), err.message || "Export ไม่สำเร็จ", true); }
});
$("importSoundsBtn")?.addEventListener("click", () => $("importSoundsFile").click());
$("importSoundsFile")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
        const payload = normalizeGiftPayload(JSON.parse(await file.text()));
        setStatus($("soundStatus"), "กำลัง Import เข้าฐานข้อมูล...");
        const result = await apiFetch("/api/gifts/import", { method: "POST", body: JSON.stringify(payload) });
        await loadGiftsFromDb();
        setStatus($("soundStatus"), `Import เข้าฐานข้อมูลสำเร็จ (${result.importedGifts ?? payload.knownGifts.length} ของขวัญ, ${result.importedRules ?? Object.keys(payload.giftSoundRules).length} กฎเสียง)`, false, 3000);
    } catch (err) { setStatus($("soundStatus"), err.message || "Import เข้าฐานข้อมูลไม่สำเร็จ", true); }
    finally { e.target.value = ""; }
});
$("saveSoundBtn")?.addEventListener("click", async () => {
    const rawInput = ($("soundGiftCustom").value || $("soundGiftSelect").value).trim();
    if (!rawInput) return setStatus($("soundStatus"), "เลือกหรือพิมพ์ชื่อของขวัญก่อน", true);
    const matched = state.knownGifts.find((g) => String(g.id) === rawInput || String(g.name).toLowerCase() === rawInput.toLowerCase());
    const giftId = matched ? String(matched.id) : rawInput;
    const giftName = matched ? matched.name : rawInput;
    const file = $("soundFile").value;
    const mode = mapFileToMode(file);
    const volumePct = Number($("soundVolume").value || 80);
    const existingRule = state.giftSoundRules[giftId] || {};
    const customSoundName = mode === "custom"
        ? (pendingSoundFileName || existingRule.customSoundName || (file !== "custom" ? file : null))
        : null;
    const customSoundData = mode === "custom"
        ? (pendingSoundFileData || existingRule.customSoundData || null)
        : null;

    if (mode === "custom" && !customSoundData) {
        return setStatus($("soundStatus"), "กรุณาเลือกไฟล์เสียงก่อนบันทึก", true);
    }

    try {
        setStatus($("soundStatus"), "กำลังบันทึกลงฐานข้อมูล...");
        await apiFetch("/api/gifts/import", {
            method: "POST",
            body: JSON.stringify({
                knownGifts: [{ id: giftId, name: giftName, coins: Number(matched?.coins ?? 0), image: matched?.image ?? null }],
                giftSoundRules: { [giftId]: { giftId, giftName, image: matched?.image ?? null, enabled: $("soundEnabled").checked, mode, volume: volumePct / 100, customSoundName, customSoundData } }
            })
        });
        pendingSoundFileData = null;
        pendingSoundFileName = null;
        await loadGiftsFromDb();
        setStatus($("soundStatus"), "บันทึกเสียงของขวัญลงฐานข้อมูลแล้ว", false, 3000);
    } catch (err) { setStatus($("soundStatus"), err.message || "บันทึกเสียงไม่สำเร็จ", true); }
});
$("soundSearch")?.addEventListener("input", renderSounds);
$("soundList")?.addEventListener("click", (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const playBtn = target.closest("[data-play-sound]");
    if (playBtn) {
        const s = state.sounds[Number(playBtn.getAttribute("data-play-sound"))];
        if (s) {
            playSoundSource({ mode: s.mode || mapFileToMode(s.file), volumePct: s.volume ?? 80, customSoundData: s.customSoundData || "" });
            setStatus($("soundStatus"), `กำลังทดสอบ ${s.name} (${s.file})`);
        }
        return;
    }
    const editBtn = target.closest("[data-edit-sound]");
    if (editBtn) { openEditSoundModal(Number(editBtn.getAttribute("data-edit-sound"))); return; }
    const delBtn = target.closest("[data-del-sound]");
    if (delBtn) { openDeleteSoundModal(Number(delBtn.getAttribute("data-del-sound"))); }
});

$("cancelDeleteSoundBtn")?.addEventListener("click", () => closeDeleteSoundModal());
$("deleteSoundModal")?.addEventListener("click", (e) => { if (e.target === $("deleteSoundModal")) closeDeleteSoundModal(); });
$("confirmDeleteSoundBtn")?.addEventListener("click", async () => {
    if (!pendingDeleteSound || isDeletingSound) return;
    const { sound } = pendingDeleteSound;
    if (!sound?.id) return closeDeleteSoundModal(true);
    isDeletingSound = true;
    const confirmBtn = $("confirmDeleteSoundBtn"), cancelBtn = $("cancelDeleteSoundBtn"), modal = $("deleteSoundModal");
    modal?.classList.add("is-loading");
    if (confirmBtn) { confirmBtn.disabled = true; confirmBtn.textContent = "กำลังลบ..."; }
    if (cancelBtn) cancelBtn.disabled = true;
    setStatus($("soundStatus"), "กำลังลบกฎเสียงจากฐานข้อมูล...");
    try {
        await apiFetch(`/api/gifts/rules/${encodeURIComponent(String(sound.id))}`, { method: "DELETE" });
        await loadGiftsFromDb();
        setStatus($("soundStatus"), `ลบกฎเสียง ${sound.name} แล้ว`, false, 3000);
        isDeletingSound = false; closeDeleteSoundModal(true);
    } catch (err) {
        setStatus($("soundStatus"), err.message || "ลบกฎเสียงไม่สำเร็จ", true);
        isDeletingSound = false; modal?.classList.remove("is-loading");
        if (confirmBtn) { confirmBtn.disabled = false; confirmBtn.textContent = "ยืนยันลบ"; }
        if (cancelBtn) cancelBtn.disabled = false;
    }
});

$("closeEditSoundModal")?.addEventListener("click", closeEditSoundModal);
$("editSoundVolume")?.addEventListener("input", () => { if ($("editSoundVolumeVal")) $("editSoundVolumeVal").textContent = `${$("editSoundVolume").value}%`; });
$("editSoundMode")?.addEventListener("change", (e) => {
    const mode = e.target.value;
    const s = editingSoundIndex !== null ? state.sounds[editingSoundIndex] : null;
    if (mode !== "custom") { modalCustomSoundName = null; modalCustomSoundData = null; if ($("editSoundFile")) $("editSoundFile").value = ""; if ($("editSoundFileName")) $("editSoundFileName").textContent = "ใช้เสียงตามโหมดที่เลือก"; }
    else if ($("editSoundFileName")) { const name = modalCustomSoundName || s?.customSoundName || ""; $("editSoundFileName").textContent = name ? `ไฟล์: ${name}` : "ยังไม่ได้เลือกไฟล์"; }
});
$("editSoundFile")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { modalCustomSoundName = file.name; modalCustomSoundData = String(reader.result || ""); $("editSoundMode").value = "custom"; $("editSoundFileName").textContent = `ไฟล์: ${file.name}`; };
    reader.readAsDataURL(file);
});
$("editSoundTestBtn")?.addEventListener("click", () => {
    const mode = $("editSoundMode").value, vol = Number($("editSoundVolume").value || 80);
    const s = editingSoundIndex !== null ? state.sounds[editingSoundIndex] : null;
    playSoundSource({ mode, volumePct: vol, customSoundData: mode === "custom" ? (modalCustomSoundData || s?.customSoundData || "") : "" });
});
$("cancelEditSoundBtn")?.addEventListener("click", closeEditSoundModal);
$("editSoundModal")?.addEventListener("click", (e) => { if (e.target === $("editSoundModal")) closeEditSoundModal(); });
$("saveEditSoundBtn")?.addEventListener("click", async () => {
    if (editingSoundIndex === null) return;
    const s = state.sounds[editingSoundIndex];
    if (!s) return closeEditSoundModal();
    const mode = $("editSoundMode").value, volumePct = Math.max(0, Math.min(100, Number($("editSoundVolume").value || 80))), enabled = $("editSoundEnabled").checked;
    const giftId = String(s.id || s.name);
    try {
        setStatus($("soundStatus"), "กำลังอัปเดตเสียงลงฐานข้อมูล...");
        await apiFetch("/api/gifts/import", {
            method: "POST",
            body: JSON.stringify({
                knownGifts: [{ id: giftId, name: s.name, coins: Number(s.coins ?? 0), image: s.image || null }],
                giftSoundRules: { [giftId]: { giftId, giftName: s.name, image: s.image || null, enabled, mode, volume: volumePct / 100, customSoundName: mode === "custom" ? (modalCustomSoundName || s.customSoundName || null) : null, customSoundData: mode === "custom" ? (modalCustomSoundData || s.customSoundData || null) : null } }
            })
        });
        closeEditSoundModal(); await loadGiftsFromDb();
        setStatus($("soundStatus"), `อัปเดตเสียง ${s.name} ลงฐานข้อมูลแล้ว`, false, 3000);
    } catch (err) { setStatus($("soundStatus"), err.message || "อัปเดตเสียงไม่สำเร็จ", true, 3000); }
});
$("testSoundBtn")?.addEventListener("click", () => {
    const giftId = resolveGiftIdFromInput($("soundGiftCustom")?.value || $("soundGiftSelect")?.value || "");
    const existingRule = giftId ? state.giftSoundRules?.[giftId] : null;
    const mode = mapFileToMode($("soundFile").value);
    const vol = Number($("soundVolume").value || 80);
    const customSoundData = mode === "custom" ? (pendingSoundFileData || existingRule?.customSoundData || "") : "";
    playSoundSource({ mode, volumePct: vol, customSoundData });
    setStatus($("soundStatus"), `ทดสอบเสียง ${pendingSoundFileName || existingRule?.customSoundName || $("soundFile").value} (${vol}%)`, false, 3000);
});
$("logoutBtn")?.addEventListener("click", () => {
    clearTimeout(adminWsReconnectTimer);
    if (adminWs) { try { adminWs.close(); } catch (_) {} adminWs = null; }
    localStorage.removeItem("token");
    window.location.href = "/login/login.html";
});

// Initial load
(async () => {
    initAdminMouseGlow();
    state.alertMuted = loadAdminMutedState();
    syncAlertMuteButton();
    try {
        const me = await apiFetch("/api/me");
        state.user = me.user;
        if ($("greeting")) $("greeting").textContent = `สวัสดี ${me.user?.username || "Admin"}`;
        renderKey();

        const res = await reloadTimerSettingsFromDb();
        const s = res.settings || {};
        const cfg = s.settings || {};
        if (cfg.engagement) {
            const likeCfg = { ...state.engagement.like, ...(cfg.engagement.like || {}) };
            const coinCfg = { ...state.engagement.coin, ...(cfg.engagement.coin || {}) };
            likeCfg.font = normalizeFont(likeCfg.font); coinCfg.font = normalizeFont(coinCfg.font);
            likeCfg.layout = normalizeLayout(likeCfg.layout); coinCfg.layout = normalizeLayout(coinCfg.layout);
            likeCfg.colorTitle = likeCfg.colorTitle || likeCfg.colorName || "#ffffff";
            coinCfg.colorTitle = coinCfg.colorTitle || coinCfg.colorName || "#ffffff";
            state.engagement = { ...state.engagement, ...cfg.engagement, like: likeCfg, coin: coinCfg, combo: { ...state.engagement.combo, ...(cfg.engagement.combo || {}) } };
        }
        if (cfg.alerts && typeof cfg.alerts === "object") {
            const mergedAlerts = {};
            for (const cat of ALERT_CATEGORIES) {
                const preset = createDefaultAlertCategory(cat.type);
                const saved = cfg.alerts[cat.type];
                const cleanSaved = saved && typeof saved === "object" ? { ...saved } : {};
                delete cleanSaved.muted;
                mergedAlerts[cat.type] = { ...preset, ...cleanSaved, type: cat.type, font: normalizeFont(cleanSaved?.font, preset.font), animIn: normalizeAlertAnimIn(cleanSaved?.animIn), animOut: normalizeAlertAnimOut(cleanSaved?.animOut) };
            }
            state.alerts = mergedAlerts;
        }
        ensureAlertsState();
    } catch (err) {
        ensureAlertsState();
        setStatus($("timerStatus"), err?.message || "โหลดการตั้งค่าจาก DB ไม่สำเร็จ", true);
    }

    bindGiftPickerEvents(); bindTimerStickerInteractions();
    renderEngagementForm(); renderAlertPanel(); renderQueue(); renderTimer(); renderGiftSelect(); renderSounds();
    syncMainSoundCustomUi();
    await loadGiftsFromDb(); connectAdminWebSocket(); await syncInitialTikTokStatus();
})();