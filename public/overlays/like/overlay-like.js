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

const DEMO_LIKE_ROWS = [
  { key: "demo_1", name: "ผู้ชมตัวอย่าง 1", val: 1250, avatar: "" },
  { key: "demo_2", name: "ผู้ชมตัวอย่าง 2", val: 840, avatar: "" },
  { key: "demo_3", name: "ผู้ชมตัวอย่าง 3", val: 420, avatar: "" }
];

const params = new URLSearchParams(window.location.search);
const overlayKey = (params.get("key") || "").trim();
const isPreviewMode = params.get("preview") === "1" || params.get("demo") === "1";

const state = {
  engagement: structuredClone(DEFAULT_ENGAGEMENT),
  rows: { like: [], coin: [] },
  comboMetric: "like",
  comboTimer: null,
  comboExitTimer: null,
  bumpedKeys: { like: new Map(), coin: new Map() },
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
  if (!src) return `<span class="like-avatar-fallback" aria-hidden="true">${initial}</span>`;
  return `<img class="like-avatar" src="${escapeHtml(src)}" alt="${escapeHtml(row.name)}" loading="lazy" onerror="this.outerHTML='<span class=\\'like-avatar-fallback\\'>${initial}</span>'" />`;
}

function renderList(listEl, rows, topCount, metric) {
  if (!listEl) return;
  const bucket = state.bumpedKeys[metric];
  const now = Date.now();
  for (const [k, exp] of bucket.entries()) { if (exp <= now) bucket.delete(k); }

  const icon = metric === "coin" ? "🪙" : "❤️";
  const sliced = (rows || []).slice(0, Math.max(1, Math.min(20, Number(topCount || 3))));
  if (!sliced.length) {
    listEl.innerHTML = `<li class="like-empty">ยังไม่มีข้อมูล${metric === "coin" ? "เหรียญ" : "กดใจ"}</li>`;
    return;
  }

  listEl.innerHTML = sliced.map((row, idx) => {
    const rank = formatRank(idx);
    const key = getRowKey(row);
    const isBump = (bucket.get(key) || 0) > now;
    return `
      <li class="like-row${isBump ? " is-bump" : ""}" data-key="${escapeHtml(key)}">
        <span class="like-left">
          <span class="like-rank ${rank.isMedal ? "medal" : ""}">${rank.label}</span>
          ${renderAvatar(row)}
          <span class="like-name">${escapeHtml(row.name)}</span>
        </span>
        <span class="like-val">${parseNum(row.val).toLocaleString("en-US")} ${icon}</span>
      </li>
    `;
  }).join("");
}

function renderAll() {
  const stage = $("overlayStage");
  const primary = $("likeBoard");
  const secondary = $("likeBoardSecondary");
  if (!stage || !primary || !secondary) return;

  const combo = state.engagement.combo;
  const isCombo = Boolean(combo.enabled);
  const likeCfg = state.engagement.like;
  const coinCfg = state.engagement.coin;

  document.body.style.setProperty("--overlay-font", `"${normalizeFont(likeCfg.font)}", system-ui, sans-serif`);
  stage.classList.toggle("is-combo", isCombo);
  stage.dataset.anim = combo.anim;
  stage.style.setProperty("--stage-scale", String((Number(likeCfg.scale) || 100) / 100));

  const likeRows = state.rows.like.length ? state.rows.like : (isPreviewMode ? DEMO_LIKE_ROWS : []);
  const coinRows = state.rows.coin;

  if (!isCombo) {
    clearTimeout(state.comboExitTimer);
    secondary.hidden = true;
    secondary.classList.remove("is-active", "is-exit");
    primary.classList.remove("is-exit");
    primary.classList.add("is-active");
    applyBoardStyle(primary, $("likeTitle"), likeCfg, "like", false, true);
    renderList($("likeList"), likeRows, likeCfg.topCount, "like");
    return;
  }

  secondary.hidden = false;
  applyBoardStyle(primary, $("likeTitle"), likeCfg, "like", true, combo.layoutBg);
  applyBoardStyle(secondary, $("likeTitleSecondary"), coinCfg, "coin", true, combo.layoutBg);
  renderList($("likeList"), likeRows, likeCfg.topCount, "like");
  renderList($("likeListSecondary"), coinRows, coinCfg.topCount, "coin");

  const incoming = state.comboMetric === "like" ? primary : secondary;
  const outgoing = state.comboMetric === "like" ? secondary : primary;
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
    state.comboMetric = "like";
    return;
  }
  state.comboTimer = setInterval(() => {
    state.comboMetric = state.comboMetric === "like" ? "coin" : "like";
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

  const mergedLike = { ...base.like, ...likeSrc };
  const mergedCoin = { ...base.coin, ...coinSrc };
  if (syncShared) {
    mergedCoin.layout = mergedLike.layout;
    mergedCoin.topCount = mergedLike.topCount;
    mergedCoin.titleAlign = mergedLike.titleAlign;
    mergedCoin.font = mergedLike.font;
    mergedCoin.colorTitle = mergedLike.colorTitle;
    mergedCoin.colorCardBg = mergedLike.colorCardBg;
    mergedCoin.bgOpacity = mergedLike.bgOpacity;
    mergedCoin.scale = mergedLike.scale;
    mergedCoin.showBorder = mergedLike.showBorder;
  }

  state.engagement = {
    syncSharedStyle: syncShared,
    combo: {
      enabled: Boolean(comboSrc.enabled),
      anim: ["slide", "flip", "fade"].includes(comboSrc.anim) ? comboSrc.anim : "slide",
      intervalSec: Math.max(2, Math.min(60, Number(comboSrc.intervalSec || 6))),
      layoutBg: typeof comboSrc.layoutBg === "boolean" ? comboSrc.layoutBg : true
    },
    like: mergedLike,
    coin: mergedCoin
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
  if (payload.type === "resetLikes") { state.rows.like = []; state.bumpedKeys.like.clear(); renderAll(); return; }
  if (payload.type === "resetGifts") { state.rows.coin = []; state.bumpedKeys.coin.clear(); renderAll(); return; }

  const now = Date.now();
  let changed = false;
  if (Array.isArray(payload.topLikers)) {
    const prev = new Map(state.rows.like.map((r) => [r.key, r.val]));
    const next = mapLeaderboard(payload.topLikers, "like");
    for (const r of next) if (r.val > (prev.get(r.key) ?? 0)) state.bumpedKeys.like.set(r.key, now + 900);
    state.rows.like = next;
    changed = true;
  }
  if (Array.isArray(payload.topGifters)) {
    const prev = new Map(state.rows.coin.map((r) => [r.key, r.val]));
    const next = mapLeaderboard(payload.topGifters, "coin");
    for (const r of next) if (r.val > (prev.get(r.key) ?? 0)) state.bumpedKeys.coin.set(r.key, now + 900);
    state.rows.coin = next;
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