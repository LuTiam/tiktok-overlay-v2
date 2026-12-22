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

const DEFAULT_COIN_CFG = {
  layout: "glass",
  topCount: 3,
  title: "อันดับเหรียญ",
  titleAlign: "center",
  font: "Kanit",
  colorTitle: "#ffffff",
  colorNumber: "#fbbf24",
  colorName: "#ffffff",
  colorAccent: "#f59e0b",
  colorCardBg: "#17141c",
  bgOpacity: 0,
  scale: 100,
  showBorder: true
};

const DEFAULT_COMBO_CFG = {
  enabled: false,
  mode: "cycle",
  intervalSec: 8,
  title: "รวมพลังกดใจ & เหรียญ"
};

const DEMO_COIN_ROWS = [
  { key: "demo_c1", name: "สายเปย์ตัวอย่าง 1", val: 5200, avatar: "" },
  { key: "demo_c2", name: "สายเปย์ตัวอย่าง 2", val: 2400, avatar: "" },
  { key: "demo_c3", name: "สายเปย์ตัวอย่าง 3", val: 990, avatar: "" }
];

const params = new URLSearchParams(window.location.search);
const overlayKey = (params.get("key") || "").trim();
const isPreviewMode = params.get("preview") === "1" || params.get("demo") === "1";

const state = {
  coinCfg: { ...DEFAULT_COIN_CFG },
  comboCfg: { ...DEFAULT_COMBO_CFG },
  syncSharedStyle: true,
  likeStyle: null,
  activeView: "coin",
  coinRows: [],
  likeRows: [],
  bumpedKeys: new Map(),
  ws: null,
  reconnectTimer: null,
  comboTimer: null
};

const $ = (id) => document.getElementById(id);

function normalizeFont(font) {
  return ALLOWED_FONTS.includes(font) ? font : "Kanit";
}

function normalizeLayout(layout) {
  if (layout === "wings") return "triangle";
  if (layout === "slide") return "capsule";
  return ["glass", "capsule", "triangle"].includes(layout) ? layout : "glass";
}

function normalizeAlign(align) {
  return ["left", "center", "right"].includes(align) ? align : "center";
}

