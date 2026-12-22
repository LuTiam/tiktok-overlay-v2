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

const ANIM_IN_MAP = {
  "slide-up": "alertInSlideUp",
  "slide-down": "alertInSlideDown",
  pop: "alertInPop",
  fade: "alertInFade",
  flip: "alertInFlip"
};

const ANIM_OUT_MAP = {
  "slide-down": "alertOutSlideDown",
  "slide-up": "alertOutSlideUp",
  shrink: "alertOutShrink",
  fade: "alertOutFade",
  flip: "alertOutFlip"
};

const CATEGORY_LABELS = {
  gift: "ส่งของขวัญ",
  follow: "ผู้ติดตาม",
  share: "แชร์",
  view: "แฟนตัวยง",
  sub: "สมาชิก"
};

const BUILTIN_SOUND_DURATION_MS = {
  bubble: 300,
  arcade: 420,
  coin: 460,
  sparkle: 580,
  fanfare: 950,
  default: 680
};

const DEFAULT_ALERTS = {
  gift: {
    enabled: true,
    duration: 4,
    font: "Itim",
    animIn: "pop",
    animOut: "slide-down",
    colorTitle: "#ff5c93",
    colorName: "#ffffff",
    colorAccent: "#ff5c93",
    colorBg: "#17141c",
    bgOpacity: 70,
    scale: 100,
    showBorder: true,
    showGiftImage: true,
    showCoins: true,
    soundMode: "fanfare",
    soundVolume: 80,
    customSoundData: ""
  },
  follow: {
    enabled: true,
    duration: 4,
    font: "Kanit",
    animIn: "slide-up",
    animOut: "fade",
    colorTitle: "#38bdf8",
    colorName: "#ffffff",
    colorAccent: "#38bdf8",
    colorBg: "#111827",
    bgOpacity: 72,
    scale: 100,
    showBorder: true,
    soundMode: "default",
    soundVolume: 75,
    customSoundData: ""
  },
  share: {
    enabled: true,
    duration: 4,
    font: "Prompt",
    animIn: "slide-up",
    animOut: "slide-down",
    colorTitle: "#34d399",
    colorName: "#ffffff",
    colorAccent: "#34d399",
    colorBg: "#0f1c18",
    bgOpacity: 72,
    scale: 100,
    showBorder: true,
    soundMode: "coin",
    soundVolume: 75,
    customSoundData: ""
  },
  view: {
    enabled: true,
    duration: 5,
    font: "Kanit",
    animIn: "fade",
    animOut: "fade",
    colorTitle: "#fbbf24",
    colorName: "#ffffff",
    colorAccent: "#fbbf24",
    colorBg: "#1f1910",
    bgOpacity: 74,
    scale: 100,
    showBorder: true,
    soundMode: "arcade",
    soundVolume: 75,
    customSoundData: ""
  },
  sub: {
    enabled: true,
    duration: 5,
    font: "Itim",
    animIn: "flip",
    animOut: "shrink",
    colorTitle: "#c084fc",
    colorName: "#ffffff",
    colorAccent: "#c084fc",
    colorBg: "#1b1226",
    bgOpacity: 74,
    scale: 100,
    showBorder: true,
    soundMode: "sparkle",
    soundVolume: 85,
    customSoundData: ""
  }
};

const params = new URLSearchParams(window.location.search);
const overlayKey = (params.get("key") || "").trim();
const isPreviewMode = params.get("preview") === "1" || params.get("demo") === "1";

const state = {
  alerts: structuredClone(DEFAULT_ALERTS),
  knownGifts: [],
  giftSoundRules: {},
  queue: [],
  processing: false,
  activeItem: null,
  audioCtx: null,
  audioUnlocked: false,
  sharedAudio: null,
  audioDurationCache: new Map(),
  soundToken: 0,
  pendingSoundItem: null,
  ws: null,
  reconnectTimer: null,
  dedupMap: new Map()
};

const activeSynthNodes = new Set();

