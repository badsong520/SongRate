import type { Language, LeaderboardEntry } from "./types.js";

export function formatSessionRanking(
  entries: Array<Pick<LeaderboardEntry, "rank" | "track" | "average" | "voterCount" | "skipped">>,
  language: Language = "zh",
): string {
  const ranked = entries.filter((entry) => !entry.skipped && entry.average != null);
  if (ranked.length === 0) {
    return language === "en" ? "No ranked songs this session." : "本场还没有上榜歌曲。";
  }
  const header = language === "en" ? "SongRate session ranking" : "SongRate 本场榜单";
  const lines = ranked.map((entry) => {
    const score = entry.average!.toFixed(1);
    const votes =
      language === "en"
        ? `${entry.voterCount} ${entry.voterCount === 1 ? "vote" : "votes"}`
        : `${entry.voterCount} 票`;
    return `${entry.rank}. ${entry.track.title} — ${entry.track.artist}  ${score}  (${votes})`;
  });
  return [header, ...lines].join("\n");
}
