import { describe, expect, it } from "vitest";
import { normalizeNowPlayingTrack, secondsToMs } from "../src/server/music/nowPlaying.js";

describe("now-playing-service mapping", () => {
  it("reads author, cover, and duration seconds from v2.2.1 payloads", () => {
    const track = normalizeNowPlayingTrack({
      title: "夜航星",
      author: "不才",
      album: "三体",
      cover: "http://127.0.0.1:9863/cover.jpg",
      duration: 246,
      id: "np-1",
    });
    expect(track).toMatchObject({
      id: "np-1",
      title: "夜航星",
      artist: "不才",
      album: "三体",
      coverUrl: "http://127.0.0.1:9863/cover.jpg",
      durationMs: 246000,
    });
  });

  it("accepts artist as a compatibility alias for author", () => {
    const track = normalizeNowPlayingTrack({ title: "Lemon", artist: "米津玄師", duration: 256 });
    expect(track?.artist).toBe("米津玄師");
    expect(track?.id).toBe("Lemon::米津玄師");
  });

  it("converts seekbar seconds to milliseconds", () => {
    expect(secondsToMs(46)).toBe(46000);
  });
});