const $ = (id) => document.getElementById(id);

function normalizeFont(font, fallback = "Itim") {
  return ALLOWED_FONTS.includes(font) ? font : fallback;
}

function hexToRgba(hex, opacityPct) {
  const clean = String(hex || "#17141c").replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 23;
  const g = parseInt(clean.slice(2, 4), 16) || 20;
  const b = parseInt(clean.slice(4, 6), 16) || 28;
  const alpha = Math.max(0, Math.min(1, Number(opacityPct ?? 70) / 100));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getAlertCfg(type) {
  return state.alerts[type] || DEFAULT_ALERTS[type] || DEFAULT_ALERTS.gift;
}

function extractAlertsConfig(payload) {
  const candidates = [
    payload?.settings?.settings?.alerts,
    payload?.settings?.alerts,
    payload?.alerts,
    payload
  ];
  for (const cand of candidates) {
    if (
      cand &&
      typeof cand === "object" &&
      ("gift" in cand || "follow" in cand || "share" in cand || "sub" in cand || "view" in cand)
    ) {
      return cand;
    }
  }
  return null;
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

function getGiftSoundRule(item = {}) {
  if (item?.soundOverride && typeof item.soundOverride === "object") {
    return item.soundOverride;
  }
  const rules = state.giftSoundRules || {};
  const keys = [item?.giftId, item?.giftName]
    .map((v) => String(v || "").trim().toLowerCase())
    .filter(Boolean);
  for (const [k, rule] of Object.entries(rules)) {
    if (!rule || typeof rule !== "object") continue;
    const ruleId = String(rule.giftId ?? k).trim().toLowerCase();
    const ruleName = String(rule.giftName ?? "").trim().toLowerCase();
    if (keys.includes(ruleId) || (ruleName && keys.includes(ruleName))) return rule;
  }
  return null;
}

function resolveSoundSpec(item) {
  const cfg = getAlertCfg(item.type);
  let soundSpec = {
    enabled: cfg.enabled !== false,
    mode: cfg.soundMode || "default",
    volumePct: cfg.soundVolume ?? 80,
    customSoundData: cfg.customSoundData || ""
  };

  if (item.type === "gift") {
    const rule = getGiftSoundRule(item);
    if (rule) {
      const rawVol = Number(rule.volume ?? rule.soundVolume ?? 0.8);
      soundSpec = {
        enabled: rule.enabled !== false && rule.soundEnabled !== false,
        mode: rule.mode || rule.soundMode || "default",
        volumePct: rawVol <= 1 ? rawVol * 100 : rawVol,
        customSoundData: rule.customSoundData || ""
      };
    }
  }
  return soundSpec;
}

function probeAudioDurationMs(dataUrl) {
  const src = String(dataUrl || "").trim();
  if (!src) return Promise.resolve(0);
  if (state.audioDurationCache.has(src)) {
    return Promise.resolve(state.audioDurationCache.get(src));
  }

  return new Promise((resolve) => {
    const probe = new Audio();
    probe.preload = "metadata";
    let settled = false;
    const finish = (ms) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      probe.onloadedmetadata = null;
      probe.onerror = null;
      probe.src = "";
      if (ms > 0) state.audioDurationCache.set(src, ms);
      resolve(ms);
    };
    const timer = setTimeout(() => finish(0), 2500);
    probe.onloadedmetadata = () => {
      const durSec = Number(probe.duration);
      finish(Number.isFinite(durSec) && durSec > 0 ? Math.ceil(durSec * 1000) : 0);
    };
    probe.onerror = () => finish(0);
    probe.src = src;
  });
}

function isDuplicateAlert(ev = {}, mappedType = "follow", user = "", giftName = "", repeatCount = 1, unitCoins = 0) {
  const now = Date.now();
  for (const [k, exp] of state.dedupMap.entries()) {
    if (exp <= now) state.dedupMap.delete(k);
  }

  const rawId = String(ev?.id || ev?.eventId || ev?.msgId || "").trim();
  if (rawId) {
    const idKey = `id:${mappedType}:${rawId}`;
    if (state.dedupMap.has(idKey)) return true;
    state.dedupMap.set(idKey, now + 4000);
  }

  if (mappedType === "gift") {
    const sigKey = `gift:${String(user).trim().toLowerCase()}|${String(giftName).trim().toLowerCase()}|${repeatCount}|${unitCoins}`;
    if (state.dedupMap.has(sigKey)) return true;
    state.dedupMap.set(sigKey, now + 1500);
  }
  return false;
}

function getAudioCtx() {
  if (!state.audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    state.audioCtx = new AudioCtx();
  }
  return state.audioCtx;
}

async function ensureAudioUnlocked() {
  const ctx = getAudioCtx();
  if (!ctx) return null;
  if (ctx.state === "suspended") {
    try {
      await ctx.resume();
    } catch (_) {}
  }
  state.audioUnlocked = ctx.state === "running";
  return ctx;
}

function stopSynthNodes() {
  const ctx = state.audioCtx;
  const now = ctx ? ctx.currentTime : 0;
  for (const entry of Array.from(activeSynthNodes)) {
    activeSynthNodes.delete(entry);
    const { osc, gain, cleanupTimer } = entry;
    if (cleanupTimer) clearTimeout(cleanupTimer);
    try { osc.onended = null; } catch (_) {}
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

function playTone(ctx, { freq, start, duration, type = "sine", volume = 0.2 }) {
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

async function playSynth(mode, volumePct) {
  stopSynthNodes();
  const ctx = await ensureAudioUnlocked();
  if (!ctx || ctx.state !== "running") return { ok: false, durationMs: 0, locked: true };

  const vol = Math.max(0, Math.min(1, Number(volumePct ?? 80) / 100));
  if (vol <= 0) return { ok: true, durationMs: 0 };
  const now = ctx.currentTime;

  if (mode === "fanfare") {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      playTone(ctx, { freq, start: now + i * 0.12, duration: i === 3 ? 0.42 : 0.14, type: "triangle", volume: vol * 0.28 });
    });
    return { ok: true, durationMs: BUILTIN_SOUND_DURATION_MS.fanfare };
  }
  if (mode === "arcade") {
    [587.33, 783.99, 987.77, 1318.51].forEach((freq, i) => {
      playTone(ctx, { freq, start: now + i * 0.08, duration: i === 3 ? 0.22 : 0.08, type: "square", volume: vol * 0.12 });
    });
    return { ok: true, durationMs: BUILTIN_SOUND_DURATION_MS.arcade };
  }
  if (mode === "coin") {
    playTone(ctx, { freq: 987.77, start: now, duration: 0.09, type: "sine", volume: vol * 0.28 });
    playTone(ctx, { freq: 1318.51, start: now + 0.075, duration: 0.38, type: "sine", volume: vol * 0.3 });
    return { ok: true, durationMs: BUILTIN_SOUND_DURATION_MS.coin };
  }
  if (mode === "sparkle") {
    [783.99, 987.77, 1174.66, 1567.98, 1975.53].forEach((freq, i) => {
      playTone(ctx, { freq, start: now + i * 0.05, duration: 0.24 + i * 0.05, type: "sine", volume: vol * 0.18 });
    });
    return { ok: true, durationMs: BUILTIN_SOUND_DURATION_MS.sparkle };
  }
  playTone(ctx, { freq: 880, start: now, duration: 0.35, type: "sine", volume: vol * 0.28 });
  playTone(ctx, { freq: 1318.51, start: now + 0.09, duration: 0.55, type: "sine", volume: vol * 0.22 });
  return { ok: true, durationMs: BUILTIN_SOUND_DURATION_MS.default };
}

function getSharedAudio() {
  if (!state.sharedAudio) {
    state.sharedAudio = new Audio();
    state.sharedAudio.preload = "auto";
  }
  return state.sharedAudio;
}

function stopSharedAudio() {
  state.soundToken += 1;
  stopSynthNodes();
  const audio = state.sharedAudio;
  if (!audio) return;
  try {
    audio.pause();
    audio.onended = null;
    audio.onerror = null;
    audio.onloadedmetadata = null;
    audio.removeAttribute("src");
    audio.load();
  } catch (_) {}
}

async function playSingleSound({ mode = "default", volumePct = 80, customSoundData = "", fallbackMode = "default", token = 0 }) {
  const vol = Math.max(0, Math.min(1, Number(volumePct ?? 80) / 100));
  if (vol <= 0 || token !== state.soundToken) return { ok: true, durationMs: 0 };

  if (mode === "custom" && customSoundData) {
    const audio = getSharedAudio();
    return new Promise((resolve) => {
      let done = false;
      let durationMs = state.audioDurationCache.get(customSoundData) || 0;
      const finish = (result) => {
        if (done) return;
        done = true;
        clearTimeout(guard);
        audio.onended = null;
        audio.onerror = null;
        audio.onloadedmetadata = null;
        resolve(result);
      };
      const guard = setTimeout(() => finish({ ok: true, durationMs }), 120000);
      try {
        if (audio.src !== customSoundData) audio.src = customSoundData;
        audio.currentTime = 0;
        audio.volume = vol;
        audio.onloadedmetadata = () => {
          const d = Number(audio.duration);
          if (Number.isFinite(d) && d > 0) {
            durationMs = Math.ceil(d * 1000);
            state.audioDurationCache.set(customSoundData, durationMs);
          }
        };
        audio.onended = () => {
          const d = Number(audio.duration);
          if (Number.isFinite(d) && d > 0) {
            durationMs = Math.ceil(d * 1000);
            state.audioDurationCache.set(customSoundData, durationMs);
          }
          finish({ ok: true, durationMs });
        };
        audio.onerror = () => finish({ ok: false, durationMs });
        const p = audio.play();
        if (p && typeof p.catch === "function") {
          p.catch((err) => {
            if (err?.name === "NotAllowedError") finish({ ok: false, durationMs, locked: true });
            else finish({ ok: false, durationMs });
          });
        }
      } catch (_) {
        finish({ ok: false, durationMs });
      }
    });
  }

  return playSynth(mode || fallbackMode || "default", volumePct);
}

async function playAlertSoundAndWait(item, soundSpec, { waitForSynth = true } = {}) {
  if (!item || !soundSpec?.enabled) return 0;
  stopSharedAudio();
  const myToken = state.soundToken;

  const repeatCount = item.type === "gift" ? Math.max(1, Number(item.repeatCount || 1)) : 1;
  let totalPlayedMs = 0;

  for (let i = 0; i < repeatCount; i += 1) {
    if (myToken !== state.soundToken) return totalPlayedMs;
    const res = await playSingleSound({
      mode: soundSpec.mode,
      volumePct: soundSpec.volumePct,
      customSoundData: soundSpec.customSoundData,
      fallbackMode: "default",
      token: myToken
    });
    if (res?.locked) {
      state.pendingSoundItem = item;
      return totalPlayedMs;
    }
    if (res?.durationMs > 0) {
      totalPlayedMs += res.durationMs;
      if (soundSpec.mode !== "custom" && waitForSynth) {
        await new Promise((r) => setTimeout(r, res.durationMs));
      }
    }
    if (i < repeatCount - 1 && soundSpec.mode === "custom") {
      totalPlayedMs += 140;
      await new Promise((r) => setTimeout(r, 140));
    }
  }
  return totalPlayedMs;
}

function bindAudioUnlockListeners() {
  const unlock = async () => {
    await ensureAudioUnlocked();
    if (state.pendingSoundItem && state.activeItem) {
      const item = state.pendingSoundItem;
      state.pendingSoundItem = null;
      void playAlertSoundAndWait(item, resolveSoundSpec(item), { waitForSynth: false });
    }
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
}

function applyCardStyle(cfg) {
  const card = $("alertCard");
  if (!card) return;
  const accent = cfg.colorAccent || "#ff5c93";
  const showBorder = cfg.showBorder !== false;
  const fontCss = `"${normalizeFont(cfg.font)}", system-ui, sans-serif`;

  document.body.style.setProperty("--alert-font", fontCss);
  card.style.setProperty("--alert-font", fontCss);
  card.style.setProperty("--alert-title", cfg.colorTitle || accent);
  card.style.setProperty("--alert-name", cfg.colorName || "#ffffff");
  card.style.setProperty("--alert-accent", accent);
  card.style.setProperty("--alert-bg", hexToRgba(cfg.colorBg, cfg.bgOpacity));
  card.style.setProperty("--alert-scale", String((Number(cfg.scale) || 100) / 100));
  card.style.setProperty("--alert-border", showBorder ? `2px solid ${accent}` : "2px solid transparent");
  card.classList.toggle("no-border", !showBorder);
}

function triggerAnim(animKey, direction) {
  const card = $("alertCard");
  if (!card) return;
  const map = direction === "out" ? ANIM_OUT_MAP : ANIM_IN_MAP;
  const cssVar = direction === "out" ? "--alert-anim-out" : "--alert-anim-in";
  const cls = direction === "out" ? "is-exiting" : "is-entering";
  const fallback = direction === "out" ? "alertOutSlideDown" : "alertInPop";

  card.style.animation = "none";
  card.style.setProperty(cssVar, map[animKey] || fallback);
  card.classList.remove("is-hidden", "is-entering", "is-exiting");
  void card.offsetWidth;
  card.style.animation = "";
  card.classList.add(cls);
}

function waitCardExitAnim(card, fallbackMs = 320) {
  if (!card) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      card.removeEventListener("animationend", onEnd);
      resolve();
    };
    const onEnd = (e) => {
      if (e.target === card) done();
    };
    const timer = setTimeout(done, fallbackMs + 120);
    card.addEventListener("animationend", onEnd);
  });
}

