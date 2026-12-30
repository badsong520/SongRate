import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_APPEARANCE, moduleScale, normalizeAppearance } from "../../shared/appearance";
import { htmlLang, resolveLanguage } from "../../shared/language";
import type { RailMode } from "../../shared/morphState";
import { normalizeOverlayStyle } from "../../shared/overlayUrl";
import { parseOverlayBackground } from "../../shared/livePreview";
import { normalizeRatingIndicator, normalizeRatingStyle } from "../../shared/ratingStyle";
import type { LiveState, OverlayPosition, OverlayStyle, TrackInfo } from "../../shared/types";
import { connectLive, fetchState } from "../shared/api";
import { VINYL_COVER_DATA_URL, coverOrVinyl } from "../../shared/vinylCover";
import { Marquee } from "./Marquee";
import { MorphingRail } from "./MorphingRail";
import { useModuleDrag } from "./useModuleDrag";
import { VoteBubble } from "./VoteBubble";
import { ConnectionHint } from "./ConnectionHint";
import { useBatchedRating } from "./useBatchedRating";

const CHIP_GAP_MS = 900;
const MAX_ONSCREEN_BUBBLES = 8;
const PREVIEW_MODULE_SCALE = 1.2;

function queryFlag(params: URLSearchParams, key: string, fallback: boolean): boolean {
  const value = params.get(key);
  if (value === null) return fallback;
  return value !== "0" && value !== "false";
}

function queryNumber(params: URLSearchParams, key: string, fallback: number): number {
  const raw = params.get(key);
  if (raw === null || raw === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function useAccent(coverUrl: string | null | undefined): string {
  const [accent, setAccent] = useState("#B6EEE0");
  useEffect(() => {
    if (!coverUrl) {
      setAccent("#B6EEE0");
      return;
    }
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(image, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < data.length; i += 16) {
          r += data[i]!;
          g += data[i + 1]!;
          b += data[i + 2]!;
          n += 1;
        }
        if (n > 0) setAccent(`rgb(${Math.round(r / n)}, ${Math.round(g / n)}, ${Math.round(b / n)})`);
      } catch {
        setAccent("#B6EEE0");
      }
    };
    image.src = coverUrl;
  }, [coverUrl]);
  return accent;
}

function Cover({
  track,
  show,
  spin,
  playing,
}: {
  /** null = no song connected: show the unified vinyl disc. */
  track: TrackInfo | null;
  show: boolean;
  spin?: boolean;
  playing?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!show) return null;
  const wanted = coverOrVinyl(track?.coverUrl);
  // A cover that cannot be fetched falls back to the one unified vinyl disc (黑胶唱片).
  const src = failedSrc === wanted ? VINYL_COVER_DATA_URL : wanted;
  return (
    <span className={`cover-wrap sr-mini-cover ${spin ? "spin" : ""} ${spin && playing ? "playing" : ""}`}>
      <img
        className="cover"
        src={src}
        alt=""
        onError={() => {
          if (src !== VINYL_COVER_DATA_URL) setFailedSrc(wanted);
        }}
      />
    </span>
  );
}

