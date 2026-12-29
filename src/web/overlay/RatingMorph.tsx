import type { ReactNode } from "react";
import type { DistributionMode } from "../../shared/types";
import type { RatingStyle } from "../../shared/ratingStyle";
import { DockHandle, EdgeMorph } from "./EdgeMorph";

const HEIGHT: Record<DistributionMode, number> = {
  off: 112,
  curve: 170,
};

export function ratingCardHeight(distributionMode: DistributionMode, ratingStyle: RatingStyle = "card"): number {
  if (ratingStyle === "line-bare") return 134;
  if (ratingStyle === "line-glass") return 138;
  return HEIGHT[distributionMode];
}

export function RatingMorph({
  expanded,
  dock = "left",
  phase,
  urgent,
  distributionMode,
  ratingStyle = "card",
  children,
}: {
  expanded: boolean;
  dock?: "left" | "right" | "free";
  phase: string;
  urgent: boolean;
  distributionMode: DistributionMode;
  ratingStyle?: RatingStyle;
  children: ReactNode;
}) {
  const isLine = ratingStyle === "line-bare" || ratingStyle === "line-glass";
  const modeClass = isLine
    ? "mode-line " + ratingStyle
    : "mode-" + distributionMode + " " + (distributionMode === "off" ? "compact" : "");
  return (
    <EdgeMorph
      expanded={expanded}
      dock={dock}
      collapsedWidth={28}
      cardRadius={24}
      fixedHeight={ratingCardHeight(distributionMode, ratingStyle)}
      className={"rating-stage " + phase}
      shellClassName={"rating-card " + modeClass + (phase === "settlement" ? " settlement" : "") + (urgent ? " urgent" : "")}
      handle={<DockHandle />}
      overlay={
        phase === "settlement" ? <span className="settlement-shimmer" aria-hidden="true" /> : null
      }
    >
      {children}
    </EdgeMorph>
  );
}
