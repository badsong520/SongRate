import { useEffect, useRef, useState } from "react";

export type Backdrop = "moonlit" | "ocean" | "preview" | "grid";

export const BACKDROP_ORDER: Backdrop[] = ["moonlit", "ocean", "preview", "grid"];

const PREVIEW_WIDTH = 1150;
const PREVIEW_HEIGHT = 647;

export function PreviewStage({
  backdrop,
  src,
  title,
}: {
  backdrop: Backdrop;
  src: string;
  title: string;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.45);
  const [offsetX, setOffsetX] = useState(0);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    // Fit the fixed 1150x647 preview document inside the stage on both axes (v3 caps the monitor height).
    const update = () => {
      const next = stage.clientWidth / PREVIEW_WIDTH;
      setScale(next);
      setOffsetX(Math.max(0, (stage.clientWidth - PREVIEW_WIDTH * next) / 2));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={stageRef} className={`preview-stage preview-viewport bg-${backdrop}`}>
      <iframe
        title={title}
        src={src}
        style={{
          width: PREVIEW_WIDTH,
          height: PREVIEW_HEIGHT,
          transform: `translateX(${offsetX}px) scale(${scale})`,
          transformOrigin: "top left",
        }}
      />
    </div>
  );
}
