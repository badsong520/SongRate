import { useEffect, useState } from "react";
import type { LiveState } from "../../shared/types";
import { localizeReason, type Copy } from "../shared/i18n";

export function LeaderboardTable({ copy, state }: { copy: Copy; state: LiveState }) {
  const entries = state.leaderboard;
  const active = state.rating;
  const provisional = active && active.voterCount >= 1 ? active : null;
  return (
    <div className="board-table-wrap">
      <h2>{copy.boardTableTitle}</h2>
      <table className="board-table">
        <thead>
          <tr>
            <th>{copy.boardRank}</th>
            <th>{copy.boardTrack}</th>
            <th>{copy.boardScore}</th>
            <th>{copy.boardVotes}</th>
          </tr>
        </thead>
        <tbody>
          {entries.length === 0 && !provisional && (
            <tr>
              <td colSpan={4} className="board-empty">{copy.boardEmpty}</td>
            </tr>
          )}
          {entries.map((entry) => (
            <tr key={entry.sessionId}>
              <td>#{entry.rank}</td>
              <td>
                <b>{entry.track.title}</b>
                <span>{entry.track.artist}</span>
              </td>
              <td>{entry.average === null ? "—" : entry.average.toFixed(1)}</td>
              <td>{entry.voterCount}</td>
            </tr>
          ))}
          {provisional && (
            <tr className="provisional" key={provisional.sessionId}>
              <td>{copy.boardProvisional}</td>
              <td>
                <b>{provisional.track.title}</b>
                <span>{provisional.track.artist}</span>
              </td>
              <td>{provisional.average === null ? "—" : provisional.average.toFixed(1)}</td>
              <td>{provisional.voterCount}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

const CHAT_FEED_LIVE_MS = 3000;

export function RecentChatPanel({ copy, state }: { copy: Copy; state: LiveState }) {
  const [, forceTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => forceTick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const last = state.lastChatReceivedAt ?? null;
  const live = last !== null && Date.now() - last <= CHAT_FEED_LIVE_MS;
  const messages = (state.recentMessages ?? []).slice(-5).reverse();
  return (
    <section className="chat-feed-panel studio-panel" aria-live="polite">
      <div className="chat-feed-head">
        <h2>{copy.chatFeedTitle}</h2>
        <span className={`chat-feed-status ${live ? "live" : ""}`}>
          <i className="chat-feed-dot" aria-hidden="true" />
          {live ? copy.chatFeedLive : copy.chatFeedWaiting}
        </span>
      </div>
      <p className="chat-feed-last">
        {copy.chatFeedLastReceived} {last !== null ? new Date(last).toLocaleTimeString() : copy.chatFeedNever}
      </p>
      {messages.length === 0 ? (
        <p className="helper">{copy.chatFeedEmpty}</p>
      ) : (
        <ul className="chat-feed-list">
          {messages.map((entry) => (
            <li key={entry.id} className={entry.accepted ? "accepted" : ""}>
              <span className={`chat-feed-platform platform-${entry.platform}`}>{entry.platform}</span>
              <span className="chat-feed-user" title={entry.username}>{entry.username}</span>
              <span className="chat-feed-text" title={entry.message}>{entry.message}</span>
              <span className="chat-feed-result">
                {entry.parsedScore !== null ? (
                  <b className="chat-feed-score">{entry.parsedScore}</b>
                ) : null}
                <span className="chat-feed-reason">
                  {entry.parsedScore === null && !entry.reason
                    ? copy.chatFeedNoScore
                    : localizeReason(entry.reason, copy)}
                </span>
              </span>
              <time>{new Date(entry.timestamp).toLocaleTimeString()}</time>
            </li>
          ))}
        </ul>
      )}
      <p className="helper chat-feed-tip">{copy.chatFeedTip}</p>
    </section>
  );
}
