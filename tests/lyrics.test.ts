import { describe, expect, it } from "vitest";
import { lyricAt, lyricFromLrc, parseLrc } from "../src/shared/lyrics.js";
import { NowPlayingMusicSource } from "../src/server/music/nowPlaying.js";
import { DemoMusicSource } from "../src/server/music/demo.js";

describe("synced lyrics", () => {
  it("parses LRC timestamps and picks the current line", () => {
    const lines = parseLrc(`[ti:Demo]
[00:00.00]first line
[00:06.50]second line
[00:12.00][00:18.00]repeat hook
`);
    expect(lines.map((line) => line.text)).toEqual(["first line", "second line", "repeat hook", "repeat hook"]);
    expect(lyricAt(lines, 0).currentLine).toBe("first line");
    expect(lyricAt(lines, 6500).currentLine).toBe("second line");
    expect(lyricAt(lines, 6500).nextLine).toBe("repeat hook");
    expect(lyricFromLrc("[00:01.00]hello", 1500).currentLine).toBe("hello");
  });

  it("reads now-playing-service Lyric websocket payloads", () => {
    const source = new NowPlayingMusicSource("http://127.0.0.1:9863");
    source.applyQuery({
      player: { hasSong: true, isPaused: false, seekbarCurrentPosition: 7 },
      track: { title: "夜航星", author: "不才", duration: 246, id: "np-1" },
    });
    source.handleWsMessage(
      JSON.stringify({
        event: "Lyric",
        data: {
          hasLyric: true,
          lrc: "[00:00.00]alpha line\n[00:06.00]bravo line\n[00:12.00]charlie line",
        },
      }),
    );
    expect(source.getSnapshot().lyric.currentLine).toBe("bravo line");
    source.handleWsMessage(JSON.stringify({ event: "PlayerProgress", data: { progress: 12500 } }));
    expect(source.getSnapshot().lyric.currentLine).toBe("charlie line");
  });

  it("exposes demo synced lyrics from playback position", () => {
    const demo = new DemoMusicSource();
    demo.start();
    const snap = demo.getSnapshot();
    expect(snap.lyric.hasLyric).toBe(true);
    expect(snap.lyric.currentLine).toBeTruthy();
    demo.stop();
  });
});
