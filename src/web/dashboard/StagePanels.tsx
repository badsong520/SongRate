import { useEffect, useState } from "react";
import { ListOrdered, MessageSquare } from "lucide-react";
import type { LiveState } from "../../shared/types";
import type { Copy } from "../shared/i18n";

const ICON = { strokeWidth: 1.5 } as const;

function shortPlatform(platform: string, lang: "zh" | "en"): string {
  if (platform === "bilibili") return lang === "en" ? "Bili" : "B站";
  if (platform === "douyin") return lang === "en" ? "DY" : "抖音";
  if (platform === "twitch") return "TW";
  if (platform === "tiktok") return "TT";
  return platform;
}

export function LeaderboardTable({
  copy,
  state,
  language = "zh",
}: {
  copy: Copy;
  state: LiveState;
  language?: "zh" | "en";
}) {
  const entries = state.leaderboard;
  const active = state.rating;
  const provisional = active && active.voterCount >= 1 ? active : null;
  const countText =
    language === "en" ? `${entries.length} settled` : `${entries.length} 首已结算`;

  return (
    <section className="panel board-panel">
      <div className="panel-head">
        <span className="panel-title">
          <ListOrdered size={15} {...ICON} />
          {copy.boardTableTitle}
        </span>
        <span className="panel-meta board-count">{countText}</span>
        <span className="board-headings">
          <span>{copy.boardScore}</span>
          <span>{copy.boardVotes}</span>
        </span>
      </div>
      <div className="tbl">
        {entries.length === 0 && !provisional ? (
          <div className="tbl-empty">{copy.boardEmpty}</div>
        ) : (
          <>
            {entries.map((entry, idx) => (
              <div key={entry.sessionId} className={`tr${idx === 0 ? " first" : ""}`}>
                <span className="mono">#{entry.rank}</span>
                <span title={`${entry.track.title} ${entry.track.artist}`.trim()}>
                  {entry.track.title}
                  {entry.track.artist ? ` ${entry.track.artist}` : ""}
                </span>
                <span className="mono">{entry.average === null ? "—" : entry.average.toFixed(1)}</span>
                <span className="mono">{entry.voterCount}</span>
              </div>
            ))}
            {provisional && (
              <div className="tr provisional" key={provisional.sessionId}>
                <span className="mono">{copy.boardProvisional}</span>
                <span title={`${provisional.track.title} ${provisional.track.artist}`.trim()}>
                  {provisional.track.title}
                  {provisional.track.artist ? ` ${provisional.track.artist}` : ""}
                </span>
                <span className="mono">{provisional.average === null ? "—" : provisional.average.toFixed(1)}</span>
                <span className="mono">{provisional.voterCount}</span>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

const CHAT_FEED_LIVE_MS = 3000;

export function RecentChatPanel({
  copy,
  state,
  language = "zh",
}: {
  copy: Copy;
  state: LiveState;
  language?: "zh" | "en";
}) {
  const [, forceTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => forceTick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const last = state.lastChatReceivedAt ?? null;
  const live = last !== null && Date.now() - last <= CHAT_FEED_LIVE_MS;
  const messages = (state.recentMessages ?? []).slice(-4).reverse();

  return (
    <section className="panel feed-panel" aria-live="polite">
      <div className="panel-head">
        <span className="panel-title">
          <MessageSquare size={15} {...ICON} />
          {copy.chatFeedTitle}
        </span>
        <span className="panel-meta">
          <i className={`dot${live ? " on" : ""}`} aria-hidden="true" />
          {live ? copy.chatFeedLive : copy.chatFeedWaiting}
        </span>
      </div>
      <div className="feed">
        {messages.length === 0 ? (
          <div className="feed-empty">{copy.chatFeedEmpty}</div>
        ) : (
          messages.map((entry) => (
            <div key={entry.id} className="fr">
              <span className="fr-p">{shortPlatform(entry.platform, language)}</span>
              <span className="fr-u" title={entry.username}>
                {entry.username}
              </span>
              <span className="fr-c" title={entry.message}>
                {entry.message}
              </span>
              <span className="mono fr-s">
                {entry.parsedScore !== null ? entry.parsedScore : "—"}
              </span>
              <span className="mono fr-t">
                {entry.parsedScore !== null
                  ? new Date(entry.timestamp).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                      hour12: false,
                    })
                  : ""}
              </span>
            </div>
          ))
        )}
      </div>
      <div className="panel-foot">{copy.chatFeedTip}</div>
    </section>
  );
}
