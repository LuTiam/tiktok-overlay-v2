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

const ALLOWED_FRAMES = ["shape-card", "shape-pill", "shape-square"];
const ALLOWED_THEMES = ["theme-sakura", "theme-dark", "theme-pastel", "theme-gold"];
const ALLOWED_SIZES = ["size-small", "size-medium", "size-large"];
const STICKER_X_OFFSET_RATIO = 0.07;
const STICKER_Y_OFFSET_RATIO = 0.28;

const DEFAULT_TIMER_CFG = {
  seconds: 600,
  topLabel: "พักแป๊บนึงน้าา ~",
  subLabel: "หมดเวลาแล้วน้าา!",
  frame: "shape-card",
  theme: "theme-sakura",
  size: "size-large",
  font: "Kanit",
  smallFontScale: 100,
  digitScale: 100,
  bgOpacity: 88,
  bgColor: "",
  borderColor: "",
  textColor: "#ffffff",
  stickers: []
};

const params = new URLSearchParams(window.location.search);
const overlayKey = (params.get("key") || "").trim();

const state = {
  cfg: { ...DEFAULT_TIMER_CFG },
  seconds: 600,
  running: false,
  endAtMs: null,
  lastTimerSyncAt: 0,
  intervalId: null,
  rafId: null,
  feedbackTimerId: null,
  ws: null,
  reconnectTimer: null,
  resizeObserver: null,
  lastAppliedStyleKey: "",
  lastRenderedClock: ""
};

const $ = (id) => document.getElementById(id);

function normalizeFont(font) {
  return ALLOWED_FONTS.includes(font) ? font : "Kanit";
}

function normalizeFrame(frame) {
  if (ALLOWED_FRAMES.includes(frame)) return frame;
  if (frame === "pill") return "shape-pill";
  if (frame === "square") return "shape-square";
  return "shape-card";
}

function normalizeTheme(theme) {
  if (ALLOWED_THEMES.includes(theme)) return theme;
  const clean = String(theme || "").replace(/^theme-/, "");
  const mapped = `theme-${clean}`;
  return ALLOWED_THEMES.includes(mapped) ? mapped : "theme-sakura";
}

function normalizeSize(size) {
  if (ALLOWED_SIZES.includes(size)) return size;
  if (size === "sm" || size === "small") return "size-small";
  if (size === "md" || size === "medium") return "size-medium";
  if (size === "lg" || size === "large") return "size-large";
  return "size-large";
}

function parseFiniteNumber(val, fallback = NaN) {
  if (typeof val === "number") return Number.isFinite(val) ? val : fallback;
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val.replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function hexToRgbTuple(hex) {
  const clean = String(hex || "").trim().replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16)
  ];
}

function formatClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = String(Math.floor(s / 3600)).padStart(2, "0");
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const r = String(s % 60).padStart(2, "0");
  return `${h}:${m}:${r}`;
}

function triggerTimerFeedback(type) {
  const card = $("timerCard");
  if (!card) return;
  clearTimeout(state.feedbackTimerId);
  card.classList.remove("is-time-add", "is-time-sub");
  void card.offsetWidth;
  if (type === "add") card.classList.add("is-time-add");
  if (type === "sub") card.classList.add("is-time-sub");
  state.feedbackTimerId = setTimeout(() => {
    card.classList.remove("is-time-add", "is-time-sub");
  }, 480);
}

function extractTimerConfig(payload) {
  const candidates = [
    payload?.settings?.settings?.timer,
    payload?.settings?.timer,
    payload?.timer,
    payload?.settings,
    payload
  ];
  for (const cand of candidates) {
    if (
      cand &&
      typeof cand === "object" &&
      ("seconds" in cand ||
        "durationSec" in cand ||
        "topLabel" in cand ||
        "label" in cand ||
        "frame" in cand ||
        "shape" in cand ||
        "stickers" in cand)
    ) {
      return cand;
    }
  }
  return {};
}

function unwrapTimerPayload(msg) {
  if (!msg || typeof msg !== "object") return null;
  const type = String(msg.type || msg.event || "");
  if (
    type === "timerSync" ||
    type === "timerState" ||
    type === "timerUpdate" ||
    type === "timerTick" ||
    type === "timer"
  ) {
    return {
      source: "sync",
      timer: msg.timer || msg.state || msg.data || msg.payload || msg
    };
  }
  if (type === "settingsUpdated") {
    return {
      source: "settings",
      timer: extractTimerConfig(msg)
    };
  }
  return null;
}

function getStickerKey(st, idx) {
  const id = String(st?.id || "").trim();
  if (id) return id;
  const src = String(st?.src || st?.dataUrl || st?.image || "").slice(0, 48);
  return `sticker-${idx}-${src}`;
}

