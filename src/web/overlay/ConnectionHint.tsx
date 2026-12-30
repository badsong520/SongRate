import { useEffect, useState } from "react";
import { LINK_HINT_DELAY_MS } from "../../shared/edgeStates";

/** Warm-amber micro hint. Appears only after the live link has been down for 1500ms. */
export function ConnectionHint({ down, language }: { down: boolean; language: string }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!down) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), LINK_HINT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [down]);
  if (!visible) return null;
  const label = language === "en" ? "Reconnecting" : language === "ja" ? "再接続中" : "重连中";
  return (
    <div className="sr-link-hint" role="status">
      <i aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
