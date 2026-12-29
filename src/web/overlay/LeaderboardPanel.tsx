import { useLayoutEffect, useRef } from "react";
import type { LeaderboardEntry } from "../../shared/types";
import { formatScore } from "../shared/api";
import { DockHandle, EdgeMorph } from "./EdgeMorph";
import { Marquee } from "./Marquee";

export function LeaderboardPanel({
  entries,
  visible,
  dock = "left",
  title,
  emptyLabel,
  marquee,
  marqueeSpeed,
}: {
  entries: LeaderboardEntry[];
  visible: boolean;
  dock?: "left" | "right" | "free";
  title: string;
  emptyLabel: string;
  marquee: boolean;
  marqueeSpeed: number;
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
      cardRadius={24}
      fitHeight
      className="board-stage"
      shellClassName="board-panel"
      handle={<DockHandle />}
    >
      <div className="board-panel-head">
        <span className="eyebrow">{title}</span>
        <span className="board-count">{entries.length}</span>
      </div>
      <div className="board-list" ref={listRef}>
        {entries.length === 0 && <div className="board-empty">{emptyLabel}</div>}
        {entries.map((entry, index) => (
          <div
            className="board-entry"
            data-board-id={entry.sessionId}
            key={entry.sessionId}
            style={{ ["--row" as string]: String(index) }}
          >
            <b>#{entry.rank}</b>
            <Marquee text={entry.track.title} enabled={marquee} speed={marqueeSpeed} className="board-title" />
            <em>{formatScore(entry.average)}</em>
          </div>
        ))}
      </div>
    </EdgeMorph>
  );
}
