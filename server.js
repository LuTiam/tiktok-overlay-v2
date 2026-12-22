import http from "node:http";
import path from "node:path";
import express from "express";
import { WebSocketServer } from "ws";
import { supabase } from "./src/db.js";
import {
  hashPassword,
  verifyPassword,
  signToken,
  generateOverlayKey,
  verifyGoogleCredential
} from "./src/auth.js";
import { requireAuth } from "./src/middleware/requireAuth.js";
import settingsRouter, { buildSettingsResponse } from "./src/routes/settings.js";
import { createTikTokConnector, loadEulerApiKey } from "./tiktok-connector.js";

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const APP_BASE_DIR = path.resolve(".");
const IS_RENDER = Boolean(process.env.RENDER);
const MAX_AUDIO_DATA_URL_LEN = 2_500_000;

app.use(express.json({ limit: "25mb" }));
app.use(
  express.static(path.resolve(APP_BASE_DIR, "public"), {
    setHeaders(res, filePath) {
      if (/\.(html|css|js)$/i.test(filePath)) {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      }
    }
  })
);

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Map<userId, Set<WebSocket>>
const clientsByUser = new Map();
// Map<overlayKey, Set<WebSocket>>
const clientsByKey = new Map();
// Map<userId, string>
const activeOverlayKeyByUser = new Map();
// Map<userId, connectorInstance>
const connectorsByUser = new Map();
// Map<userId, Map<string, string>>
const giftImageCacheByUser = new Map();
// Map<userId, Map<string, object>>
const giftSoundRulesCacheByUser = new Map();
// Map<userId, { running: boolean, remainingSeconds: number, endAt: number | null, updatedAt: number }>
const timerRuntimeByUser = new Map();
// Map<userId, Map<string, number>>
const streakTotalsByUser = new Map();
const streakRepeatsByUser = new Map();
const recentGiftDedupByUser = new Map();

const eulerApiKey = loadEulerApiKey({
  baseDir: APP_BASE_DIR,
  isRender: IS_RENDER
});

function normalizeGiftId(val) {
  return String(val ?? "").trim();
}

function normalizeGiftNameKey(val) {
  return String(val ?? "").trim().toLowerCase();
}

function getUserMap(store, userId) {
  const uid = String(userId || "");
  let m = store.get(uid);
  if (!m) {
    m = new Map();
    store.set(uid, m);
  }
  return m;
}

function addSocketToMap(map, key, ws) {
  if (!key) return;
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(ws);
}

function removeSocketFromMap(map, key, ws) {
  if (!key) return;
  const set = map.get(key);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) map.delete(key);
}

function closeSocketsForKey(overlayKey) {
  if (!overlayKey) return;
  const sockets = clientsByKey.get(String(overlayKey));
  if (!sockets) return;
  for (const ws of Array.from(sockets)) {
    try {
      ws.close(4001, "Overlay key rotated");
    } catch (_) {}
  }
  clientsByKey.delete(String(overlayKey));
}

function sendRawToSets(sets, raw) {
  const sent = new Set();
  for (const set of sets) {
    if (!set) continue;
    for (const ws of set) {
      if (sent.has(ws)) continue;
      sent.add(ws);
      if (ws.readyState === 1) ws.send(raw);
    }
  }
}

function broadcastToUserAndKey(userId, overlayKey, payload) {
  const raw = JSON.stringify(payload);
  const sets = [clientsByUser.get(String(userId))];
  if (overlayKey) sets.push(clientsByKey.get(String(overlayKey)));
  sendRawToSets(sets, raw);
}