function renderStickers(stickers) {
  const layer = $("timerStickerLayer");
  const card = $("timerCard");
  if (!layer) return;

  const list = Array.isArray(stickers) ? stickers : [];
  const total = list.length;
  const cardRect = card ? card.getBoundingClientRect() : null;
  const layerRect = layer.getBoundingClientRect();

  const hasCardRect = Boolean(cardRect && cardRect.width > 0 && cardRect.height > 0);
  const cardLeft = hasCardRect ? cardRect.left - layerRect.left : 96;
  const cardTop = hasCardRect ? cardRect.top - layerRect.top : 96;
  const cardW = hasCardRect ? cardRect.width : 280;
  const cardH = hasCardRect ? cardRect.height : 120;

  const existingNodes = new Map();
  Array.from(layer.querySelectorAll(".timer-sticker[data-sticker-key]")).forEach((el) => {
    existingNodes.set(el.dataset.stickerKey, el);
  });

  const activeKeys = new Set();

  list.forEach((st, idx) => {
    const src = String(st?.src || st?.dataUrl || st?.image || "").trim();
    if (!src) return;

    const key = getStickerKey(st, idx);
    activeKeys.add(key);

    const rx = parseFiniteNumber(st.rx, NaN);
    const ry = parseFiniteNumber(st.ry, NaN);
    const refW = parseFiniteNumber(st.refWidth ?? st.stageWidth, 0);
    const refH = parseFiniteNumber(st.refHeight ?? st.stageHeight, 0);
    const rawX = parseFiniteNumber(st.x, 0);
    const rawY = parseFiniteNumber(st.y, 0);

    let x = rawX;
    let y = rawY;
    let widthRatio = 1;

    if (Number.isFinite(rx) && Number.isFinite(ry) && hasCardRect) {
      x = cardLeft + (rx + STICKER_X_OFFSET_RATIO) * cardW;
      y = cardTop + (ry + STICKER_Y_OFFSET_RATIO) * cardH;
      if (refW > 0) widthRatio = cardW / refW;
    } else if (refW > 0 && refH > 0 && hasCardRect) {
      x = cardLeft + (rawX / refW + STICKER_X_OFFSET_RATIO) * cardW;
      y = cardTop + (rawY / refH) * cardH + STICKER_Y_OFFSET_RATIO * cardH;
      widthRatio = cardW / refW;
    } else if (hasCardRect) {
      x = rawX + STICKER_X_OFFSET_RATIO * cardW;
      y = rawY + STICKER_Y_OFFSET_RATIO * cardH;
    }

    const baseScale = Math.max(0.25, Math.min(3, parseFiniteNumber(st.scale, 1)));
    const finalScale = Math.max(0.2, Math.min(4, baseScale * widthRatio));
    const rotate = parseFiniteNumber(st.rotate, 0);
    const zIndex = String(total - idx + 5);
    const delaySec = `${((idx % 6) * 0.35).toFixed(2)}s`;
    const transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) rotate(${rotate}deg) scale(${finalScale.toFixed(4)})`;

    let el = existingNodes.get(key);
    if (!el) {
      el = document.createElement("span");
      el.className = "timer-sticker";
      el.dataset.stickerKey = key;

      const img = document.createElement("img");
      img.className = "timer-sticker-motion";
      img.alt = String(st.name || `sticker-${idx + 1}`);
      img.src = src;
      img.style.animationDelay = delaySec;
      el.appendChild(img);
      layer.appendChild(el);
    } else {
      const img = el.querySelector(".timer-sticker-motion");
      if (img) {
        if (img.getAttribute("src") !== src) img.src = src;
        if (img.style.animationDelay !== delaySec) img.style.animationDelay = delaySec;
      }
    }

    if (el.style.zIndex !== zIndex) el.style.zIndex = zIndex;
    if (el.style.transform !== transform) el.style.transform = transform;
  });

  existingNodes.forEach((el, key) => {
    if (!activeKeys.has(key)) el.remove();
  });
}

function scheduleStickerRender() {
  if (state.rafId) cancelAnimationFrame(state.rafId);
  state.rafId = requestAnimationFrame(() => {
    state.rafId = null;
    renderStickers(state.cfg.stickers);
  });
}

function syncRemainingFromClock() {
  if (!state.running || !state.endAtMs) return false;
  const rem = Math.max(0, Math.ceil((state.endAtMs - Date.now()) / 1000));
  const changed = rem !== state.seconds;
  state.seconds = rem;
  if (rem <= 0) {
    state.running = false;
    state.endAtMs = null;
    clearInterval(state.intervalId);
    state.intervalId = null;
    return true;
  }
  return changed;
}

function renderTimer({ forceStickers = false } = {}) {
  const cfg = state.cfg;
  const card = $("timerCard");
  const topEl = $("timerTop");
  const displayEl = $("timerDisplay");
  const subEl = $("timerSub");

  const frame = normalizeFrame(cfg.frame ?? cfg.shape);
  const theme = normalizeTheme(cfg.theme);
  const size = normalizeSize(cfg.size);
  const fontCss = `"${normalizeFont(cfg.font)}", system-ui, sans-serif`;
  const textHex = cfg.textColor || cfg.colorText || "#ffffff";
  const bgHex = cfg.bgColor || cfg.cardBg || cfg.colorBg || cfg.colorCardBg || "";
  const borderHex = cfg.borderColor || cfg.colorBorder || "";
  const bgAlpha = String(Math.max(0, Math.min(1, parseFiniteNumber(cfg.bgOpacity, 88) / 100)));
  const smallScale = String(parseFiniteNumber(cfg.smallFontScale ?? cfg.fontScale, 100) / 100);
  const digitScale = String(parseFiniteNumber(cfg.digitScale ?? cfg.digitFontScale, 100) / 100);
  const shouldRun = Boolean(state.running && state.seconds > 0);
  const shouldExpire = state.seconds <= 0 && !state.running;

  const styleKey = [
    frame, theme, size, fontCss, textHex, bgHex, borderHex,
    bgAlpha, smallScale, digitScale, shouldRun ? 1 : 0, shouldExpire ? 1 : 0
  ].join("|");

  if (styleKey !== state.lastAppliedStyleKey) {
    state.lastAppliedStyleKey = styleKey;

    if (document.body.style.getPropertyValue("--timer-font") !== fontCss) {
      document.body.style.setProperty("--timer-font", fontCss);
    }

    if (card) {
      const desiredClasses = ["timer-card", frame, theme, size];
      for (const cls of [...ALLOWED_FRAMES, ...ALLOWED_THEMES, ...ALLOWED_SIZES]) {
        if (!desiredClasses.includes(cls) && card.classList.contains(cls)) {
          card.classList.remove(cls);
        }
      }
      for (const cls of desiredClasses) {
        if (!card.classList.contains(cls)) card.classList.add(cls);
      }

      if (card.classList.contains("is-running") !== shouldRun) {
        card.classList.toggle("is-running", shouldRun);
      }
      if (card.classList.contains("is-time-expired") !== shouldExpire) {
        card.classList.toggle("is-time-expired", shouldExpire);
      }

      card.style.setProperty("--timer-font", fontCss);
      card.style.setProperty("--timer-text-color", textHex);
      card.style.setProperty("--timer-bg-alpha", bgAlpha);
      card.style.setProperty("--timer-small-scale", smallScale);
      card.style.setProperty("--timer-digit-scale", digitScale);

      const rgb = hexToRgbTuple(bgHex);
      if (rgb) {
        card.style.setProperty("--timer-bg-rgb", `${rgb[0]}, ${rgb[1]}, ${rgb[2]}`);
      } else {
        card.style.removeProperty("--timer-bg-rgb");
      }

      if (borderHex) {
        card.style.setProperty("--timer-border-color", borderHex);
      } else {
        card.style.removeProperty("--timer-border-color");
      }
    }
  }

  const topText = String(cfg.topLabel ?? cfg.label ?? "");
  const subText = String(cfg.subLabel ?? cfg.subText ?? "หมดเวลาแล้วน้าา!");
  const clockText = formatClock(state.seconds);

  if (topEl && topEl.textContent !== topText) topEl.textContent = topText;
  if (displayEl && clockText !== state.lastRenderedClock) {
    state.lastRenderedClock = clockText;
    displayEl.textContent = clockText;
  }
  if (subEl) {
    if (subEl.textContent !== subText) subEl.textContent = subText;
    const hideSub = state.seconds > 0;
    if (subEl.hidden !== hideSub) subEl.hidden = hideSub;
  }

  if (forceStickers || styleKey !== state.lastAppliedStyleKey) {
    scheduleStickerRender();
  }
}

function startCountdown() {
  clearInterval(state.intervalId);
  state.intervalId = null;
  if (!state.running) {
    state.endAtMs = null;
    return;
  }

  if (!state.endAtMs) {
    state.endAtMs = Date.now() + Math.max(0, state.seconds) * 1000;
  }

  state.intervalId = setInterval(() => {
    const changed = syncRemainingFromClock();
    if (changed) renderTimer();
  }, 250);
}

function applyTimerState(timerCfg, rootTheme, source = "settings") {
  if (!timerCfg || typeof timerCfg !== "object") return;

  const prevSeconds = state.seconds;
  const prevRunning = state.running;
  const prevStickersJson = JSON.stringify(state.cfg.stickers || []);

  state.cfg = {
    ...DEFAULT_TIMER_CFG,
    ...state.cfg,
    ...timerCfg,
    theme: timerCfg.theme || rootTheme || state.cfg.theme || DEFAULT_TIMER_CFG.theme,
    stickers: Array.isArray(timerCfg.stickers) ? timerCfg.stickers : state.cfg.stickers
  };

  const nextStickersJson = JSON.stringify(state.cfg.stickers || []);
  const stickersChanged = nextStickersJson !== prevStickersJson;

  const hasRuntimeFields =
    "running" in timerCfg ||
    "isRunning" in timerCfg ||
    "endAt" in timerCfg ||
    "endAtMs" in timerCfg ||
    "remainingSeconds" in timerCfg ||
    "remaining" in timerCfg;

  if (source !== "sync" && state.lastTimerSyncAt > 0 && !hasRuntimeFields) {
    renderTimer({ forceStickers: stickersChanged });
    return;
  }

  if (source === "settings" && state.running && state.endAtMs && !hasRuntimeFields) {
    renderTimer({ forceStickers: stickersChanged });
    return;
  }

  const rawSec = parseFiniteNumber(
    timerCfg.remainingSeconds ??
      timerCfg.remaining ??
      timerCfg.seconds ??
      timerCfg.durationSec,
    NaN
  );
  if (Number.isFinite(rawSec)) {
    state.seconds = Math.max(0, Math.floor(rawSec));
  }

  const rawEndAt = parseFiniteNumber(
    timerCfg.endAt ?? timerCfg.endAtMs ?? timerCfg.targetTime,
    NaN
  );
  const runningFlag =
    typeof timerCfg.running === "boolean"
      ? timerCfg.running
      : typeof timerCfg.isRunning === "boolean"
        ? timerCfg.isRunning
        : null;

  if (source === "sync") {
    state.lastTimerSyncAt = Date.now();
  }

  if (Number.isFinite(rawEndAt) && rawEndAt > 0) {
    state.endAtMs = rawEndAt;
    state.running = runningFlag !== null ? runningFlag : rawEndAt > Date.now();
  } else if (runningFlag !== null) {
    state.running = runningFlag;
    state.endAtMs = runningFlag ? Date.now() + state.seconds * 1000 : null;
  }

  startCountdown();
  syncRemainingFromClock();

  if (source === "sync") {
    const diff = state.seconds - prevSeconds;
    const isPausedStepJump = !state.running && !prevRunning;
    if (isPausedStepJump && diff > 0) triggerTimerFeedback("add");
    else if (isPausedStepJump && diff < 0) triggerTimerFeedback("sub");
  }

  renderTimer({ forceStickers: stickersChanged });
}

function applySettingsPayload(payload, source = "settings") {
  const timerCfg = extractTimerConfig(payload);
  const rootTheme = payload?.settings?.theme || payload?.theme;
  applyTimerState(timerCfg, rootTheme, source);
}

async function loadInitialSettings() {
  if (!overlayKey) return;
  try {
    const res = await fetch(`/api/settings/public?key=${encodeURIComponent(overlayKey)}`, {
      cache: "no-store"
    });
    if (!res.ok) return;
    applySettingsPayload(await res.json(), "initial");
  } catch (_) {}
}

function connectWs() {
  if (!overlayKey) return;
  clearTimeout(state.reconnectTimer);
  if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const url = `${proto}//${window.location.host}/?key=${encodeURIComponent(overlayKey)}`;
  const ws = new WebSocket(url);
  state.ws = ws;

  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(String(ev.data));
      const unwrapped = unwrapTimerPayload(msg);
      if (unwrapped) {
        applyTimerState(unwrapped.timer, msg?.settings?.theme || msg?.theme, unwrapped.source);
      }
    } catch (_) {}
  };

  ws.onclose = () => {
    if (state.ws === ws) state.ws = null;
    state.reconnectTimer = setTimeout(connectWs, 3000);
  };
}

function bindLayoutObservers() {
  const card = $("timerCard");
  if (typeof ResizeObserver !== "undefined" && card) {
    state.resizeObserver = new ResizeObserver(() => {
      scheduleStickerRender();
    });
    state.resizeObserver.observe(card);
  }
  if (document.fonts && typeof document.fonts.ready?.then === "function") {
    document.fonts.ready.then(() => scheduleStickerRender()).catch(() => {});
  }
}

window.addEventListener("resize", scheduleStickerRender);
window.addEventListener("beforeunload", () => {
  clearTimeout(state.reconnectTimer);
  clearTimeout(state.feedbackTimerId);
  clearInterval(state.intervalId);
  if (state.rafId) cancelAnimationFrame(state.rafId);
  if (state.resizeObserver) {
    try {
      state.resizeObserver.disconnect();
    } catch (_) {}
  }
  if (state.ws) {
    try {
      state.ws.close();
    } catch (_) {}
  }
});

(async () => {
  bindLayoutObservers();
  renderTimer({ forceStickers: true });
  await loadInitialSettings();
  connectWs();
  scheduleStickerRender();
})();