import type { ReactNode } from "react";
import type { DistributionMode } from "../../shared/types";
import { DockHandle, EdgeMorph } from "./EdgeMorph";

const HEIGHT: Record<DistributionMode, number> = {
  off: 112,
  curve: 170,
};

export function RatingMorph({
  expanded,
  dock = "left",
  phase,
  urgent,
  votePulse,
  distributionMode,
  children,
}: {
  expanded: boolean;
  dock?: "left" | "right" | "free";
  phase: string;
  urgent: boolean;
  votePulse: boolean;
  distributionMode: DistributionMode;
  children: ReactNode;
}) {
  return (
    <EdgeMorph
      expanded={expanded}
      dock={dock}
      collapsedWidth={28}
      cardRadius={24}
      fixedHeight={HEIGHT[distributionMode]}
      className={`rating-stage ${phase} ${votePulse ? "vote-pulse" : ""}`}
      shellClassName={`rating-card mode-${distributionMode} ${distributionMode === "off" ? "compact" : ""} ${phase === "settlement" ? "settlement" : ""} ${urgent ? "urgent" : ""}`}
      handle={<DockHandle />}
    >
      {children}
    </EdgeMorph>
  );
}

