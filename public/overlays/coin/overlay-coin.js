const ALLOWED_FONTS = [
  "Kanit", "Itim", "Prompt", "Sarabun", "Mali",
  "Sriracha", "Pattaya", "Noto Sans Thai", "Chakra Petch", "system-ui"
];

const DEFAULT_ENGAGEMENT = {
  syncSharedStyle: true,
  combo: { enabled: false, anim: "slide", intervalSec: 6, layoutBg: true },
  like: {
    layout: "glass", topCount: 3, title: "อันดับกดใจ", titleAlign: "center", font: "Kanit",
    colorTitle: "#ffffff", colorNumber: "#ff5c93", colorName: "#ffffff", colorAccent: "#ff5c93",
    colorCardBg: "#17141c", bgOpacity: 0, scale: 100, showBorder: true
  },
  coin: {
    layout: "glass", topCount: 3, title: "อันดับเหรียญ", titleAlign: "center", font: "Kanit",
    colorTitle: "#ffffff", colorNumber: "#fbbf24", colorName: "#ffffff", colorAccent: "#f59e0b",
    colorCardBg: "#17141c", bgOpacity: 0, scale: 100, showBorder: true
  }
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
  engagement: structuredClone(DEFAULT_ENGAGEMENT),
  rows: { coin: [], like: [] },
  comboMetric: "coin",
  comboTimer: null,
  comboExitTimer: null,
  bumpedKeys: { coin: new Map(), like: new Map() },
  ws: null,
  reconnectTimer: null
};

const $ = (id) => document.getElementById(id);

function normalizeFont(font) { return ALLOWED_FONTS.includes(font) ? font : "Kanit"; }
function normalizeLayout(layout) {
  if (layout === "wings") return "triangle";
  if (layout === "slide") return "capsule";
  return ["glass", "capsule", "triangle"].includes(layout) ? layout : "glass";
}
function normalizeAlign(align) { return ["left", "center", "right"].includes(align) ? align : "center"; }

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
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function parseNum(val) { return Number(String(val ?? 0).replace(/[^\d.-]/g, "")) || 0; }
function getRowKey(row) { return String(row?.key || row?.userId || row?.uniqueId || row?.name || "").trim().toLowerCase(); }

function extractEngagement(payload) {
  const candidates = [payload?.settings?.settings?.engagement, payload?.settings?.engagement, payload?.engagement, payload];
  for (const cand of candidates) {
    if (cand && typeof cand === "object" && ("like" in cand || "coin" in cand || "combo" in cand)) return cand;
  }
  return {};
}

function applyBoardStyle(board, titleEl, cfg, metric, isCombo, layoutBg) {
  if (!board || !titleEl || !cfg) return;
  const align = normalizeAlign(cfg.titleAlign);
  const showBorder = cfg.showBorder !== false;
  const accent = cfg.colorAccent || (metric === "coin" ? "#f59e0b" : "#ff5c93");
  const fontCss = `"${normalizeFont(cfg.font)}", system-ui, sans-serif`;

  board.dataset.layout = normalizeLayout(cfg.layout);
  board.dataset.metric = metric;
  board.dataset.comboLayoutBg = isCombo ? (layoutBg ? "on" : "off") : "on";
  board.classList.toggle("no-border", !showBorder);

  board.style.setProperty("--overlay-font", fontCss);
  board.style.setProperty("--overlay-title", cfg.colorTitle || cfg.colorName || "#ffffff");
  board.style.setProperty("--overlay-number", cfg.colorNumber || (metric === "coin" ? "#fbbf24" : "#ff5c93"));
  board.style.setProperty("--overlay-name", cfg.colorName || "#ffffff");
  board.style.setProperty("--overlay-accent", accent);
  board.style.setProperty("--overlay-bg", hexToRgba(cfg.colorCardBg, cfg.bgOpacity));
  board.style.setProperty("--overlay-scale", isCombo ? "1" : String((Number(cfg.scale) || 100) / 100));
  board.style.setProperty("--overlay-border", showBorder ? `1px solid ${accent}` : "1px solid transparent");

  titleEl.textContent = cfg.title || (metric === "coin" ? "อันดับเหรียญ" : "อันดับกดใจ");
  titleEl.style.textAlign = align;
  titleEl.style.justifyContent = align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center";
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
  if (!src) return `<span class="coin-avatar-fallback" aria-hidden="true">${initial}</span>`;
  return `<img class="coin-avatar" src="${escapeHtml(src)}" alt="${escapeHtml(row.name)}" loading="lazy" onerror="this.outerHTML='<span class=\\'coin-avatar-fallback\\'>${initial}</span>'" />`;
}

