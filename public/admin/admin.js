const token = localStorage.getItem("token");
if (!token) {
    window.location.href = "/login/login.html";
}

const ALLOWED_FONTS = [    "Kanit",    "Itim",    "Prompt",    "Sarabun",    "Mali",    "Sriracha",    "Pattaya",    "Noto Sans Thai",    "Chakra Petch",    "system-ui"];

function normalizeFont(font, fallback = "Kanit") {
    return ALLOWED_FONTS.includes(font) ? font : fallback;
}

const ALLOWED_LAYOUTS = ["glass", "capsule", "triangle"];

function normalizeLayout(layout) {
    if (layout === "wings") return "triangle";
    if (layout === "slide") return "capsule";
    return ALLOWED_LAYOUTS.includes(layout) ? layout : "glass";
}

const ALERT_CATEGORIES = [    { type: "gift", label: "ส่งของขวัญ", sampleText: "ส่ง Rose x5" },    { type: "follow", label: "ผู้ติดตาม", sampleText: "เริ่มติดตามช่อง" },    { type: "share", label: "แชร์", sampleText: "แชร์ไลฟ์แล้ว" },    { type: "view", label: "แฟนตัวยง", sampleText: "แฟนตัวยงเข้าชม" },    { type: "sub", label: "สมาชิก", sampleText: "สมัครสมาชิกแล้ว" }];

const ALERT_CATEGORY_DEFAULTS = {
    gift: {
        enabled: true,
        duration: 4,
        font: "Itim",
        colorTitle: "#ff5c93",
        colorName: "#ffffff",
        colorAccent: "#ff5c93",
        colorBg: "#17141c",
        bgOpacity: 70,
        scale: 100,
        showBorder: true,
        showGiftImage: true,
        showCoins: true,
        soundMode: "default",
        soundVolume: 80,
        customSoundName: "",
        customSoundData: ""
    },
    follow: {
        enabled: true,
        duration: 4,
        font: "Kanit",
        colorTitle: "#38bdf8",
        colorName: "#ffffff",
        colorAccent: "#38bdf8",
        colorBg: "#111827",
        bgOpacity: 72,
        scale: 100,
        showBorder: true
    },
    share: {
        enabled: true,
        duration: 4,
        font: "Prompt",
        colorTitle: "#34d399",
        colorName: "#ffffff",
        colorAccent: "#34d399",
        colorBg: "#0f1c18",
        bgOpacity: 72,
        scale: 100,
        showBorder: true
    },
    view: {
        enabled: true,
        duration: 5,
        font: "Kanit",
        colorTitle: "#fbbf24",
        colorName: "#ffffff",
        colorAccent: "#fbbf24",
        colorBg: "#1f1910",
        bgOpacity: 74,
        scale: 100,
        showBorder: true
    },
    sub: {
        enabled: true,
        duration: 5,
        font: "Itim",
        colorTitle: "#c084fc",
        colorName: "#ffffff",
        colorAccent: "#c084fc",
        colorBg: "#1b1226",
        bgOpacity: 74,
        scale: 100,
        showBorder: true
    }
};

function createDefaultAlertCategory(type) {
    const preset = ALERT_CATEGORY_DEFAULTS[type] || ALERT_CATEGORY_DEFAULTS.gift;
    return { ...preset, type };
}

