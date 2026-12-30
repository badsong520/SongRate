import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_APPEARANCE, moduleScale, normalizeAppearance } from "../../shared/appearance";
import { resolveDistributionMode } from "../../shared/distribution";
import { htmlLang, resolveLanguage } from "../../shared/language";
import { normalizeOverlayStyle } from "../../shared/overlayUrl";
import { resolveRatingView } from "../../shared/ratingStyle";
import type { DistributionMode, LiveState, OverlayPosition, OverlayStyle, TrackInfo } from "../../shared/types";
import { connectLive, fetchState, formatClock } from "../shared/api";
import { t } from "../shared/i18n";
import { DensityCurve } from "./DensityCurve";
import { useModuleDrag } from "./useModuleDrag";
import { LeaderboardPanel } from "./LeaderboardPanel";
import type { OverlayModuleId } from "../../shared/modulePositions";
import { Marquee } from "./Marquee";
import { NowPlayingMorph } from "./NowPlayingMorph";
import { RatingMorph } from "./RatingMorph";
import { RollingScore } from "./RollingScore";
import { VoteBubble } from "./VoteBubble";
import { LineRating } from "./LineRating";
import { VINYL_COVER_DATA_URL, coverOrVinyl } from "../../shared/vinylCover";
import { ConnectionHint } from "./ConnectionHint";
import { useBatchedRating } from "./useBatchedRating";

const CHIP_GAP_MS = 1000;
const MAX_ONSCREEN_BUBBLES = 8;
const PREVIEW_MODULE_SCALE = 1.3;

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
  const [accent, setAccent] = useState("#8b7cff");
  useEffect(() => {
    if (!coverUrl) {
      setAccent("#8b7cff");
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
        setAccent(`rgb(${Math.round(r / n)}, ${Math.round(g / n)}, ${Math.round(b / n)})`);
      } catch {
        setAccent("#8b7cff");
      }
    };
    image.src = coverUrl;
  }, [coverUrl]);
  return accent;
}

function CountdownBar({
  endsAt,
  durationMs,
  className,
}: {
  endsAt: number;
  durationMs: number;
  className?: string;
}) {
  const fillRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const remaining = Math.max(0, endsAt - Date.now());
      const progress = 1 - remaining / Math.max(1, durationMs);
      if (fillRef.current) {
        fillRef.current.style.transform = `scaleX(${Math.min(1, Math.max(0, progress))})`;
      }
      if (labelRef.current) labelRef.current.textContent = formatClock(remaining);
      if (remaining > 0) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [endsAt, durationMs]);

  return (
    <div className={`countdown ${className ?? ""}`}>
      <div className="countdown-track">
        <div className="countdown-fill" ref={fillRef} />
      </div>
      <span ref={labelRef}>0:00</span>
    </div>
  );
}

function PlaybackProgress({ positionMs, durationMs, idle }: { positionMs: number; durationMs: number; idle?: boolean }) {
  const duration = Math.max(0, durationMs || 0);
  const position = idle || duration <= 0 ? 0 : Math.min(duration, Math.max(0, positionMs || 0));
  const ratio = idle || duration <= 0 ? 0 : position / duration;
  return (
    <div className={"playback-progress " + (idle ? "idle" : "")} aria-hidden="true">
      <div className="playback-progress-track">
        <div className="playback-progress-fill" style={{ transform: "scaleX(" + ratio.toFixed(4) + ")" }} />
      </div>
      <span className="playback-progress-time">
        {idle || duration <= 0 ? "0:00 / 0:00" : formatClock(position) + " / " + formatClock(duration)}
      </span>
    </div>
  );
}