function setAvatarDisplay(url, user) {
  const avatarImg = $("alertAvatar");
  const avatarFallback = $("alertAvatarFallback");
  if (!avatarImg || !avatarFallback) return;

  const initial = (String(user || "T").trim()[0] || "T").toUpperCase();
  avatarFallback.textContent = initial;

  const cleanUrl = String(url || "").trim();
  avatarImg.onload = null;
  avatarImg.onerror = null;

  if (!cleanUrl) {
    avatarImg.removeAttribute("src");
    avatarImg.hidden = true;
    avatarFallback.hidden = false;
    return;
  }

  avatarImg.hidden = false;
  avatarFallback.hidden = true;
  avatarImg.onload = () => {
    avatarImg.hidden = false;
    avatarFallback.hidden = true;
  };
  avatarImg.onerror = () => {
    avatarImg.removeAttribute("src");
    avatarImg.hidden = true;
    avatarFallback.hidden = false;
  };
  avatarImg.src = cleanUrl;
}

function renderAlertItem(item) {
  const card = $("alertCard");
  const giftCfg = getAlertCfg("gift");
  const cfg = getAlertCfg(item.type);

  card.dataset.type = item.type;
  applyCardStyle(cfg);

  $("alertTag").textContent = CATEGORY_LABELS[item.type] || "แจ้งเตือน";
  $("alertUser").textContent = item.user || "Viewer";
  $("alertSub").textContent = item.text || "";

  setAvatarDisplay(item.avatar, item.user);

  const coinsEl = $("alertCoins");
  const showCoins = item.type === "gift" && giftCfg.showCoins !== false && Number(item.coins || 0) > 0;
  if (showCoins) {
    coinsEl.textContent = `🪙 ${Number(item.coins).toLocaleString("en-US")} เหรียญ`;
    coinsEl.hidden = false;
  } else {
    coinsEl.textContent = "";
    coinsEl.hidden = true;
  }

  const giftImg = $("alertGiftImg");
  const giftMeta = item.type === "gift" ? findKnownGift({ giftId: item.giftId, giftName: item.giftName }) : null;
  const imgUrl =
    item.type === "gift" && giftCfg.showGiftImage !== false
      ? String(item.giftImage || giftMeta?.image || "").trim()
      : "";

  giftImg.onload = null;
  giftImg.onerror = null;
  if (imgUrl) {
    giftImg.alt = item.giftName || item.text || "gift";
    giftImg.hidden = false;
    giftImg.onerror = () => {
      giftImg.removeAttribute("src");
      giftImg.hidden = true;
    };
    giftImg.src = imgUrl;
  } else {
    giftImg.removeAttribute("src");
    giftImg.hidden = true;
  }

  triggerAnim(cfg.animIn, "in");
}

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
}