function buildTimerSyncPayload(userId, timerCfg = {}) {
  const uid = String(userId || "");
  const runtime = timerRuntimeByUser.get(uid);
  const now = Date.now();
  const cfg = timerCfg && typeof timerCfg === "object" ? timerCfg : {};

  let running = Boolean(runtime?.running ?? cfg.running);
  let endAt = typeof runtime?.endAt === "number" ? runtime.endAt : null;
  let remainingSeconds = Number.isFinite(Number(runtime?.remainingSeconds))
    ? Number(runtime.remainingSeconds)
    : Number(cfg.remainingSeconds ?? cfg.seconds ?? 600);

  if (running && typeof endAt === "number") {
    remainingSeconds = Math.max(0, Math.ceil((endAt - now) / 1000));
    if (remainingSeconds <= 0) {
      running = false;
      endAt = null;
      timerRuntimeByUser.set(uid, {
        running: false,
        remainingSeconds: 0,
        endAt: null,
        updatedAt: now
      });
    }
  }

  return {
    type: "timerSync",
    timer: {
      ...cfg,
      running,
      endAt,
      remainingSeconds,
      syncedAt: now
    }
  };
}

function cacheKnownGiftImage(userId, gift) {
  const uid = String(userId || "");
  if (!uid || !gift) return;
  const map = getUserMap(giftImageCacheByUser, uid);
  const img = String(gift.image || "").trim();
  if (!img) return;
  if (gift.id !== undefined && gift.id !== null) {
    map.set(`id:${normalizeGiftNameKey(gift.id)}`, img);
  }
  if (gift.name) {
    map.set(`name:${normalizeGiftNameKey(gift.name)}`, img);
  }
}

async function resolveGiftImage(userId, eventData) {
  const uid = String(userId || "");
  const direct = String(eventData?.giftImage || eventData?.image || "").trim();
  if (direct) return direct;

  const giftId = normalizeGiftNameKey(eventData?.giftId ?? eventData?.id ?? "");
  const giftName = normalizeGiftNameKey(eventData?.giftName ?? eventData?.name ?? "");

  let map = giftImageCacheByUser.get(uid);
  if (!map) {
    const { data: rows } = await supabase
      .from("known_gifts")
      .select("id, name, image")
      .eq("user_id", userId);

    map = new Map();
    for (const g of rows || []) {
      const img = String(g.image || "").trim();
      if (!img) continue;
      if (g.id) map.set(`id:${normalizeGiftNameKey(g.id)}`, img);
      if (g.name) map.set(`name:${normalizeGiftNameKey(g.name)}`, img);
    }
    giftImageCacheByUser.set(uid, map);
  }

  if (giftId && map.has(`id:${giftId}`)) return map.get(`id:${giftId}`);
  if (giftName && map.has(`name:${giftName}`)) return map.get(`name:${giftName}`);
  return "";
}

async function resolveGiftSoundRuleForUser(userId, giftId, giftName) {
  const uid = String(userId || "");
  const cleanId = normalizeGiftId(giftId);
  const cleanName = normalizeGiftNameKey(giftName);

  let map = giftSoundRulesCacheByUser.get(uid);
  if (!map) {
    const { data: rows } = await supabase
      .from("gift_sound_rules")
      .select("gift_id, enabled, mode, volume, custom_sound_name, custom_sound_data")
      .eq("user_id", userId);

    map = new Map();
    for (const r of rows || []) {
      const gid = normalizeGiftId(r.gift_id);
      if (!gid) continue;
      const rawAudio = typeof r.custom_sound_data === "string" ? r.custom_sound_data : "";
      map.set(normalizeGiftNameKey(gid), {
        giftId: gid,
        enabled: Number(r.enabled) !== 0,
        mode: r.mode || "default",
        volume: Number(r.volume ?? 0.8),
        customSoundName: r.custom_sound_name || "",
        customSoundData: rawAudio.length <= MAX_AUDIO_DATA_URL_LEN ? rawAudio : ""
      });
    }
    giftSoundRulesCacheByUser.set(uid, map);
  }

  if (cleanId && map.has(normalizeGiftNameKey(cleanId))) {
    return map.get(normalizeGiftNameKey(cleanId));
  }
  if (cleanName && map.has(cleanName)) {
    return map.get(cleanName);
  }
  return null;
}

