import { useLayoutEffect, useRef } from "react";
import type { Language, LeaderboardEntry } from "../../shared/types";
import { displayScoreText } from "../../shared/edgeStates";
import { DockHandle, EdgeMorph } from "./EdgeMorph";
import { Marquee } from "./Marquee";

type Script = "jp" | "cn" | "en";

const KANA = /[\u3040-\u30ff\u31f0-\u31ff]/;
const HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const NEUTRAL = /[\s\u3000-\u303f\uff00-\uff0f\uff1a-\uff20\u2010-\u2027'’"()\[\]{}!?.,:;\-&+/~]/;

/**
 * Leaderboard v1 mixed-script runs. Song titles carry no language tag, so:
 * kana -> Japanese (Shippori Mincho); Han -> Japanese only when the same string
 * also has kana, otherwise Chinese (LXGW WenKai, because Shippori Mincho lacks
 * some simplified glyphs such as 枫 / 伦); everything else -> Latin (Nunito).
 */
export function splitScriptRuns(text: string): { script: Script; text: string }[] {
  const chars = [...text];
  const hasKana = chars.some((ch) => KANA.test(ch));
  const runs: { script: Script; text: string }[] = [];
  let pending = "";
  for (const ch of chars) {
    let script: Script | null;
    if (KANA.test(ch)) script = "jp";
    else if (HAN.test(ch)) script = hasKana ? "jp" : "cn";
    else if (NEUTRAL.test(ch) || /[0-9]/.test(ch)) script = null;
    else script = "en";
    if (script === null) {
      // Attach spaces / punctuation to the current run so spacing stays natural.
      if (runs.length > 0 && pending === "") runs[runs.length - 1]!.text += ch;
      else pending += ch;
      continue;
    }
    const last = runs[runs.length - 1];
    if (last && last.script === script) {
      last.text += pending + ch;
    } else {
      runs.push({ script, text: pending + ch });
    }
    pending = "";
  }
  if (pending) {
    if (runs.length > 0) runs[runs.length - 1]!.text += pending;
    else runs.push({ script: "en", text: pending });
  }
  return runs;
}

function ScriptText({ text }: { text: string }) {
  return (
    <>
      {splitScriptRuns(text).map((run, index) => (
        <span className={`lbv1-${run.script}`} key={index}>
          {run.text}
        </span>
      ))}
    </>
  );
}

const SQUIRCLE = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("corner-shape", "squircle");
// EdgeMorph writes the radius inline, so the squircle x1.715 compensation is applied here.
const CARD_RADIUS = SQUIRCLE ? 22 * 1.715 : 22;

export function LeaderboardPanel({
  entries,
  visible,
  dock = "left",
  title,
  emptyLabel,
  marquee,
  marqueeSpeed,
  votesLabel = "票",
  language = "zh",
}: {
  entries: LeaderboardEntry[];
  visible: boolean;
  dock?: "left" | "right" | "free";
  title: string;
  emptyLabel: string;
  marquee: boolean;
  marqueeSpeed: number;
  votesLabel?: string;
  language?: Language;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const prevTops = useRef(new Map<string, number>());
  const signature = entries.map((entry) => `${entry.sessionId}:${entry.rank}:${entry.average}`).join("|");

  useLayoutEffect(() => {
    const root = listRef.current;
    if (!root) return;
    const nodes = [...root.querySelectorAll<HTMLElement>("[data-board-id]")];
    const nextTops = new Map<string, number>();
    for (const node of nodes) {
      const id = node.dataset.boardId;
      if (!id) continue;
      const top = node.getBoundingClientRect().top;
      nextTops.set(id, top);
      const prev = prevTops.current.get(id);
      if (prev === undefined) continue;
      const dy = prev - top;
      if (Math.abs(dy) < 1) continue;
      node.style.transition = "none";
      node.style.transform = `translate3d(0, ${dy}px, 0)`;
      requestAnimationFrame(() => {
        node.style.transition = "transform 520ms cubic-bezier(0.32, 0.72, 0, 1)";
        node.style.transform = "translate3d(0, 0, 0)";
      });
    }
    prevTops.current = nextTops;
  }, [signature, visible]);

  return (
    <EdgeMorph
      expanded={visible}
      dock={dock}
      collapsedWidth={28}
      cardRadius={CARD_RADIUS}
      fitHeight
      className="board-stage lbv1-stage"
      shellClassName="board-panel lbv1-panel"
      handle={<DockHandle />}
    >
      <div className="board-panel-head lbv1-head">
        <span className="lbv1-head-l">
          <span className="lbv1-dot" aria-hidden="true" />
          <span className="eyebrow lbv1-title">
            <ScriptText text={title} />
          </span>
          <span className="lbv1-live" lang="en">LIVE</span>
        </span>
        <span className="board-count lbv1-top">TOP {entries.length}</span>
      </div>
      <div className="board-list lbv1-list" ref={listRef}>
        {entries.length === 0 && <div className="board-empty">{emptyLabel}</div>}
        {entries.map((entry, index) => {
          const lead = entry.rank === 1;
          const artist = entry.track.artist?.trim() ?? "";
          const fill = entry.average === null || entry.average === undefined
            ? 0
            : Math.max(0, Math.min(100, (entry.average / 10) * 100));
          return (
            <div
              className={`board-entry lbv1-row${lead ? " lbv1-lead" : ""}`}
              data-board-id={entry.sessionId}
              data-rank={entry.rank}
              key={entry.sessionId}
              style={{ ["--row" as string]: String(index) }}
            >
              <b className="lbv1-rank">{entry.rank}</b>
              <div className="lbv1-meta">
                <Marquee
                  text={entry.track.title}
                  enabled={marquee}
                  speed={marqueeSpeed}
                  className="board-title lbv1-song"
                  content={<ScriptText text={entry.track.title} />}
                />
                {artist && (
                  <div className="lbv1-artist">
                    <ScriptText text={artist} />
                  </div>
                )}
                {lead && (
                  <div className="lbv1-hair" aria-hidden="true">
                    <i style={{ width: `${fill}%` }} />
                  </div>
                )}
              </div>
              <div className="lbv1-scorebox">
                <em className="lbv1-score">{displayScoreText(entry)}</em>
                <span className="lbv1-votes">
                  <span>{entry.voterCount}</span>
                  <span className={language === "en" ? "lbv1-votes-en" : "lbv1-votes-cn"}>{votesLabel}</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </EdgeMorph>
  );
}
