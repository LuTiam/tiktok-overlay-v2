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

const DEFAULT_LIKE_CFG = {
  layout: "glass",
  topCount: 3,
  title: "อันดับกดใจ",
  titleAlign: "center",
  font: "Kanit",
  colorTitle: "#ffffff",
  colorNumber: "#ff5c93",
  colorName: "#ffffff",
  colorAccent: "#ff5c93",
  colorCardBg: "#17141c",
  bgOpacity: 0,
  scale: 100,
  showBorder: true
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
  cfg: { ...DEFAULT_LIKE_CFG },
  rows: [],
  bumpedKeys: new Map(),
  ws: null,
  reconnectTimer: null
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

function getRowKey(row) {
  return String(row?.key || row?.userId || row?.uniqueId || row?.name || "")
    .trim()
    .toLowerCase();
}

function parseNum(val) {
  return Number(String(val ?? 0).replace(/[^\d.-]/g, "")) || 0;
}

function applyConfig() {
  const board = $("likeBoard");
  const titleEl = $("likeTitle");
  if (!board || !titleEl) return;

  const cfg = state.cfg;
  const layout = normalizeLayout(cfg.layout);
  const align = normalizeAlign(cfg.titleAlign);
  const showBorder = cfg.showBorder !== false;
  const accent = cfg.colorAccent || "#ff5c93";
  const fontCss = `"${normalizeFont(cfg.font)}", system-ui, sans-serif`;
  const titleColor = cfg.colorTitle || cfg.colorName || "#ffffff";

  board.dataset.layout = layout;
  board.dataset.preview = isPreviewMode && !state.rows.length ? "1" : "0";
  board.classList.toggle("no-border", !showBorder);

  document.body.style.setProperty("--overlay-font", fontCss);
  board.style.setProperty("--overlay-font", fontCss);
  board.style.setProperty("--overlay-title", titleColor);
  board.style.setProperty("--overlay-number", cfg.colorNumber || "#ff5c93");
  board.style.setProperty("--overlay-name", cfg.colorName || "#ffffff");
  board.style.setProperty("--overlay-accent", accent);
  board.style.setProperty("--overlay-bg", hexToRgba(cfg.colorCardBg, cfg.bgOpacity));
  board.style.setProperty("--overlay-scale", String((Number(cfg.scale) || 100) / 100));
  board.style.setProperty(
    "--overlay-border",
    showBorder ? `1px solid ${accent}` : "1px solid transparent"
  );

  titleEl.textContent = cfg.title || "อันดับกดใจ";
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
    return `<span class="like-avatar-fallback" aria-hidden="true">${initial}</span>`;
  }
  return `<img class="like-avatar" src="${escapeHtml(src)}" alt="${escapeHtml(row.name)}" loading="lazy" onerror="this.outerHTML='<span class=\\'like-avatar-fallback\\'>${initial}</span>'" />`;
}

function renderBoard() {
  const listEl = $("likeList");
  if (!listEl) return;

  const topCount = Math.max(1, Math.min(20, Number(state.cfg.topCount || 3)));
  const now = Date.now();
  for (const [k, exp] of state.bumpedKeys.entries()) {
    if (exp <= now) state.bumpedKeys.delete(k);
  }

  const sourceRows = state.rows.length
    ? state.rows
    : isPreviewMode
      ? DEMO_LIKE_ROWS
      : [];

  const sliced = sourceRows.slice(0, topCount);
  if (!sliced.length) {
    listEl.innerHTML = `<li class="like-empty">ยังไม่มีข้อมูลกดใจ</li>`;
    return;
  }

  listEl.innerHTML = sliced
    .map((row, idx) => {
      const rank = formatRank(idx);
      const key = getRowKey(row);
      const isBump = (state.bumpedKeys.get(key) || 0) > now;
      const countText = `${parseNum(row.val).toLocaleString("en-US")} ❤️`;
      return `
        <li class="like-row${isBump ? " is-bump" : ""}" data-key="${escapeHtml(key)}">
          <span class="like-left">
            <span class="like-rank ${rank.isMedal ? "medal" : ""}">${rank.label}</span>
            ${renderAvatar(row)}
            <span class="like-name">${escapeHtml(row.name)}</span>
          </span>
          <span class="like-val">${escapeHtml(countText)}</span>
        </li>
      `;
    })
    .join("");
}

function mapLeaderboard(list) {
  return (Array.isArray(list) ? list : []).map((item, idx) => {
    const name = String(item?.nickname || item?.user || item?.uniqueId || `ผู้ชม ${idx + 1}`);
    const key = String(item?.userId || item?.uniqueId || item?.user || name).trim().toLowerCase();
    return {
      key,
      name,
      val: Number(item?.count ?? item?.likes ?? 0),
      avatar: String(item?.profilePictureUrl || item?.avatar || "")
    };
  });
}

function extractLikeConfig(payload) {
  const candidates = [
    payload?.settings?.settings?.engagement?.like,
    payload?.settings?.engagement?.like,
    payload?.settings?.engagement,
    payload?.settings?.like,
    payload?.engagement?.like,
    payload?.like,
    payload
  ];

  for (const cand of candidates) {
    if (
      cand &&
      typeof cand === "object" &&
      ("layout" in cand || "title" in cand || "font" in cand || "topCount" in cand)
    ) {
      return cand;
    }
  }
  return {};
}

function applySettingsPayload(payload) {
  const likeSrc = extractLikeConfig(payload);

  state.cfg = {
    ...DEFAULT_LIKE_CFG,
    ...likeSrc,
    colorTitle: likeSrc.colorTitle || likeSrc.colorName || DEFAULT_LIKE_CFG.colorTitle,
    font: normalizeFont(likeSrc.font),
    layout: normalizeLayout(likeSrc.layout),
    titleAlign: normalizeAlign(likeSrc.titleAlign)
  };
  applyConfig();
  renderBoard();
}

async function loadInitialSettings() {
  if (!overlayKey) return;
  try {
    const res = await fetch(`/api/settings/public?key=${encodeURIComponent(overlayKey)}`, {
      cache: "no-store"
    });
    if (!res.ok) return;
    const data = await res.json();
    applySettingsPayload(data);
  } catch (_) {}
}

function handleWsMessage(payload) {
  if (!payload || typeof payload !== "object") return;

  if (payload.type === "settingsUpdated") {
    applySettingsPayload(payload);
    return;
  }

  if (payload.type === "resetLikes") {
    state.rows = [];
    state.bumpedKeys.clear();
    renderBoard();
    return;
  }

  if ((payload.type === "state" || payload.type === "leaderboard") && Array.isArray(payload.topLikers)) {
    const prevMap = new Map(state.rows.map((r) => [r.key, r.val]));
    const nextRows = mapLeaderboard(payload.topLikers);
    const now = Date.now();
    for (const r of nextRows) {
      if (r.val > (prevMap.get(r.key) ?? 0)) {
        state.bumpedKeys.set(r.key, now + 900);
      }
    }
    state.rows = nextRows;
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