function normalizeGiftDelta(userId, eventData = {}) {
  const now = Date.now();
  const dedupStore = getUserMap(recentGiftDedupByUser, userId);
  for (const [k, exp] of dedupStore.entries()) {
    if (exp <= now) dedupStore.delete(k);
  }

  const userKey = String(eventData.uniqueId || eventData.nickname || "viewer").trim().toLowerCase();
  const giftId = normalizeGiftId(eventData.giftId ?? eventData.id ?? "gift");
  const repeatCount = Math.max(1, Number(eventData.repeatCount ?? eventData.repeat_count ?? 1) || 1);
  const unitCoins = Math.max(0, Number(eventData.coins ?? eventData.diamondCount ?? 0) || 0);
  const explicitTotal = Number(eventData.totalDiamondCount ?? eventData.total_diamond_count ?? 0);
  const currentTotalCoins = explicitTotal > 0 ? explicitTotal : unitCoins * repeatCount;

  const isStreakable = Number(eventData.giftType) === 1 || eventData.repeatEnd !== undefined;
  const isStreakFinished = eventData.repeatEnd === 1 || eventData.repeatEnd === true;

  let deltaCoins = currentTotalCoins;
  let deltaRepeat = repeatCount;

  if (isStreakable) {
    const totals = getUserMap(streakTotalsByUser, userId);
    const repeats = getUserMap(streakRepeatsByUser, userId);
    const groupKey = String(eventData.groupId || eventData.repeatId || "default");
    const streakKey = `${userKey}_${giftId}_${groupKey}`;

    const prevCoins = totals.get(streakKey) || 0;
    const prevRepeat = repeats.get(streakKey) || 0;

    deltaCoins = currentTotalCoins >= prevCoins ? currentTotalCoins - prevCoins : currentTotalCoins;
    totals.set(streakKey, currentTotalCoins);

    deltaRepeat = repeatCount >= prevRepeat ? Math.max(1, repeatCount - prevRepeat) : repeatCount;
    repeats.set(streakKey, repeatCount);

    if (isStreakFinished) {
      setTimeout(() => {
        totals.delete(streakKey);
        repeats.delete(streakKey);
      }, 8000);
    }
  } else {
    const nonStreakKey = `gift:${userKey}:${giftId}:${currentTotalCoins}:${repeatCount}`;
    if (dedupStore.has(nonStreakKey)) return null;
    dedupStore.set(nonStreakKey, now + 2000);
  }

  const eventId = String(eventData.eventId || eventData.msgId || eventData.streakId || "").trim();
  if (eventId) {
    const idKey = `id:${eventId}`;
    if (dedupStore.has(idKey)) return null;
    dedupStore.set(idKey, now + 4000);
  }

  if (deltaCoins <= 0 && unitCoins > 0) return null;

  const sigKey = `ev:${userKey}:${giftId}:${deltaCoins}:${deltaRepeat}`;
  if (dedupStore.has(sigKey)) return null;
  dedupStore.set(sigKey, now + 1500);

  return {
    coins: deltaCoins > 0 ? deltaCoins : unitCoins * deltaRepeat,
    repeatCount: deltaRepeat
  };
}

function getOverlayKeyForUser(user) {
  const uid = String(user?.id || "");
  const latest = activeOverlayKeyByUser.get(uid);
  if (latest) return latest;
  if (user?.overlay_key) {
    activeOverlayKeyByUser.set(uid, String(user.overlay_key));
    return String(user.overlay_key);
  }
  return "";
}