async function processAlertQueue() {
  if (state.processing) return;
  state.processing = true;
  const card = $("alertCard");

  try {
    while (state.queue.length > 0) {
      const item = state.queue.shift();
      if (!item) continue;

      state.activeItem = item;
      renderAlertItem(item);

      const cfg = getAlertCfg(item.type);
      const soundSpec = resolveSoundSpec(item);
      const isCustomAudio = soundSpec.enabled && soundSpec.mode === "custom" && Boolean(soundSpec.customSoundData);
      const repeatCount = item.type === "gift" ? Math.max(1, Number(item.repeatCount || 1)) : 1;

      const adminDurationSec = Math.max(1, Math.min(60, Number(item.duration ?? cfg.duration ?? 4)));
      const configuredMs = adminDurationSec * 1000;
      const exitMs = 320;

      if (isCustomAudio) {
        let customTotalMs = 0;
        const singleMs = await probeAudioDurationMs(soundSpec.customSoundData);
        if (singleMs > 0) {
          customTotalMs = singleMs * repeatCount + 140 * Math.max(0, repeatCount - 1);
        }
        const soundPromise = playAlertSoundAndWait(item, soundSpec, { waitForSynth: false });
        const targetTotalMs = Math.max(configuredMs, customTotalMs);
        await Promise.all([waitMs(Math.max(500, targetTotalMs - exitMs)), soundPromise]);
        stopSharedAudio();
      } else {
        // เสียงจากโค้ด: อ้างอิงระยะเวลาแสดงผลจาก Admin เสมอ ไม่รอหรืออ้างอิงความยาวเสียงรอบก่อน
        void playAlertSoundAndWait(item, soundSpec, { waitForSynth: false });
        await waitMs(Math.max(500, configuredMs - exitMs));
        stopSynthNodes();
      }

      triggerAnim(cfg.animOut, "out");
      await waitCardExitAnim(card, exitMs);
      if (card) {
        card.style.animation = "none";
        card.classList.remove("is-entering", "is-exiting");
        card.classList.add("is-hidden");
      }
    }
  } finally {
    stopSharedAudio();
    state.activeItem = null;
    state.pendingSoundItem = null;
    state.processing = false;
    if (card) {
      card.style.animation = "none";
      card.classList.remove("is-entering", "is-exiting");
      card.classList.add("is-hidden");
    }
  }
}