function renderList(listEl, rows, topCount, metric) {
  if (!listEl) return;
  const bucket = state.bumpedKeys[metric];
  const now = Date.now();
  for (const [k, exp] of bucket.entries()) { if (exp <= now) bucket.delete(k); }

  const icon = metric === "coin" ? "🪙" : "❤️";
  const sliced = (rows || []).slice(0, Math.max(1, Math.min(20, Number(topCount || 3))));
  if (!sliced.length) {
    listEl.innerHTML = `<li class="coin-empty">ยังไม่มีข้อมูล${metric === "coin" ? "เหรียญ" : "กดใจ"}</li>`;
    return;
  }

  listEl.innerHTML = sliced.map((row, idx) => {
    const rank = formatRank(idx);
    const key = getRowKey(row);
    const isBump = (bucket.get(key) || 0) > now;
    return `
      <li class="coin-row${isBump ? " is-bump" : ""}" data-key="${escapeHtml(key)}">
        <span class="coin-left">
          <span class="coin-rank ${rank.isMedal ? "medal" : ""}">${rank.label}</span>
          ${renderAvatar(row)}
          <span class="coin-name">${escapeHtml(row.name)}</span>
        </span>
        <span class="coin-val">${parseNum(row.val).toLocaleString("en-US")} ${icon}</span>
      </li>
    `;
  }).join("");
}

function renderAll() {
  const stage = $("overlayStage");
  const primary = $("coinBoard");
  const secondary = $("coinBoardSecondary");
  if (!stage || !primary || !secondary) return;

  const combo = state.engagement.combo;
  const isCombo = Boolean(combo.enabled);
  const coinCfg = state.engagement.coin;
  const likeCfg = state.engagement.like;

  document.body.style.setProperty("--overlay-font", `"${normalizeFont(coinCfg.font)}", system-ui, sans-serif`);
  stage.classList.toggle("is-combo", isCombo);
  stage.dataset.anim = combo.anim;
  stage.style.setProperty("--stage-scale", String((Number(coinCfg.scale) || 100) / 100));

  const coinRows = state.rows.coin.length ? state.rows.coin : (isPreviewMode ? DEMO_COIN_ROWS : []);
  const likeRows = state.rows.like;

  if (!isCombo) {
    clearTimeout(state.comboExitTimer);
    secondary.hidden = true;
    secondary.classList.remove("is-active", "is-exit");
    primary.classList.remove("is-exit");
    primary.classList.add("is-active");
    applyBoardStyle(primary, $("coinTitle"), coinCfg, "coin", false, true);
    renderList($("coinList"), coinRows, coinCfg.topCount, "coin");
    return;
  }

  secondary.hidden = false;
  applyBoardStyle(primary, $("coinTitle"), coinCfg, "coin", true, combo.layoutBg);
  applyBoardStyle(secondary, $("coinTitleSecondary"), likeCfg, "like", true, combo.layoutBg);
  renderList($("coinList"), coinRows, coinCfg.topCount, "coin");
  renderList($("coinListSecondary"), likeRows, likeCfg.topCount, "like");

  const incoming = state.comboMetric === "coin" ? primary : secondary;
  const outgoing = state.comboMetric === "coin" ? secondary : primary;
  clearTimeout(state.comboExitTimer);
  if (outgoing !== incoming && outgoing.classList.contains("is-active")) {
    outgoing.classList.remove("is-active");
    outgoing.classList.add("is-exit");
  } else {
    outgoing.classList.remove("is-active");
  }
  incoming.classList.remove("is-exit");
  void incoming.offsetWidth;
  requestAnimationFrame(() => incoming.classList.add("is-active"));
  state.comboExitTimer = setTimeout(() => outgoing.classList.remove("is-exit"), 600);
}

function restartComboLoop() {
  clearInterval(state.comboTimer);
  state.comboTimer = null;
  if (!state.engagement.combo.enabled) {
    state.comboMetric = "coin";
    return;
  }
  state.comboTimer = setInterval(() => {
    state.comboMetric = state.comboMetric === "coin" ? "like" : "coin";
    renderAll();
  }, Math.max(2, Number(state.engagement.combo.intervalSec || 6)) * 1000);
}