function hexToRgba(hex, opacityPct) {
  const clean = String(hex || "#17141c").replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 23;
  const g = parseInt(clean.slice(2, 4), 16) || 20;
  const b = parseInt(clean.slice(4, 6), 16) || 28;
  const alpha = Math.max(0, Math.min(1, Number(opacityPct ?? 0) / 100));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function parseNum(val) {
  return Number(String(val ?? 0).replace(/[^\d.-]/g, "")) || 0;
}

function extractEngagement(payload) {
  const candidates = [
    payload?.settings?.settings?.engagement,
    payload?.settings?.engagement,
    payload?.engagement,
    payload
  ];
  for (const cand of candidates) {
    if (cand && typeof cand === "object" && ("like" in cand || "coin" in cand || "combo" in cand)) {
      return cand;
    }
  }
  return {};
}

function getEffectiveConfig() {
  const base = { ...DEFAULT_COIN_CFG, ...state.coinCfg };
  if (state.syncSharedStyle && state.likeStyle && typeof state.likeStyle === "object") {
    return {
      ...base,
      layout: state.likeStyle.layout ?? base.layout,
      font: state.likeStyle.font ?? base.font,
      colorTitle: state.likeStyle.colorTitle ?? base.colorTitle,
      colorCardBg: state.likeStyle.colorCardBg ?? base.colorCardBg,
      bgOpacity: state.likeStyle.bgOpacity ?? base.bgOpacity,
      scale: state.likeStyle.scale ?? base.scale,
      showBorder: state.likeStyle.showBorder ?? base.showBorder,
      titleAlign: state.likeStyle.titleAlign ?? base.titleAlign
    };
  }
  return base;
}

function applyConfig() {
  const board = $("coinBoard");
  const titleEl = $("coinTitle");
  if (!board || !titleEl) return;

  const cfg = getEffectiveConfig();
  const layout = normalizeLayout(cfg.layout);
  const align = normalizeAlign(cfg.titleAlign);
  const showBorder = cfg.showBorder !== false;
  const fontCss = `"${normalizeFont(cfg.font)}", system-ui, sans-serif`;
  const accent =
    state.activeView === "like"
      ? state.likeStyle?.colorAccent || "#ff5c93"
      : cfg.colorAccent || "#f59e0b";
  const titleColor =
    state.activeView === "like"
      ? state.likeStyle?.colorTitle || state.likeStyle?.colorName || cfg.colorTitle || "#ffffff"
      : cfg.colorTitle || cfg.colorName || "#ffffff";

  board.dataset.layout = layout;
  board.dataset.mode = state.activeView;
  board.classList.toggle("no-border", !showBorder);

  document.body.style.setProperty("--overlay-font", fontCss);
  board.style.setProperty("--overlay-font", fontCss);
  board.style.setProperty("--overlay-title", titleColor);
  board.style.setProperty(
    "--overlay-number",
    state.activeView === "like"
      ? state.likeStyle?.colorNumber || "#ff5c93"
      : cfg.colorNumber || "#fbbf24"
  );
  board.style.setProperty("--overlay-name", cfg.colorName || "#ffffff");
  board.style.setProperty("--overlay-accent", accent);
  board.style.setProperty("--overlay-bg", hexToRgba(cfg.colorCardBg, cfg.bgOpacity));
  board.style.setProperty("--overlay-scale", String((Number(cfg.scale) || 100) / 100));
  board.style.setProperty(
    "--overlay-border",
    showBorder ? `1px solid ${accent}` : "1px solid transparent"
  );

  if (state.activeView === "like") {
    titleEl.textContent = state.likeStyle?.title || "อันดับกดใจ";
  } else if (state.activeView === "combo") {
    titleEl.textContent = state.comboCfg.title || "รวมพลังกดใจ & เหรียญ";
  } else {
    titleEl.textContent = cfg.title || "อันดับเหรียญ";
  }

  titleEl.style.textAlign = align;
  titleEl.style.justifyContent =
    align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center";
}

function formatRank(idx) {
  if (idx === 0) return { label: "🥇", isMedal: true };
  if (idx === 1) return { label: "🥈", isMedal: true };
  if (idx === 2) return { label: "🥉", isMedal: true };
  return { label: `#${idx + 1}`, isMedal: false };
}

function renderAvatar(row) {
  const src = String(row.avatar || "").trim();
  const initial = escapeHtml((String(row.name || "?").trim()[0] || "?").toUpperCase());
  if (!src) {
    return `<span class="coin-avatar-fallback" aria-hidden="true">${initial}</span>`;
  }
  return `<img class="coin-avatar" src="${escapeHtml(src)}" alt="${escapeHtml(row.name)}" loading="lazy" onerror="this.outerHTML='<span class=\\'coin-avatar-fallback\\'>${initial}</span>'" />`;
}

function buildCombinedRows() {
  const map = new Map();
  for (const r of state.coinRows) {
    const prev = map.get(r.key) || { key: r.key, name: r.name, avatar: r.avatar, coins: 0, likes: 0 };
    prev.coins = Math.max(prev.coins, parseNum(r.val));
    prev.name = r.name || prev.name;
    prev.avatar = r.avatar || prev.avatar;
    map.set(r.key, prev);
  }
  for (const r of state.likeRows) {
    const prev = map.get(r.key) || { key: r.key, name: r.name, avatar: r.avatar, coins: 0, likes: 0 };
    prev.likes = Math.max(prev.likes, parseNum(r.val));
    prev.name = r.name || prev.name;
    prev.avatar = r.avatar || prev.avatar;
    map.set(r.key, prev);
  }
  return Array.from(map.values())
    .map((item) => ({
      ...item,
      val: item.coins * 10 + item.likes,
      suffix: `${item.coins.toLocaleString("en-US")} 🪙`
    }))
    .sort((a, b) => b.val - a.val);
}

function getActiveRows() {
  if (state.activeView === "like") {
    return state.likeRows.map((r) => ({
      ...r,
      suffix: `${parseNum(r.val).toLocaleString("en-US")} ❤️`
    }));
  }
  if (state.activeView === "combo") {
    return buildCombinedRows();
  }
  return state.coinRows.map((r) => ({
    ...r,
    suffix: `${parseNum(r.val).toLocaleString("en-US")} 🪙`
  }));
}

function renderBoard() {
  const listEl = $("coinList");
  if (!listEl) return;

  const cfg = getEffectiveConfig();
  const topCount = Math.max(1, Math.min(20, Number(cfg.topCount || 3)));
  const now = Date.now();
  for (const [k, exp] of state.bumpedKeys.entries()) {
    if (exp <= now) state.bumpedKeys.delete(k);
  }

  let rows = getActiveRows();
  if (!rows.length && isPreviewMode && state.activeView === "coin") {
    rows = DEMO_COIN_ROWS.map((r) => ({
      ...r,
      suffix: `${parseNum(r.val).toLocaleString("en-US")} 🪙`
    }));
  }

  const sliced = rows.slice(0, topCount);
  if (!sliced.length) {
    listEl.innerHTML = `<li class="coin-empty">ยังไม่มีข้อมูลเหรียญ</li>`;
    return;
  }

  listEl.innerHTML = sliced
    .map((row, idx) => {
      const rank = formatRank(idx);
      const isBump = (state.bumpedKeys.get(row.key) || 0) > now;
      return `
        <li class="coin-row${isBump ? " is-bump" : ""}" data-key="${escapeHtml(row.key)}">
          <span class="coin-left">
            <span class="coin-rank ${rank.isMedal ? "medal" : ""}">${rank.label}</span>
            ${renderAvatar(row)}
            <span class="coin-name">${escapeHtml(row.name)}</span>
          </span>
          <span class="coin-val">${escapeHtml(row.suffix)}</span>
        </li>
      `;
    })
    .join("");
}

function mapLeaderboard(list, field) {
  return (Array.isArray(list) ? list : []).map((item, idx) => {
    const name = String(item?.nickname || item?.user || item?.uniqueId || `ผู้ชม ${idx + 1}`);
    const key = String(item?.userId || item?.uniqueId || item?.user || name).trim().toLowerCase();
    return {
      key,
      name,
      val: Number(item?.[field] ?? item?.coins ?? item?.count ?? 0),
      avatar: String(item?.profilePictureUrl || item?.avatar || "")
    };
  });
}

function setupComboTimer() {
  clearInterval(state.comboTimer);
  state.comboTimer = null;

  if (!state.comboCfg.enabled) {
    state.activeView = "coin";
    applyConfig();
    return;
  }
  if (state.comboCfg.mode === "combined") {
    state.activeView = "combo";
    applyConfig();
    return;
  }

  const intervalMs = Math.max(3, Number(state.comboCfg.intervalSec || 8)) * 1000;
  state.activeView = "coin";
  applyConfig();

  state.comboTimer = setInterval(() => {
    state.activeView = state.activeView === "coin" ? "like" : "coin";
    applyConfig();
    renderBoard();
  }, intervalMs);
}

function applySettingsPayload(payload) {
  const eng = extractEngagement(payload);
  state.syncSharedStyle = Boolean(eng.syncSharedStyle ?? true);
  state.likeStyle = eng.like && typeof eng.like === "object" ? eng.like : null;
  state.coinCfg = {
    ...DEFAULT_COIN_CFG,
    ...(eng.coin && typeof eng.coin === "object" ? eng.coin : {})
  };
  state.comboCfg = {
    ...DEFAULT_COMBO_CFG,
    ...(eng.combo && typeof eng.combo === "object" ? eng.combo : {})
  };

  setupComboTimer();
  renderBoard();
}

async function loadInitialSettings() {
  if (!overlayKey) return;
  try {
    const res = await fetch(`/api/settings/public?key=${encodeURIComponent(overlayKey)}`, {
      cache: "no-store"
    });
    if (!res.ok) return;
    applySettingsPayload(await res.json());
  } catch (_) {}
}

function handleWsMessage(payload) {
  if (!payload || typeof payload !== "object") return;

  if (payload.type === "settingsUpdated") {
    applySettingsPayload(payload);
    return;
  }
  if (payload.type === "resetGifts") {
    state.coinRows = [];
    state.bumpedKeys.clear();
    renderBoard();
    return;
  }
  if (payload.type === "resetLikes") {
    state.likeRows = [];
    renderBoard();
    return;
  }

  const now = Date.now();
  let changed = false;

  if (Array.isArray(payload.topGifters)) {
    const prevMap = new Map(state.coinRows.map((r) => [r.key, r.val]));
    const nextRows = mapLeaderboard(payload.topGifters, "coins");
    for (const r of nextRows) {
      if (r.val > (prevMap.get(r.key) ?? 0)) {
        state.bumpedKeys.set(r.key, now + 900);
      }
    }
    state.coinRows = nextRows;
    changed = true;
  }

  if (Array.isArray(payload.topLikers)) {
    state.likeRows = mapLeaderboard(payload.topLikers, "count");
    changed = true;
  }

  if (changed && (payload.type === "state" || payload.type === "leaderboard")) {
    renderBoard();
  }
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
      handleWsMessage(JSON.parse(String(ev.data)));
    } catch (_) {}
  };

  ws.onclose = () => {
    if (state.ws === ws) state.ws = null;
    state.reconnectTimer = setTimeout(connectWs, 3000);
  };
}

(async () => {
  applyConfig();
  renderBoard();
  await loadInitialSettings();
  connectWs();
})();