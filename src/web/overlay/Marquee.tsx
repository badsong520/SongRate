import { useEffect, useRef, useState } from "react";

export function Marquee({
  text,
  enabled,
  speed,
  className,
}: {
  text: string;
  enabled: boolean;
  speed: number;
  className?: string;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const sizerRef = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(false);

  useEffect(() => {
    const viewport = viewportRef.current;
    const sizer = sizerRef.current;
    if (!viewport || !sizer) return;
    const measure = () => setOverflow(sizer.scrollWidth > viewport.clientWidth + 2);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(sizer);
    return () => observer.disconnect();
  }, [text]);

  const duration = Math.max(6, (text.length * 12) / Math.max(12, speed));

  return (
    <div className={`marquee ${className ?? ""}`} ref={viewportRef}>
      <span className="marquee-sizer" ref={sizerRef}>
        {text}
      </span>
      {enabled && overflow ? (
        <div className="marquee-track" style={{ animationDuration: `${duration}s` }}>
          <span>{text}</span>
          <span aria-hidden="true">{text}</span>
        </div>
      ) : (
        <span className="marquee-static">{text}</span>
      )}
    </div>
  );
}