function applySettingsPayload(payload) {
  const eng = extractEngagement(payload);
  const base = structuredClone(DEFAULT_ENGAGEMENT);
  const comboSrc = eng.combo || {};
  const likeSrc = eng.like || {};
  const coinSrc = eng.coin || {};
  const syncShared = typeof eng.syncSharedStyle === "boolean" ? eng.syncSharedStyle : true;

  const mergedCoin = { ...base.coin, ...coinSrc };
  const mergedLike = { ...base.like, ...likeSrc };
  if (syncShared) {
    mergedLike.layout = mergedCoin.layout;
    mergedLike.topCount = mergedCoin.topCount;
    mergedLike.titleAlign = mergedCoin.titleAlign;
    mergedLike.font = mergedCoin.font;
    mergedLike.colorTitle = mergedCoin.colorTitle;
    mergedLike.colorCardBg = mergedCoin.colorCardBg;
    mergedLike.bgOpacity = mergedCoin.bgOpacity;
    mergedLike.scale = mergedCoin.scale;
    mergedLike.showBorder = mergedCoin.showBorder;
  }

  state.engagement = {
    syncSharedStyle: syncShared,
    combo: {
      enabled: Boolean(comboSrc.enabled),
      anim: ["slide", "flip", "fade"].includes(comboSrc.anim) ? comboSrc.anim : "slide",
      intervalSec: Math.max(2, Math.min(60, Number(comboSrc.intervalSec || 6))),
      layoutBg: typeof comboSrc.layoutBg === "boolean" ? comboSrc.layoutBg : true
    },
    coin: mergedCoin,
    like: mergedLike
  };

  restartComboLoop();
  renderAll();
}

function mapLeaderboard(list, metric) {
  return (Array.isArray(list) ? list : []).map((item, idx) => {
    const name = String(item?.nickname || item?.user || item?.uniqueId || `ผู้ชม ${idx + 1}`);
    const key = String(item?.userId || item?.uniqueId || item?.user || name).trim().toLowerCase();
    return {
      key,
      name,
      val: Number(metric === "coin" ? (item?.count ?? item?.coins ?? 0) : (item?.count ?? item?.likes ?? 0)),
      avatar: String(item?.profilePictureUrl || item?.avatar || "")
    };
  });
}

async function loadInitialSettings() {
  if (!overlayKey) return;
  try {
    const res = await fetch(`/api/settings/public?key=${encodeURIComponent(overlayKey)}`, { cache: "no-store" });
    if (res.ok) applySettingsPayload(await res.json());
  } catch (_) {}
}

function handleWsMessage(payload) {
  if (!payload || typeof payload !== "object") return;
  if (payload.type === "settingsUpdated") { applySettingsPayload(payload); return; }
  if (payload.type === "resetGifts") { state.rows.coin = []; state.bumpedKeys.coin.clear(); renderAll(); return; }
  if (payload.type === "resetLikes") { state.rows.like = []; state.bumpedKeys.like.clear(); renderAll(); return; }

  const now = Date.now();
  let changed = false;
  if (Array.isArray(payload.topGifters)) {
    const prev = new Map(state.rows.coin.map((r) => [r.key, r.val]));
    const next = mapLeaderboard(payload.topGifters, "coin");
    for (const r of next) if (r.val > (prev.get(r.key) ?? 0)) state.bumpedKeys.coin.set(r.key, now + 900);
    state.rows.coin = next;
    changed = true;
  }
  if (Array.isArray(payload.topLikers)) {
    const prev = new Map(state.rows.like.map((r) => [r.key, r.val]));
    const next = mapLeaderboard(payload.topLikers, "like");
    for (const r of next) if (r.val > (prev.get(r.key) ?? 0)) state.bumpedKeys.like.set(r.key, now + 900);
    state.rows.like = next;
    changed = true;
  }
  if (changed && (payload.type === "state" || payload.type === "leaderboard")) renderAll();
}

function connectWs() {
  if (!overlayKey) return;
  clearTimeout(state.reconnectTimer);
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${proto}//${window.location.host}/?key=${encodeURIComponent(overlayKey)}`);
  state.ws = ws;
  ws.onmessage = (ev) => { try { handleWsMessage(JSON.parse(String(ev.data))); } catch (_) {} };
  ws.onclose = () => { if (state.ws === ws) state.ws = null; state.reconnectTimer = setTimeout(connectWs, 3000); };
}

(async () => {
  renderAll();
  await loadInitialSettings();
  connectWs();
})();