function enqueueAlert(ev) {
  const kind = String(ev?.eventType || ev?.type || "follow").toLowerCase();
  const mappedType =
    kind === "gift"
      ? "gift"
      : kind === "share"
        ? "share"
        : kind === "superfan" || kind === "view"
          ? "view"
          : kind === "subscribe" || kind === "sub"
            ? "sub"
            : "follow";

  const cfg = getAlertCfg(mappedType);
  if (cfg.enabled === false) return;

  const repeatCount = Math.max(1, Number(ev?.repeatCount || 1));
  const giftMeta =
    mappedType === "gift" ? findKnownGift({ giftId: ev?.giftId, giftName: ev?.giftName }) : null;
  const giftName = giftMeta?.name || ev?.giftName || "Gift";
  const unitCoins = Number(ev?.coins || giftMeta?.coins || 0);
  const user = ev?.nickname || ev?.uniqueId || ev?.user || "Viewer";

  if (isDuplicateAlert(ev, mappedType, user, giftName, repeatCount, unitCoins)) {
    return;
  }

  const text =
    mappedType === "gift"
      ? `ส่ง ${giftName} x${repeatCount}`
      : ev?.text ||
        (mappedType === "follow"
          ? "เริ่มติดตามช่อง"
          : mappedType === "share"
            ? "แชร์ไลฟ์แล้ว"
            : mappedType === "view"
              ? "แฟนตัวยงเข้าชม"
              : "สมัครสมาชิกแล้ว");

  state.queue.push({
    id: ev?.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: mappedType,
    user,
    text,
    avatar: ev?.profilePictureUrl || ev?.avatar || "",
    giftId: giftMeta?.id || ev?.giftId || "",
    giftName,
    giftImage: ev?.giftImage || giftMeta?.image || "",
    coins: mappedType === "gift" ? unitCoins * repeatCount : 0,
    repeatCount,
    soundOverride: ev?.soundOverride || null,
    duration: cfg.duration ?? 4
  });

  void processAlertQueue();
}

