import { Router } from "express";
import { supabase } from "../db.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { generateOverlayKey } from "../auth.js";

const router = Router();

router.get("/", requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { data: row, error } = await supabase
      .from("overlay_settings")
      .select("like_config, gift_config, alert_config, timer_config, accent_color, updated_at")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) return res.status(500).json({ error: error.message });

    const likeCfg = row?.like_config || {};
    const giftCfg = row?.gift_config || {};

    const engagement = {
      syncSharedStyle: Boolean(likeCfg.syncSharedStyle ?? true),
      like: likeCfg.like || likeCfg,
      coin: giftCfg.coin || giftCfg
    };

    return res.json({
      user: {
        id: req.user.id,
        overlay_key: req.user.overlay_key
      },
      settings: {
        tiktok_username: req.user.tiktok_username || "",
        theme: row?.timer_config?.theme || "theme-sakura",
        accent_color: row?.accent_color || "#ff5c93",
        settings: {
          engagement: Object.keys(likeCfg).length || Object.keys(giftCfg).length ? engagement : undefined,
          alerts: Object.keys(row?.alert_config || {}).length ? row.alert_config : undefined,
          timer: Object.keys(row?.timer_config || {}).length ? row.timer_config : undefined,
          sounds: Array.isArray(giftCfg.sounds) ? giftCfg.sounds : undefined
        }
      }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to load settings" });
  }
});

router.put("/", requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const body = req.body || {};
    const cfg = body.settings || {};

    if (typeof body.tiktok_username === "string") {
      await supabase
        .from("users")
        .update({ tiktok_username: body.tiktok_username })
        .eq("id", userId);
    }

    const engagement = cfg.engagement || {};
    const like_config = {
      syncSharedStyle: Boolean(engagement.syncSharedStyle ?? true),
      ...(engagement.like || {})
    };
    const gift_config = {
      coin: engagement.coin || {},
      sounds: Array.isArray(cfg.sounds) ? cfg.sounds : []
    };
    const alert_config = cfg.alerts || {};
    const timer_config = {
      ...(cfg.timer || {}),
      theme: body.theme || cfg.timer?.theme || "theme-sakura"
    };

    const { error } = await supabase
      .from("overlay_settings")
      .upsert(
        {
          user_id: userId,
          like_config,
          gift_config,
          alert_config,
          timer_config,
          accent_color: body.accent_color || "#ff5c93",
          updated_at: new Date().toISOString()
        },
        { onConflict: "user_id" }
      );

    if (error) {
      console.error("PUT /api/settings error:", error);
      return res.status(500).json({ error: error.message });
    }

    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to save settings" });
  }
});

router.post("/regenerate-key", requireAuth, async (req, res) => {
  try {
    const nextKey = generateOverlayKey();
    const { error } = await supabase
      .from("users")
      .update({ overlay_key: nextKey })
      .eq("id", req.user.id);

    if (error) return res.status(500).json({ error: error.message });
    return res.json({ overlay_key: nextKey });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to regenerate key" });
  }
});

export default router;