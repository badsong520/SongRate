import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import { WebSocketServer, type WebSocket } from "ws";
import { basename, dirname, join } from "node:path";
import { buildOverlayUrl } from "../shared/overlayUrl.js";
import type { ChatEvent, LiveState } from "../shared/types.js";
import { BilibiliChatAdapter } from "./chat/bilibili.js";
import { DouyinBridgeAdapter, buildDouyinWsUrl } from "./chat/douyin.js";
import { normalizeChatPayload } from "./chat/normalize.js";
import { TikTokChatAdapter } from "./chat/tiktok.js";
import type { ChatAdapter } from "./chat/types.js";
import { TwitchChatAdapter } from "./chat/twitch.js";
import { LiveHub } from "./hub.js";
import { AutoMusicSource } from "./music/auto.js";
import { DemoMusicSource } from "./music/demo.js";
import { NowPlayingMusicSource } from "./music/nowPlaying.js";
import { SmtcMusicSource } from "./music/smtc.js";
import type { MusicSource } from "./music/types.js";
import { RatingEngine, leaderboardToCsv } from "./rating/engine.js";
import { SettingsStore } from "./settingsStore.js";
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
const HOST = process.env.SONGRATE_HOST || "127.0.0.1";

export interface SongRateApp {
  port: number;
  close: () => Promise<void>;
}