export function OverlayApp() {
  const params = useMemo(() => new URLSearchParams(location.search), []);
  const [state, setState] = useState<LiveState | null>(null);
  const [railMode, setRailMode] = useState<RailMode>("playback");

  const [linkDown, setLinkDown] = useState(false);

  useEffect(() => {
    void fetchState().then(setState).catch(() => undefined);
    return connectLive(setState, { onLink: (connected) => setLinkDown(!connected) });
  }, []);

  const settings = state?.settings.overlay;
  const style = (normalizeOverlayStyle(params.get("style") || params.get("theme")) ||
    settings?.style ||
    "frameless") as OverlayStyle;
  const position = (params.get("position") as OverlayPosition) || settings?.position || "bottom-left";
  const scale = Math.min(1.3, Math.max(0.6, queryNumber(params, "scale", settings?.scale ?? 1)));
  const opacity = Math.min(0.85, Math.max(0, queryNumber(params, "opacity", settings?.opacity ?? 0.14)));

  // All 6 Minimal Edition toggles (URL params override saved settings)
  const showBubbles = queryFlag(
    params,
    "showTicker",
    queryFlag(params, "ticker", settings?.showTicker ?? true),
  );
  const showCover = queryFlag(params, "showCover", settings?.showCover ?? true);
  const coverSpin = queryFlag(params, "coverSpin", settings?.coverSpin ?? false);
  const showTitle = queryFlag(params, "showTitle", settings?.showTitle ?? true);
  const showLyrics = queryFlag(params, "showLyrics", settings?.showLyrics ?? true);
  const rawStyle = normalizeRatingStyle(
    params.get("ratingStyle"),
    normalizeRatingStyle(settings?.ratingStyle, "line-bare"),
  );
  const railStyle: "line-bare" | "line-glass" = rawStyle === "line-glass" ? "line-glass" : "line-bare";
  const ratingIndicator = normalizeRatingIndicator(
    params.get("ratingIndicator"),
    normalizeRatingIndicator(settings?.ratingIndicator, "dot"),
  );
  const idleReturnSec = Math.min(
    30,
    Math.max(2, queryNumber(params, "idleReturnSec", settings?.ratingIdleReturnSec ?? 7)),
  );
  const marquee = queryFlag(params, "marquee", settings?.marquee ?? true);
  const marqueeSpeed = queryNumber(params, "marqueeSpeed", settings?.marqueeSpeed ?? 36);

  const background = parseOverlayBackground(params.toString());
  const previewBg = background === "preview";
  const darkBg = background === "dark";
  const gridBg = background === "grid";
  const blackBg = background === "black";
  const legacyPreviewMode = params.get("preview") === "1";
  const previewMode = legacyPreviewMode || params.get("preview") === "minimal";

  useLayoutEffect(() => {
    if (!blackBg) return;
    const elements = [document.documentElement, document.body, document.getElementById("root")];
    const previous = elements.map((el) => el ? {
      value: el.style.getPropertyValue("background"),
      priority: el.style.getPropertyPriority("background"),
    } : null);
    for (const el of elements) el?.style.setProperty("background", "#000000", "important");
    return () => {
      elements.forEach((el, i) => {
        const old = previous[i];
        if (!el || !old) return;
        if (old.value) el.style.setProperty("background", old.value, old.priority);
        else el.style.removeProperty("background");
      });
    };
  }, [blackBg]);
  const appearance = normalizeAppearance(settings?.appearance ?? DEFAULT_APPEARANCE);
  const language = resolveLanguage(params.get("lang"), state?.settings.language ?? "zh");

  useEffect(() => {
    document.documentElement.lang = htmlLang(language);
    document.title = language === "en" ? "SongRate Minimal Overlay" : "SongRate 极简版叠加层";
  }, [language]);

  const track = state?.playback.track ?? null;
  const playbackState = state?.playback.state ?? "none";
  const hasRealLyric = Boolean(state?.playback.lyric?.hasLyric && state?.playback.lyric?.currentLine);
  const lyricLine = showLyrics && hasRealLyric ? state?.playback.lyric.currentLine ?? null : null;
  // Honest idle state: no song connected -> vinyl disc, title 「无」, lyrics 「无」, rail 0:00 / 0:00.
  const idle = !track;
  const idleText = "无";

  const liveRating = state?.rating ?? null;
  const liveFinal = state?.finalRating ?? null;
  const activeRatingData = liveRating ?? liveFinal;
  const ratingActive = Boolean(activeRatingData && activeRatingData.voterCount > 0 && activeRatingData.average !== null);
  const sessionId = activeRatingData?.sessionId ?? track?.id ?? null;
  const batchedRating = useBatchedRating(
    sessionId ?? "none",
    activeRatingData?.average ?? null,
    activeRatingData?.voterCount ?? 0,
  );
  const latestVoteAt = useMemo(() => {
    if (liveRating && liveRating.votes.length > 0) {
      let maxTs = 0;
      for (const v of liveRating.votes) {
        if (v.timestamp > maxTs) maxTs = v.timestamp;
      }
      return maxTs || null;
    }
    if (liveFinal) return liveFinal.lockedAt;
    return null;
  }, [liveRating, liveFinal]);

  // Missing artwork (or no song connected) shows the one unified vinyl disc.
  const coverVisible = idle ? true : Boolean(showCover && track);
  const titleVisible = idle ? true : Boolean(showTitle && track);
  // Lyrics toggle on but nothing matched/connected -> show 「无」 instead of hiding.
  const lyricsVisible = idle ? true : Boolean(showLyrics);
  const widgetVisible = true;

  const accent = useAccent(showCover && track ? coverOrVinyl(track.coverUrl) : null);

  const moduleDrag = useModuleDrag({
    position,
    coverVisible,
    scale: scale * (legacyPreviewMode ? PREVIEW_MODULE_SCALE : 1) * appearance.scaleAll,
    scales: {
      nowPlaying: appearance.scaleNowPlaying,
      rating: appearance.scaleRating,
      leaderboard: 1,
    },
    saved: settings?.modulePositions,
    persistPositions: true,
  });

  // Vote bubbles queue
  const [chips, setChips] = useState<Array<{ id: string; score: number; slot: number; phase: number; size: number }>>([]);
  const seenVotes = useRef(new Set<string>());
  const votesPrimed = useRef(false);
  const chipQueue = useRef<Array<{ id: string; score: number }>>([]);
  const chipsRef = useRef<Array<{ id: string; score: number; slot: number; phase: number; size: number }>>([]);
  const spawnTimer = useRef<number | null>(null);
  const lastSpawnAt = useRef(0);

  const releaseChip = () => {
    spawnTimer.current = null;
    if (chipsRef.current.length >= MAX_ONSCREEN_BUBBLES || chipQueue.current.length === 0) return;
    const wait = Math.max(0, CHIP_GAP_MS - (Date.now() - lastSpawnAt.current));
    if (wait > 0) {
      spawnTimer.current = window.setTimeout(releaseChip, wait);
      return;
    }
    const incoming = chipQueue.current.shift();
    if (!incoming) return;
    const used = new Set(chipsRef.current.map((chip) => chip.slot));
    const slot = Array.from({ length: MAX_ONSCREEN_BUBBLES }, (_, index) => index).find((value) => !used.has(value)) ?? 0;
    const size = 42 + ((incoming.score * 3 + slot * 5) % 11);
    const next = { ...incoming, slot, phase: Math.random() * Math.PI * 2, size };
    lastSpawnAt.current = Date.now();
    chipsRef.current = [...chipsRef.current, next];
    setChips(chipsRef.current);
    if (chipQueue.current.length > 0) {
      spawnTimer.current = window.setTimeout(releaseChip, CHIP_GAP_MS);
    }
  };

  const retireChip = (id: string) => {
    chipsRef.current = chipsRef.current.filter((chip) => chip.id !== id);
    setChips(chipsRef.current);
    if (chipQueue.current.length > 0 && spawnTimer.current === null) {
      spawnTimer.current = window.setTimeout(releaseChip, CHIP_GAP_MS);
    }
  };

  useEffect(() => {
    if (!state) return;
    if (!votesPrimed.current) {
      for (const item of state.scoreLog) seenVotes.current.add(item.id);
      votesPrimed.current = true;
      return;
    }
    const fresh: Array<{ id: string; score: number }> = [];
    for (const item of [...state.scoreLog].reverse()) {
      if (seenVotes.current.has(item.id)) continue;
      seenVotes.current.add(item.id);
      if (item.accepted && item.score !== null) fresh.push({ id: item.id, score: item.score });
    }
    if (seenVotes.current.size > 1000) {
      seenVotes.current = new Set(state.scoreLog.map((item) => item.id));
    }
    if (!fresh.length || !showBubbles) return;
    chipQueue.current.push(...fresh);
    if (chipQueue.current.length > 8) chipQueue.current.splice(0, chipQueue.current.length - 8);
    if (spawnTimer.current === null) releaseChip();
  }, [state?.scoreLog, showBubbles]);

  const activeTrackKey = `${state?.playback.track?.id ?? ""}::${state?.rating?.track.id ?? ""}::${state?.rating?.startedAt ?? ""}`;
  useEffect(() => {
    chipQueue.current = [];
    if (spawnTimer.current !== null) {
      window.clearTimeout(spawnTimer.current);
      spawnTimer.current = null;
    }
  }, [activeTrackKey]);

  useEffect(() => {
    if (!showBubbles) {
      chipQueue.current = [];
      chipsRef.current = [];
      setChips([]);
    }
  }, [showBubbles]);

  useEffect(() => {
    return () => {
      if (spawnTimer.current !== null) window.clearTimeout(spawnTimer.current);
    };
  }, []);

  const surfaceScale = scale * (legacyPreviewMode ? PREVIEW_MODULE_SCALE : 1);
  const unifiedScale = moduleScale(appearance, "nowPlaying");

  return (
    <div
      className={`overlay-root pos-${position} style-${style} ${previewBg ? "preview-bg" : ""} ${darkBg ? "dark-bg" : ""} ${gridBg ? "grid-bg" : ""} ${blackBg ? "black-bg" : ""} ${previewMode ? "preview-mode" : ""}`}
      data-scene={params.get("scene") === "bright" || settings?.brightSceneFallback === true ? "bright" : undefined}
      style={{
        ["--accent" as string]: accent,
        ["--overlay-scale" as string]: String(surfaceScale),
        ["--panel-opacity" as string]: String(opacity),
        ["--card-alpha" as string]: String(appearance.cardAlpha),
        ["--bubble-alpha" as string]: String(appearance.bubbleAlpha),
        ["--bubble-scale" as string]: String(appearance.scaleBubble),
        ["--bubble-accent" as string]: appearance.accent,
      }}
    >
      <div className="overlay-canvas">
        {widgetVisible && (
          <div
            ref={(node) => moduleDrag.setAnchor("nowPlaying", node)}
            {...moduleDrag.bind("nowPlaying")}
            className={`module-anchor sr-mini-module ${moduleDrag.draggingId === "nowPlaying" ? "is-dragging" : ""}`}
            style={{
              left: 0,
              top: 0,
              ["--module-scale" as string]: String(unifiedScale),
            }}
          >
            {showBubbles && chips.length > 0 && (
              <div className="sr-mini-bubbles" aria-hidden="true">
                {chips.map((chip) => (
                  <VoteBubble
                    key={chip.id}
                    score={chip.score}
                    slot={chip.slot}
                    phase={chip.phase}
                    size={chip.size}
                    onDone={() => retireChip(chip.id)}
                  />
                ))}
              </div>
            )}

            <section
              className={`sr-mini-widget sr-mini-shell-${railStyle} ${coverVisible ? "has-cover" : "no-cover"} ${titleVisible || lyricsVisible ? "has-header" : "rail-only"} ${idle ? "is-idle" : ""}`}
              data-mode={railMode}
              data-idle={idle ? "true" : "false"}
            >
              {(coverVisible || titleVisible || lyricsVisible) && (
                <div className="sr-mini-top">
                  <Cover
                    track={track}
                    show={coverVisible}
                    spin={coverSpin}
                    playing={playbackState === "playing"}
                  />
                  {(titleVisible || lyricsVisible) && (
                    <div className="sr-mini-meta">
                      {titleVisible && (
                        <div className="sr-mini-title-row">
                          <Marquee
                            text={idle || !track ? idleText : track.artist ? `${track.title} · ${track.artist}` : track.title}
                            enabled={marquee}
                            speed={marqueeSpeed}
                            className="sr-mini-title"
                          />
                        </div>
                      )}
                      {lyricsVisible && (
                        <div className={`sr-mini-lyric ${lyricLine ? "" : "is-empty"}`} title={lyricLine ?? idleText}>
                          {lyricLine ?? idleText}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <MorphingRail
                variant={railStyle}
                indicator={ratingIndicator}
                playback={state?.playback ?? null}
                idle={idle}
                ratingActive={idle ? false : ratingActive}
                sessionId={sessionId}
                average={idle || batchedRating.votes <= 0 ? null : batchedRating.average}
                voteCount={idle ? 0 : batchedRating.votes}
                latestVoteAt={latestVoteAt}
                votesLabel={language === "zh" ? "票" : "votes"}
                accent={appearance.accent}
                idleReturnMs={idleReturnSec * 1000}
                onModeChange={setRailMode}
              />
            </section>
          </div>
        )}
      </div>
      <ConnectionHint down={linkDown} language={language} />
    </div>
  );
}
