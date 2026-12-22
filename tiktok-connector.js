import { TikTokLiveConnection, WebcastEvent, ControlEvent } from 'tiktok-live-connector';
import fs from 'fs';
import path from 'path';

const MAX_AUTO_RECONNECT_ATTEMPTS = 5;
const STALE_STATS_TTL_MS = 10 * 60 * 1000;
const RECONNECT_DELAYS_MS = [3000, 6000, 12000, 20000, 30000];
const MIN_CONNECT_GAP_MS = 5000;

export function loadEulerApiKey({ baseDir, isRender = false }) {
  const envFile = path.resolve(baseDir, '.env');
  if (!isRender && fs.existsSync(envFile)) {
    const rawEnv = fs.readFileSync(envFile, 'utf-8');
    for (const line of rawEnv.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
  return String(process.env.EULER_API_KEY || '').trim();
}

function extractAvatarUrl(u) {
  if (!u) return '';
  const candidates = [
    u.profilePictureUrl,
    u.avatarThumb,
    u.avatarMedium,
    u.avatarLarger,
    u.profilePicture
  ];
  for (const item of candidates) {
    if (!item) continue;
    if (typeof item === 'string' && item.startsWith('http')) return item;
    if (Array.isArray(item.urlList) && item.urlList.length > 0) {
      const jpegUrl = item.urlList.find((url) => url.includes('.jpeg') || url.includes('.jpg'));
      return jpegUrl || item.urlList[0];
    }
  }
  return '';
}

function extractGiftImageUrl(raw) {
  if (!raw || typeof raw !== 'object') return '';
  const candidates = [
    raw.image,
    raw.giftImage,
    raw.giftPictureUrl,
    raw.pictureUrl,
    raw.iconUrl,
    raw.giftIcon,
    raw.imageUrl,
    raw.icon?.urlList?.[0],
    raw.icon?.urlList?.[1],
    raw.icon?.url_list?.[0],
    raw.gift?.icon?.urlList?.[0],
    raw.gift?.icon?.urlList?.[1],
    raw.gift?.icon?.url_list?.[0],
    raw.gift?.image?.urlList?.[0],
    raw.gift?.image?.url_list?.[0]
  ];
  for (const c of candidates) {
    if (typeof c === 'string') {
      const trimmed = c.trim();
      if (trimmed.startsWith('http') || /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
        return trimmed;
      }
    }
  }
  return '';
}

function normalizeGiftId(val) {
  return String(val ?? '').trim();
}

function isNumericGiftId(val) {
  return /^\d+$/.test(String(val ?? '').trim());
}

function isSubStickerId(val) {
  return /^sub_/i.test(String(val ?? '').trim());
}

function formatSubStickerDisplayName(rawName, stickerId) {
  const cleaned = String(rawName ?? '')
    .replace(/^sub\s*sticker\s*#?\s*/i, '')
    .trim();
  const baseName = cleaned || stickerId;
  return /^สติ๊กเกอร์\s*\(/i.test(baseName) ? baseName : `สติ๊กเกอร์(${baseName})`;
}

export function createTikTokConnector({
  eulerApiKey,
  broadcast,
  onKnownGift,
  onAlertEvent,
  topLimit = 20
}) {
  let tiktokConnection = null;
  let isConnecting = false;
  let isSimulatedLive = false;
  let lastConnectAttemptAt = 0;
  let connectAttempts = 0;
  let currentUsername = '';

  let isStreamReady = false;
  let streamReadyAt = 0;
  let streamReadyTimer = null;

  let autoReconnectTimer = null;
  let autoReconnectAttempts = 0;
  let autoReconnectUsername = '';
  let disconnectedAt = 0;
  let staleStatsCleanupTimer = null;
  let likeBroadcastTimer = null;

  const userLikes = new Map();
  const userGifts = new Map();
  const avatarCache = new Map();
  const giftStreakTotals = new Map();
  const giftStreakRepeatCounts = new Map();
  const recentGiftEventTimestamps = new Map();
  let totalLikeCounter = 0;

  const blockMonitor = {
    isBlocked: false,
    blockType: 'none',
    message: 'ปกติ (ยังไม่โดนบล็อก)',
    rawError: null,
    blockedAt: null,
    retryAfterSec: 0,
    lastCheckedAt: null
  };

  let currentStatus = {
    status: 'offline',
    message: eulerApiKey
      ? 'พร้อมเชื่อมต่อ TikTok Live (Euler Stream API Key)'
      : 'กรุณาตั้งค่า EULER_API_KEY ใน Environment ก่อนกดเชื่อมต่อ'
  };

  function hasValidEulerApiKey() {
    return Boolean(String(eulerApiKey || '').trim());
  }

  function setStreamNotReady() {
    isStreamReady = false;
    streamReadyAt = 0;
    if (streamReadyTimer) {
      clearTimeout(streamReadyTimer);
      streamReadyTimer = null;
    }
  }

  function markStreamReadyAfterInitialBurst(delayMs = 1500) {
    setStreamNotReady();
    streamReadyTimer = setTimeout(() => {
      isStreamReady = true;
      streamReadyAt = Date.now();
      streamReadyTimer = null;
    }, delayMs);
  }

  function clearAutoReconnectTimer() {
    if (autoReconnectTimer) {
      clearTimeout(autoReconnectTimer);
      autoReconnectTimer = null;
    }
  }

  function clearStaleStatsCleanupTimer() {
    if (staleStatsCleanupTimer) {
      clearTimeout(staleStatsCleanupTimer);
      staleStatsCleanupTimer = null;
    }
  }

  function cancelRecoveryTimers() {
    clearAutoReconnectTimer();
    clearStaleStatsCleanupTimer();
    autoReconnectAttempts = 0;
    autoReconnectUsername = '';
    disconnectedAt = 0;
  }

  function clearScheduledLikeBroadcast() {
    if (likeBroadcastTimer) {
      clearTimeout(likeBroadcastTimer);
      likeBroadcastTimer = null;
    }
  }

  function getTopLikers() {
    return Array.from(userLikes.entries())
      .map(([user, info]) => ({
        user,
        nickname: info.nickname,
        count: info.count,
        profilePictureUrl: info.profilePictureUrl || ''
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, topLimit);
  }

  function getTopGifters() {
    return Array.from(userGifts.entries())
      .map(([user, info]) => ({
        user,
        nickname: info.nickname,
        count: info.coins,
        profilePictureUrl: info.profilePictureUrl || ''
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, topLimit);
  }

  function resetLiveSessionStats() {
    clearScheduledLikeBroadcast();
    userLikes.clear();
    userGifts.clear();
    giftStreakTotals.clear();
    giftStreakRepeatCounts.clear();
    recentGiftEventTimestamps.clear();
    totalLikeCounter = 0;

    broadcast({ type: 'leaderboard', topLikers: [], topGifters: [], totalLikeCount: 0 });
    broadcast({ type: 'giftLeaderboard', topGifters: [] });
    broadcast({ type: 'resetLikes' });
    broadcast({ type: 'resetGifts' });
  }

  function scheduleLikeBroadcast() {
    if (likeBroadcastTimer) return;
    likeBroadcastTimer = setTimeout(() => {
      likeBroadcastTimer = null;
      broadcast({
        type: 'state',
        totalLikeCount: totalLikeCounter,
        topLikers: getTopLikers()
      });
    }, 100);
  }

  function classifyTikTokError(err) {
    const status = err?.status || err?.statusCode || err?.response?.status || 0;
    const msg = String(err?.message || err || '');
    const lower = msg.toLowerCase();

    if (lower.includes('missing euler api key') || lower.includes('invalid api key') || status === 401) {
      return { isBlocked: false, blockType: 'missing_api_key', message: 'Euler Stream API Key ไม่ถูกต้องหรือไม่ได้ตั้งค่า', retryAfterSec: 0 };
    }
    if (lower.includes('offline') || lower.includes('not live') || lower.includes('room not found')) {
      return { isBlocked: false, blockType: 'none', message: 'ช่องนี้ยังไม่เปิดไลฟ์', retryAfterSec: 0 };
    }
    if (status === 429 || lower.includes('429') || lower.includes('rate limit')) {
      return { isBlocked: false, blockType: 'rate_limit_429', message: 'จำกัดความถี่คำขอชั่วคราว (429)', retryAfterSec: 15 };
    }
    if (status === 403 || lower.includes('403') || lower.includes('captcha') || lower.includes('blocked')) {
      return { isBlocked: false, blockType: 'captcha_or_waf', message: 'TikTok Web ปฏิเสธคำขอโดยตรง (403)', retryAfterSec: 10 };
    }
    if (lower.includes('sign') || lower.includes('euler')) {
      return { isBlocked: false, blockType: 'euler_api_error', message: 'ตรวจสอบการเชื่อมต่อหรือโควตา Euler Stream API Key', retryAfterSec: 15 };
    }
    return { isBlocked: false, blockType: 'network_error', message: `เชื่อมต่อไม่สำเร็จ: ${msg.slice(0, 120)}`, retryAfterSec: 0 };
  }

  function getBlockStatusPayload() {
    let remainingCooldownSec = 0;
    if (blockMonitor.isBlocked && blockMonitor.blockedAt && blockMonitor.retryAfterSec > 0) {
      const elapsedSec = Math.floor((Date.now() - blockMonitor.blockedAt) / 1000);
      remainingCooldownSec = Math.max(0, blockMonitor.retryAfterSec - elapsedSec);
      if (remainingCooldownSec === 0) {
        blockMonitor.isBlocked = false;
        blockMonitor.blockType = 'none';
        blockMonitor.message = 'พ้นช่วงพักแล้ว';
      }
    }
    return { type: 'blockStatus', ...blockMonitor, remainingCooldownSec };
  }

  function scheduleStaleStatsCleanup() {
    clearStaleStatsCleanupTimer();
    if (!disconnectedAt) disconnectedAt = Date.now();
    staleStatsCleanupTimer = setTimeout(() => {
      staleStatsCleanupTimer = null;
      if (tiktokConnection?.roomId || isSimulatedLive) return;
      resetLiveSessionStats();
      disconnectedAt = 0;
      currentStatus = { status: 'offline', message: 'ไม่ได้เชื่อมต่อเกิน 10 นาที — ล้างสถิติค้างแล้ว' };
      broadcast({ type: 'tiktokStatus', ...currentStatus });
    }, STALE_STATS_TTL_MS);
  }

  function scheduleAutoReconnect(targetUsername) {
    const cleanUser = String(targetUsername || '').trim().replace(/^@+/, '');
    if (!cleanUser || !hasValidEulerApiKey() || isSimulatedLive) return;
    if (autoReconnectAttempts >= MAX_AUTO_RECONNECT_ATTEMPTS) {
      currentStatus = {
        status: 'offline',
        message: `เชื่อมต่อ @${cleanUser} ใหม่ครบ ${MAX_AUTO_RECONNECT_ATTEMPTS} รอบแล้วยังไม่สำเร็จ`
      };
      broadcast({ type: 'tiktokStatus', ...currentStatus });
      return;
    }

    clearAutoReconnectTimer();
    const delayMs = RECONNECT_DELAYS_MS[Math.min(autoReconnectAttempts, RECONNECT_DELAYS_MS.length - 1)];
    autoReconnectAttempts += 1;
    autoReconnectUsername = cleanUser;

    currentStatus = {
      status: 'checking',
      message: `หลุดการเชื่อมต่อ — เตรียมเชื่อม @${cleanUser} ใหม่รอบที่ ${autoReconnectAttempts}/${MAX_AUTO_RECONNECT_ATTEMPTS}`
    };
    broadcast({ type: 'tiktokStatus', ...currentStatus });

    autoReconnectTimer = setTimeout(async () => {
      autoReconnectTimer = null;
      if (tiktokConnection?.roomId || isSimulatedLive) return;
      await connect(cleanUser, { preserveStats: true, fromAutoReconnect: true });
    }, delayMs);
  }

  function cleanupConnection() {
    setStreamNotReady();
    isSimulatedLive = false;
    if (tiktokConnection) {
      try {
        tiktokConnection.removeAllListeners();
        tiktokConnection.disconnect?.();
      } catch (_) {}
      tiktokConnection = null;
    }
  }

  function disconnect(reasonMessage = 'ตัดการเชื่อมต่อแล้ว') {
    cancelRecoveryTimers();
    cleanupConnection();
    isConnecting = false;
    currentStatus = { status: 'offline', message: reasonMessage };
    broadcast({ type: 'tiktokStatus', ...currentStatus });
    return currentStatus;
  }

  function ingestSubStickers(data = {}) {
    const userObj = data.user || data;
    const nickname = String(userObj?.nickname || userObj?.uniqueId || 'ผู้ชม').trim() || 'ผู้ชม';
    const displayId = String(userObj?.displayId || userObj?.uniqueId || nickname).trim() || nickname;
    const rawEmotes = Array.isArray(data.emotes) ? data.emotes : (data.emote ? [data.emote] : []);
    if (!rawEmotes.length) return;

    const now = Date.now();
    const canPlaySound = isStreamReady && streamReadyAt > 0 && (now - streamReadyAt) >= 0;

    rawEmotes.forEach((em, idx) => {
      const emoteObj = em?.emote || em || {};
      const rawId = String(emoteObj.emoteId ?? emoteObj.id ?? em?.emoteId ?? em?.id ?? `emote_${idx}`).trim();
      const stickerId = isSubStickerId(rawId) ? rawId : `sub_${rawId}`;
      const displayName = formatSubStickerDisplayName(emoteObj.name ?? emoteObj.emoteName ?? stickerId, stickerId);
      const image = extractGiftImageUrl(emoteObj) || emoteObj.image?.urlList?.[0] || '';

      onKnownGift?.({ id: stickerId, name: displayName, coins: 0, image });
      broadcast({
        type: 'subSticker',
        stickerEvent: {
          id: `${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          giftId: stickerId,
          giftName: displayName,
          nickname,
          uniqueId: displayId,
          image,
          playSound: canPlaySound && idx === 0,
          timestamp: now
        }
      });
    });
  }

  async function connect(rawUsername, options = {}) {
    const preserveStats = Boolean(options.preserveStats);
    const fromAutoReconnect = Boolean(options.fromAutoReconnect);
    const cleanInput = String(rawUsername || currentUsername || '').trim().replace(/^@+/, '');

    if (!cleanInput) {
      currentStatus = { status: 'offline', message: 'กรุณาระบุ Username ช่อง TikTok ก่อนกดเชื่อมต่อ' };
      broadcast({ type: 'tiktokStatus', ...currentStatus });
      return currentStatus;
    }
    currentUsername = cleanInput;

    if (!hasValidEulerApiKey()) {
      currentStatus = { status: 'offline', message: 'ไม่พบ EULER_API_KEY ใน Environment' };
      broadcast({ type: 'tiktokStatus', ...currentStatus });
      return currentStatus;
    }

    if (isConnecting) {
      return { status: 'checking', message: 'กำลังดำเนินการเชื่อมต่ออยู่...' };
    }

    const now = Date.now();
    const waitGap = MIN_CONNECT_GAP_MS - (now - lastConnectAttemptAt);
    if (!fromAutoReconnect && waitGap > 0) {
      return { status: 'offline', message: `รออีก ${Math.ceil(waitGap / 1000)} วินาทีก่อนกดเชื่อมต่ออีกครั้ง` };
    }

    const isStaleExpired = disconnectedAt > 0 && (now - disconnectedAt >= STALE_STATS_TTL_MS);
    const isChannelChanged = Boolean(autoReconnectUsername) && autoReconnectUsername.toLowerCase() !== cleanInput.toLowerCase();
    if (isStaleExpired || (!preserveStats && isChannelChanged)) {
      cancelRecoveryTimers();
      resetLiveSessionStats();
    }

    if (!fromAutoReconnect) {
      clearAutoReconnectTimer();
      autoReconnectAttempts = 0;
    }

    isConnecting = true;
    lastConnectAttemptAt = now;
    connectAttempts += 1;
    cleanupConnection();

    currentStatus = {
      status: 'checking',
      message: fromAutoReconnect
        ? `กำลังเชื่อม @${cleanInput} ใหม่รอบที่ ${autoReconnectAttempts}/${MAX_AUTO_RECONNECT_ATTEMPTS}...`
        : `กำลังเชื่อมต่อ @${cleanInput} (ครั้งที่ ${connectAttempts})...`
    };
    broadcast({ type: 'tiktokStatus', ...currentStatus });

    tiktokConnection = new TikTokLiveConnection(cleanInput, {
      processInitialData: true,
      enableExtendedGiftInfo: false,
      signApiKey: eulerApiKey,
      requestOptions: {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Referer: 'https://www.tiktok.com/'
        }
      }
    });

    const saveAvatar = (data) => {
      const u = data?.user || data;
      if (!u) return;
      const key = String(u.userId || u.uniqueId || u.secUid || u.nickname);
      const pic = extractAvatarUrl(u);
      if (key && pic && avatarCache.get(key) !== pic) {
        avatarCache.set(key, pic);
        if (userLikes.has(key)) {
          userLikes.get(key).profilePictureUrl = pic;
          scheduleLikeBroadcast();
        }
        if (userGifts.has(key)) {
          userGifts.get(key).profilePictureUrl = pic;
          broadcast({ type: 'giftLeaderboard', topGifters: getTopGifters() });
        }
      }
    };

    tiktokConnection.on(WebcastEvent.MEMBER, saveAvatar);
    tiktokConnection.on(WebcastEvent.CHAT, (data) => {
      saveAvatar(data);
      if (Array.isArray(data?.emotes) && data.emotes.length > 0) ingestSubStickers(data);
    });
    if (WebcastEvent.EMOTE) {
      tiktokConnection.on(WebcastEvent.EMOTE, (data) => {
        saveAvatar(data);
        ingestSubStickers(data);
      });
    }

    for (const [evConst, evName] of [
      [WebcastEvent.FOLLOW, 'follow'],
      [WebcastEvent.SHARE, 'share'],
      [WebcastEvent.SUPER_FAN, 'superfan'],
      [WebcastEvent.SUBSCRIBE, 'subscribe']
    ]) {
      if (!evConst) continue;
      tiktokConnection.on(evConst, (data) => {
        saveAvatar(data);
        const u = data?.user || data;
        const nickname = String(u?.nickname || u?.uniqueId || 'ผู้ชม');
        const uniqueId = String(u?.displayId || u?.uniqueId || nickname);
        const eventData = {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          eventType: evName,
          nickname,
          uniqueId,
          profilePictureUrl: avatarCache.get(uniqueId) || extractAvatarUrl(u) || '',
          timestamp: Date.now()
        };
        onAlertEvent?.(eventData);
      });
    }

    tiktokConnection.on(WebcastEvent.GIFT, (data) => {
      saveAvatar(data);
      const u = data?.user || data;
      const nickname = u?.nickname || u?.uniqueId || 'ผู้ชม';
      const displayId = u?.displayId || u?.uniqueId || nickname;
      const userKey = String(u?.userId || u?.uniqueId || u?.secUid || nickname);
      const giftId = normalizeGiftId(data.giftId ?? data.gift?.id ?? 'gift');
      const giftName = String(data.giftName || data.gift?.name || `Gift #${giftId}`).trim();
      const giftImage = extractGiftImageUrl(data);
      const hasExplicitUnitCoins =
        data.diamondCount !== undefined || data.gift?.diamondCount !== undefined || data.coins !== undefined;
      const unitCoins = hasExplicitUnitCoins
        ? Math.max(0, Number(data.diamondCount ?? data.gift?.diamondCount ?? data.coins ?? 0) || 0)
        : 0;
      const repeatCount = Math.max(1, Number(data.repeatCount || 1));
      const totalDiamondCount = Number(data.totalDiamondCount || 0);
      const streakCoins = totalDiamondCount > 0 ? totalDiamondCount : unitCoins * repeatCount;
      const groupId = String(data.groupId || data.repeatId || 'default');
      const msgId = String(data.msgId || data.eventId || data.streakId || '');
      const isStreakFinished = data.repeatEnd === 1 || data.repeatEnd === true;
      const isStreakable = Number(data.giftType) === 1 || data.repeatEnd !== undefined;

      console.log('[RAW GIFT]', {
        user: displayId,
        giftId,
        giftName,
        giftType: data.giftType,
        repeatCount,
        repeatEnd: data.repeatEnd,
        diamondCount: data.diamondCount,
        totalDiamondCount,
        groupId,
        msgId
      });

      const streakKey = `${userKey}_${giftId}_${groupId}`;
      const prevCoins = giftStreakTotals.get(streakKey) || 0;
      const prevRepeat = giftStreakRepeatCounts.get(streakKey) || 0;

      let deltaCoins = streakCoins;
      let deltaRepeat = repeatCount;

      if (isStreakable) {
        deltaCoins = streakCoins >= prevCoins ? streakCoins - prevCoins : streakCoins;
        deltaRepeat = repeatCount >= prevRepeat ? repeatCount - prevRepeat : repeatCount;

        giftStreakTotals.set(streakKey, streakCoins);
        giftStreakRepeatCounts.set(streakKey, repeatCount);

        if (isStreakFinished) {
          setTimeout(() => {
            giftStreakTotals.delete(streakKey);
            giftStreakRepeatCounts.delete(streakKey);
          }, 8000);
        }

        if (deltaRepeat <= 0 && deltaCoins <= 0) return;
      } else {
        const dedupKey = `gift_${userKey}_${giftId}_${streakCoins}_${repeatCount}`;
        const lastSeen = recentGiftEventTimestamps.get(dedupKey) || 0;
        if (Date.now() - lastSeen < 2000) return;
        recentGiftEventTimestamps.set(dedupKey, Date.now());
        setTimeout(() => recentGiftEventTimestamps.delete(dedupKey), 5000);
      }

      const profilePictureUrl = avatarCache.get(userKey) || extractAvatarUrl(u) || '';
      const record = userGifts.get(userKey) || { nickname, coins: 0, profilePictureUrl };
      record.nickname = nickname;
      if (profilePictureUrl) record.profilePictureUrl = profilePictureUrl;
      record.coins += Math.max(0, deltaCoins);
      userGifts.set(userKey, record);

      const giftItem = {
        id: isNumericGiftId(giftId) ? giftId : giftName,
        name: giftName,
        coins: unitCoins || deltaCoins,
        image: giftImage
      };
      onKnownGift?.(giftItem);

      const giftEvent = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        msgId,
        eventType: 'gift',
        giftId,
        giftName,
        giftImage,
        giftType: data.giftType,
        repeatEnd: data.repeatEnd,
        groupId,
        nickname,
        uniqueId: displayId,
        profilePictureUrl,
        coins: Math.max(0, deltaCoins),
        diamondCount: unitCoins,
        totalDiamondCount: streakCoins,
        repeatCount: Math.max(1, deltaRepeat),
        rawRepeatCount: repeatCount,
        timestamp: Date.now()
      };
      onAlertEvent?.(giftEvent);

      broadcast({ type: 'knownGift', giftEvent: giftItem });
      broadcast({ type: 'giftLeaderboard', topGifters: getTopGifters() });
    });

    tiktokConnection.on(WebcastEvent.LIKE, (data) => {
      const u = data?.user || data;
      const nickname = u?.nickname || u?.uniqueId || 'ผู้ชม';
      const displayId = u?.displayId || u?.uniqueId || nickname;
      const userKey = String(u?.userId || u?.uniqueId || u?.secUid || nickname);
      const profilePictureUrl = avatarCache.get(userKey) || extractAvatarUrl(u) || '';
      const likeCount = Number(data.likeCount ?? data.count ?? 1);
      const totalLikeCount = Number(data.totalLikeCount ?? data.total ?? 0);
      if (totalLikeCount > totalLikeCounter) totalLikeCounter = totalLikeCount;

      const rec = userLikes.get(userKey) || { nickname, count: 0, profilePictureUrl };
      rec.nickname = nickname;
      if (profilePictureUrl) rec.profilePictureUrl = profilePictureUrl;
      rec.count += likeCount;
      userLikes.set(userKey, rec);
      scheduleLikeBroadcast();
    });

    tiktokConnection.on(ControlEvent.ERROR, (err) => {
      console.error(`[TikTok:${cleanInput}] ControlEvent.ERROR:`, err?.message || err);
    });

    tiktokConnection.on(ControlEvent.DISCONNECTED, () => {
      console.warn(`[TikTok:${cleanInput}] Disconnected`);
      isConnecting = false;
      cleanupConnection();
      if (!disconnectedAt) disconnectedAt = Date.now();
      scheduleStaleStatsCleanup();
      scheduleAutoReconnect(cleanInput);
    });

    let timeoutHandle = null;
    try {
      const connectPromise = tiktokConnection.connect();
      timeoutHandle = setTimeout(() => {
        try { tiktokConnection?.disconnect?.(); } catch (_) {}
      }, 15000);

      const state = await connectPromise;
      clearTimeout(timeoutHandle);
      markStreamReadyAfterInitialBurst(1500);
      cancelRecoveryTimers();

      blockMonitor.isBlocked = false;
      blockMonitor.blockType = 'none';
      blockMonitor.message = 'ปกติ (เชื่อมต่อห้องไลฟ์สำเร็จ)';
      blockMonitor.rawError = null;
      blockMonitor.lastCheckedAt = Date.now();
      broadcast(getBlockStatusPayload());

      currentStatus = { status: 'online', message: `เชื่อมต่อ @${cleanInput} สำเร็จ (Room ID: ${state.roomId})` };
      broadcast({ type: 'tiktokStatus', ...currentStatus });
      broadcast({ type: 'leaderboard', topLikers: getTopLikers(), topGifters: getTopGifters(), totalLikeCount: totalLikeCounter });
      broadcast({ type: 'giftLeaderboard', topGifters: getTopGifters() });
    } catch (err) {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      console.error(`[TikTok:${cleanInput}] Connect failed:`, err?.message || err, err?.response?.data || '');
      cleanupConnection();
      const diag = classifyTikTokError(err);
      Object.assign(blockMonitor, {
        isBlocked: diag.isBlocked,
        blockType: diag.blockType,
        message: diag.message,
        rawError: String(err?.message || err),
        lastCheckedAt: Date.now(),
        blockedAt: diag.isBlocked ? Date.now() : null,
        retryAfterSec: diag.isBlocked ? diag.retryAfterSec : 0
      });
      broadcast(getBlockStatusPayload());

      if (!disconnectedAt) disconnectedAt = Date.now();
      scheduleStaleStatsCleanup();

      if (diag.blockType === 'missing_api_key' || diag.isBlocked) {
        cancelRecoveryTimers();
        currentStatus = { status: 'offline', message: diag.message };
        broadcast({ type: 'tiktokStatus', ...currentStatus });
      } else {
        scheduleAutoReconnect(cleanInput);
      }
    } finally {
      isConnecting = false;
    }
    return currentStatus;
  }

  return {
    connect,
    disconnect,
    getStatus: () => currentStatus,
    getBlockStatusPayload,
    getTopLikers,
    getTopGifters,
    getTotalLikeCount: () => totalLikeCounter,
    simulateGoLive(username) {
      currentUsername = String(username || currentUsername || 'demo_streamer').replace(/^@+/, '');
      cancelRecoveryTimers();
      cleanupConnection();
      isSimulatedLive = true;
      isStreamReady = true;
      streamReadyAt = Date.now();
      resetLiveSessionStats();
      currentStatus = { status: 'online', message: `[จำลอง] กำลังไลฟ์สดช่อง @${currentUsername}` };
      broadcast({ type: 'tiktokStatus', ...currentStatus });
      return currentStatus;
    },
    simulateEndLive() {
      cancelRecoveryTimers();
      cleanupConnection();
      isSimulatedLive = false;
      resetLiveSessionStats();
      currentStatus = { status: 'offline', message: 'ลงสตรีมจำลองแล้ว' };
      broadcast({ type: 'tiktokStatus', ...currentStatus });
      return currentStatus;
    }
  };
}