import { useEffect, useRef, useState, type ReactNode } from "react";
import { marqueeFrame, marqueeOverflows, MARQUEE_FADE_PX } from "../../shared/edgeStates";

export function Marquee({
  text,
  enabled,
  speed,
  className,
  content,
}: {
  text: string;
  enabled: boolean;
  speed: number;
  className?: string;
  /** Optional rich rendering of `text` (e.g. per-script font runs). Measurement still uses `text`. */
  content?: ReactNode;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    const inner = innerRef.current;
    if (!viewport || !inner) return;
    // Strict rule: scroll only when scrollWidth > clientWidth. Measured on the viewport's own scrollWidth
    // while the inner stays single-line, so a title that fits is completely static.
    const measure = () => {
      const contentWidth = Math.max(inner.scrollWidth, inner.getBoundingClientRect().width);
      setOverflow(marqueeOverflows(contentWidth, viewport.clientWidth));
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(viewport);
    resize.observe(inner);
    const mutation = new MutationObserver(measure);
    mutation.observe(inner, { childList: true, characterData: true, subtree: true });
    let cancelled = false;
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    fonts?.ready.then(() => {
      if (!cancelled) measure();
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      resize.disconnect();
      mutation.disconnect();
    };
  }, [text]);

  const scrolling = enabled && overflow && !reduced;

  useEffect(() => {
    const viewport = viewportRef.current;
    const inner = innerRef.current;
    if (!viewport || !inner) return;
    const reset = () => {
      inner.style.transform = "translate3d(0,0,0)";
      inner.style.opacity = "1";
      viewport.style.setProperty("--fade-l", "0px");
      viewport.style.setProperty("--fade-r", "0px");
    };
    if (!scrolling) {
      reset();
      if (enabled && overflow && reduced) viewport.style.setProperty("--fade-r", MARQUEE_FADE_PX + "px");
      return;
    }
    let frame = 0;
    let cycleStart = performance.now();
    const tick = (now: number) => {
      const distance = Math.max(0, inner.scrollWidth - viewport.clientWidth);
      const f = marqueeFrame(now - cycleStart, distance, speed);
      if (f.done) cycleStart = now;
      inner.style.transform = `translate3d(${f.x.toFixed(2)}px,0,0)`;
      inner.style.opacity = f.opacity.toFixed(3);
      viewport.style.setProperty("--fade-l", f.fadeLeft.toFixed(1) + "px");
      viewport.style.setProperty("--fade-r", f.fadeRight.toFixed(1) + "px");
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frame);
      reset();
    };
    // A new title restarts from the beginning; vote updates do not change `text` and never restart it.
  }, [scrolling, text, speed, enabled, overflow, reduced]);

  return (
    <div
      className={`marquee ${className ?? ""}`}
      ref={viewportRef}
      data-overflow={overflow ? "true" : "false"}
      data-scrolling={scrolling ? "true" : "false"}
      aria-label={text}
    >
      <span className="marquee-sizer" aria-hidden="true" />
      <span className="marquee-inner" ref={innerRef}>
        {content ?? text}
      </span>
    </div>
  );
}