const state = {
    user: null,
    keyRevealed: false,
    metric: "like",
    alertType: "gift",
    alertMuted: false,
    queue: [],
    timerSeconds: 600,
    timerRunning: false,
    timerInterval: null,
    knownGifts: [],
    giftSoundRules: {},
    engagement: {
        syncSharedStyle: true,
        combo: {
            enabled: false,
            anim: "slide",
            intervalSec: 6,
            layoutBg: true
        },
        like: {
            layout: "glass",
            topCount: 3,
            title: "อันดับกดใจ",
            titleAlign: "center",
            font: "Kanit",
            colorNumber: "#ff5c93",
            colorName: "#ffffff",
            colorAccent: "#ff5c93",
            colorCardBg: "#17141c",
            bgOpacity: 0,
            scale: 100,
            showBorder: true
        },
        coin: {
            layout: "glass",
            topCount: 3,
            title: "อันดับเหรียญ",
            titleAlign: "center",
            font: "Kanit",
            colorNumber: "#fbbf24",
            colorName: "#ffffff",
            colorAccent: "#ff5c93",
            colorCardBg: "#17141c",
            bgOpacity: 0,
            scale: 100,
            showBorder: true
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
let activeAlertId = null;
let currentAlertAudio = null;

function ensureAlertsState() {
    if (!state.alerts || typeof state.alerts !== "object") state.alerts = {};
    for (const cat of ALERT_CATEGORIES) {
        const preset = createDefaultAlertCategory(cat.type);
        const saved = state.alerts[cat.type];
        state.alerts[cat.type] = {
            ...preset,
            ...(saved && typeof saved === "object" ? saved : {}),
            type: cat.type,
            font: normalizeFont(saved?.font, preset.font)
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
    const rules = state.giftSoundRules && typeof state.giftSoundRules === "object"
        ? state.giftSoundRules
        : {};
    const keys = [giftId, giftName]
        .map((v) => String(v || "").trim().toLowerCase())
        .filter(Boolean);

    for (const [k, rule] of Object.entries(rules)) {
        if (!rule || typeof rule !== "object") continue;
        const ruleId = String(rule.giftId ?? k).trim().toLowerCase();
        const ruleName = String(rule.giftName ?? "").trim().toLowerCase();
        if (keys.includes(ruleId) || (ruleName && keys.includes(ruleName))) {
            return rule;
        }
    }

    const soundList = Array.isArray(state.sounds) ? state.sounds : [];
    const matchedSound = soundList.find((s) => {
        const sId = String(s?.id || "").trim().toLowerCase();
        const sName = String(s?.name || "").trim().toLowerCase();
        return (sId && keys.includes(sId)) || (sName && keys.includes(sName));
    });
    if (matchedSound) {
        return {
            giftId: matchedSound.id,
            giftName: matchedSound.name,
            enabled: matchedSound.enabled !== false,
            mode: matchedSound.mode || "default",
            volume: (Number(matchedSound.volume ?? 80)) / 100,
            customSoundName: matchedSound.customSoundName || null,
            customSoundData: matchedSound.customSoundData || null
        };
    }

    return null;
}

function hasDbGiftSoundRule(item) {
    const rule = getDbGiftSoundRule(item);
    return Boolean(rule && rule.enabled !== false);
}

function stopAlertAudio() {
    if (currentAlertAudio) {
        try {
            currentAlertAudio.pause();
            currentAlertAudio.currentTime = 0;
        } catch {}
        currentAlertAudio = null;
    }
}

function syncAlertMuteButton() {
    const btn = $("alertMuteBtn");
    if (!btn) return;
    const muted = Boolean(state.alertMuted);
    btn.classList.toggle("is-muted", muted);
    btn.setAttribute("aria-pressed", String(muted));
    btn.title = muted ? "เปิดเสียงแจ้งเตือน" : "ปิดเสียงแจ้งเตือน";
    const icon = btn.querySelector(".material-symbols-outlined");
    if (icon) icon.textContent = muted ? "volume_off" : "volume_up";
}

function playSoundSource({ mode = "default", volumePct = 80, customSoundData = "" } = {}) {
    stopAlertAudio();
    if (state.alertMuted) return;
    const vol = Math.max(0, Math.min(1, Number(volumePct ?? 80) / 100));
    if (vol <= 0) return;

    const src =
        mode === "custom" && customSoundData
            ? customSoundData
            : mode === "fanfare"
                ? "/sounds/fanfare.mp3"
                : mode === "arcade"
                    ? "/sounds/arcade.mp3"
                    : "/sounds/chime.mp3";

    try {
        const audio = new Audio(src);
        audio.volume = vol;
        currentAlertAudio = audio;
        audio.play().catch(() => {});
    } catch {}
}

function playAlertSoundForItem(item) {
    if (!item || item.type !== "gift") return;
    if (state.alertMuted) {
        stopAlertAudio();
        return;
    }

    const dbRule = getDbGiftSoundRule(item);
    if (dbRule) {
        if (dbRule.enabled === false) {
            stopAlertAudio();
            return;
        }
        const dbVol = Number(dbRule.volume ?? 0.8);
        playSoundSource({
            mode: dbRule.mode || "default",
            volumePct: dbVol <= 1 ? dbVol * 100 : dbVol,
            customSoundData: dbRule.customSoundData || ""
        });
        return;
    }

    const giftCfg = getAlertCfg("gift");
    if (giftCfg.enabled === false) return;
    playSoundSource({
        mode: giftCfg.soundMode || "default",
        volumePct: giftCfg.soundVolume ?? 80,
        customSoundData: giftCfg.customSoundData || ""
    });
}

function parseGiftCountFromText(text = "") {
    const m = String(text || "").match(/x\s*(\d+)/i);
    return m ? Math.max(1, Number(m[1]) || 1) : 1;
}

function enqueueAlertItem({
    type = "gift",
    user = "Test_User",
    text = "",
    avatar = "",
    giftId = "",
    giftName = "",
    giftImage = "",
    coins = 0,
    giftCoins = 0,
    repeatCount = 1,
    duration
}) {
    const cfg = getAlertCfg(type);
    const meta = getAlertCategoryMeta(type);
    const matchedGift = type === "gift" ? findKnownGift({ giftId, giftName }) : null;
    const count = Math.max(1, Number(repeatCount || parseGiftCountFromText(text) || 1));
    const unitCoins = Number(giftCoins || matchedGift?.coins || 0);
    const totalCoins = Number(coins || (unitCoins > 0 ? unitCoins * count : 0));

    state.queue.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type,
        user,
        text: text || meta.sampleText,
        avatar,
        giftId: matchedGift?.id || giftId || "",
        giftName: matchedGift?.name || giftName || "",
        giftImage: giftImage || matchedGift?.image || "",
        coins: totalCoins > 0 ? totalCoins : 0,
        duration: Math.max(1, Math.min(30, Number(duration ?? cfg.duration ?? 4)))
    });
    pumpAlertQueue();
}

function syncAlertChipColors() {
    ensureAlertsState();
    document.querySelectorAll("#alertTypeChips .chip").forEach((btn) => {
        const type = btn.dataset.type;
        const cfg = state.alerts[type];
        if (cfg?.colorAccent) {
            btn.style.setProperty("--chip-color", cfg.colorAccent);
        }
    });
}

function stopAlertRunner() {
    clearTimeout(alertRunnerTimerId);
    alertRunnerTimerId = null;
    activeAlertId = null;
    stopAlertAudio();
}

function pumpAlertQueue() {
    const head = state.queue[0];
    if (!head) {
        stopAlertRunner();
        renderQueue();
        renderAlertPanel();
        return;
    }

    if (activeAlertId === head.id && alertRunnerTimerId) {
        renderQueue();
        renderAlertPanel();
        return;
    }

    clearTimeout(alertRunnerTimerId);
    activeAlertId = head.id;
    const duration = Math.max(1, Math.min(30, Number(head.duration || 4)));

    renderQueue();
    renderAlertPanel();
    playAlertSoundForItem(head);

    alertRunnerTimerId = setTimeout(() => {
        alertRunnerTimerId = null;
        if (state.queue[0]?.id === head.id) {
            state.queue.shift();
        }
        activeAlertId = null;
        pumpAlertQueue();
    }, duration * 1000);
}

function parseMetricNum(val) {
    return Number(String(val ?? "0").replace(/[^\d.-]/g, "")) || 0;
}

function isMetricCurrentlyVisible(metric) {
    if (ensureComboState().enabled) {
        return comboActiveMetric === metric;
    }
    return state.metric === metric;
}

function pulseMetricRow(metric, targetName) {
    if (!isMetricCurrentlyVisible(metric)) return;
    const listEl = ensureComboState().enabled
        ? (metric === "like" ? $("previewList") : $("previewListSecondary"))
        : $("previewList");
    if (!listEl) return;

    const rows = Array.from(listEl.querySelectorAll(".preview-row"));
    const match = rows.find((row) => row.querySelector(".preview-name")?.textContent === targetName);
    if (!match) return;

    match.classList.remove("is-bump");
    void match.offsetWidth;
    match.classList.add("is-bump");

    const valEl = match.querySelector(".preview-val");
    if (valEl) {
        valEl.animate(
            [                { transform: "scale(1)" },                { transform: "scale(1.18)" },                { transform: "scale(1)" }            ],
            { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
    }

    clearTimeout(match._bumpTimer);
    match._bumpTimer = setTimeout(() => match.classList.remove("is-bump"), 700);
}

function simulateMetric(metric) {
    const presets = simPresets[metric] || simPresets.like;
    const preset = presets[simCursor[metric] % presets.length];
    simCursor[metric] += 1;

    const rows = demoRows[metric];
    const existing = rows.find((r) => r.name === preset.name);
    if (existing) {
        existing.val = (parseMetricNum(existing.val) + preset.add).toLocaleString("en-US");
    } else {
        rows.push({ name: preset.name, val: preset.add.toLocaleString("en-US"), avatar: preset.avatar });
    }
    rows.sort((a, b) => parseMetricNum(b.val) - parseMetricNum(a.val));

    if (ensureComboState().enabled) {
        syncComboLayers();
        pulseMetricRow(metric, preset.name);
        return;
    }
    if (state.metric === metric) {
        renderEngagementPreview();
        pulseMetricRow(metric, preset.name);
    }
}

function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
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
    titleEl.style.justifyContent =
        normalized === "left" ? "flex-start" : normalized === "right" ? "flex-end" : "center";
    titleEl.style.textAlign = normalized;
}

function setStatus(el, msg, isError = false) {
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle("error", isError);
}

async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
            ...(options.headers || {})
        }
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
    el.textContent = state.keyRevealed ? key || "-" : "••••••••••••••••";
    const icon = $("toggleKeyBtn").querySelector(".material-symbols-outlined");
    if (icon) icon.textContent = state.keyRevealed ? "visibility_off" : "visibility";
}

function getOverlayUrl(type) {
    const key = encodeURIComponent(state.user?.overlay_key || "");
    return `${window.location.origin}/overlays/${type}/overlay-${type}.html?key=${key}`;
}

function ensureComboState() {
    if (!state.engagement.combo || typeof state.engagement.combo !== "object") {
        state.engagement.combo = { enabled: false, anim: "slide", intervalSec: 6, layoutBg: true };
    }
    state.engagement.combo.anim = ["slide", "flip", "fade"].includes(state.engagement.combo.anim)
        ? state.engagement.combo.anim
        : "slide";
    state.engagement.combo.intervalSec = Math.max(2, Math.min(60, Number(state.engagement.combo.intervalSec || 6)));
    if (typeof state.engagement.combo.layoutBg !== "boolean") {
        state.engagement.combo.layoutBg = true;
    }
    return state.engagement.combo;
}

function syncComboUiState() {
    const enabled = Boolean($("comboEnabled")?.checked);
    const controls = $("comboControls");
    const bgRow = $("comboLayoutBgRow");
    const bgInput = $("comboLayoutBg");

    controls?.classList.toggle("is-disabled", !enabled);
    bgRow?.classList.toggle("is-disabled", !enabled);

    if (bgInput) {
        bgInput.disabled = !enabled;
    }
}

function applyBoardStyle(box, cfg, isComboOverlay = false, metric = state.metric, comboLayoutBg = true) {
    if (!box || !cfg) return;
    const isCoin = metric === "coin";
    const showBorder = cfg.showBorder !== false;
    const layout = normalizeLayout(cfg.layout);
    box.dataset.layout = layout;
    box.dataset.metric = isCoin ? "coin" : "like";
    box.dataset.comboLayoutBg = isComboOverlay ? (comboLayoutBg ? "on" : "off") : "on";
    box.style.setProperty("--preview-font", normalizeFont(cfg.font));
    box.style.setProperty("--preview-number", cfg.colorNumber);
    box.style.setProperty("--preview-name", cfg.colorName);
    box.style.setProperty("--preview-accent", cfg.colorAccent);
    box.style.setProperty("--bump-accent", isCoin ? "#fbbf24" : (cfg.colorAccent || "#ff5c93"));
    box.style.setProperty("--preview-bg", hexToRgba(cfg.colorCardBg, cfg.bgOpacity));
    box.style.setProperty("--preview-scale", isComboOverlay ? 1 : cfg.scale / 100);
    box.style.setProperty(
        "--preview-border",
        showBorder ? `1px solid ${cfg.colorAccent || "rgba(255, 255, 255, 0.16)"}` : "1px solid transparent"
    );
    box.classList.toggle("no-border", !showBorder);
    applyTitleAlign(box, cfg.titleAlign);
}

function formatBoardValue(metric, value) {
    const text = String(value ?? "").trim();
    if (!text) return "";
    const icon = metric === "coin" ? "🪙" : "❤️";
    if (text.endsWith("🪙") || text.endsWith("❤️")) return text;
    return `${text} ${icon}`;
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
    listEl.innerHTML = sliced.length
        ? sliced.map((r, i) => {
            const rank = formatRankBadge(i);
            return `<li class="preview-row"><span class="preview-left"><span class="preview-rank ${rank.isMedal ? "medal" : ""}">${rank.label}</span>${renderAvatarHtml(r)}<span class="preview-name">${escapeHtml(r.name)}</span></span><span class="preview-val">${escapeHtml(formatBoardValue(metric, r.val))}</span></li>`;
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
    stage.style.setProperty(
        "--stage-scale",
        isCombo ? String((state.engagement[state.metric]?.scale || 100) / 100) : "1"
    );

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
    requestAnimationFrame(() => {
        incoming.classList.add("is-active");
    });

    comboExitTimerId = setTimeout(() => {
        outgoing.classList.remove("is-exit");
    }, 600);
}

function restartComboLoop() {
    clearInterval(comboTimerId);
    comboTimerId = null;
    const combo = ensureComboState();
    if (!combo.enabled) {
        comboActiveMetric = state.metric;
        syncComboLayers();
        return;
    }
    comboTimerId = setInterval(() => {
        comboActiveMetric = comboActiveMetric === "like" ? "coin" : "like";
        syncComboLayers();
    }, combo.intervalSec * 1000);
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
        const otherKey = state.metric === "like" ? "coin" : "like";
        const other = state.engagement[otherKey];
        other.layout = target.layout;
        other.topCount = target.topCount;
        other.titleAlign = target.titleAlign;
        other.font = target.font;
        other.colorNumber = target.colorNumber;
        other.colorName = target.colorName;
        other.colorAccent = target.colorAccent;
        other.colorCardBg = target.colorCardBg;
        other.showBorder = target.showBorder;
        other.bgOpacity = target.bgOpacity;
        other.scale = target.scale;
    }
}

function renderEngagementPreview() {
    const cfg = state.engagement[state.metric];
    const box = $("previewBox");
    const combo = ensureComboState();
    $("previewMetricLabel").textContent = combo.enabled ? "กดใจ + เหรียญ (ซ้อนทับ)" : state.metric === "like" ? "กดใจ" : "เหรียญ";
    $("previewModeBadge").textContent = combo.enabled ? `Combo · ${combo.anim}` : state.engagement.syncSharedStyle ? "Sync" : "แยกตั้งค่า";

    if (combo.enabled) {
        syncComboLayers();
        return;
    }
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

    if (fallback) {
        fallback.textContent = initial;
        fallback.hidden = false;
    }
    if (!img) return;
    const cleanUrl = String(avatarUrl || "").trim();
    if (cleanUrl) {
        img.src = cleanUrl;
        img.hidden = false;
        if (fallback) fallback.hidden = true;
        img.onerror = () => {
            img.hidden = true;
            if (fallback) fallback.hidden = false;
        };
    } else {
        img.removeAttribute("src");
        img.hidden = true;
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
        giftImg.src = resolvedUrl;
        giftImg.alt = item.giftName || item.text || "gift";
        giftImg.hidden = false;
        giftImg.onerror = () => {
            giftImg.hidden = true;
        };
    } else {
        giftImg.removeAttribute("src");
        giftImg.hidden = true;
    }
}

function renderAlertPanel() {
    const selectedCfg = getAlertCfg(state.alertType);
    const isGiftSelected = state.alertType === "gift";
    const giftCfg = getAlertCfg("gift");
    const showSelectedBorder = selectedCfg.showBorder !== false;

    $("alertEnabled").checked = selectedCfg.enabled !== false;
    $("alertDuration").value = selectedCfg.duration ?? 4;
    $("alertFont").value = normalizeFont(selectedCfg.font, "Itim");
    $("alertColorTitle").value = selectedCfg.colorTitle || "#ff5c93";
    $("alertColorName").value = selectedCfg.colorName || "#ffffff";
    $("alertColorAccent").value = selectedCfg.colorAccent || "#ff5c93";
    $("alertColorBg").value = selectedCfg.colorBg || "#17141c";
    if ($("alertShowBorder")) $("alertShowBorder").checked = showSelectedBorder;
    $("alertBgOpacity").value = selectedCfg.bgOpacity ?? 70;
    $("alertScale").value = selectedCfg.scale ?? 100;
    $("alertBgOpacityVal").textContent = selectedCfg.bgOpacity ?? 70;
    $("alertScaleVal").textContent = selectedCfg.scale ?? 100;

    if ($("giftAlertOptions")) $("giftAlertOptions").hidden = !isGiftSelected;
    if ($("giftAlertSoundBox")) $("giftAlertSoundBox").hidden = !isGiftSelected;
    if ($("alertShowGiftImage")) $("alertShowGiftImage").checked = giftCfg.showGiftImage !== false;
    if ($("alertShowCoins")) $("alertShowCoins").checked = giftCfg.showCoins !== false;
    if ($("alertSoundMode")) $("alertSoundMode").value = giftCfg.soundMode || "default";
    if ($("alertSoundVolume")) $("alertSoundVolume").value = giftCfg.soundVolume ?? 80;
    if ($("alertSoundVolumeVal")) $("alertSoundVolumeVal").textContent = String(giftCfg.soundVolume ?? 80);

    syncAlertChipColors();
    syncAlertMuteButton();

    const card = $("alertPreviewCard");
    const activeItem = state.queue[0] || null;
    const dbBadge = $("alertSoundDbBadge");
    if (dbBadge) {
        const hasDb = activeItem?.type === "gift" && hasDbGiftSoundRule(activeItem);
        dbBadge.textContent = hasDb ? "ใช้เสียงจากฐานข้อมูล" : "ใช้เสียงสำรองหน้านี้";
        dbBadge.classList.toggle("live", hasDb);
    }

    if (!activeItem) {
        card.classList.add("is-idle");
        $("alertPreviewTag").textContent = "";
        $("alertPreviewUser").textContent = "";
        $("alertPreviewSub").textContent = "";
        if ($("alertPreviewCoins")) {
            $("alertPreviewCoins").textContent = "";
            $("alertPreviewCoins").hidden = true;
        }
        setAlertPreviewAvatar("", "");
        setAlertPreviewGiftImage(null, false);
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
    card.style.setProperty(
        "--alert-border",
        showBorder ? `2px solid ${itemCfg.colorAccent || "rgba(255, 255, 255, 0.16)"}` : "2px solid transparent"
    );
    card.classList.toggle("no-border", !showBorder);

    const coinsEl = $("alertPreviewCoins");
    const totalCoins = activeItem.type === "gift" ? Number(activeItem.coins || 0) : 0;
    if (coinsEl) {
        if (showCoins && totalCoins > 0) {
            coinsEl.textContent = `🪙 ${totalCoins.toLocaleString("en-US")} เหรียญ`;
            coinsEl.hidden = false;
        } else {
            coinsEl.textContent = "";
            coinsEl.hidden = true;
        }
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
                ? `<img class="queue-gift-thumb" src="${escapeHtml(q.giftImage)}" alt="${escapeHtml(q.giftName || q.text)}" loading="lazy" />`
                : "";
            const coinsBadge = q.type === "gift" && giftCfg.showCoins !== false && Number(q.coins || 0) > 0
                ? ` · 🪙 ${Number(q.coins).toLocaleString("en-US")} เหรียญ`
                : "";
            const soundTag = q.type === "gift"
                ? (hasDbGiftSoundRule(q) ? " · [DB Sound]" : " · [Fallback Sound]")
                : "";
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

function renderTimer() {
    const display = $("timerDisplay");
    const topEl = $("timerPreviewTop");
    const subEl = $("timerPreviewSub");
    const card = $("timerPreviewCard");
    const toggleBtn = $("timerToggleBtn");

    if (display) display.textContent = formatClock(state.timerSeconds);
    if (topEl) topEl.textContent = $("timerLabelTop")?.value || "";
    if (subEl) {
        subEl.textContent = $("timerLabelSub")?.value || "";
        subEl.hidden = state.timerSeconds > 0;
    }

    const smallScale = Number($("timerSmallScale")?.value || 100);
    const bgOpacity = Number($("timerBgOpacity")?.value ?? 88);
    const textColor = $("timerTextColor")?.value || "#ffffff";
    const font = normalizeFont($("timerFont")?.value || "Kanit");
    const theme = $("timerTheme")?.value || "theme-sakura";
    const frame = $("timerFrame")?.value || "shape-card";
    const size = $("timerSize")?.value || "size-small";

    if ($("timerSmallScaleVal")) $("timerSmallScaleVal").textContent = smallScale;
    if ($("timerBgOpacityVal")) $("timerBgOpacityVal").textContent = bgOpacity;

    if (card) {
        card.className = `timer-preview-card ${frame} ${theme} ${size}`;
        card.style.setProperty("--timer-bg-alpha", String(bgOpacity / 100));
        card.style.setProperty("--timer-small-scale", String(smallScale / 100));
        card.style.setProperty("--timer-font", font);
        card.style.setProperty("--timer-text-color", textColor);
    }
    if (toggleBtn) toggleBtn.textContent = state.timerRunning ? "⏸ หยุดชั่วคราว" : "▶ เริ่มนับ";
}

function mapModeToSoundFile(mode) {
    if (mode === "fanfare") return "fanfare.mp3";
    if (mode === "arcade") return "arcade.mp3";
    return "chime.mp3";
}

function mapFileToMode(file) {
    const lower = String(file || "").toLowerCase();
    if (lower.includes("fanfare")) return "fanfare";
    if (lower.includes("arcade")) return "arcade";
    if (lower.includes("custom") || lower.endsWith(".m4a") || lower.endsWith(".wav") || lower.endsWith(".ogg")) return "custom";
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

function getGiftCatalog() {
    return sortGiftsByCoins(state.knownGifts, "asc");
}

function setGiftPickerOpen(open) {
    giftPickerOpen = Boolean(open);
    const menu = $("giftPickerMenu");
    const trigger = $("giftPickerTrigger");
    if (!menu || !trigger) return;
    menu.hidden = !giftPickerOpen;
    trigger.setAttribute("aria-expanded", String(giftPickerOpen));
    if (giftPickerOpen) {
        const search = $("soundGiftSearch");
        if (search) {
            search.value = "";
            renderGiftPickerList("");
            setTimeout(() => search.focus(), 0);
        }
    }
}

function renderGiftPickerList(query = "") {
    const listEl = $("giftPickerList");
    if (!listEl) return;
    const q = String(query || "").trim().toLowerCase();
    const selectedId = String($("soundGiftSelect")?.value || "");
    const catalog = getGiftCatalog().filter((g) => {
        if (!q) return true;
        return String(g.name || "").toLowerCase().includes(q)
            || String(g.id || "").toLowerCase().includes(q)
            || String(g.coins ?? "").toLowerCase().includes(q);
    });

    if (!catalog.length) {
        listEl.innerHTML = `<li class="empty">ไม่พบข้อมูลของขวัญ</li>`;
        return;
    }

    listEl.innerHTML = catalog.map((g) => {
        const id = String(g.id);
        const coins = Number(g.coins ?? 0);
        const isSelected = id === selectedId;
        const thumb = g.image
            ? `<img class="gift-picker-thumb" src="${escapeHtml(g.image)}" alt="${escapeHtml(g.name)}" loading="lazy" />`
            : `<div class="gift-picker-thumb"></div>`;
        return `<li class="gift-picker-item ${isSelected ? "active" : ""}" role="option" aria-selected="${isSelected}" data-gift-id="${escapeHtml(id)}">${thumb}<div class="gift-picker-meta"><span class="gift-picker-name">${escapeHtml(g.name || id)}</span><span class="gift-picker-sub">ID: ${escapeHtml(id)} • ${coins} เหรียญ</span></div></li>`;
    }).join("");
}

function renderGiftSelect() {
    const sel = $("soundGiftSelect");
    const label = $("giftPickerLabel");
    const catalog = getGiftCatalog();
    const currentId = String(sel?.value || "");

    if (sel) {
        sel.innerHTML = `<option value="">-- เลือกของขวัญ --</option>`;
        for (const g of catalog) {
            const opt = document.createElement("option");
            opt.value = String(g.id);
            opt.textContent = g.coins ? `${g.name} (${g.coins})` : g.name;
            sel.appendChild(opt);
        }
        if (currentId) sel.value = currentId;
    }

    const matched = catalog.find((g) => String(g.id) === currentId);
    if (label) {
        label.textContent = matched
            ? `${matched.name} (ID: ${matched.id} • ${Number(matched.coins ?? 0)} เหรียญ)`
            : "-- เลือกของขวัญ --";
    }
    renderGiftPickerList($("soundGiftSearch")?.value || "");
}

function bindGiftPickerEvents() {
    const picker = $("giftPicker");
    const trigger = $("giftPickerTrigger");
    const search = $("soundGiftSearch");
    const listEl = $("giftPickerList");
    const sel = $("soundGiftSelect");

    trigger?.addEventListener("click", (e) => {
        e.stopPropagation();
        setGiftPickerOpen(!giftPickerOpen);
    });
    search?.addEventListener("input", () => renderGiftPickerList(search.value));
    listEl?.addEventListener("click", (e) => {
        const item = e.target instanceof Element ? e.target.closest("[data-gift-id]") : null;
        if (!item) return;
        if (sel) sel.value = item.getAttribute("data-gift-id") || "";
        renderGiftSelect();
        setGiftPickerOpen(false);
    });
    document.addEventListener("click", (e) => {
        if (giftPickerOpen && picker && !picker.contains(e.target)) setGiftPickerOpen(false);
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && giftPickerOpen) setGiftPickerOpen(false);
    });
}

function renderSounds() {
    const q = $("soundSearch").value.trim().toLowerCase();
    const giftImageMap = new Map(state.knownGifts.map((g) => [String(g.id).toLowerCase(), g.image || null]));
    const giftNameImageMap = new Map(state.knownGifts.map((g) => [String(g.name || "").toLowerCase(), g.image || null]));

    const list = state.sounds.filter((s) =>
        String(s.name || "").toLowerCase().includes(q) || String(s.id || "").toLowerCase().includes(q)
    );

    $("soundList").innerHTML = list.length
        ? list.map((s, i) => {
            const imgSrc = s.image || giftImageMap.get(String(s.id || "").toLowerCase()) || giftNameImageMap.get(String(s.name || "").toLowerCase()) || null;
            const thumbHtml = imgSrc
                ? `<img class="sound-thumb" src="${escapeHtml(imgSrc)}" alt="${escapeHtml(s.name)}" loading="lazy" />`
                : `<div class="sound-thumb"></div>`;
            return `<li class="sound-item"><div class="sound-left">${thumbHtml}<div><strong>${escapeHtml(s.name)}</strong><div class="hint">${escapeHtml(s.file)} · ${s.volume}%${s.enabled === false ? " · ปิดอยู่" : ""}</div></div></div><div class="sound-actions"><button type="button" class="btn ghost sm" data-play-sound="${i}">เล่น</button><button type="button" class="btn danger sm" data-del-sound="${i}">ลบ</button></div></li>`;
        }).join("")
        : `<li class="empty">ไม่พบรายการเสียง</li>`;
}

function normalizeGiftPayload(raw) {
    if (!raw || typeof raw !== "object") throw new Error("ไฟล์ JSON ไม่ถูกต้อง");

    const knownGifts = Array.isArray(raw.knownGifts)
        ? raw.knownGifts.filter((g) => g && (g.id !== undefined || g.name)).map((g) => ({
            id: String(g.id ?? g.name),
            name: String(g.name ?? g.id ?? ""),
            coins: Number(g.coins ?? 0),
            image: g.image ?? null
        }))
        : [];

    const giftSoundRules = {};
    if (raw.giftSoundRules && typeof raw.giftSoundRules === "object") {
        for (const [key, rule] of Object.entries(raw.giftSoundRules)) {
            if (!rule || typeof rule !== "object") continue;
            const giftId = String(rule.giftId ?? key);
            const volRaw = Number(rule.volume ?? 0.8);
            giftSoundRules[giftId] = {
                giftId,
                giftName: rule.giftName ?? null,
                image: rule.image ?? null,
                enabled: rule.enabled !== false,
                mode: rule.mode ?? "default",
                volume: volRaw > 1 ? Math.max(0, Math.min(1, volRaw / 100)) : Math.max(0, Math.min(1, volRaw)),
                customSoundName: rule.customSoundName ?? null,
                customSoundData: rule.customSoundData ?? null
            };
        }
    } else if (Array.isArray(raw.sounds)) {
        for (const item of raw.sounds) {
            if (!item || (!item.name && !item.id)) continue;
            const giftId = String(item.id ?? item.name);
            const volRaw = Number(item.volume ?? 80);
            giftSoundRules[giftId] = {
                giftId,
                giftName: String(item.name ?? giftId),
                image: item.image ?? null,
                enabled: item.enabled !== false,
                mode: item.mode || mapFileToMode(item.file),
                volume: volRaw > 1 ? Math.max(0, Math.min(1, volRaw / 100)) : Math.max(0, Math.min(1, volRaw)),
                customSoundName: item.customSoundName ?? (mapFileToMode(item.file) === "custom" ? item.file : null),
                customSoundData: item.customSoundData ?? null
            };
        }
    }

    if (!knownGifts.length && !Object.keys(giftSoundRules).length) {
        throw new Error("ไม่พบ knownGifts หรือ giftSoundRules ในไฟล์ JSON");
    }
    return { knownGifts, giftSoundRules };
}

function syncSoundsFromGifts(knownGifts, giftSoundRules) {
    const imageById = new Map(knownGifts.map((g) => [String(g.id), g.image || null]));
    const nameById = new Map(knownGifts.map((g) => [String(g.id), g.name || String(g.id)]));
    const coinsById = new Map(knownGifts.map((g) => [String(g.id), Number(g.coins ?? 0)]));
    const entries = Object.values(giftSoundRules || {});
    if (!entries.length) return;

    state.sounds = sortGiftsByCoins(entries.map((r) => {
        const id = String(r.giftId);
        const vol = Number(r.volume ?? 0.8);
        return {
            id,
            name: r.giftName || nameById.get(id) || id,
            coins: Number(r.coins ?? coinsById.get(id) ?? 0),
            image: r.image || imageById.get(id) || null,
            mode: r.mode || "default",
            file: r.mode === "custom" ? (r.customSoundName || "custom") : mapModeToSoundFile(r.mode),
            volume: vol <= 1 ? Math.round(vol * 100) : Math.round(vol),
            enabled: r.enabled !== false,
            customSoundName: r.customSoundName || null,
            customSoundData: r.customSoundData || null
        };
    }), "asc");
}

async function loadGiftsFromDb() {
    try {
        const data = await apiFetch("/api/gifts");
        const knownGifts = Array.isArray(data.knownGifts) ? data.knownGifts : [];
        const rules = data.giftSoundRules && typeof data.giftSoundRules === "object" ? data.giftSoundRules : {};

        state.knownGifts = sortGiftsByCoins(knownGifts, "asc");
        state.giftSoundRules = rules;
        renderGiftSelect();

        if (knownGifts.length || Object.keys(rules).length) {
            syncSoundsFromGifts(state.knownGifts, rules);
            renderSounds();
        }

        for (const item of state.queue) {
            if (item.type === "gift") {
                const matched = findKnownGift({ giftId: item.giftId, giftName: item.giftName });
                if (matched?.image && !item.giftImage) item.giftImage = matched.image;
                if (matched?.coins && !item.coins) item.coins = Number(matched.coins) * parseGiftCountFromText(item.text);
            }
        }
        renderQueue();
        renderAlertPanel();
    } catch {
        renderGiftSelect();
    }
}

async function saveSettings(statusEl, label = "บันทึกเรียบร้อย") {
    ensureAlertsState();
    setStatus(statusEl, "กำลังบันทึก...");
    try {
        await apiFetch("/api/settings", {
            method: "PUT",
            body: JSON.stringify({
                tiktok_username: ($("tiktokUsername")?.value || "").trim().replace(/^@+/, ""),
                theme: $("timerTheme")?.value || "theme-sakura",
                accent_color: state.engagement.like.colorAccent,
                settings: {
                    engagement: state.engagement,
                    alerts: state.alerts,
                    timer: {
                        seconds: state.timerSeconds,
                        topLabel: $("timerLabelTop")?.value ?? "",
                        subLabel: $("timerLabelSub")?.value ?? "",
                        frame: $("timerFrame")?.value || "shape-card",
                        theme: $("timerTheme")?.value || "theme-sakura",
                        size: $("timerSize")?.value || "size-small",
                        font: normalizeFont($("timerFont")?.value || "Kanit"),
                        smallFontScale: Number($("timerSmallScale")?.value ?? 100),
                        bgOpacity: Number($("timerBgOpacity")?.value ?? 88),
                        textColor: $("timerTextColor")?.value || "#ffffff"
                    },
                    sounds: state.sounds
                }
            })
        });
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
    });
});
$("toggleKeyBtn").addEventListener("click", () => { state.keyRevealed = !state.keyRevealed; renderKey(); });
$("copyKeyBtn").addEventListener("click", async () => {
    if (!state.user?.overlay_key) return;
    await navigator.clipboard.writeText(state.user.overlay_key);
    setStatus($("globalToast"), "คัดลอก Overlay Key แล้ว");
});
$("regenKeyBtn").addEventListener("click", async () => {
    if (!window.confirm("ออก Overlay Key ใหม่จะทำให้ลิงก์เก่าใน OBS ใช้ไม่ได้ทันที ยืนยันไหม?")) return;
    try {
        const data = await apiFetch("/api/settings/regenerate-key", { method: "POST" });
        state.user.overlay_key = data.overlay_key;
        state.keyRevealed = true;
        renderKey();
        setStatus($("globalToast"), "ออก Overlay Key ใหม่แล้ว");
    } catch (err) {
        setStatus($("globalToast"), err.message || "ออก Key ใหม่ไม่สำเร็จ", true);
    }
});
document.querySelectorAll(".copy-overlay").forEach((btn) => {
    btn.addEventListener("click", async () => {
        await navigator.clipboard.writeText(getOverlayUrl(btn.dataset.type));
        setStatus($("globalToast"), `คัดลอก ${btn.textContent}`);
    });
});
$("connectBtn").addEventListener("click", async () => {
    const user = $("tiktokUsername").value.trim().replace(/^@+/, "");
    if (!user) return setStatus($("globalToast"), "กรุณากรอก TikTok username", true);
    $("connBadge").textContent = `เชื่อมต่อแล้ว: @${user}`;
    $("connBadge").classList.add("live");
    await saveSettings($("globalToast"), `บันทึกช่อง @${user} แล้ว`);
});
$("disconnectBtn").addEventListener("click", () => {
    $("connBadge").textContent = "รอการเชื่อมต่อ";
    $("connBadge").classList.remove("live");
    setStatus($("globalToast"), "ตัดการเชื่อมต่อแล้ว");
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
$("syncSharedStyle").addEventListener("change", (e) => {
    state.engagement.syncSharedStyle = e.target.checked;
    readEngagementFormIntoState();
    renderEngagementPreview();
});
$("comboEnabled")?.addEventListener("change", (e) => {
    const combo = ensureComboState();
    combo.enabled = Boolean(e.target.checked);
    syncComboUiState();
    comboActiveMetric = state.metric;
    renderEngagementPreview();
    restartComboLoop();
});
$("comboLayoutBg")?.addEventListener("change", (e) => {
    const combo = ensureComboState();
    combo.layoutBg = Boolean(e.target.checked);
    renderEngagementPreview();
});
$("comboAnim")?.addEventListener("change", (e) => {
    const stage = $("previewStage");
    const primary = $("previewBox");
    const secondary = $("previewBoxSecondary");
    ensureComboState().anim = ["slide", "flip", "fade"].includes(e.target.value) ? e.target.value : "slide";
    primary?.classList.remove("is-active", "is-exit");
    secondary?.classList.remove("is-active", "is-exit");
    if (stage) stage.dataset.anim = ensureComboState().anim;
    void stage?.offsetWidth;
    renderEngagementPreview();
});
$("comboInterval")?.addEventListener("input", (e) => {
    ensureComboState().intervalSec = Math.max(2, Math.min(60, Number(e.target.value || 6)));
    restartComboLoop();
});
["layoutStyle", "topCount", "boardTitle", "titleAlign", "fontFamily", "colorNumber", "colorName", "colorAccent", "colorCardBg", "bgOpacity", "overlayScale"].forEach((id) => {
    $(id)?.addEventListener("input", () => {
        readEngagementFormIntoState();
        $("bgOpacityVal").textContent = $("bgOpacity").value;
        $("overlayScaleVal").textContent = $("overlayScale").value;
        renderEngagementPreview();
    });
});
$("showBorder")?.addEventListener("change", () => { readEngagementFormIntoState(); renderEngagementPreview(); });
$("engagementForm").addEventListener("submit", (e) => {
    e.preventDefault();
    readEngagementFormIntoState();
    saveSettings($("engagementStatus"), "บันทึกการตั้งค่ากดใจ & เหรียญแล้ว");
});
$("simLikeBtn").addEventListener("click", () => simulateMetric("like"));
$("simCoinBtn").addEventListener("click", () => simulateMetric("coin"));
$("clearTempBtn").addEventListener("click", () => { demoRows.like = []; demoRows.coin = []; simCursor.like = 0; simCursor.coin = 0; renderEngagementPreview(); setStatus($("engagementStatus"), "ล้างข้อมูลชั่วคราวแล้ว"); });
$("resetBoardBtn").addEventListener("click", () => { demoRows.like = []; demoRows.coin = []; simCursor.like = 0; simCursor.coin = 0; renderEngagementPreview(); setStatus($("engagementStatus"), "รีเซ็ตอันดับแล้ว"); });
$("resetPermBtn").addEventListener("click", async () => {
    if (!window.confirm("รีเซ็ตข้อมูลถาวรใช่ไหม?")) return;
    demoRows.like = []; demoRows.coin = []; simCursor.like = 0; simCursor.coin = 0;
    renderEngagementPreview();
    await saveSettings($("engagementStatus"), "รีเซ็ตถาวรเรียบร้อย");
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
    $(id).addEventListener("input", () => {
        const cfg = getAlertCfg(state.alertType);
        cfg.enabled = $("alertEnabled").checked;
        cfg.duration = Math.max(1, Math.min(30, Number($("alertDuration").value || 4)));
        cfg.font = normalizeFont($("alertFont").value, "Itim");
        cfg.colorTitle = $("alertColorTitle").value;
        cfg.colorName = $("alertColorName").value;
        cfg.colorAccent = $("alertColorAccent").value;
        cfg.colorBg = $("alertColorBg").value;
        cfg.bgOpacity = Number($("alertBgOpacity").value || 70);
        cfg.scale = Number($("alertScale").value || 100);
        renderAlertPanel();
    });
});
$("alertShowBorder")?.addEventListener("change", () => {
    getAlertCfg(state.alertType).showBorder = Boolean($("alertShowBorder").checked);
    renderAlertPanel();
});
$("alertShowGiftImage")?.addEventListener("change", (e) => {
    getAlertCfg("gift").showGiftImage = Boolean(e.target.checked);
    renderQueue();
    renderAlertPanel();
});
$("alertShowCoins")?.addEventListener("change", (e) => {
    getAlertCfg("gift").showCoins = Boolean(e.target.checked);
    renderQueue();
    renderAlertPanel();
});
$("alertSoundMode")?.addEventListener("change", (e) => {
    getAlertCfg("gift").soundMode = e.target.value;
});
$("alertSoundVolume")?.addEventListener("input", (e) => {
    const val = Number(e.target.value || 80);
    getAlertCfg("gift").soundVolume = val;
    if ($("alertSoundVolumeVal")) $("alertSoundVolumeVal").textContent = String(val);
});
$("alertSoundUploadBtn")?.addEventListener("click", () => $("alertSoundFileInput")?.click());
$("alertSoundFileInput")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
        const giftCfg = getAlertCfg("gift");
        giftCfg.soundMode = "custom";
        giftCfg.customSoundName = file.name;
        giftCfg.customSoundData = String(reader.result || "");
        if ($("alertSoundMode")) $("alertSoundMode").value = "custom";
        setStatus($("alertSoundStatus"), `เพิ่มเสียง ${file.name} แล้ว (กดบันทึกเพื่อเก็บ)`);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
});
$("alertSoundTestBtn")?.addEventListener("click", () => {
    const head = state.queue[0];
    if (head && head.type === "gift" && hasDbGiftSoundRule(head)) {
        playAlertSoundForItem(head);
        setStatus($("alertSoundStatus"), "มีเสียงในฐานข้อมูลแล้ว จึงใช้เสียงจากฐานข้อมูลแทน");
        return;
    }
    const giftCfg = getAlertCfg("gift");
    playSoundSource({
        mode: giftCfg.soundMode || "default",
        volumePct: giftCfg.soundVolume ?? 80,
        customSoundData: giftCfg.customSoundData || ""
    });
    setStatus($("alertSoundStatus"), `ทดสอบเสียงสำรอง (${giftCfg.soundMode || "default"})`);
});
$("alertMuteBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    state.alertMuted = !state.alertMuted;
    if (state.alertMuted) {
        stopAlertAudio();
    } else if (state.queue[0]) {
        playAlertSoundForItem(state.queue[0]);
    }
    syncAlertMuteButton();
});
$("testAlertBtn").addEventListener("click", () => {
    const cfg = getAlertCfg(state.alertType);
    const meta = getAlertCategoryMeta(state.alertType);
    const isGift = state.alertType === "gift";
    const pickedGift = isGift ? getRandomKnownGift() : null;
    const count = Math.floor(Math.random() * 5) + 1;

    enqueueAlertItem({
        type: state.alertType,
        user: "Test_User",
        text: pickedGift ? `ส่ง ${pickedGift.name} x${count}` : meta.sampleText,
        avatar: demoRows.like[0]?.avatar || demoRows.coin[0]?.avatar || "",
        giftId: pickedGift?.id || "",
        giftName: pickedGift?.name || "",
        giftImage: pickedGift?.image || "",
        giftCoins: Number(pickedGift?.coins || 0),
        repeatCount: count,
        duration: cfg.duration
    });
});
$("clearQueueBtn").addEventListener("click", () => { state.queue = []; stopAlertRunner(); renderQueue(); renderAlertPanel(); });
$("queueList").addEventListener("click", (e) => {
    const id = e.target.dataset.removeQ;
    if (!id) return;
    const idx = state.queue.findIndex((x) => x.id === id);
    if (idx === -1) return;
    const wasHead = idx === 0;
    state.queue.splice(idx, 1);
    if (wasHead) { stopAlertRunner(); pumpAlertQueue(); } else renderQueue();
});
$("saveAlertBtn").addEventListener("click", () => saveSettings($("alertStatus"), "บันทึกการตั้งค่าแจ้งเตือนแล้ว"));

// Timer
document.querySelectorAll(".step-btn").forEach((btn) => btn.addEventListener("click", () => { state.timerSeconds = Math.max(0, state.timerSeconds + Number(btn.dataset.delta)); renderTimer(); }));
$("timerToggleBtn")?.addEventListener("click", () => {
    state.timerRunning = !state.timerRunning;
    clearInterval(state.timerInterval);
    if (state.timerRunning) {
        state.timerInterval = setInterval(() => {
            if (state.timerSeconds > 0) { state.timerSeconds -= 1; renderTimer(); }
            else { state.timerRunning = false; clearInterval(state.timerInterval); renderTimer(); }
        }, 1000);
    }
    renderTimer();
});
$("timerResetBtn")?.addEventListener("click", () => { state.timerRunning = false; clearInterval(state.timerInterval); state.timerSeconds = 600; renderTimer(); });
$("timerClearZeroBtn")?.addEventListener("click", () => { state.timerRunning = false; clearInterval(state.timerInterval); state.timerSeconds = 0; renderTimer(); });
["timerLabelTop", "timerLabelSub", "timerFrame", "timerTheme", "timerSize", "timerFont", "timerSmallScale", "timerBgOpacity", "timerTextColor"].forEach((id) => {
    $(id)?.addEventListener("input", renderTimer);
});
$("saveTimerBtn")?.addEventListener("click", () => saveSettings($("timerStatus"), "บันทึกตัวนับเวลาแล้ว"));

// Sounds
$("soundVolume").addEventListener("input", () => { $("soundVolumeVal").textContent = $("soundVolume").value; });
$("exportSoundsBtn").addEventListener("click", async () => {
    try {
        let payload;
        try {
            const dbData = await apiFetch("/api/gifts");
            payload = {
                knownGifts: Array.isArray(dbData.knownGifts) ? dbData.knownGifts : state.knownGifts,
                giftSoundRules: dbData.giftSoundRules && typeof dbData.giftSoundRules === "object" ? dbData.giftSoundRules : state.giftSoundRules
            };
        } catch {
            payload = { knownGifts: state.knownGifts, giftSoundRules: state.giftSoundRules, sounds: state.sounds };
        }
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `gifts-data-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        setStatus($("soundStatus"), "ดาวน์โหลดไฟล์ JSON แล้ว");
    } catch (err) {
        setStatus($("soundStatus"), err.message || "Export ไม่สำเร็จ", true);
    }
});
$("importSoundsBtn").addEventListener("click", () => $("importSoundsFile").click());
$("importSoundsFile").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
        const payload = normalizeGiftPayload(JSON.parse(await file.text()));
        setStatus($("soundStatus"), "กำลัง Import เข้าฐานข้อมูล...");
        try {
            await apiFetch("/api/gifts/import", { method: "POST", body: JSON.stringify(payload) });
            await loadGiftsFromDb();
            setStatus($("soundStatus"), `Import สำเร็จ (${payload.knownGifts.length} ของขวัญ, ${Object.keys(payload.giftSoundRules).length} กฎเสียง)`);
        } catch {
            state.knownGifts = sortGiftsByCoins(payload.knownGifts, "asc");
            state.giftSoundRules = payload.giftSoundRules;
            renderGiftSelect();
            syncSoundsFromGifts(state.knownGifts, payload.giftSoundRules);
            renderSounds();
            await saveSettings($("soundStatus"), "Import ลง settings สำเร็จ (รอ route /api/gifts/import)");
        }
    } catch (err) {
        setStatus($("soundStatus"), err.message || "ไฟล์ JSON ไม่ถูกต้อง", true);
    } finally {
        e.target.value = "";
    }
});
$("saveSoundBtn").addEventListener("click", async () => {
    const rawInput = ($("soundGiftCustom").value || $("soundGiftSelect").value).trim();
    if (!rawInput) return setStatus($("soundStatus"), "เลือกหรือพิมพ์ชื่อของขวัญก่อน", true);

    const matched = state.knownGifts.find((g) => String(g.id) === rawInput || String(g.name).toLowerCase() === rawInput.toLowerCase());
    const giftId = matched ? String(matched.id) : rawInput;
    const giftName = matched ? matched.name : rawInput;
    const coins = Number(matched?.coins ?? 0);
    const image = matched?.image ?? null;
    const file = $("soundFile").value;
    const mode = mapFileToMode(file);
    const volumePct = Number($("soundVolume").value || 80);
    const enabled = $("soundEnabled").checked;

    const entry = {
        id: giftId, name: giftName, coins, image, mode, file, volume: volumePct, enabled,
        customSoundName: mode === "custom" ? file : null,
        customSoundData: state.giftSoundRules[giftId]?.customSoundData ?? null
    };
    state.giftSoundRules[giftId] = {
        giftId, giftName, coins, image, enabled, mode,
        volume: volumePct / 100,
        customSoundName: entry.customSoundName,
        customSoundData: entry.customSoundData
    };
    const idx = state.sounds.findIndex((s) => String(s.id || s.name).toLowerCase() === giftId.toLowerCase());
    if (idx >= 0) state.sounds[idx] = entry; else state.sounds.unshift(entry);
    state.sounds = sortGiftsByCoins(state.sounds, "asc");

    renderSounds();
    renderQueue();
    renderAlertPanel();
    await saveSettings($("soundStatus"), "บันทึกเสียงของขวัญแล้ว");
});
$("soundSearch").addEventListener("input", renderSounds);
$("soundList").addEventListener("click", (e) => {
    const playIdx = e.target.dataset.playSound;
    const delIdx = e.target.dataset.delSound;
    if (playIdx !== undefined) {
        const s = state.sounds[Number(playIdx)];
        setStatus($("soundStatus"), `กำลังทดสอบ ${s.name} (${s.file})`);
    }
    if (delIdx !== undefined) {
        const removed = state.sounds[Number(delIdx)];
        if (removed?.id) delete state.giftSoundRules[String(removed.id)];
        state.sounds.splice(Number(delIdx), 1);
        renderSounds();
    }
});
$("testSoundBtn").addEventListener("click", () => setStatus($("soundStatus"), `ทดสอบเสียง ${$("soundFile").value} (${$("soundVolume").value}%)`));
$("logoutBtn").addEventListener("click", () => { localStorage.removeItem("token"); window.location.href = "/login/login.html"; });

// Initial load
(async () => {
    try {
        const me = await apiFetch("/api/me");
        state.user = me.user;
        $("greeting").textContent = `สวัสดี ${me.user?.username || "Admin"}`;
        renderKey();

        const res = await apiFetch("/api/settings");
        if (res.user?.overlay_key) { state.user.overlay_key = res.user.overlay_key; renderKey(); }
        const s = res.settings || {};
        if (s.tiktok_username) $("tiktokUsername").value = s.tiktok_username;
        const cfg = s.settings || {};
        if (cfg.engagement) {
            const likeCfg = { ...state.engagement.like, ...(cfg.engagement.like || {}) };
            const coinCfg = { ...state.engagement.coin, ...(cfg.engagement.coin || {}) };
            likeCfg.font = normalizeFont(likeCfg.font); coinCfg.font = normalizeFont(coinCfg.font);
            likeCfg.layout = normalizeLayout(likeCfg.layout); coinCfg.layout = normalizeLayout(coinCfg.layout);
            state.engagement = {
                ...state.engagement,
                ...cfg.engagement,
                like: likeCfg,
                coin: coinCfg,
                combo: { ...state.engagement.combo, ...(cfg.engagement.combo || {}) }
            };
        }
        if (cfg.alerts && typeof cfg.alerts === "object") {
            const mergedAlerts = {};
            for (const cat of ALERT_CATEGORIES) {
                const preset = createDefaultAlertCategory(cat.type);
                const saved = cfg.alerts[cat.type];
                mergedAlerts[cat.type] = { ...preset, ...(saved && typeof saved === "object" ? saved : {}), type: cat.type, font: normalizeFont(saved?.font, preset.font) };
            }
            state.alerts = mergedAlerts;
        }
        ensureAlertsState();
        if (cfg.sounds) state.sounds = sortGiftsByCoins(cfg.sounds, "asc");
        if (cfg.timer) {
            state.timerSeconds = Number(cfg.timer.seconds ?? 600);
            if (cfg.timer.topLabel) $("timerLabelTop").value = cfg.timer.topLabel;
            if (cfg.timer.subLabel) $("timerLabelSub").value = cfg.timer.subLabel;
            if (cfg.timer.frame) $("timerFrame").value = cfg.timer.frame;
            if (cfg.timer.theme) $("timerTheme").value = cfg.timer.theme;
            if (cfg.timer.size) $("timerSize").value = cfg.timer.size;
            if (cfg.timer.font) $("timerFont").value = normalizeFont(cfg.timer.font);
            if (cfg.timer.smallFontScale !== undefined) $("timerSmallScale").value = cfg.timer.smallFontScale;
            if (cfg.timer.bgOpacity !== undefined) $("timerBgOpacity").value = cfg.timer.bgOpacity;
            if (cfg.timer.textColor) $("timerTextColor").value = cfg.timer.textColor;
        }
    } catch {
        ensureAlertsState();
    }

    bindGiftPickerEvents();
    renderEngagementForm();
    renderAlertPanel();
    renderQueue();
    renderTimer();
    renderGiftSelect();
    renderSounds();
    await loadGiftsFromDb();
})();