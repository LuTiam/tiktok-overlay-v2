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
import settingsRouter from "./src/routes/settings.js";
import { createTikTokConnector, loadEulerApiKey } from "./tiktok-connector.js";

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const APP_BASE_DIR = path.resolve(".");
const IS_RENDER = Boolean(process.env.RENDER);

app.use(express.json({ limit: "25mb" }));
app.use(express.static(path.resolve(APP_BASE_DIR, "public")));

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

const eulerApiKey = loadEulerApiKey({
  baseDir: APP_BASE_DIR,
  isRender: IS_RENDER
});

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

function broadcastToUser(userId, payload) {
  const raw = JSON.stringify(payload);
  const sockets = clientsByUser.get(String(userId));
  if (!sockets) return;
  for (const ws of sockets) {
    if (ws.readyState === 1) ws.send(raw);
  }
}

function broadcastToOverlayKey(overlayKey, payload) {
  if (!overlayKey) return;
  const raw = JSON.stringify(payload);
  const sockets = clientsByKey.get(String(overlayKey));
  if (!sockets) return;
  for (const ws of sockets) {
    if (ws.readyState === 1) ws.send(raw);
  }
}

function cacheKnownGiftImage(userId, gift) {
  const uid = String(userId || "");
  if (!uid || !gift) return;
  let map = giftImageCacheByUser.get(uid);
  if (!map) {
    map = new Map();
    giftImageCacheByUser.set(uid, map);
  }
  const img = String(gift.image || "").trim();
  if (!img) return;
  if (gift.id !== undefined && gift.id !== null) {
    map.set(`id:${String(gift.id).trim().toLowerCase()}`, img);
  }
  if (gift.name) {
    map.set(`name:${String(gift.name).trim().toLowerCase()}`, img);
  }
}

async function resolveGiftImage(userId, eventData) {
  const uid = String(userId || "");
  const direct = String(eventData?.giftImage || eventData?.image || "").trim();
  if (direct) return direct;

  const giftId = String(eventData?.giftId ?? eventData?.id ?? "").trim().toLowerCase();
  const giftName = String(eventData?.giftName ?? eventData?.name ?? "").trim().toLowerCase();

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
      if (g.id) map.set(`id:${String(g.id).trim().toLowerCase()}`, img);
      if (g.name) map.set(`name:${String(g.name).trim().toLowerCase()}`, img);
    }
    giftImageCacheByUser.set(uid, map);
  }

  if (giftId && map.has(`id:${giftId}`)) return map.get(`id:${giftId}`);
  if (giftName && map.has(`name:${giftName}`)) return map.get(`name:${giftName}`);
  return "";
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
    topLimit: 5,
    broadcast: (payload) => {
      broadcastToUser(userId, payload);
      broadcastToOverlayKey(getOverlayKeyForUser(user), payload);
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
      broadcastToUser(userId, { type: "knownGift", giftEvent: gift });
      broadcastToOverlayKey(getOverlayKeyForUser(user), { type: "knownGift", giftEvent: gift });
    },
    onAlertEvent: async (eventData) => {
      let enriched = eventData;
      if (eventData?.type === "gift") {
        const giftImage = await resolveGiftImage(user.id, eventData);
        enriched = { ...eventData, giftImage };
      }
      broadcastToUser(userId, { type: "alertEvent", eventData: enriched });
      broadcastToOverlayKey(getOverlayKeyForUser(user), { type: "alertEvent", eventData: enriched });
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
      .select("id, overlay_key")
      .eq("overlay_key", key)
      .maybeSingle();

    if (owner) {
      boundUserId = String(owner.id);
      boundOverlayKey = String(owner.overlay_key);
      activeOverlayKeyByUser.set(boundUserId, boundOverlayKey);
      addSocketToMap(clientsByUser, boundUserId, ws);
      addSocketToMap(clientsByKey, boundOverlayKey, ws);

      const connector = connectorsByUser.get(boundUserId);
      if (connector) {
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

    const giftRows = knownGifts
      .filter((g) => g && (g.id !== undefined || g.name))
      .map((g) => ({
        user_id: userId,
        id: String(g.id ?? g.name),
        name: String(g.name ?? g.id ?? ""),
        coins: Number(g.coins ?? 0),
        image: g.image || null
      }));

    if (giftRows.length) {
      const { error: giftError } = await supabase
        .from("known_gifts")
        .upsert(giftRows, { onConflict: "user_id,id" });
      if (giftError) return res.status(500).json({ error: giftError.message });
      giftImageCacheByUser.delete(String(userId));
    }

    const ruleRows = Object.entries(rules)
      .filter(([, r]) => r && typeof r === "object")
      .map(([key, r]) => ({
        user_id: userId,
        gift_id: String(r.giftId ?? key),
        enabled: r.enabled === false ? 0 : 1,
        mode: String(r.mode || "default"),
        volume: Number(r.volume ?? 0.8),
        custom_sound_name: r.customSoundName || null,
        custom_sound_data: r.customSoundData || null
      }));

    if (ruleRows.length) {
      const { error: ruleError } = await supabase
        .from("gift_sound_rules")
        .upsert(ruleRows, { onConflict: "user_id,gift_id" });
      if (ruleError) return res.status(500).json({ error: ruleError.message });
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

app.get("/login.html", (req, res) => res.redirect("/login/login.html"));
app.get("/admin.html", (req, res) => res.redirect("/admin/admin.html"));

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}/login/login.html`);
});