export async function createSongRateApp(options?: {
  port?: number;
  host?: string;
  settingsPath?: string;
}): Promise<SongRateApp> {
  const settingsStore = new SettingsStore(options?.settingsPath);
  const engine = new RatingEngine(settingsStore.get().rating);
  const hub = new LiveHub();
  const demo = new DemoMusicSource();
  demo.setOnChange(() => tick());

  let music: MusicSource = demo;
  let autoMusic: AutoMusicSource | null = null;
  let activeMusicKey = "";
  const adapters = new Map<string, ChatAdapter>();
  let lastPhase: LiveState["phase"] = "docked";
  let leaderboardVisible = false;
  let leaderboardPeeking = false;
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
  app.use(express.json({ limit: "1mb" }));
  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,OPTIONS");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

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
      music = new SmtcMusicSource();
    } else if (settings.musicSource === "auto") {
      autoMusic = new AutoMusicSource(settings.connections.nowPlayingUrl, demo);
      music = autoMusic;
    } else {
      music = demo;
    }
    await music.start();
    activeMusicKey = musicSourceKey(settings);
  };

  const ingest = (event: ChatEvent) => {
    engine.ingestChat(event, Date.now());
    broadcast();
  };

  const currentState = (): LiveState => {
    const now = Date.now();
    const playback = music.getSnapshot();
    engine.observePlayback(playback, now);
    const snap = engine.snapshot(now);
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
      overlayUrl: overlayUrl(settings, options?.port ?? PORT),
    };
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
    res.json({ ok: true, name: "songrate", version: "0.1.0" });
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

  app.post("/api/chat/ingest", (req, res) => {
    const event = normalizeChatPayload(req.body, String(req.body?.platform || "ingest"));
    if (!event) {
      res.status(400).json({ ok: false, error: "Unrecognized chat payload" });
      return;
    }
    const log = engine.ingestChat(event, Date.now());
    broadcast();
    res.json({ ok: true, log });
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

  app.post("/api/chat/disconnect", (req, res) => {
    const platform = String(req.body?.platform || "");
    adapters.get(platform)?.stop();
    adapters.delete(platform);
    broadcast();
    res.json({ ok: true });
  });

  app.post("/api/rating/trigger", (_req, res) => {
    engine.triggerRating(Date.now());
    broadcast();
    res.json({ ok: true, state: currentState() });
  });

  app.post("/api/rating/skip", (_req, res) => {
    engine.skipRating(Date.now());
    broadcast();
    res.json({ ok: true, state: currentState() });
  });

  app.post("/api/sim/vote", (req, res) => {
    const event: ChatEvent = {
      platform: "mock",
      userId: String(req.body?.userId || `manual-${Date.now()}`),
      username: String(req.body?.username || "测试观众"),
      message: String(req.body?.message || req.body?.score || ""),
      timestamp: Date.now(),
    };
    const log = engine.ingestChat(event, Date.now());
    broadcast();
    res.json({ ok: true, log });
  });

  app.post("/api/sim/viewers", async (req, res) => {
    const count = Math.min(80, Math.max(1, Number(req.body?.count) || 30));
    const events = simulateViewers(count);
    for (const event of events) {
      engine.ingestChat(event, Date.now());
      broadcast();
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    res.json({ ok: true, count });
  });

  app.post("/api/sim/track", (req, res) => {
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
    app.use(express.static(webDir));
    app.get(["/", "/dashboard"], (_req, res) => {
      res.sendFile(join(webDir, "index.html"));
    });
    app.get("/overlay", (_req, res) => {
      res.sendFile(join(webDir, "overlay.html"));
    });
  } else {
    app.get(["/", "/dashboard", "/overlay"], (_req, res) => {
      res
        .status(503)
        .type("text")
        .send("Frontend is not built yet. Run npm run build, or use Vite on port 5173 during development.");
    });
  }

  const server = createServer(app);
  const liveWss = new WebSocketServer({ noServer: true });
  const ingestWss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    const url = request.url || "";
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
    hub.add(socket);
    socket.send(JSON.stringify({ type: "state", state: currentState() }));
  });

  ingestWss.on("connection", (socket: WebSocket) => {
    socket.on("message", (data) => {
      const event = normalizeChatPayload(String(data), "ingest");
      if (event) ingest(event);
    });
  });

  async function connectPlatform(
    platform: string,
    connections: ReturnType<SettingsStore["get"]>["connections"],
  ): Promise<void> {
    adapters.get(platform)?.stop();
    let adapter: ChatAdapter | null = null;
    if (platform === "twitch") adapter = new TwitchChatAdapter(connections.twitchChannel, ingest);
    if (platform === "bilibili") {
      adapter = new BilibiliChatAdapter(connections.bilibiliRoomId, ingest, connections.bilibiliSessdata);
    }
    if (platform === "tiktok") {
      adapter = new TikTokChatAdapter(connections.tiktokUsername, ingest, connections.tiktokApiKey);
    }
    if (platform === "douyin") {
      adapter = new DouyinBridgeAdapter(
        buildDouyinWsUrl(connections.douyinWsUrl, connections.douyinRoomId),
        ingest,
      );
    }
    if (!adapter) throw new Error(`Unknown platform ${platform}`);
    adapters.set(platform, adapter);
    await adapter.start();
  }

  await applyMusicSource();
  const interval = setInterval(tick, 200);

  const port = options?.port ?? PORT;
  const host = options?.host ?? HOST;
  try {
    await new Promise<void>((resolve, reject) => {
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
      server.listen(port, host);
    });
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
  const boundPort = typeof address === "object" && address ? address.port : port;

  return {
    port: boundPort,
    close: async () => {
      clearInterval(interval);
      clearPeekTimer();
      settingsStore.flush();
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
  return /^songrate(\.exe)?$/i.test(basename(process.execPath));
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
    const healthy = await probeSongRate(stateUrl(HOST, PORT));
    if (healthy) {
      const dashboard = dashboardUrl(HOST, PORT);
      console.log(alreadyRunningMessage(HOST, PORT));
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
  /songrate(\.exe)?$/i.test(entry) ||
  process.env.SONGRATE_PACKAGED === "1";
if (isDirectRun || process.env.SONGRATE_AUTOSTART === "1") {
  try {
    const app = await createSongRateApp();
    const dashboard = `http://127.0.0.1:${app.port}/dashboard`;
    console.log(`SongRate running at http://127.0.0.1:${app.port}`);
    console.log(`Dashboard  ${dashboard}`);
    console.log(`Overlay    http://127.0.0.1:${app.port}/overlay`);
    openDashboard(dashboard);
  } catch (error) {
    await handleStartupError(error);
  }
}
