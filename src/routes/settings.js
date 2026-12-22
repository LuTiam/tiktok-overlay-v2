import { Router } from "express";
import { supabase } from "../db.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { generateOverlayKey } from "../auth.js";

const router = Router();

const MAX_TIMER_STICKERS = 30;
const MAX_STICKER_SRC_CHARS = 1_500_000;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function mergeJsonObject(existing, incoming) {
  const base = isPlainObject(existing) ? existing : {};
  if (!isPlainObject(incoming)) return base;
  return { ...base, ...incoming };
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeColor(value, fallback) {
  const s = String(value ?? "").trim();
  if (!s) return fallback;
  return s.slice(0, 32);
}

function mergeAlertsConfig(existing, incoming) {
  const base = isPlainObject(existing) ? existing : {};
  if (!isPlainObject(incoming)) return base;

  const out = { ...base };
  for (const [key, val] of Object.entries(incoming)) {
    if (isPlainObject(val)) {
      const mergedCat = mergeJsonObject(base[key], val);
      if (mergedCat.showBorder === undefined) {
        mergedCat.showBorder = true;
      }
      if (mergedCat.duration !== undefined) {
        mergedCat.duration = clampNumber(mergedCat.duration, 1, 30, 4);
      }
      out[key] = mergedCat;
    } else {
      out[key] = val;
    }
  }
  return out;
}

function pickSharedStyle(source) {
  if (!isPlainObject(source)) return {};
  const fields = [
    "layout",
    "font",
    "colorCardBg",
    "bgOpacity",
    "scale",
    "showBorder",
    "titleAlign"
  ];
  const out = {};
  for (const key of fields) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

function sanitizeTimerStickers(stickers, fallbackStickers) {
  if (!Array.isArray(stickers)) {
    return Array.isArray(fallbackStickers) ? fallbackStickers : [];
  }

  return stickers
    .slice(0, MAX_TIMER_STICKERS)
    .map((item, idx) => {
      if (!isPlainObject(item)) return null;
      const src = String(item.src || item.dataUrl || item.image || "").trim();
      if (!src || src.length > MAX_STICKER_SRC_CHARS) return null;

      return {
        id: String(item.id || `sticker-${idx + 1}`).slice(0, 80),
        name: String(item.name || "").slice(0, 120),
        src,
        x: clampNumber(item.x, -4000, 4000, 0),
        y: clampNumber(item.y, -4000, 4000, 0),
        rx: Number.isFinite(Number(item.rx)) ? clampNumber(item.rx, -10, 10, 0) : undefined,
        ry: Number.isFinite(Number(item.ry)) ? clampNumber(item.ry, -10, 10, 0) : undefined,
        refWidth: Number.isFinite(Number(item.refWidth)) ? clampNumber(item.refWidth, 0, 8000, 0) : undefined,
        refHeight: Number.isFinite(Number(item.refHeight)) ? clampNumber(item.refHeight, 0, 8000, 0) : undefined,
        scale: clampNumber(item.scale, 0.1, 5, 1),
        rotate: clampNumber(item.rotate, -360, 360, 0)
      };
    })
    .filter(Boolean);
}

function buildTimerConfig(prevTimer, incomingTimer, bodyTheme) {
  const prev = isPlainObject(prevTimer) ? prevTimer : {};
  const next = isPlainObject(incomingTimer) ? incomingTimer : {};

  const rawSec = next.seconds ?? next.durationSec ?? prev.seconds ?? 600;
  const seconds = Math.max(0, Math.min(86400 * 7, Math.floor(clampNumber(rawSec, 0, 86400 * 7, 600))));

  const frame = String(next.frame ?? next.shape ?? prev.frame ?? "shape-card").slice(0, 32);
  const theme = String(next.theme || bodyTheme || prev.theme || "theme-sakura").slice(0, 32);
  const size = String(next.size ?? prev.size ?? "size-large").slice(0, 32);
  const font = String(next.font ?? prev.font ?? "Kanit").slice(0, 64);

  const rawShowBorder = next.showBorder ?? next.show_border ?? prev.showBorder ?? prev.show_border ?? true;
  const showBorder = typeof rawShowBorder === "boolean" ? rawShowBorder : rawShowBorder !== 0 && rawShowBorder !== "false";

  const merged = {
    ...prev,
    ...next,
    seconds,
    frame,
    theme,
    size,
    font,
    showBorder,
    topLabel: String(next.topLabel ?? next.label ?? prev.topLabel ?? "พักแป๊บนึงน้าา ~").slice(0, 120),
    subLabel: String(next.subLabel ?? next.subText ?? prev.subLabel ?? "หมดเวลาแล้วน้าา!").slice(0, 120),
    smallFontScale: clampNumber(next.smallFontScale ?? next.fontScale ?? prev.smallFontScale, 50, 250, 100),
    digitScale: clampNumber(next.digitScale ?? next.digitFontScale ?? prev.digitScale, 50, 250, 100),
    bgOpacity: clampNumber(next.bgOpacity ?? prev.bgOpacity, 0, 100, 88),
    bgColor: sanitizeColor(next.bgColor ?? next.cardBg ?? prev.bgColor, "#ff5c93"),
    borderColor: sanitizeColor(next.borderColor ?? prev.borderColor, "#ffffff"),
    textColor: sanitizeColor(next.textColor ?? prev.textColor, "#ffffff"),
    stickers: sanitizeTimerStickers(next.stickers, prev.stickers)
  };

  delete merged.running;
  delete merged.isRunning;
  delete merged.endAt;
  delete merged.endAtMs;
  delete merged.remainingSeconds;
  delete merged.remaining;
  delete merged.action;
  delete merged.delta;

  return merged;
}

export function buildSettingsResponse(user, row) {
  const likeCfg = isPlainObject(row?.like_config) ? row.like_config : {};
  const giftCfg = isPlainObject(row?.gift_config) ? row.gift_config : {};
  const alertCfg = isPlainObject(row?.alert_config) ? row.alert_config : {};
  const timerCfg = isPlainObject(row?.timer_config) ? row.timer_config : {};

  const hasLikeData = Object.keys(likeCfg).length > 0;
  const hasCoinData = isPlainObject(giftCfg.coin) && Object.keys(giftCfg.coin).length > 0;
  const comboCfg = isPlainObject(likeCfg.combo)
    ? likeCfg.combo
    : isPlainObject(giftCfg.combo)
      ? giftCfg.combo
      : undefined;

  const likeObj = isPlainObject(likeCfg.like)
    ? likeCfg.like
    : Object.fromEntries(
        Object.entries(likeCfg).filter(([k]) => !["combo", "syncSharedStyle", "like"].includes(k))
      );

  const normalizedLike = {
    ...likeObj,
    colorTitle: likeObj.colorTitle || likeObj.colorName || "#ffffff",
    showBorder: likeObj.showBorder !== false
  };

  const coinObj = hasCoinData ? giftCfg.coin : {};
  const normalizedCoin = hasCoinData
    ? {
        ...coinObj,
        colorTitle: coinObj.colorTitle || coinObj.colorName || "#ffffff",
        showBorder: coinObj.showBorder !== false
      }
    : {};

  const engagement =
    hasLikeData || hasCoinData || comboCfg
      ? {
          syncSharedStyle: Boolean(likeCfg.syncSharedStyle ?? true),
          ...(comboCfg ? { combo: comboCfg } : {}),
          like: normalizedLike,
          coin: normalizedCoin
        }
      : undefined;

  const normalizedTimer = Object.keys(timerCfg).length
    ? {
        ...timerCfg,
        showBorder: timerCfg.showBorder !== false,
        bgColor: sanitizeColor(timerCfg.bgColor, "#ff5c93"),
        borderColor: sanitizeColor(timerCfg.borderColor, "#ffffff"),
        textColor: sanitizeColor(timerCfg.textColor, "#ffffff")
      }
    : undefined;

  return {
    user: {
      id: user.id,
      overlay_key: user.overlay_key
    },
    settings: {
      tiktok_username: user.tiktok_username || "",
      theme: normalizedTimer?.theme || "theme-sakura",
      accent_color: row?.accent_color || "#ff5c93",
      settings: {
        engagement,
        alerts: Object.keys(alertCfg).length ? alertCfg : undefined,
        timer: normalizedTimer,
        sounds: Array.isArray(giftCfg.sounds) ? giftCfg.sounds : undefined
      }
    }
  };
}

async function upsertTimerConfig(req, res, incomingTimer, bodyTheme = "") {
  const userId = req.user.id;

  const { data: existingRow, error: fetchErr } = await supabase
    .from("overlay_settings")
    .select("like_config, gift_config, alert_config, timer_config, accent_color")
    .eq("user_id", userId)
    .maybeSingle();

  if (fetchErr) {
    console.error("Timer settings fetch error:", fetchErr);
    return res.status(500).json({ error: fetchErr.message });
  }

  const timer_config = buildTimerConfig(existingRow?.timer_config, incomingTimer, bodyTheme);
  const nextRow = {
    user_id: userId,
    like_config: isPlainObject(existingRow?.like_config) ? existingRow.like_config : {},
    gift_config: isPlainObject(existingRow?.gift_config) ? existingRow.gift_config : {},
    alert_config: isPlainObject(existingRow?.alert_config) ? existingRow.alert_config : {},
    timer_config,
    accent_color: existingRow?.accent_color || "#ff5c93",
    updated_at: new Date().toISOString()
  };

  const { error } = await supabase
    .from("overlay_settings")
    .upsert(nextRow, { onConflict: "user_id" });

  if (error) {
    console.error("PUT /api/settings/timer error:", error);
    return res.status(500).json({ error: error.message });
  }

  const broadcastFn = req.app.locals?.broadcastSettingsUpdated;
  if (typeof broadcastFn === "function") {
    broadcastFn(
      {
        id: userId,
        overlay_key: req.user.overlay_key,
        tiktok_username: req.user.tiktok_username || ""
      },
      nextRow
    );
  }

  return res.json({
    ok: true,
    settings: buildSettingsResponse(req.user, nextRow).settings
  });
}

router.get("/public", async (req, res) => {
  try {
    const key = String(req.query.key || "").trim();
    if (!key) return res.status(400).json({ error: "Missing overlay key" });

    const { data: user, error: userErr } = await supabase
      .from("users")
      .select("id, overlay_key, tiktok_username")
      .eq("overlay_key", key)
      .maybeSingle();

    if (userErr) return res.status(500).json({ error: userErr.message });
    if (!user) return res.status(404).json({ error: "Overlay key not found" });

    const { data: row, error: setErr } = await supabase
      .from("overlay_settings")
      .select("like_config, gift_config, alert_config, timer_config, accent_color, updated_at")
      .eq("user_id", user.id)
      .maybeSingle();

    if (setErr) return res.status(500).json({ error: setErr.message });

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    return res.json(buildSettingsResponse(user, row));
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to load public settings" });
  }
});

router.get("/", requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { data: row, error } = await supabase
      .from("overlay_settings")
      .select("like_config, gift_config, alert_config, timer_config, accent_color, updated_at")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) return res.status(500).json({ error: error.message });
    return res.json(buildSettingsResponse(req.user, row));
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to load settings" });
  }
});