function applySettingsPayload(payload) {
  const alertsSrc = extractAlertsConfig(payload);
  if (!alertsSrc) return;
  const next = structuredClone(DEFAULT_ALERTS);
  for (const [k, v] of Object.entries(alertsSrc)) {
    if (next[k] && v && typeof v === "object") {
      next[k] = { ...next[k], ...v };
    }
  }
  state.alerts = next;
  if (state.activeItem) {
    applyCardStyle(getAlertCfg(state.activeItem.type));
  }
}

async function loadInitialData() {
  if (!overlayKey) return;
  try {
    const [setRes, giftRes] = await Promise.all([
      fetch(`/api/settings/public?key=${encodeURIComponent(overlayKey)}`, { cache: "no-store" }),
      fetch(`/api/gifts/public?key=${encodeURIComponent(overlayKey)}`, { cache: "no-store" })
    ]);
    if (setRes.ok) applySettingsPayload(await setRes.json());
    if (giftRes.ok) {
      const gData = await giftRes.json();
      state.knownGifts = Array.isArray(gData.knownGifts) ? gData.knownGifts : [];
      state.giftSoundRules =
        gData.giftSoundRules && typeof gData.giftSoundRules === "object" ? gData.giftSoundRules : {};
    }
  } catch (_) {}
}