function getOrCreateConnector(user) {
  const userId = String(user.id);
  if (user.overlay_key) {
    activeOverlayKeyByUser.set(userId, String(user.overlay_key));
  }

  const existing = connectorsByUser.get(userId);
  if (existing) return existing;

  const connector = createTikTokConnector({
    eulerApiKey,
    topLimit: 20,
    broadcast: (payload) => {
      if (payload?.type === "tiktokStatus") {
        console.log(`[TikTok:${userId}] ${payload.status}: ${payload.message}`);
      } else if (payload?.type === "gift" && payload?.giftEvent) {
        const g = payload.giftEvent;
        console.log(`[TikTok:${userId}] GIFT ${g.nickname}: ${g.giftName} x${g.repeatCount} (${g.coins} coins)`);
      } else if (payload?.type === "state") {
        console.log(`[TikTok:${userId}] LIKE total=${payload.totalLikeCount}, top=${payload.topLikers?.length || 0}`);
      }
      broadcastToUserAndKey(userId, getOverlayKeyForUser(user), payload);
    },
    onKnownGift: async (gift) => {
      if (!gift?.id && !gift?.name) return;
      const giftId = String(gift.id ?? gift.name);
      await supabase
        .from("known_gifts")
        .upsert(
          {
            user_id: user.id,
            id: giftId,
            name: String(gift.name ?? giftId),
            coins: Number(gift.coins ?? 0),
            image: gift.image || null
          },
          { onConflict: "user_id,id" }
        );
      cacheKnownGiftImage(userId, { ...gift, id: giftId });
      broadcastToUserAndKey(userId, getOverlayKeyForUser(user), { type: "knownGift", giftEvent: gift });
    },
    onAlertEvent: async (eventData) => {
      let enriched = {
        id: eventData?.id || `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ...eventData,
        timestamp: eventData?.timestamp || Date.now()
      };

      const kind = String(eventData?.eventType || eventData?.type || "").toLowerCase();
      if (kind === "gift") {
        const normalized = normalizeGiftDelta(user.id, eventData);
        if (!normalized) return;

        const giftImage = await resolveGiftImage(user.id, eventData);
        const matchedRule = await resolveGiftSoundRuleForUser(
          user.id,
          eventData?.giftId ?? eventData?.id,
          eventData?.giftName ?? eventData?.name
        );

        enriched = {
          ...enriched,
          eventType: "gift",
          giftImage,
          image: giftImage,
          coins: normalized.coins,
          repeatCount: normalized.repeatCount,
          hasSavedRule: Boolean(matchedRule),
          soundOverride: matchedRule
            ? {
                ruleKey: matchedRule.giftId,
                soundEnabled: matchedRule.enabled !== false,
                soundMode: matchedRule.mode,
                soundVolume: matchedRule.volume,
                customSoundData: matchedRule.customSoundData || "",
                customSoundName: matchedRule.customSoundName || ""
              }
            : null
        };
      }

      broadcastToUserAndKey(userId, getOverlayKeyForUser(user), {
        type: "alertEvent",
        eventData: enriched
      });
    }
  });

  connectorsByUser.set(userId, connector);
  return connector;
}

wss.on("connection", async (ws, req) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const key = (url.searchParams.get("key") || "").trim();

  let boundUserId = "";
  let boundOverlayKey = "";

  if (key) {
    const { data: owner } = await supabase
      .from("users")
      .select("id, overlay_key, tiktok_username")
      .eq("overlay_key", key)
      .maybeSingle();

    if (owner) {
      boundUserId = String(owner.id);
      boundOverlayKey = String(owner.overlay_key);
      activeOverlayKeyByUser.set(boundUserId, boundOverlayKey);
      addSocketToMap(clientsByUser, boundUserId, ws);
      addSocketToMap(clientsByKey, boundOverlayKey, ws);

      const { data: settingsRow } = await supabase
        .from("overlay_settings")
        .select("like_config, gift_config, alert_config, timer_config, accent_color, updated_at")
        .eq("user_id", owner.id)
        .maybeSingle();

      if (ws.readyState === 1) {
        ws.send(
          JSON.stringify({
            type: "settingsUpdated",
            ...buildSettingsResponse(owner, settingsRow)
          })
        );
        const timerCfg = settingsRow?.timer_config || {};
        ws.send(JSON.stringify(buildTimerSyncPayload(owner.id, timerCfg)));
      }

      const connector = connectorsByUser.get(boundUserId);
      if (connector && ws.readyState === 1) {
        ws.send(JSON.stringify({ type: "tiktokStatus", ...connector.getStatus() }));
        ws.send(JSON.stringify(connector.getBlockStatusPayload()));
        ws.send(
          JSON.stringify({
            type: "leaderboard",
            topLikers: connector.getTopLikers(),
            topGifters: connector.getTopGifters(),
            totalLikeCount: connector.getTotalLikeCount()
          })
        );
      }
    }
  }

  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (msg?.type === "ping") {
        ws.send(JSON.stringify({ type: "pong", timestamp: Date.now() }));
      }
    } catch (_) {}
  });

  ws.on("close", () => {
    removeSocketFromMap(clientsByUser, boundUserId, ws);
    removeSocketFromMap(clientsByKey, boundOverlayKey, ws);
  });
});

// Auth & Settings routes
app.use("/api/settings", settingsRouter);

// Timer runtime sync endpoint
app.post("/api/timer/sync", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const running = Boolean(body.running);
  const seconds = Math.max(0, Math.floor(Number(body.remainingSeconds ?? body.seconds ?? 0) || 0));
  const rawEndAt = Number(body.endAt);
  const now = Date.now();
  const endAt =
    running && Number.isFinite(rawEndAt) && rawEndAt > 0
      ? rawEndAt
      : running
        ? now + seconds * 1000
        : null;

  const runtime = {
    running,
    remainingSeconds: seconds,
    endAt,
    updatedAt: now
  };
  timerRuntimeByUser.set(userId, runtime);

  const payload = {
    type: "timerSync",
    timer: {
      ...body,
      running,
      remainingSeconds: seconds,
      endAt,
      syncedAt: now
    }
  };

  broadcastToUserAndKey(userId, getOverlayKeyForUser(req.user), payload);
  return res.json({ ok: true, timer: payload.timer });
});

app.locals.broadcastSettingsUpdated = (user, row, options = {}) => {
  const previousKey = String(options?.previousOverlayKey || "").trim();
  const overlayKey = getOverlayKeyForUser(user);
  if (previousKey && overlayKey && previousKey !== overlayKey) {
    closeSocketsForKey(previousKey);
  }

  const normalizedUser = {
    ...user,
    overlay_key: overlayKey || user?.overlay_key || ""
  };
  const payload = {
    type: "settingsUpdated",
    ...buildSettingsResponse(normalizedUser, row)
  };
  broadcastToUserAndKey(user.id, overlayKey, payload);
};

// Public gifts endpoint
app.get("/api/gifts/public", async (req, res) => {
  try {
    const key = String(req.query.key || "").trim();
    if (!key) return res.status(400).json({ error: "Missing overlay key" });

    const { data: user, error: userErr } = await supabase
      .from("users")
      .select("id")
      .eq("overlay_key", key)
      .maybeSingle();

    if (userErr) return res.status(500).json({ error: userErr.message });
    if (!user) return res.status(404).json({ error: "Overlay key not found" });

    const { data: gifts, error: giftsError } = await supabase
      .from("known_gifts")
      .select("id, name, coins, image")
      .eq("user_id", user.id)
      .order("coins", { ascending: true })
      .order("name", { ascending: true });

    if (giftsError) return res.status(500).json({ error: giftsError.message });

    const { data: rulesRows, error: rulesError } = await supabase
      .from("gift_sound_rules")
      .select("gift_id, enabled, mode, volume, custom_sound_name, custom_sound_data")
      .eq("user_id", user.id);

    if (rulesError) return res.status(500).json({ error: rulesError.message });

    const giftMap = new Map((gifts || []).map((g) => [String(g.id), g]));
    const giftSoundRules = {};

    for (const r of rulesRows || []) {
      const giftId = String(r.gift_id);
      const gift = giftMap.get(giftId);
      giftSoundRules[giftId] = {
        giftId,
        giftName: gift?.name || giftId,
        image: gift?.image || null,
        enabled: Number(r.enabled) !== 0,
        mode: r.mode || "default",
        volume: Number(r.volume ?? 0.8),
        customSoundName: r.custom_sound_name || null,
        customSoundData: r.custom_sound_data || null
      };
    }

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    return res.json({ knownGifts: gifts || [], giftSoundRules });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to load public gifts" });
  }
});

function sanitizeUser(u) {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    tiktokUsername: u.tiktok_username,
    overlayKey: u.overlay_key
  };
}

async function ensureOverlaySettings(userId) {
  await supabase
    .from("overlay_settings")
    .upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
}

app.get("/api/config", (req, res) => {
  res.json({
    googleClientId: process.env.GOOGLE_CLIENT_ID || "",
    hasEulerApiKey: Boolean(eulerApiKey)
  });
});

app.post("/api/auth/register", async (req, res) => {
  try {
    const username = String(req.body?.username || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const tiktokUsername = String(req.body?.tiktokUsername || "").trim();

    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
      return res.status(400).json({ error: "username ต้องเป็น a-z, 0-9, _ ความยาว 3-30 ตัว" });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "รหัสผ่านต้องอย่างน้อย 6 ตัวอักษร" });
    }

    const { data: existing } = await supabase
      .from("users")
      .select("id")
      .eq("username", username)
      .maybeSingle();

    if (existing) {
      return res.status(409).json({ error: "username นี้ถูกใช้งานแล้ว" });
    }

    const passwordHash = await hashPassword(password);
    const overlayKey = generateOverlayKey();

    const { data: user, error } = await supabase
      .from("users")
      .insert({
        username,
        password_hash: passwordHash,
        tiktok_username: tiktokUsername,
        overlay_key: overlayKey
      })
      .select("*")
      .single();

    if (error) return res.status(500).json({ error: error.message });

    await ensureOverlaySettings(user.id);
    activeOverlayKeyByUser.set(String(user.id), String(user.overlay_key));
    return res.status(201).json({ token: signToken(user), user: sanitizeUser(user) });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Register failed" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const username = String(req.body?.username || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    const { data: user, error } = await supabase
      .from("users")
      .select("*")
      .eq("username", username)
      .maybeSingle();

    if (error || !user || !(await verifyPassword(password, user.password_hash))) {
      return res.status(401).json({ error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" });
    }

    await ensureOverlaySettings(user.id);
    activeOverlayKeyByUser.set(String(user.id), String(user.overlay_key));
    return res.json({ token: signToken(user), user: sanitizeUser(user) });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Login failed" });
  }
});

app.post("/api/auth/google", async (req, res) => {
  try {
    const credential = String(req.body?.credential || "");
    if (!credential) return res.status(400).json({ error: "Missing credential" });

    const googleUser = await verifyGoogleCredential(credential);

    let { data: user } = await supabase
      .from("users")
      .select("*")
      .eq("google_sub", googleUser.googleSub)
      .maybeSingle();

    if (!user && googleUser.email) {
      const { data: byEmail } = await supabase
        .from("users")
        .select("*")
        .eq("email", googleUser.email)
        .maybeSingle();

      if (byEmail) {
        const { data: linked } = await supabase
          .from("users")
          .update({ google_sub: googleUser.googleSub })
          .eq("id", byEmail.id)
          .select("*")
          .single();
        user = linked;
      }
    }

    if (!user) {
      const baseName = (googleUser.email?.split("@")[0] || "user")
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, "_")
        .slice(0, 20);
      const uniqueUsername = `${baseName}_${Math.floor(1000 + Math.random() * 9000)}`;

      const { data: created, error } = await supabase
        .from("users")
        .insert({
          username: uniqueUsername,
          email: googleUser.email,
          google_sub: googleUser.googleSub,
          password_hash: null,
          tiktok_username: "",
          overlay_key: generateOverlayKey()
        })
        .select("*")
        .single();

      if (error) return res.status(500).json({ error: error.message });
      user = created;
    }

    await ensureOverlaySettings(user.id);
    activeOverlayKeyByUser.set(String(user.id), String(user.overlay_key));
    return res.json({ token: signToken(user), user: sanitizeUser(user) });
  } catch (err) {
    return res.status(401).json({ error: err.message || "Google auth failed" });
  }
});

app.get("/api/me", requireAuth, (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
});

// TikTok Live connection routes
app.get("/api/tiktok/status", requireAuth, (req, res) => {
  const connector = getOrCreateConnector(req.user);
  res.json({
    ok: true,
    hasEulerApiKey: Boolean(eulerApiKey),
    status: connector.getStatus(),
    blockStatus: connector.getBlockStatusPayload()
  });
});

app.post("/api/tiktok/connect", requireAuth, async (req, res) => {
  const username = String(req.body?.username || req.user.tiktok_username || "")
    .trim()
    .replace(/^@+/, "");

  if (!username) {
    return res.status(400).json({ ok: false, error: "กรุณาระบุ TikTok username" });
  }

  await supabase
    .from("users")
    .update({ tiktok_username: username })
    .eq("id", req.user.id);

  const connector = getOrCreateConnector({ ...req.user, tiktok_username: username });
  const status = await connector.connect(username);
  const ok = status.status === "online" || status.status === "checking";
  return res.status(ok ? 200 : 400).json({ ok, ...status });
});

app.post("/api/tiktok/disconnect", requireAuth, (req, res) => {
  const connector = getOrCreateConnector(req.user);
  const status = connector.disconnect("ตัดการเชื่อมต่อแล้ว");
  return res.json({ ok: true, ...status });
});

app.post("/api/tiktok/simulate-go-live", requireAuth, (req, res) => {
  const connector = getOrCreateConnector(req.user);
  const status = connector.simulateGoLive(req.body?.username || req.user.tiktok_username);
  return res.json({ ok: true, ...status });
});

app.post("/api/tiktok/simulate-end-live", requireAuth, (req, res) => {
  const connector = getOrCreateConnector(req.user);
  const status = connector.simulateEndLive();
  return res.json({ ok: true, ...status });
});

// Gifts routes
app.get("/api/gifts", requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;

    const { data: gifts, error: giftsError } = await supabase
      .from("known_gifts")
      .select("id, name, coins, image")
      .eq("user_id", userId)
      .order("coins", { ascending: true })
      .order("name", { ascending: true });

    if (giftsError) return res.status(500).json({ error: giftsError.message });

    const { data: rulesRows, error: rulesError } = await supabase
      .from("gift_sound_rules")
      .select("gift_id, enabled, mode, volume, custom_sound_name, custom_sound_data")
      .eq("user_id", userId);

    if (rulesError) return res.status(500).json({ error: rulesError.message });

    const giftMap = new Map((gifts || []).map((g) => [String(g.id), g]));
    const giftSoundRules = {};

    for (const r of rulesRows || []) {
      const giftId = String(r.gift_id);
      const gift = giftMap.get(giftId);
      giftSoundRules[giftId] = {
        giftId,
        giftName: gift?.name || giftId,
        image: gift?.image || null,
        enabled: Number(r.enabled) !== 0,
        mode: r.mode || "default",
        volume: Number(r.volume ?? 0.8),
        customSoundName: r.custom_sound_name || null,
        customSoundData: r.custom_sound_data || null
      };
    }

    return res.json({ knownGifts: gifts || [], giftSoundRules });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to load gifts" });
  }
});

app.post("/api/gifts/import", requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const knownGifts = Array.isArray(req.body?.knownGifts) ? req.body.knownGifts : [];
    const rules =
      req.body?.giftSoundRules && typeof req.body.giftSoundRules === "object"
        ? req.body.giftSoundRules
        : {};

    const giftMap = new Map();
    for (const g of knownGifts) {
      if (!g || (g.id === undefined && !g.name)) continue;
      const id = String(g.id ?? g.name).trim();
      if (!id) continue;
      giftMap.set(id, {
        user_id: userId,
        id,
        name: String(g.name ?? id).trim(),
        coins: Number(g.coins ?? 0) || 0,
        image: g.image || null
      });
    }
    const giftRows = Array.from(giftMap.values());

    const ruleMap = new Map();
    for (const [key, r] of Object.entries(rules)) {
      if (!r || typeof r !== "object") continue;
      const giftId = String(r.giftId ?? key).trim();
      if (!giftId) continue;

      const mode = String(r.mode || "default");
      const rawAudio = typeof r.customSoundData === "string" ? r.customSoundData.trim() : "";
      if (rawAudio.length > MAX_AUDIO_DATA_URL_LEN) {
        return res.status(400).json({ error: `ไฟล์เสียงของ ${giftId} ใหญ่เกินกำหนด` });
      }
      if (mode === "custom" && !rawAudio) {
        return res.status(400).json({ error: `โหมด custom ของ ${giftId} ต้องมีไฟล์เสียง` });
      }

      const volRaw = Number(r.volume ?? 0.8);
      const volume = Number.isFinite(volRaw)
        ? (volRaw > 1 ? Math.max(0, Math.min(1, volRaw / 100)) : Math.max(0, Math.min(1, volRaw)))
        : 0.8;

      ruleMap.set(giftId, {
        user_id: userId,
        gift_id: giftId,
        enabled: r.enabled === false ? 0 : 1,
        mode,
        volume,
        custom_sound_name: mode === "custom" ? (r.customSoundName || null) : null,
        custom_sound_data: mode === "custom" ? rawAudio : null
      });
    }
    const ruleRows = Array.from(ruleMap.values());

    const chunkSize = 200;

    if (giftRows.length) {
      for (let i = 0; i < giftRows.length; i += chunkSize) {
        const batch = giftRows.slice(i, i + chunkSize);
        const { error: giftError } = await supabase
          .from("known_gifts")
          .upsert(batch, { onConflict: "user_id,id" });
        if (giftError) return res.status(500).json({ error: giftError.message });
      }
      giftImageCacheByUser.delete(String(userId));
    }

    if (ruleRows.length) {
      for (let i = 0; i < ruleRows.length; i += chunkSize) {
        const batch = ruleRows.slice(i, i + chunkSize);
        const { error: ruleError } = await supabase
          .from("gift_sound_rules")
          .upsert(batch, { onConflict: "user_id,gift_id" });
        if (ruleError) return res.status(500).json({ error: ruleError.message });
      }
      giftSoundRulesCacheByUser.delete(String(userId));
    }

    return res.json({
      ok: true,
      importedGifts: giftRows.length,
      importedRules: ruleRows.length
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Import failed" });
  }
});

app.delete("/api/gifts/rules/:giftId", requireAuth, async (req, res) => {
  try {
    const giftId = String(req.params.giftId || "").trim();
    if (!giftId) return res.status(400).json({ error: "Missing giftId" });

    const { error } = await supabase
      .from("gift_sound_rules")
      .delete()
      .eq("user_id", req.user.id)
      .eq("gift_id", giftId);

    if (error) return res.status(500).json({ error: error.message });
    giftSoundRulesCacheByUser.delete(String(req.user.id));
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Delete rule failed" });
  }
});

app.get("/login.html", (req, res) => res.redirect("/login/login.html"));
app.get("/admin.html", (req, res) => res.redirect("/admin/admin.html"));

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}/login/login.html`);
});