router.put("/timer", requireAuth, async (req, res) => {
  try {
    const body = isPlainObject(req.body) ? req.body : {};
    const incomingTimer = isPlainObject(body.timer) ? body.timer : body;
    return await upsertTimerConfig(req, res, incomingTimer, body.theme || "");
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to save timer settings" });
  }
});

router.put("/", requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const body = isPlainObject(req.body) ? req.body : {};
    const cfg = isPlainObject(body.settings) ? body.settings : {};

    let nextTiktokUsername = req.user.tiktok_username || "";
    if (typeof body.tiktok_username === "string") {
      nextTiktokUsername = body.tiktok_username.trim().replace(/^@+/, "");
      const { error: userErr } = await supabase
        .from("users")
        .update({ tiktok_username: nextTiktokUsername })
        .eq("id", userId);

      if (userErr) {
        console.error("PUT /api/settings users update error:", userErr);
        return res.status(500).json({ error: userErr.message });
      }
    }

    const { data: existingRow, error: fetchErr } = await supabase
      .from("overlay_settings")
      .select("like_config, gift_config, alert_config, timer_config, accent_color")
      .eq("user_id", userId)
      .maybeSingle();

    if (fetchErr) {
      console.error("PUT /api/settings fetch error:", fetchErr);
      return res.status(500).json({ error: fetchErr.message });
    }

    const prevLike = isPlainObject(existingRow?.like_config) ? existingRow.like_config : {};
    const prevGift = isPlainObject(existingRow?.gift_config) ? existingRow.gift_config : {};
    const prevAlert = isPlainObject(existingRow?.alert_config) ? existingRow.alert_config : {};

    const engagement = isPlainObject(cfg.engagement) ? cfg.engagement : {};
    const syncSharedStyle = Boolean(
      engagement.syncSharedStyle ?? prevLike.syncSharedStyle ?? true
    );

    const prevLikeBase = isPlainObject(prevLike.like)
      ? prevLike.like
      : Object.fromEntries(
          Object.entries(prevLike).filter(([k]) => !["combo", "syncSharedStyle", "like"].includes(k))
        );

    const nextLike = isPlainObject(engagement.like)
      ? mergeJsonObject(prevLikeBase, engagement.like)
      : { ...prevLikeBase };

    if (nextLike.colorTitle === undefined) {
      nextLike.colorTitle = nextLike.colorName || "#ffffff";
    }
    if (nextLike.showBorder === undefined) {
      nextLike.showBorder = true;
    }

    const nextCombo = isPlainObject(engagement.combo)
      ? mergeJsonObject(prevLike.combo, engagement.combo)
      : prevLike.combo;

    const prevCoin = isPlainObject(prevGift.coin) ? prevGift.coin : {};
    let nextCoin = isPlainObject(engagement.coin)
      ? mergeJsonObject(prevCoin, engagement.coin)
      : { ...prevCoin };

    if (nextCoin.colorTitle === undefined && Object.keys(nextCoin).length > 0) {
      nextCoin.colorTitle = nextCoin.colorName || "#ffffff";
    }
    if (nextCoin.showBorder === undefined && Object.keys(nextCoin).length > 0) {
      nextCoin.showBorder = true;
    }

    if (syncSharedStyle) {
      const sharedFromLike = pickSharedStyle(nextLike);
      const sharedFromCoin = pickSharedStyle(nextCoin);
      const shared = { ...sharedFromCoin, ...sharedFromLike };
      nextLike.layout = shared.layout ?? nextLike.layout;
      nextLike.font = shared.font ?? nextLike.font;
      nextLike.colorCardBg = shared.colorCardBg ?? nextLike.colorCardBg;
      nextLike.bgOpacity = shared.bgOpacity ?? nextLike.bgOpacity;
      nextLike.scale = shared.scale ?? nextLike.scale;
      nextLike.showBorder = shared.showBorder ?? nextLike.showBorder;
      nextLike.titleAlign = shared.titleAlign ?? nextLike.titleAlign;

      nextCoin = {
        ...nextCoin,
        ...shared
      };
    }

    const like_config = {
      ...nextLike,
      syncSharedStyle,
      ...(nextCombo ? { combo: nextCombo } : {})
    };

    const gift_config = {
      ...prevGift,
      coin: nextCoin,
      sounds: Array.isArray(cfg.sounds)
        ? cfg.sounds
        : Array.isArray(prevGift.sounds)
          ? prevGift.sounds
          : []
    };

    const alert_config = mergeAlertsConfig(prevAlert, cfg.alerts);
    const timer_config = buildTimerConfig(existingRow?.timer_config, cfg.timer, body.theme || "");

    const nextRow = {
      user_id: userId,
      like_config,
      gift_config,
      alert_config,
      timer_config,
      accent_color: sanitizeColor(body.accent_color || nextLike.colorAccent || existingRow?.accent_color, "#ff5c93"),
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase
      .from("overlay_settings")
      .upsert(nextRow, { onConflict: "user_id" });

    if (error) {
      console.error("PUT /api/settings error:", error);
      return res.status(500).json({ error: error.message });
    }

    const broadcastFn = req.app.locals?.broadcastSettingsUpdated;
    if (typeof broadcastFn === "function") {
      broadcastFn(
        { id: userId, overlay_key: req.user.overlay_key, tiktok_username: nextTiktokUsername },
        nextRow
      );
    }

    return res.json({
      ok: true,
      settings: buildSettingsResponse(
        { ...req.user, tiktok_username: nextTiktokUsername },
        nextRow
      ).settings
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to save settings" });
  }
});

router.post("/regenerate-key", requireAuth, async (req, res) => {
  try {
    const previousKey = String(req.user.overlay_key || "").trim();
    const nextKey = generateOverlayKey();
    const { error } = await supabase
      .from("users")
      .update({ overlay_key: nextKey })
      .eq("id", req.user.id);

    if (error) return res.status(500).json({ error: error.message });

    const { data: row } = await supabase
      .from("overlay_settings")
      .select("like_config, gift_config, alert_config, timer_config, accent_color, updated_at")
      .eq("user_id", req.user.id)
      .maybeSingle();

    const broadcastFn = req.app.locals?.broadcastSettingsUpdated;
    if (typeof broadcastFn === "function") {
      broadcastFn(
        {
          id: req.user.id,
          overlay_key: nextKey,
          tiktok_username: req.user.tiktok_username || ""
        },
        row || {},
        { previousOverlayKey: previousKey }
      );
    }

    return res.json({ overlay_key: nextKey, overlayKey: nextKey });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to regenerate key" });
  }
});

export default router;