function connectWs() {
  if (!overlayKey) return;
  clearTimeout(state.reconnectTimer);
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const url = `${proto}//${window.location.host}/?key=${encodeURIComponent(overlayKey)}`;
  const ws = new WebSocket(url);
  state.ws = ws;

  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(String(ev.data));
      if (msg?.type === "settingsUpdated") applySettingsPayload(msg);
      if (msg?.type === "alertEvent" && msg.eventData) enqueueAlert(msg.eventData);
    } catch (_) {}
  };

  ws.onclose = () => {
    if (state.ws === ws) state.ws = null;
    state.reconnectTimer = setTimeout(connectWs, 3000);
  };
}

window.__testOverlayAlert = (ev = {}) => {
  void ensureAudioUnlocked();
  enqueueAlert({
    eventType: "gift",
    nickname: "Test_User",
    giftName: "Rose",
    repeatCount: 1,
    coins: 5,
    ...ev
  });
};

(async () => {
  bindAudioUnlockListeners();
  await loadInitialData();
  connectWs();
  if (isPreviewMode && !state.queue.length) {
    enqueueAlert({
      eventType: "gift",
      nickname: "ผู้ชมตัวอย่าง",
      giftName: "Rose",
      repeatCount: 2,
      coins: 10
    });
  }
})();