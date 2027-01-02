import { isTrustedRequest } from "./originGuard.js";
import { detectShortLiveLink, parseLiveUrl, shortLiveLinkHint } from "../shared/liveUrlParser.js";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import { WebSocketServer, type WebSocket } from "ws";
import { basename, dirname, join } from "node:path";
import { buildOverlayUrl } from "../shared/overlayUrl.js";
import type { ChatEvent, LiveState, PlaybackSnapshot, ScoreLogItem } from "../shared/types.js";
import { AdapterSessionGuard } from "./chat/adapterGuard.js";
import { BilibiliChatAdapter } from "./chat/bilibili.js";
import { DouyinBridgeAdapter, buildDouyinWsUrl } from "./chat/douyin.js";
import { normalizeChatPayload } from "./chat/normalize.js";
import { ChatDeduplicator } from "./chat/dedupe.js";
import { RecentChatFeed } from "./chat/recentFeed.js";
import { TikTokChatAdapter } from "./chat/tiktok.js";
import type { ChatAdapter } from "./chat/types.js";
import { TwitchChatAdapter } from "./chat/twitch.js";
import { LiveHub } from "./hub.js";
import { AutoMusicSource } from "./music/auto.js";
import { DemoMusicSource } from "./music/demo.js";
import { IdleMusicSource } from "./music/idle.js";
import { LyricsProvider } from "./music/lyricsProvider.js";
import { NowPlayingMusicSource } from "./music/nowPlaying.js";
import { WebIngestError, WebIngestMusicAdapter } from "./music/webIngest.js";
import { SmtcMusicSource } from "./music/smtc.js";
import type { MusicSource } from "./music/types.js";
import { RatingEngine, leaderboardToCsv } from "./rating/engine.js";
import { SettingsStore } from "./settingsStore.js";
import { exportableSettings, parseSettingsImport, sessionSongsToCsv } from "./settingsBackup.js";
import { checkForUpdate, readLocalVersion, type VersionCheckResult } from "./versionCheck.js";
import { LeaderboardStore } from "./leaderboardStore.js";
import { RuntimeLog } from "./runtimeLog.js";
import { simulateViewers } from "./simulate.js";
import {
  alreadyRunningMessage,
  dashboardUrl,
  isAddrInUse,
  portConflictMessage,
  probeSongRate,
  stateUrl,
} from "./duplicateLaunch.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.SONGRATE_PORT || 8787);
/** How many extra ports to try after the requested one when it is occupied (8787 -> up to 8797). */
export const PORT_FALLBACK_RANGE = 10;
const HOST = process.env.SONGRATE_HOST || "127.0.0.1";

export interface SongRateApp {
  port: number;
  close: () => Promise<void>;
}

