import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocketServer, type WebSocket } from "ws";
import { createSongRateApp, type SongRateApp } from "../src/server/index.js";
import type { LiveState } from "../src/shared/types.js";

const QQ_COVER_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const SONG_A = {
  id: "qq-0039MnYb0qxYhV",
  title: "晴天",
  author: "周杰伦",
  album: "叶惠美",
  duration: 269,
  lrc: "[00:00.00]故事的小黄花\n[00:08.00]从出生那年就飘着\n[00:16.00]童年的荡秋千",
};

const SONG_B = {
  id: "qq-001Qu4I30eVFYb",
  title: "夜曲",
  author: "周杰伦",
  album: "十一月的萧邦",
  duration: 226,
  lrc: "[00:00.00]一群嗜血的蚂蚁\n[00:07.00]被腐肉所吸引",
};

interface QueryPayload {
  player: {
    hasSong: boolean;
    isPaused: boolean;
    seekbarCurrentPosition: number;
  };
  track: {
    id: string;
    title: string;
    author: string;
    album: string;
    cover: string;
    duration: number;
  };
}

async function waitFor(
  base: string,
  predicate: (state: LiveState) => boolean,
  timeoutMs: number,
  label: string,
): Promise<LiveState> {
  const started = Date.now();
  let last: LiveState | null = null;
  while (Date.now() - started < timeoutMs) {
    last = (await (await fetch(`${base}/api/state`)).json()) as LiveState;
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(
    `Timed out waiting for ${label}: ${JSON.stringify({
      phase: last?.phase,
      title: last?.playback.track?.title,
      lyric: last?.playback.lyric.currentLine,
      rating: last?.rating?.track.title,
      durationMs: last?.rating?.durationMs,
      board: last?.leaderboard.map((entry) => entry.track.title),
    })}`,
  );
}

class FakeNowPlayingService {
  readonly coverPath = "/cover/qingtian.png";
  private server = createServer((req, res) => this.handleHttp(req, res));
  private wss = new WebSocketServer({ noServer: true });
  private clients = new Set<WebSocket>();
  private song = SONG_A;
  private positionSec = 0;
  port = 0;
  coverUrl = "";

  async listen(): Promise<void> {
    this.server.on("upgrade", (request, socket, head) => {
      const url = request.url || "";
      if (!url.startsWith("/api/ws/lyric")) {
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(request, socket, head, (ws) => {
        this.clients.add(ws);
        this.sendTrack(ws);
        this.sendLyric(ws);
        ws.on("close", () => this.clients.delete(ws));
      });
    });
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", () => resolve()));
    const address = this.server.address();
    this.port = typeof address === "object" && address ? address.port : 0;
    this.coverUrl = `http://127.0.0.1:${this.port}${this.coverPath}`;
  }

  setProgress(seconds: number): void {
    this.positionSec = seconds;
    this.broadcast({ event: "PlayerProgress", data: { progress: Math.round(seconds * 1000) } });
  }

  switchTo(song: typeof SONG_A): void {
    this.song = song;
    this.positionSec = 0;
    this.broadcastTrack();
    this.broadcastLyric();
    this.broadcast({ event: "PlayerProgressReplay", data: {} });
  }

  async close(): Promise<void> {
    for (const client of this.clients) client.close();
    this.wss.close();
    await new Promise<void>((resolve, reject) => {
      this.server.close((error) => (error ? reject(error) : resolve()));
    });
  }

  private query(): QueryPayload {
    return {
      player: {
        hasSong: true,
        isPaused: false,
        seekbarCurrentPosition: this.positionSec,
      },
      track: {
        id: this.song.id,
        title: this.song.title,
        author: this.song.author,
        album: this.song.album,
        cover: this.coverUrl,
        duration: this.song.duration,
      },
    };
  }

  private handleHttp(req: IncomingMessage, res: ServerResponse): void {
    const url = req.url || "";
    if (url.startsWith("/api/query")) {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(this.query()));
      return;
    }
    if (url.startsWith(this.coverPath)) {
      res.setHeader("Content-Type", "image/png");
      res.end(QQ_COVER_PNG);
      return;
    }
    res.statusCode = 404;
    res.end("not found");
  }

  private lyricPayload() {
    return {
      source: "qq",
      title: this.song.title,
      author: this.song.author,
      duration: this.song.duration,
      hasLyric: true,
      hasTranslatedLyric: false,
      hasKaraokeLyric: false,
      lrc: this.song.lrc,
      translatedLyric: "",
      karaokeLyric: "",
    };
  }

  private sendTrack(ws: WebSocket): void {
    ws.send(JSON.stringify({ event: "Track", data: this.query().track }));
  }

  private sendLyric(ws: WebSocket): void {
    ws.send(JSON.stringify({ event: "Lyric", data: this.lyricPayload() }));
  }

  private broadcast(payload: unknown): void {
    const raw = JSON.stringify(payload);
    for (const client of this.clients) {
      if (client.readyState === client.OPEN) client.send(raw);
    }
  }

  private broadcastTrack(): void {
    this.broadcast({ event: "Track", data: this.query().track });
  }

  private broadcastLyric(): void {
    this.broadcast({ event: "Lyric", data: this.lyricPayload() });
  }
}

describe("QQ Music now-playing-service protocol", () => {
  let fake: FakeNowPlayingService;
  let app: SongRateApp;
  let base = "";

  beforeAll(async () => {
    fake = new FakeNowPlayingService();
    await fake.listen();
    const dir = mkdtempSync(join(tmpdir(), "songrate-qq-"));
    app = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
    });
    base = `http://127.0.0.1:${app.port}`;
    await fetch(`${base}/api/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        musicSource: "now-playing",
        connections: { nowPlayingUrl: `http://127.0.0.1:${fake.port}` },
        rating: {
          ratingDurationSec: 60,
          settlementDurationSec: 5,
          minPlayDurationSec: 0, ratingTimingMode: "after-song",
        },
      }),
    });
    await fetch(`${base}/api/leaderboard/reset`, { method: "POST" });
  });

  afterAll(async () => {
    await app.close();
    await fake.close();
  });

  it("detects a QQ Music track, streams lyrics, rates the song, and updates the leaderboard", async () => {
    const detected = await waitFor(
      base,
      (state) => state.playback.track?.title === "晴天" && state.playback.lyric.currentLine === "故事的小黄花",
      8_000,
      "QQ Music track and first lyric line",
    );
    expect(detected.playback.track).toMatchObject({
      id: SONG_A.id,
      title: "晴天",
      artist: "周杰伦",
      album: "叶惠美",
      coverUrl: fake.coverUrl,
      durationMs: 269000,
      source: "now-playing",
    });
    expect(detected.musicStatus.status).toBe("connected");
    expect(detected.settings.rating.ratingDurationSec).toBe(60);

    fake.setProgress(9);
    const laterLine = await waitFor(
      base,
      (state) => state.playback.lyric.currentLine === "从出生那年就飘着",
      5_000,
      "synced lyric line after progress",
    );
    expect(laterLine.playback.positionMs).toBeGreaterThanOrEqual(8000);

    fake.switchTo(SONG_B);
    const rating = await waitFor(
      base,
      (state) =>
        state.phase === "rating" &&
        state.rating?.track.title === "晴天" &&
        state.playback.track?.title === "夜曲",
      8_000,
      "1-minute rating window after QQ Music track switch",
    );
    expect(rating.rating?.durationMs).toBe(60_000);
    expect(rating.rating?.track.artist).toBe("周杰伦");
    expect(rating.playback.lyric.currentLine).toBe("一群嗜血的蚂蚁");

    for (const [userId, message] of [
      ["qq-v1", "8"],
      ["qq-v2", "9"],
      ["qq-v3", "10"],
      ["qq-v4", "7"],
    ] as const) {
      const response = await fetch(`${base}/api/chat/ingest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform: "ingest", userId, username: userId, message }),
      });
      const body = (await response.json()) as { ok: boolean; log: { accepted: boolean; score: number | null } };
      expect(body.ok).toBe(true);
      expect(body.log.accepted).toBe(true);
      expect(body.log.score).toBe(Number(message));
    }

    const voted = await waitFor(
      base,
      (state) => state.phase === "rating" && state.rating?.voterCount === 4,
      4_000,
      "accepted 1-10 ratings",
    );
    expect(voted.rating?.average).toBe(8.5);

    const settled = await waitFor(
      base,
      (state) => state.phase === "settlement" && state.finalRating?.track.title === "晴天",
      70_000,
      "settlement after the 60-second rating window",
    );
    expect(settled.finalRating?.voterCount).toBe(4);
    expect(settled.finalRating?.average).toBe(8.5);

    const ranked = await waitFor(
      base,
      (state) =>
        state.phase === "docked" &&
        state.leaderboard.some((entry) => entry.track.title === "晴天" && entry.average === 8.5 && entry.voterCount === 4),
      12_000,
      "session leaderboard update",
    );
    expect(ranked.leaderboard[0]?.track.title).toBe("晴天");
    expect(ranked.rating).toBeNull();
  }, 100_000);
});