function Cover({
  track,
  show,
  spin,
  playing,
}: {
  track: TrackInfo;
  show: boolean;
  spin?: boolean;
  playing?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!show) return null;
  const wanted = coverOrVinyl(track.coverUrl);
  // A cover that cannot be fetched falls back to the one unified vinyl disc.
  const src = failedSrc === wanted ? VINYL_COVER_DATA_URL : wanted;
  return (
    <span className={`cover-wrap ${spin ? "spin" : ""} ${spin && playing ? "playing" : ""}`}>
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
  const heldRating = useRef<{
    track: TrackInfo;
    average: number | null;
    voterCount: number;
    distribution: LiveState["leaderboard"][number]["distribution"];
  } | null>(null);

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
  const showNowPlaying = queryFlag(params, "nowPlaying", settings?.showNowPlaying ?? true);
  const showRating = queryFlag(params, "rating", settings?.showRating ?? true);
  const leaderboardParam = params.get("leaderboard") ?? params.get("showLeaderboard") ?? params.get("ticker");
  const showLeaderboard =
    leaderboardParam === null
      ? (settings?.showLeaderboard ?? settings?.showTicker ?? true)
      : leaderboardParam !== "0" && leaderboardParam !== "false";
  const leaderboardMaxItems = Math.min(
    10,
    Math.max(1, Math.round(queryNumber(params, "leaderboardMax", settings?.leaderboardMaxItems ?? 5))),
  );
  const showCover = queryFlag(params, "showCover", settings?.showCover ?? true);
  const coverSpin = queryFlag(params, "coverSpin", settings?.coverSpin ?? false);
  const nowPlayingExpanded = queryFlag(params, "nowPlayingExpanded", settings?.nowPlayingExpanded ?? true);
  const queryMode = params.get("distributionMode");
  const queryLegacy = params.get("showDistribution");
  const distributionMode = (
    queryMode
      ? resolveDistributionMode(queryMode, queryLegacy, settings?.distributionMode ?? "curve")
      : queryLegacy !== null
        ? resolveDistributionMode(null, queryLegacy, "curve")
        : (settings?.distributionMode ?? resolveDistributionMode(null, settings?.showDistribution, "curve"))
  ) as DistributionMode;
  const ratingView = resolveRatingView(params, settings);
  const ratingStyle = ratingView.cardStyle;
  const ratingIndicator = ratingView.indicator;
  const standaloneRating =
    ratingView.layout === "standalone-bare" ? "line-bare" :
    ratingView.layout === "standalone-glass" ? "line-glass" : null;
  const showTitle = queryFlag(params, "showTitle", settings?.showTitle ?? true);
  const showLyrics = queryFlag(params, "showLyrics", settings?.showLyrics ?? true);
  const marquee = queryFlag(params, "marquee", settings?.marquee ?? true);
  const marqueeSpeed = queryNumber(params, "marqueeSpeed", settings?.marqueeSpeed ?? 36);
  const previewBg = params.get("bg") === "preview";
  const darkBg = params.get("bg") === "dark";
  const gridBg = params.get("bg") === "grid";
  const previewMode = params.get("preview") === "1";
  const appearance = normalizeAppearance(settings?.appearance ?? DEFAULT_APPEARANCE);
  const language = resolveLanguage(params.get("lang"), state?.settings.language ?? "zh");
  const copy = t(language);

  useEffect(() => {
    document.documentElement.lang = htmlLang(language);
    document.title = language === "en" ? "SongRate Overlay" : "SongRate 叠加层";
  }, [language]);

  const track = state?.playback.track ?? null;
  const lyricLine = showLyrics ? state?.playback.lyric?.currentLine ?? null : null;
  // Missing artwork shows the unified vinyl disc instead of hiding the cover slot.
  const coverVisible = Boolean(showCover && track);
  // Production idle (no real song connected): show the resting now-playing card instead of hiding it.
  const idleNowPlaying = Boolean(!track && state && state.demoMode !== true && showNowPlaying);
  const titleVisible = Boolean(showTitle && track);
  const lyricsVisible = Boolean(lyricLine);
  const nowPlayingVisible = Boolean(showNowPlaying && track && (coverVisible || titleVisible || lyricsVisible));
  const discMode = idleNowPlaying ? showCover : coverVisible;

  const liveRating = state?.rating ?? null;
  const liveFinal = state?.finalRating ?? null;
  if (liveRating) {
    heldRating.current = {
      track: liveRating.track,
      average: liveRating.average,
      voterCount: liveRating.voterCount,
      distribution: liveRating.distribution,
    };
  } else if (liveFinal) {
    heldRating.current = {
      track: liveFinal.track,
      average: liveFinal.average,
      voterCount: liveFinal.voterCount,
      distribution: liveFinal.distribution,
    };
  }
  const ratingTrack = liveRating?.track ?? liveFinal?.track ?? heldRating.current?.track ?? null;
  const accent = useAccent(
    showCover ? ratingTrack?.coverUrl || track?.coverUrl : null,
  );
  const phase = state?.phase ?? "docked";
  // The dashboard preview (?preview=1) always mirrors the real live state; no placeholder scores.
  const ratingExpanded = Boolean(showRating && (phase === "rating" || phase === "settlement"));
  const distribution = liveRating?.distribution ?? liveFinal?.distribution ?? heldRating.current?.distribution ?? [];
  const ratingCoverVisible = Boolean(showCover && ratingTrack);
  const rawAverage = liveRating?.average ?? liveFinal?.average ?? heldRating.current?.average ?? null;
  const rawVotes = liveRating?.voterCount ?? liveFinal?.voterCount ?? heldRating.current?.voterCount ?? 0;
  const ratingSongId = liveRating?.sessionId ?? liveFinal?.sessionId ?? ratingTrack?.id ?? "held";
  const batchedRating = useBatchedRating(ratingSongId, rawAverage, rawVotes);
  const liveVotes = batchedRating.votes;
  // Never show 0.0 when there are no votes.
  const liveAverage = liveVotes > 0 ? batchedRating.average : null;
  const displayRatingTrack = ratingTrack;
  const boardEntries = (state?.leaderboard ?? []).slice(0, leaderboardMaxItems);
  const boardVisible = Boolean(showLeaderboard && state?.leaderboardVisible);
  // The leaderboard card sizes itself to its content (fitHeight); reserve its real rendered
  // height so 6-10 row boards or wrapped titles are never pushed past the canvas bottom.
  const [boardCardHeight, setBoardCardHeight] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!showLeaderboard) return;
    const shell = document.querySelector<HTMLElement>(".board-anchor .morph-shell");
    if (!shell) return;
    const measure = () => {
      const height = shell.offsetHeight;
      if (height > 0) setBoardCardHeight((current) => (current === height ? current : height));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(shell);
    return () => observer.disconnect();
  }, [showLeaderboard, boardEntries.length]);
  const [peek, setPeek] = useState<Record<OverlayModuleId, boolean>>({
    nowPlaying: false,
    rating: false,
    leaderboard: false,
  });
  const moduleDrag = useModuleDrag({
    position,
    leaderboardHeight: boardCardHeight,
    coverVisible: coverVisible || idleNowPlaying,
    scale: scale * (previewMode ? PREVIEW_MODULE_SCALE : 1) * appearance.scaleAll,
    scales: {
      nowPlaying: appearance.scaleNowPlaying,
      rating: appearance.scaleRating,
      leaderboard: appearance.scaleLeaderboard,
    },
    saved: settings?.modulePositions,
    persistPositions: true,
    onActivate: (id) => setPeek((current) => (current[id] ? current : { ...current, [id]: true })),
  });
  const [urgent, setUrgent] = useState(false);
  const ratingPhaseActive = ratingExpanded;
  const nowDock = moduleDrag.dockFor("nowPlaying");
  const ratingDock = moduleDrag.dockFor("rating");
  const boardDock = moduleDrag.dockFor("leaderboard");
  const nowOpen = !moduleDrag.collapsedFor("nowPlaying") && (nowPlayingExpanded || nowDock === "free" || peek.nowPlaying);
  const ratingOpen = !moduleDrag.collapsedFor("rating") && (ratingPhaseActive || ratingDock === "free" || peek.rating);
  const boardOpen = !moduleDrag.collapsedFor("leaderboard") && (boardVisible || boardDock === "free" || peek.leaderboard);

  useEffect(() => {
    if (phase === "rating" || phase === "settlement") {
      moduleDrag.expand("rating");
      setPeek((current) => (current.rating ? current : { ...current, rating: true }));
      return;
    }
    if (ratingDock !== "free") {
      setPeek((current) => (current.rating ? { ...current, rating: false } : current));
    }
  }, [phase, state?.rating?.sessionId]);

  useEffect(() => {
    if (boardVisible) {
      moduleDrag.expand("leaderboard");
      setPeek((current) => (current.leaderboard ? current : { ...current, leaderboard: true }));
      return;
    }
    if (boardDock !== "free") {
      setPeek((current) => (current.leaderboard ? { ...current, leaderboard: false } : current));
    }
  }, [boardVisible]);

  useEffect(() => {
    if (nowPlayingExpanded) {
      moduleDrag.expand("nowPlaying");
      return;
    }
    if (nowDock !== "free") {
      setPeek((current) => (current.nowPlaying ? { ...current, nowPlaying: false } : current));
    }
  }, [nowPlayingExpanded]);

  useEffect(() => {
    setPeek((current) => ({
      nowPlaying: moduleDrag.collapsedFor("nowPlaying") ? false : current.nowPlaying,
      rating: moduleDrag.collapsedFor("rating") ? false : current.rating,
      leaderboard: moduleDrag.collapsedFor("leaderboard") ? false : current.leaderboard,
    }));
  }, [
    moduleDrag.collapsedFor("nowPlaying"),
    moduleDrag.collapsedFor("rating"),
    moduleDrag.collapsedFor("leaderboard"),
  ]);

  useEffect(() => {
    if (phase !== "rating" || !state?.rating) {
      setUrgent(false);
      return;
    }
    const endsAt = state.rating.endsAt;
    const update = () => setUrgent(endsAt - Date.now() <= 10_000);
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [phase, state?.rating?.endsAt]);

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
    const fresh = state.scoreLog.filter((item) => item.accepted && item.score !== null && !seenVotes.current.has(item.id));
    if (fresh.length === 0) return;
    for (const item of fresh) seenVotes.current.add(item.id);
    if (seenVotes.current.size > 1000) {
      seenVotes.current = new Set(state.scoreLog.map((item) => item.id));
    }
    chipQueue.current.push(...fresh.map((item) => ({ id: item.id, score: item.score! })));
    if (chipQueue.current.length > 8) chipQueue.current.splice(0, chipQueue.current.length - 8);
    if (spawnTimer.current === null) releaseChip();
  }, [state]);

  useEffect(() => () => {
    if (spawnTimer.current !== null) window.clearTimeout(spawnTimer.current);
    chipQueue.current = [];
  }, []);

  return (
    <div
      className={`overlay-root style-${style} ${previewBg ? "preview-bg" : ""} ${darkBg ? "dark-bg" : ""} ${gridBg ? "grid-bg" : ""} ${previewMode ? "preview-mode" : ""}`}
      data-scene={params.get("scene") === "bright" || settings?.brightSceneFallback === true ? "bright" : undefined}
      style={{
        ["--cover-accent" as string]: accent,
        ["--accent" as string]: appearance.accent,
        ["--bubble-accent" as string]: appearance.syncBubbleColor ? appearance.accent : appearance.bubbleColor,
        ["--hud-opacity" as string]: String(opacity),
        ["--card-alpha" as string]: String(appearance.cardAlpha),
        ["--bubble-alpha" as string]: String(appearance.bubbleAlpha),
        ["--bubble-scale" as string]: String(appearance.scaleBubble),
      }}
    >
      <div className="overlay-canvas">
        <div
          className={`now-anchor module-anchor ${discMode ? "mode-disc" : "mode-bar"} ${moduleDrag.draggingId === "nowPlaying" ? "is-dragging" : ""}`}
          ref={(node) => moduleDrag.setAnchor("nowPlaying", node)}
          style={{
            left: 0,
            top: 0,
            width: moduleDrag.layout.nowPlaying.width,
            height: moduleDrag.layout.nowPlaying.height,
            ["--module-scale" as string]: String(moduleScale(appearance, "nowPlaying")),
          }}
          {...moduleDrag.bind("nowPlaying")}
        >
        {nowPlayingVisible && track && (
          <NowPlayingMorph
            mode={discMode ? "disc" : "bar"}
            expanded={nowOpen}
            dock={nowDock}
            signature={track.id + ":" + showTitle + ":" + showLyrics + ":" + (lyricLine ?? "")}
            disc={
              discMode ? (
                <Cover track={track} show spin playing={state?.playback.state === "playing"} />
              ) : null
            }
          >
            {(titleVisible || showLyrics) && (
              <div className="now-meta">
                {titleVisible && (
                  <>
                    <span className="eyebrow">{copy.nowPlaying}</span>
                    <Marquee text={track.title} enabled={marquee} speed={marqueeSpeed} className="title" />
                    <Marquee text={track.artist} enabled={marquee} speed={marqueeSpeed} className="artist" />
                  </>
                )}
                {lyricsVisible && lyricLine ? (
                  <Marquee key={lyricLine} text={lyricLine} enabled={marquee} speed={marqueeSpeed} className="lyric lyric-swap" />
                ) : showLyrics ? (
                  <span className="lyric lyric-empty">无</span>
                ) : null}
              </div>
            )}
            <span className={"pulse " + (state?.playback.state === "playing" ? "on" : "")} />
          </NowPlayingMorph>
        )}
        {idleNowPlaying && (
          <NowPlayingMorph
            mode={discMode ? "disc" : "bar"}
            expanded={nowOpen}
            dock={nowDock}
            signature={"idle:" + showTitle + ":" + showLyrics}
            disc={
              discMode ? (
                <span className="cover-wrap idle-cover">
                  <img className="cover" src={VINYL_COVER_DATA_URL} alt="" />
                </span>
              ) : null
            }
          >
            <div className="now-meta idle-meta">
              {showTitle && (
                <>
                  <span className="eyebrow">{copy.nowPlaying}</span>
                  <span className="title idle-title">无</span>
                </>
              )}
              {showLyrics && <span className="lyric lyric-empty">无</span>}
              <PlaybackProgress positionMs={0} durationMs={0} idle />
            </div>
          </NowPlayingMorph>
        )}
        </div>

        {/* Idle / not rating: the collapsed edge handle would sit as an isolated vertical strip
            between Now Playing and the leaderboard, so the rating module is not rendered at all.
            It appears as soon as a rating round (or settlement) is active, or the user peeks it. */}
        {showRating && (ratingOpen || ratingPhaseActive || peek.rating) && (
          <div
            className={`rating-anchor module-anchor ${moduleDrag.draggingId === "rating" ? "is-dragging" : ""}`}
            ref={(node) => moduleDrag.setAnchor("rating", node)}
            style={{
              left: 0,
              top: 0,
              width: moduleDrag.layout.rating.width,
              height: moduleDrag.layout.rating.height,
              ["--module-scale" as string]: String(moduleScale(appearance, "rating")),
            }}
            {...moduleDrag.bind("rating")}
          >
          {standaloneRating && ratingOpen ? (
            <LineRating
              key="standalone"
              standalone
              dockRight={ratingDock === "right"}
              variant={standaloneRating}
              indicator={ratingIndicator}
              showMeta={ratingView.showMeta}
              average={liveAverage}
              votes={liveVotes}
              sessionKey={liveRating?.sessionId ?? liveFinal?.sessionId ?? "held"}
              votesLabel={copy.votes}
              accent={appearance.accent}
            />
          ) : (
            <RatingMorph
              expanded={!standaloneRating && ratingOpen}
              dock={ratingDock}
              phase={phase}
              urgent={urgent}
              distributionMode={distributionMode}
              ratingStyle={ratingStyle}
            >
              {displayRatingTrack && (
                <>
                  <div className={`rating-head stagger ${ratingCoverVisible ? "has-cover" : "no-cover"}`}>
                    <Cover track={displayRatingTrack} show={showCover} />
                    <div className="rating-copy">
                      <span className="eyebrow">
                        {phase === "settlement" ? copy.settlementBadge : copy.ratingWindow}
                      </span>
                      <Marquee text={displayRatingTrack.title} enabled={marquee} speed={marqueeSpeed} className="title" />
                      <Marquee
                        text={`${displayRatingTrack.artist}${displayRatingTrack.album ? ` · ${displayRatingTrack.album}` : ""}`}
                        enabled={marquee}
                        speed={marqueeSpeed}
                        className="artist"
                      />
                    </div>
                    <div className="score-block">
                      <div className={`score ${phase === "settlement" ? "locked" : ""}`}>
                        <RollingScore value={liveAverage} />
                        <small>/10</small>
                      </div>
                      <div className="voters">
                        {liveVotes} {copy.votes}
                      </div>
                    </div>
                  </div>

                  {ratingStyle !== "card" ? (
                    <div className="rating-line-slot stagger">
                      <LineRating
                        variant={ratingStyle}
                        indicator={ratingIndicator}
                        showMeta={false}
                        average={liveAverage}
                        votes={liveVotes}
                        sessionKey={liveRating?.sessionId ?? liveFinal?.sessionId ?? "held"}
                        votesLabel={copy.votes}
                        accent={appearance.accent}
                      />
                    </div>
                  ) : (
                    distributionMode === "curve" && <DensityCurve distribution={distribution} />
                  )}

                  {phase === "rating" && state?.rating && (
                      <CountdownBar className="stagger" endsAt={state.rating.endsAt} durationMs={state.rating.durationMs} />
                  )}

                  {phase === "settlement" && state?.finalRating && (
                    <CountdownBar
                        className="settlement-countdown stagger"
                      endsAt={state.finalRating.hideAt}
                      durationMs={state.finalRating.durationMs}
                    />
                  )}
                </>
              )}
            </RatingMorph>
          )}
          <div className="vote-layer" aria-hidden="true">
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
          </div>
        )}

        {/* Hidden leaderboard: don't leave the collapsed edge handle as an isolated vertical strip. */}
        {showLeaderboard && (boardOpen || moduleDrag.collapsedFor("leaderboard") || peek.leaderboard) && (
          <div
            className={`board-anchor module-anchor ${moduleDrag.draggingId === "leaderboard" ? "is-dragging" : ""}`}
            ref={(node) => moduleDrag.setAnchor("leaderboard", node)}
            style={{
              left: 0,
              top: 0,
              width: moduleDrag.layout.leaderboard.width,
              height: moduleDrag.layout.leaderboard.height,
              ["--module-scale" as string]: String(moduleScale(appearance, "leaderboard")),
            }}
            {...moduleDrag.bind("leaderboard")}
          >
          <LeaderboardPanel
            entries={boardEntries}
            visible={boardOpen}
            dock={boardDock}
            title={copy.leaderboard}
            emptyLabel={copy.noBoard}
            marquee={marquee}
            marqueeSpeed={marqueeSpeed}
            votesLabel={copy.votes}
            language={language}
          />
          </div>
        )}
      </div>
      <ConnectionHint down={linkDown} language={language} />
    </div>
  );
}