export async function createSongRateApp(options?: {
  port?: number;
  host?: string;
  settingsPath?: string;
  /** Override for tests; defaults to SONGRATE_DEMO_MODE === "1". */
  demoMode?: boolean;
  leaderboardPath?: string;
}): Promise<SongRateApp> {
  const demoMode = options?.demoMode ?? process.env.SONGRATE_DEMO_MODE === "1";
  const settingsPath = options?.settingsPath ?? join(process.cwd(), "data", "settings.json");
  const dataDir = dirname(settingsPath);
  const runtimeLog = new RuntimeLog(dataDir);
  const leaderboardStore = new LeaderboardStore(options?.leaderboardPath ?? join(dataDir, "leaderboard.json"));
  const settingsStore = new SettingsStore(settingsPath);
  const engine = new RatingEngine(settingsStore.get().rating);
  const restoredBoard = leaderboardStore.load();
  if (restoredBoard.length > 0) engine.restoreLeaderboard(restoredBoard);
  let persistedBoardKey = JSON.stringify(engine.exportLeaderboard().map((e) => [e.sessionId, e.lockedAt]));
  runtimeLog.log("server.start", { demoMode, restoredLeaderboard: restoredBoard.length });

  const persistLeaderboard = (reason: string) => {
    const entries = engine.exportLeaderboard();
    const key = JSON.stringify(entries.map((e) => [e.sessionId, e.lockedAt]));
    if (key === persistedBoardKey) return;
    persistedBoardKey = key;
    leaderboardStore.save(entries);
    runtimeLog.log("leaderboard.update", {
      reason,
      count: entries.length,
      top: entries.slice(0, 3).map((e) => ({ rank: e.rank, title: e.track.title, average: e.average, votes: e.voterCount })),
    });
  };
  const hub = new LiveHub();
  const lyricsProvider = new LyricsProvider({ dataDir });
  const webIngest = new WebIngestMusicAdapter({ lyricsProvider });
  const recentFeed = new RecentChatFeed();
  const demo = new DemoMusicSource();
  demo.setOnChange(() => tick());

  let music: MusicSource = demo;
  let autoMusic: AutoMusicSource | null = null;
  let activeMusicKey = "";
  const adapters = new Map<string, ChatAdapter>();
  let lastPhase: LiveState["phase"] = "docked";
  let leaderboardVisible = false;
  let leaderboardPeeking = false;
  /** Actual bound HTTP port (may differ from the requested port after fallback or when port 0 is used). */
  let boundPort = options?.port ?? PORT;
  let peekTimer: ReturnType<typeof setTimeout> | null = null;

  const clearPeekTimer = () => {
    if (peekTimer) {
      clearTimeout(peekTimer);
      peekTimer = null;
    }
    leaderboardPeeking = false;
  };

  const setLeaderboardVisible = (visible: boolean, peeking = false) => {
    if (!peeking) clearPeekTimer();
    leaderboardVisible = visible;
    leaderboardPeeking = peeking && visible;
  };

  const maybeAutoPeek = (phase: LiveState["phase"], boardCount: number) => {
    if (lastPhase === "settlement" && phase === "docked") {
      const overlay = settingsStore.get().overlay;
      if (
        overlay.showLeaderboard &&
        overlay.leaderboardAutoPeek &&
        boardCount > 0 &&
        !leaderboardVisible
      ) {
        setLeaderboardVisible(true, true);
        peekTimer = setTimeout(() => {
          if (leaderboardPeeking) {
            leaderboardVisible = false;
            leaderboardPeeking = false;
            peekTimer = null;
            broadcast();
          }
        }, overlay.leaderboardPeekSec * 1000);
      }
    }
    lastPhase = phase;
  };

  const app = express();
  const bindHost = options?.host ?? HOST;
  app.use((req, res, next) => {
    // Web-player userscripts run on music sites, so only this endpoint is open cross-origin.
    const openIngest = req.path === "/api/music/ingest";
    if (!openIngest && !isTrustedRequest(req, bindHost)) {
      res.status(403).json({ ok: false, error: "Forbidden origin" });
      return;
    }
    const allowOrigin = openIngest ? "*" : req.headers.origin;
    if (allowOrigin) res.setHeader("Access-Control-Allow-Origin", allowOrigin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,OPTIONS");
    if (req.method === "OPTIONS") {
      if (req.path === "/api/music/ingest") {
        // Browser userscripts (QQ / NetEase web) preflight this endpoint; advertise only what it accepts.
        res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      }
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: "1mb" }));

  const smtcSelection = () => {
    const connections = settingsStore.get().connections;
    return {
      ignoreBrowsers: connections.smtcIgnoreBrowsers !== false,
      preferredApp: connections.smtcPreferredApp || "",
    };
  };

  const musicSourceKey = (settings: { musicSource: string; connections: { nowPlayingUrl: string } }) =>
    `${settings.musicSource}|${settings.connections.nowPlayingUrl}`;

  const applyMusicSource = async () => {
    const settings = settingsStore.get();
    await music.stop();
    autoMusic = null;
    demo.setAutoAdvance(settings.demoAutoAdvanceSec);
    if (settings.musicSource === "now-playing") {
      music = new NowPlayingMusicSource(settings.connections.nowPlayingUrl);
    } else if (settings.musicSource === "smtc") {
      music = new SmtcMusicSource({ getSelection: smtcSelection });
    } else if (settings.musicSource === "auto") {
      autoMusic = new AutoMusicSource(settings.connections.nowPlayingUrl, demo, demoMode, {
        webIngest,
        lyricsProvider,
        getSmtcSelection: smtcSelection,
      });
      music = autoMusic;
    } else if (demoMode) {
      music = demo;
    } else {
      // Production: demo tracks (夜航星 / 起风了 ...) only run with SONGRATE_DEMO_MODE=1; otherwise stay idle.
      music = new IdleMusicSource();
    }
    await music.start();
    activeMusicKey = musicSourceKey(settings);
  };

  const recordChat = (event: ChatEvent, log: ScoreLogItem) => {
    recentFeed.push({
      platform: String(event.platform || "ingest"),
      username: event.username,
      message: event.message,
      parsedScore: log.score,
      accepted: log.accepted,
      reason: log.reason,
    });
  };

  const chatDeduplicator = new ChatDeduplicator();

  const ingest = (event: ChatEvent) => {
    const now = Date.now();
    const decision = chatDeduplicator.check(event, now);
    if (decision.drop) {
      // Same danmaku already arrived through the other source (direct connection vs. extension).
      const log: ScoreLogItem = {
        id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp: event.timestamp || now,
        platform: event.platform,
        username: event.username || event.userId || "viewer",
        message: event.message,
        score: null,
        accepted: false,
        reason: decision.reason,
      };
      recordChat(event, log);
      runtimeLog.log("chat.duplicate", {
        platform: event.platform,
        userId: event.userId,
        username: event.username,
        reason: decision.reason,
      });
      broadcast();
      return log;
    }
    if (decision.migrateFromUserId) {
      engine.migrateVote(event.platform, decision.migrateFromUserId, event.userId);
    }
    const log = engine.ingestChat(event, now);
    recordChat(event, log);
    if (event.platform !== "bilibili") {
      runtimeLog.log("chat.message", {
        platform: event.platform,
        user: event.username,
        message: event.message,
        accepted: log.accepted,
        reason: log.reason,
      });
    }
    runtimeLog.log("rating.vote", {
      platform: event.platform,
      userId: event.userId,
      username: event.username,
      score: log.score,
      accepted: log.accepted,
      reason: log.reason,
    });
    broadcast();
    return log;
  };

  const enrichExplicitSourceLyrics = (snapshot: PlaybackSnapshot) => {
    const source = settingsStore.get().musicSource;
    if (source !== "smtc" && source !== "now-playing") return snapshot;
    if (!snapshot.track || snapshot.lyric?.hasLyric) return snapshot;
    const lyric = lyricsProvider.getLyricState(snapshot.track, snapshot.positionMs);
    return lyric.hasLyric ? { ...snapshot, lyric } : snapshot;
  };

  let lastLoggedTrackKey: string | null = null;
  let lastLoggedTrack: { title: string; artist: string } | null = null;
  const observedTrackKey = (playback: PlaybackSnapshot): string => {
    const ended = !playback.track || playback.state === "stopped" || playback.state === "none";
    if (ended || !playback.track) return "";
    return `${playback.track.source}::${playback.track.id}::${playback.track.title}::${playback.track.artist}`;
  };
  const noteTrackChange = (playback: PlaybackSnapshot) => {
    const key = observedTrackKey(playback);
    if (lastLoggedTrackKey === null) {
      lastLoggedTrackKey = key;
      lastLoggedTrack = key && playback.track ? { title: playback.track.title, artist: playback.track.artist } : null;
      if (!key) return;
      runtimeLog.log("playback.track_change", {
        fromTitle: null,
        fromArtist: null,
        toTitle: playback.track?.title ?? null,
        toArtist: playback.track?.artist ?? null,
        source: playback.track?.source ?? null,
        positionMs: playback.positionMs,
      });
      return;
    }
    if (key === lastLoggedTrackKey) return;
    const ended = !key;
    runtimeLog.log("playback.track_change", {
      fromTitle: lastLoggedTrack?.title ?? null,
      fromArtist: lastLoggedTrack?.artist ?? null,
      toTitle: ended ? null : playback.track?.title ?? null,
      toArtist: ended ? null : playback.track?.artist ?? null,
      source: ended ? null : playback.track?.source ?? null,
      positionMs: playback.positionMs,
    });
    lastLoggedTrackKey = key;
    lastLoggedTrack = !ended && playback.track ? { title: playback.track.title, artist: playback.track.artist } : null;
  };

  const currentState = (): LiveState => {
    const now = Date.now();
    const playback = enrichExplicitSourceLyrics(music.getSnapshot());
    noteTrackChange(playback);
    engine.observePlayback(playback, now);
    const snap = engine.snapshot(now);
    persistLeaderboard("state");
    observeRatingTransitions(snap);
    const settings = settingsStore.get();
    maybeAutoPeek(snap.phase, snap.leaderboard.length);
    if (!settings.overlay.showLeaderboard && leaderboardVisible) {
      setLeaderboardVisible(false);
    }
    return {
      now,
      playback,
      phase: snap.phase,
      rating: snap.rating,
      finalRating: snap.finalRating,
      queuedCount: snap.queuedCount,
      leaderboard: snap.leaderboard,
      leaderboardVisible,
      adapters: [
        statusOrIdle("twitch", "Twitch"),
        statusOrIdle("bilibili", "Bilibili"),
        statusOrIdle("tiktok", "TikTok"),
        statusOrIdle("douyin", "Douyin"),
      ],
      musicStatus: music.getStatus(),
      scoreLog: snap.scoreLog,
      settings: redactSecrets(settings),
      overlayUrl: overlayUrl(settings, boundPort),
      demoMode,
      recentMessages: recentFeed.list(),
      lastChatReceivedAt: recentFeed.lastReceivedAt(),
    };
  };

  let lastSessionId: string | null = null;
  let lastFinalId: string | null = null;
  let manualStartPending = false;
  const observeRatingTransitions = (snap: ReturnType<RatingEngine["snapshot"]>) => {
    const sessionId = snap.rating?.sessionId ?? null;
    if (sessionId && sessionId !== lastSessionId) {
      runtimeLog.log("rating.start", {
        cause: manualStartPending ? "manual" : "auto",
        sessionId,
        track: snap.rating?.track.title,
        artist: snap.rating?.track.artist,
      });
    }
    if (sessionId) manualStartPending = false;
    lastSessionId = sessionId;
    const finalId = snap.finalRating?.sessionId ?? null;
    if (finalId && finalId !== lastFinalId) {
      runtimeLog.log("rating.settle", {
        sessionId: finalId,
        track: snap.finalRating?.track.title,
        average: snap.finalRating?.average,
        votes: snap.finalRating?.voterCount,
      });
    }
    lastFinalId = finalId;
  };

  const statusOrIdle = (id: string, label: string) =>
    adapters.get(id)?.getStatus() ?? {
      id,
      label,
      status: "disconnected" as const,
      detail: "Idle",
    };

  const broadcast = () => hub.broadcast(currentState());
  const tick = () => {
    engine.tick(Date.now());
    broadcast();
  };

  app.get("/favicon.ico", (_req, res) => {
    res.redirect(302, "/favicon.svg");
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, name: "songrate", version: readLocalVersion() });
  });

  app.get("/api/state", (_req, res) => {
    res.json(currentState());
  });

  const readSettings = (_req: express.Request, res: express.Response) => {
    res.json(settingsStore.get());
  };
  const writeSettings = async (req: express.Request, res: express.Response) => {
    const body = req.body && typeof req.body === "object" ? { ...req.body } : req.body;
    if (body && typeof body === "object" && body.connections && typeof body.connections === "object") {
      const connections = { ...body.connections };
      if (connections.bilibiliSessdata === "********") delete connections.bilibiliSessdata;
      if (connections.tiktokApiKey === "********") delete connections.tiktokApiKey;
      body.connections = connections;
    }
    const next = settingsStore.update(body);
    engine.updateSettings(next.rating);
    if (musicSourceKey(next) !== activeMusicKey) {
      await applyMusicSource();
    } else if (next.musicSource === "demo") {
      demo.setAutoAdvance(next.demoAutoAdvanceSec);
    }
    broadcast();
    res.json(next);
  };

  app.get("/api/settings", readSettings);
  app.get("/api/config", readSettings);
  app.put("/api/settings", writeSettings);
  app.put("/api/config", writeSettings);

  const musicIngestCors = (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    next();
  };
  app.options("/api/music/ingest", musicIngestCors, (_req, res) => {
    res.status(204).end();
  });
  app.post("/api/music/ingest", musicIngestCors, (req, res) => {
    try {
      const snapshot = webIngest.ingest(req.body);
      broadcast();
      res.json({ ok: true, playback: snapshot });
    } catch (error) {
      if (error instanceof WebIngestError) {
        res.status(400).json({ ok: false, error: error.message });
        return;
      }
      throw error;
    }
  });

  app.post("/api/chat/ingest", (req, res) => {
    const event = normalizeChatPayload(req.body, String(req.body?.platform || "ingest"));
    if (!event) {
      res.status(400).json({ ok: false, error: "Unrecognized chat payload" });
      return;
    }
    const log = ingest(event);
    res.json({ ok: true, log });
  });

  app.post("/api/live/connect-url", async (req, res) => {
    const rawUrl = String(req.body?.url ?? req.body?.input ?? "").trim();
    const shortLink = detectShortLiveLink(rawUrl);
    if (shortLink) {
      res.status(400).json({
        ok: false,
        code: "short-link",
        platform: shortLink,
        error: shortLiveLinkHint(shortLink, settingsStore.get().language === "en" ? "en" : "zh"),
      });
      return;
    }
    const parsed = parseLiveUrl(rawUrl);
    if (!parsed) {
      res.status(400).json({
        ok: false,
        error: "Unable to recognize live room URL or ID (supports Bilibili, Douyin, Twitch, TikTok)",
      });
      return;
    }
    const currentConn = settingsStore.get().connections;
    const patchConn: Partial<typeof currentConn> = {};
    if (parsed.platform === "bilibili") {
      patchConn.bilibiliRoomId = parsed.roomId;
      if (typeof req.body?.bilibiliSessdata === "string") {
        patchConn.bilibiliSessdata = req.body.bilibiliSessdata.trim();
      }
    } else if (parsed.platform === "twitch") {
      patchConn.twitchChannel = parsed.roomId;
    } else if (parsed.platform === "douyin") {
      patchConn.douyinRoomId = parsed.roomId;
      if (typeof req.body?.douyinWsUrl === "string" && req.body.douyinWsUrl.trim()) {
        patchConn.douyinWsUrl = req.body.douyinWsUrl.trim();
      }
    } else if (parsed.platform === "tiktok") {
      patchConn.tiktokUsername = parsed.roomId;
      if (typeof req.body?.tiktokApiKey === "string") {
        patchConn.tiktokApiKey = req.body.tiktokApiKey.trim();
      }
    }
    const settings = settingsStore.update({
      connections: { ...currentConn, ...patchConn },
    });
    try {
      await connectPlatform(parsed.platform, settings.connections);
      broadcast();
      res.json({
        ok: true,
        platform: parsed.platform,
        roomId: parsed.roomId,
        normalizedUrl: parsed.normalizedUrl,
        status: adapters.get(parsed.platform)?.getStatus(),
      });
    } catch (error) {
      res.status(500).json({
        ok: false,
        platform: parsed.platform,
        roomId: parsed.roomId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  app.post("/api/music/redetect", async (_req, res) => {
    await applyMusicSource();
    runtimeLog.log("music.redetect", { source: settingsStore.get().musicSource });
    broadcast();
    res.json({ ok: true, musicStatus: music.getStatus() });
  });

  app.post("/api/live/disconnect", async (req, res) => {
    const platform = String(req.body?.platform || "").trim();
    if (platform) {
      await stopAdapter(platform);
      runtimeLog.log("chat.disconnect", { platform });
    } else {
      for (const id of adapters.keys()) runtimeLog.log("chat.disconnect", { platform: id });
      await stopAllAdapters();
    }
    broadcast();
    res.json({ ok: true });
  });

  app.post("/api/chat/connect", async (req, res) => {
    const platform = String(req.body?.platform || "");
    const settings = settingsStore.update({
      connections: { ...settingsStore.get().connections, ...(req.body?.connections || {}) },
    });
    try {
      await connectPlatform(platform, settings.connections);
      broadcast();
      res.json({ ok: true, status: adapters.get(platform)?.getStatus() });
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  app.post("/api/chat/disconnect", async (req, res) => {
    const platform = String(req.body?.platform || "");
    await stopAdapter(platform);
    runtimeLog.log("chat.disconnect", { platform });
    broadcast();
    res.json({ ok: true });
  });

  app.post("/api/rating/trigger", (_req, res) => {
    manualStartPending = true;
    const result = engine.manualTrigger(Date.now());
    if (!result.ok) {
      manualStartPending = false;
      runtimeLog.log("rating.trigger_rejected", { cause: "manual", reason: result.reason });
      broadcast();
      if (result.reason === "already-active") {
        res.status(409).json({ ok: false, error: "Rating already active for this track", reason: result.reason });
        return;
      }
      res.status(400).json({ ok: false, error: "No track is playing, so a rating cannot be started", reason: result.reason });
      return;
    }
    runtimeLog.log("rating.trigger", { cause: "manual", sessionId: result.sessionId });
    broadcast();
    res.json({ ok: true, state: currentState() });
  });

  const finishRating = (_req: express.Request, res: express.Response) => {
    const result = engine.finishRating(Date.now());
    if (!result.ok) {
      runtimeLog.log("rating.finish_rejected", { reason: result.reason });
      res.status(409).json({ ok: false, error: "No active rating round to settle", reason: result.reason });
      return;
    }
    runtimeLog.log("rating.finish_early", {
      sessionId: result.sessionId,
      ranked: result.ranked,
      votes: result.voterCount,
    });
    broadcast();
    persistLeaderboard("settle-early");
    res.json({ ok: true, ranked: result.ranked, state: currentState() });
  };
  app.post("/api/rating/finish", finishRating);
  app.post("/api/rating/settle", finishRating);

  app.post("/api/rating/skip", (_req, res) => {
    const skipped = engine.skipRating(Date.now());
    runtimeLog.log("rating.skip", { skipped });
    broadcast();
    res.json({ ok: true, state: currentState() });
  });

  const rejectSimInProduction = (res: express.Response): boolean => {
    if (demoMode) return false;
    res.status(403).json({ ok: false, error: "Simulated votes are disabled in production mode" });
    return true;
  };

  app.post("/api/sim/vote", (req, res) => {
    if (rejectSimInProduction(res)) return;
    const event: ChatEvent = {
      platform: "mock",
      userId: String(req.body?.userId || `manual-${Date.now()}`),
      username: String(req.body?.username || "测试观众"),
      message: String(req.body?.message || req.body?.score || ""),
      timestamp: Date.now(),
    };
    const log = engine.ingestChat(event, Date.now());
    recordChat(event, log);
    broadcast();
    res.json({ ok: true, log });
  });

  app.post("/api/sim/viewers", async (req, res) => {
    if (rejectSimInProduction(res)) return;
    const count = Math.min(80, Math.max(1, Number(req.body?.count) || 30));
    const events = simulateViewers(count);
    for (const event of events) {
      const log = engine.ingestChat(event, Date.now());
      recordChat(event, log);
      broadcast();
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    res.json({ ok: true, count });
  });

  app.post("/api/sim/track", (req, res) => {
    if (!demoMode) {
      res.status(403).json({ ok: false, error: "Demo track controls are disabled in production mode" });
      return;
    }
    const action = String(req.body?.action || "next");
    const demoActive = music === demo || Boolean(autoMusic?.usingDemo());
    if (!demoActive) {
      res.status(400).json({ ok: false, error: "Track simulation is available in Demo mode" });
      return;
    }
    if (action === "prev") demo.previous();
    else if (action === "pause") demo.togglePause();
    else demo.next();
    tick();
    res.json({ ok: true, state: currentState() });
  });

  const clearLeaderboard = (_req: express.Request, res: express.Response) => {
    engine.resetLeaderboard();
    persistLeaderboard("clear");
    setLeaderboardVisible(false);
    broadcast();
    res.json({ ok: true, leaderboard: [], leaderboardVisible: false, state: currentState() });
  };
  app.post("/api/leaderboard/reset", clearLeaderboard);
  app.post("/api/leaderboard/clear", clearLeaderboard);

  app.post("/api/overlay/leaderboard", (req, res) => {
    const overlay = settingsStore.get().overlay;
    if (!overlay.showLeaderboard) {
      setLeaderboardVisible(false);
      broadcast();
      res.json({ ok: true, leaderboardVisible: false, state: currentState() });
      return;
    }
    const requested = req.body?.visible;
    const nextVisible =
      typeof requested === "boolean" ? requested : req.body?.toggle === false ? leaderboardVisible : !leaderboardVisible;
    setLeaderboardVisible(nextVisible);
    broadcast();
    res.json({ ok: true, leaderboardVisible, state: currentState() });
  });

  // ---- Demo 2: update check, settings backup/restore, session CSV ----
  let versionCache: { at: number; result: VersionCheckResult } | null = null;
  app.get("/api/version/check", async (req, res) => {
    const force = String(req.query.force || "") === "1";
    if (!force && versionCache && Date.now() - versionCache.at < 10 * 60_000) {
      res.json(versionCache.result);
      return;
    }
    const result = await checkForUpdate({ currentVersion: readLocalVersion() });
    if (!result.offline) versionCache = { at: Date.now(), result };
    res.setHeader("Cache-Control", "no-store");
    res.json(result);
  });

  app.get("/api/settings/export", (_req, res) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="songrate-minimal-settings.json"');
    res.setHeader("Cache-Control", "no-store");
    res.send(JSON.stringify(exportableSettings(settingsStore.get(), readLocalVersion()), null, 2));
  });

  app.post("/api/settings/import", async (req, res) => {
    const parsed = parseSettingsImport(req.body);
    if (!parsed.ok) {
      res.status(400).json({ ok: false, error: parsed.error });
      return;
    }
    const next = settingsStore.update(parsed.patch);
    engine.updateSettings(next.rating);
    if (musicSourceKey(next) !== activeMusicKey) {
      await applyMusicSource();
    } else if (next.musicSource === "demo") {
      demo.setAutoAdvance(next.demoAutoAdvanceSec);
    }
    runtimeLog.log("settings.import", { keys: Object.keys(parsed.patch) });
    broadcast();
    res.json({ ok: true, settings: redactSecrets(next) });
  });

  app.get("/api/session/export.csv", (_req, res) => {
    const entries = engine.exportLeaderboard();
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="songrate-session-songs.csv"');
    res.setHeader("Cache-Control", "no-store");
    res.send(sessionSongsToCsv(entries));
  });

  app.get("/api/logs/export", (req, res) => {
    // Runtime logs contain viewer chat. Unlike the music bridge, keep this endpoint same-origin.
    res.removeHeader("Access-Control-Allow-Origin");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    const requestHost = req.headers.host ?? "";
    let hostname = "";
    try {
      hostname = new URL(`http://${requestHost}`).hostname.toLowerCase();
    } catch {
      // Reject malformed hosts below.
    }
    const configuredHost = HOST.includes(":") && !HOST.startsWith("[") ? `[${HOST}]` : HOST.toLowerCase();
    const localHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);
    if (configuredHost && configuredHost !== "0.0.0.0" && configuredHost !== "[::]") localHosts.add(configuredHost);

    const originHeader = req.headers.origin;
    const fetchSite = req.headers["sec-fetch-site"];
    const expectedOrigin = `${req.protocol}://${requestHost}`;
    if (
      !localHosts.has(hostname) ||
      (fetchSite !== undefined && fetchSite !== "same-origin" && fetchSite !== "none") ||
      (originHeader !== undefined && originHeader !== expectedOrigin)
    ) {
      res.status(403).json({ ok: false, error: "Log export is only available from the local dashboard" });
      return;
    }

    try {
      const paths = [runtimeLog.filePath + ".2", runtimeLog.filePath + ".1", runtimeLog.filePath];
      const content = paths.filter((path) => existsSync(path)).map((path) => readFileSync(path, "utf8")).join("");
      res.setHeader("Content-Disposition", 'attachment; filename="songrate-runtime.log"');
      res.type("text/plain; charset=utf-8").send(content);
    } catch {
      res.status(500).json({ ok: false, error: "Unable to read runtime logs" });
    }
  });

  app.get("/api/leaderboard/export", (req, res) => {
    const format = String(req.query.format || "json");
    const entries = engine.exportLeaderboard();
    if (format === "csv") {
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", "attachment; filename=songrate-leaderboard.csv");
      res.send(`\uFEFF${leaderboardToCsv(entries)}`);
      return;
    }
    res.setHeader("Content-Disposition", "attachment; filename=songrate-leaderboard.json");
    res.json(entries);
  });

  const exeDir = dirname(process.execPath);
  const webDirCandidates = [
    join(__dirname, "../web"),
    join(__dirname, "../../dist/web"),
    join(process.cwd(), "dist/web"),
    join(exeDir, "dist/web"),
    join(exeDir, "web"),
    join(process.cwd(), "src/web"),
  ];
  const webDir = webDirCandidates.find((dir) => existsSync(join(dir, "index.html")) || existsSync(join(dir, "overlay.html")));

  if (webDir && existsSync(join(webDir, "index.html"))) {
    app.use(express.static(webDir, { index: false }));
    app.get(["/", "/dashboard"], (_req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.sendFile(join(webDir, "index.html"), { cacheControl: false });
    });
    app.get("/overlay", (_req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.sendFile(join(webDir, "overlay.html"), { cacheControl: false });
    });
  } else {
    app.get(["/", "/dashboard", "/overlay"], (_req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res
        .status(503)
        .type("text")
        .send("Frontend is not built yet. Run npm run build, or use Vite on port 5173 during development.");
    });
  }

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const parseError = err as { status?: number; statusCode?: number; type?: string; name?: string };
    const status = parseError.status ?? parseError.statusCode;
    const isBadJson =
      parseError.type === "entity.parse.failed" ||
      (err instanceof SyntaxError && status === 400) ||
      (status === 400 && parseError.type === "entity.parse.failed");
    if (isBadJson) {
      res.status(400).json({ ok: false, error: "Invalid JSON" });
      return;
    }
    const message = err instanceof Error ? err.message : "unknown error";
    runtimeLog.log("server.error", { message: message.replace(/\/[^\s]*/g, "").slice(0, 200) });
    console.error("SongRate request failed:", message.slice(0, 200));
    res.status(500).json({ ok: false, error: "Internal server error" });
  });

  const server = createServer(app);
  const liveWss = new WebSocketServer({ noServer: true });
  const ingestWss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    const url = request.url || "";
    if (!isTrustedRequest(request, options?.host ?? HOST)) {
      socket.destroy();
      return;
    }
    if (url.startsWith("/ws/live")) {
      liveWss.handleUpgrade(request, socket, head, (ws) => liveWss.emit("connection", ws, request));
      return;
    }
    if (url.startsWith("/ws/ingest")) {
      ingestWss.handleUpgrade(request, socket, head, (ws) => ingestWss.emit("connection", ws, request));
      return;
    }
    socket.destroy();
  });

  liveWss.on("connection", (socket: WebSocket) => {
    socket.on("error", () => {});
    hub.add(socket);
    socket.send(JSON.stringify({ type: "state", state: currentState() }));
  });

  ingestWss.on("connection", (socket: WebSocket) => {
    socket.on("error", () => {});
    socket.on("message", (data) => {
      const event = normalizeChatPayload(String(data), "ingest");
      if (event) ingest(event);
    });
  });

  const adapterGuard = new AdapterSessionGuard();

  async function stopAdapter(platform: string): Promise<void> {
    // Invalidate first so any in-flight callback from this adapter is ignored immediately.
    adapterGuard.end(platform);
    const existing = adapters.get(platform);
    adapters.delete(platform);
    if (!existing) return;
    try {
      await existing.stop();
    } catch {
      // A failing stop must not block switching rooms.
    }
  }

  async function stopAllAdapters(): Promise<void> {
    adapterGuard.endAll();
    const ids = [...adapters.keys()];
    for (const id of ids) await stopAdapter(id);
  }

  async function connectPlatform(
    platform: string,
    connections: ReturnType<SettingsStore["get"]>["connections"],
  ): Promise<void> {
    // One live room at a time: stop every previous platform/room before connecting,
    // and drop late callbacks from stopped adapters via the generation guard.
    const previous = [...adapters.keys()];
    await stopAllAdapters();
    const switchedFrom = previous.filter((id) => id !== platform);
    if (switchedFrom.length > 0) runtimeLog.log("chat.switch", { from: switchedFrom, to: platform });
    const generation = adapterGuard.begin(platform);
    const guardedIngest = adapterGuard.wrap(platform, generation, ingest);
    let adapter: ChatAdapter | null = null;
    if (platform === "twitch") adapter = new TwitchChatAdapter(connections.twitchChannel, guardedIngest);
    if (platform === "bilibili") {
      adapter = new BilibiliChatAdapter(connections.bilibiliRoomId, guardedIngest, connections.bilibiliSessdata, (event, detail) =>
        runtimeLog.log(event, detail),
      );
    }
    runtimeLog.log("chat.connect", { platform });
    if (platform === "tiktok") {
      adapter = new TikTokChatAdapter(connections.tiktokUsername, guardedIngest, connections.tiktokApiKey);
    }
    if (platform === "douyin") {
      adapter = new DouyinBridgeAdapter(
        buildDouyinWsUrl(connections.douyinWsUrl, connections.douyinRoomId),
        guardedIngest,
      );
    }
    if (!adapter) {
      adapterGuard.end(platform);
      throw new Error(`Unknown platform ${platform}`);
    }
    adapters.set(platform, adapter);
    await adapter.start();
  }

  await applyMusicSource();
  const interval = setInterval(tick, 200);

  const port = options?.port ?? PORT;
  const host = options?.host ?? HOST;
  const listenOnce = (candidate: number) =>
    new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => {
        server.off("listening", onListening);
        reject(error);
      };
      const onListening = () => {
        server.off("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(candidate, host);
    });
  try {
    // Port fallback: if the requested port is taken by another program, try the next ports
    // (e.g. 8787 -> 8788..8797). Port 0 (tests) asks the OS for a free port and never falls back.
    // If the occupant is another SongRate instance, rethrow so startup reopens that dashboard
    // instead of launching a second copy.
    const maxFallback = port > 0 ? PORT_FALLBACK_RANGE : 0;
    let lastError: unknown = null;
    let listening = false;
    for (let offset = 0; offset <= maxFallback; offset += 1) {
      const candidate = port + offset;
      try {
        await listenOnce(candidate);
        listening = true;
        if (offset > 0) {
          runtimeLog.log("server.portFallback", { requested: port, bound: candidate });
          console.log(`端口 ${port} 已被占用，SongRate 已改用端口 ${candidate} / Port ${port} is in use, SongRate is using port ${candidate}`);
        }
        break;
      } catch (error) {
        lastError = error;
        if (!isAddrInUse(error) || port <= 0) break;
        if (await probeSongRate(stateUrl(host, candidate))) break;
      }
    }
    if (!listening) throw lastError;
  } catch (error) {
    clearInterval(interval);
    clearPeekTimer();
    settingsStore.flush();
    for (const adapter of adapters.values()) await adapter.stop();
    await music.stop();
    liveWss.close();
    ingestWss.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    throw error;
  }
  const address = server.address();
  boundPort = typeof address === "object" && address ? address.port : port;
  // Let launchers (electron/main.cjs) open the dashboard on the port actually bound after fallback.
  process.env.SONGRATE_BOUND_PORT = String(boundPort);

  return {
    port: boundPort,
    close: async () => {
      clearInterval(interval);
      clearPeekTimer();
      settingsStore.flush();
      persistLeaderboard("shutdown");
      runtimeLog.log("server.stop", {});
      for (const adapter of adapters.values()) await adapter.stop();
      await music.stop();
      liveWss.close();
      ingestWss.close();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

function overlayUrl(settings: ReturnType<SettingsStore["get"]>, port: number): string {
  return buildOverlayUrl(settings.overlay, `http://127.0.0.1:${port}`, settings.language);
}

function redactSecrets(settings: ReturnType<SettingsStore["get"]>): ReturnType<SettingsStore["get"]> {
  return {
    ...settings,
    connections: {
      ...settings.connections,
      bilibiliSessdata: settings.connections.bilibiliSessdata ? "********" : "",
      tiktokApiKey: settings.connections.tiktokApiKey ? "********" : "",
    },
  };
}

function shouldOpenDashboard(): boolean {
  if (process.env.SONGRATE_OPEN === "1") return true;
  if (process.env.SONGRATE_OPEN === "0") return false;
  return /^songrate(?:-minimal)?(\.exe)?$/i.test(basename(process.execPath));
}

function openDashboard(url: string, force = false): void {
  if (!force && !shouldOpenDashboard()) return;
  const command =
    process.platform === "win32"
      ? { file: "cmd", args: ["/c", "start", "", url] }
      : process.platform === "darwin"
        ? { file: "open", args: [url] }
        : { file: "xdg-open", args: [url] };
  try {
    const child = spawn(command.file, command.args, { detached: true, stdio: "ignore" });
    child.unref();
  } catch {
    // The printed URL is enough when the desktop cannot open a browser.
  }
}

async function handleStartupError(error: unknown): Promise<never> {
  if (isAddrInUse(error)) {
    // The running instance may itself have fallen back to a later port.
    let runningPort: number | null = null;
    for (let offset = 0; offset <= PORT_FALLBACK_RANGE; offset += 1) {
      if (await probeSongRate(stateUrl(HOST, PORT + offset))) {
        runningPort = PORT + offset;
        break;
      }
    }
    if (runningPort !== null) {
      const dashboard = dashboardUrl(HOST, runningPort);
      console.log(alreadyRunningMessage(HOST, runningPort));
      openDashboard(dashboard, process.env.SONGRATE_OPEN !== "0");
      process.exit(0);
    }
    console.error(portConflictMessage(HOST, PORT));
    process.exit(1);
  }
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

const entry = process.argv[1] ?? "";
const self = fileURLToPath(import.meta.url);
const isDirectRun =
  entry === self ||
  entry.endsWith("src/server/index.ts") ||
  entry.endsWith("dist/server/index.js") ||
  entry.endsWith("server/index.js") ||
  /songrate(?:-minimal)?(\.exe)?$/i.test(entry) ||
  process.env.SONGRATE_PACKAGED === "1";
if (isDirectRun || process.env.SONGRATE_AUTOSTART === "1") {
  try {
    const app = await createSongRateApp();
    const dashboard = `http://127.0.0.1:${app.port}/dashboard`;
    console.log(`SongRate running at http://127.0.0.1:${app.port}`);
    console.log(`Dashboard  ${dashboard}`);
    console.log(`Overlay    http://127.0.0.1:${app.port}/overlay`);
    let shuttingDown = false;
    const shutdown = (signal: string) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`Received ${signal}, shutting down SongRate...`);
      void app.close().finally(() => process.exit(0));
    };
    process.once("SIGINT", () => shutdown("SIGINT"));
    process.once("SIGTERM", () => shutdown("SIGTERM"));
    openDashboard(dashboard);
  } catch (error) {
    await handleStartupError(error);
  }
}
