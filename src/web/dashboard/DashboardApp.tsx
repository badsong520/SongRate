import { useEffect, useMemo, useRef, useState } from "react";
import { buildOverlaySearch, buildOverlayUrl } from "../../shared/overlayUrl";
import { resolveDistributionMode } from "../../shared/distribution";
import { normalizeRatingLayout } from "../../shared/ratingStyle";
import { EMPTY_MODULE_POSITIONS } from "../../shared/modulePositions";
import type { AppSettings, LiveState } from "../../shared/types";
import { htmlLang } from "../../shared/language";
import { connectLive, fetchSettings, fetchState, post, saveSettings } from "../shared/api";
import { localizeReason, localizeStatus, t } from "../shared/i18n";
import {
  ManualGuide,
  isDashboardPage,
  markGuideDone,
  shouldShowFirstVisitGuide,
  type ManualView,
} from "./ManualGuide";
import { ChoiceRow, GroupCard, Switch, ToggleRow, UpdateBadge, roomLabel } from "./DashboardControls";
import { BACKDROP_ORDER, PreviewStage, type Backdrop } from "./PreviewStage";
import { ConnectModal } from "./ConnectModal";
import { SettingsDrawer } from "./SettingsDrawer";
import { LeaderboardTable, RecentChatPanel } from "./StagePanels";

const ONBOARDING_KEY = "songrate.dashboard.onboardingDone";
const OBS_COPIED_KEY = "songrate.dashboard.obsCopied";

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeFlag(key: string): void {
  try {
    localStorage.setItem(key, "1");
  } catch {
    // Onboarding can still collapse for this session.
  }
}

export function DashboardApp() {
  const [state, setState] = useState<LiveState | null>(null);
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState("");
  const [savedFlash, setSavedFlash] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [manualView, setManualView] = useState<ManualView>(() => (shouldShowFirstVisitGuide() ? "guide" : "closed"));
  const manualButtonRef = useRef<HTMLButtonElement>(null);
  const [backdrop, setBackdrop] = useState<Backdrop>("moonlit");
  const [obsCopied, setObsCopied] = useState(() => readFlag(OBS_COPIED_KEY));
  const [onboardingHidden, setOnboardingHidden] = useState(() => readFlag(ONBOARDING_KEY));

  useEffect(() => {
    void Promise.all([fetchState(), fetchSettings()]).then(([next, settings]) => {
      setState(next);
      setDraft(settings);
    });
    return connectLive((next) => {
      setState(next);
      setDraft((current) => {
        if (!current) return current;
        return {
          ...current,
          language: next.settings.language,
          overlay: {
            ...current.overlay,
            modulePositions: next.settings.overlay.modulePositions ?? EMPTY_MODULE_POSITIONS,
          },
        };
      });
    });
  }, []);

  const copy = t(draft?.language ?? "zh");
  const demoMode = state?.demoMode === true;
  const demoTransport = demoMode;

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((current) => (current === message ? "" : current)), 3500);
  };

  const describeError = (result: { error?: string; reason?: string; status: number }) => {
    if (result.reason === "no-track") return copy.errNoTrack;
    if (result.reason === "already-active") return copy.errAlreadyActive;
    if (result.reason === "no-active-rating") return copy.errNoActiveRating;
    if (result.status === 403) return copy.errSimDisabled;
    return `${copy.errRequestFailed}${result.error ? `：${result.error}` : ""}`;
  };

  const runAction = async (path: string, body?: unknown, successMessage?: string) => {
    const result = await post(path, body);
    if (!result.ok) showToast(describeError(result));
    else if (successMessage) showToast(successMessage);
    return result;
  };
  const overlayUrl = useMemo(() => {
    if (!draft) return state?.overlayUrl ?? "http://127.0.0.1:8787/overlay";
    const origin = state?.overlayUrl ? new URL(state.overlayUrl).origin : location.origin;
    return buildOverlayUrl(draft.overlay, origin, draft.language);
  }, [draft, state]);
  const overlaySrc = useMemo(() => {
    const stageImage = backdrop === "moonlit" || backdrop === "ocean";
    if (!draft) return `/overlay?preview=1${stageImage ? "" : `&bg=${backdrop}`}`;
    return `/overlay?${buildOverlaySearch(
      draft.overlay,
      stageImage ? { preview: "1" } : { preview: "1", bg: backdrop },
      draft.language,
    )}`;
  }, [draft, backdrop]);

  useEffect(() => {
    const language = draft?.language ?? "zh";
    document.documentElement.lang = htmlLang(language);
    document.title = language === "en" ? "SongRate · Live song rating" : "SongRate · 直播歌曲评分";
  }, [draft?.language]);

  const musicReady = Boolean(state?.playback.track);
  const chatConnected = Boolean(state?.adapters.some((item) => item.status === "connected"));
  const stepsDone = musicReady && chatConnected && obsCopied;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setModalOpen(false);
      setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!stepsDone || onboardingHidden) return;
    const timer = window.setTimeout(() => {
      writeFlag(ONBOARDING_KEY);
      setOnboardingHidden(true);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [stepsDone, onboardingHidden]);

  if (!state || !draft) return <div className="boot">SongRate</div>;

  const closeManual = () => {
    if (manualView === "guide") markGuideDone();
    setManualView("closed");
  };

  const flashSaved = () => {
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1400);
  };

  const commit = async (patch: Partial<AppSettings> | Record<string, unknown>) => {
    const saved = await saveSettings(patch);
    setDraft(saved);
    flashSaved();
    return saved;
  };

  const patchOverlay = (overlay: Partial<AppSettings["overlay"]>) => {
    setDraft({ ...draft, overlay: { ...draft.overlay, ...overlay } });
    void commit({ overlay: { ...draft.overlay, ...overlay } });
  };

  const copyObs = async () => {
    await navigator.clipboard.writeText(overlayUrl);
    setCopied(true);
    setObsCopied(true);
    writeFlag(OBS_COPIED_KEY);
    setToast(copy.obsToast);
    window.setTimeout(() => setCopied(false), 1800);
    window.setTimeout(() => setToast(""), 3500);
  };

  const connected = state.adapters.find((item) => item.status === "connected");
  const connectedPlatform =
    connected?.id === "bilibili"
      ? copy.platformBilibili
      : connected?.id === "douyin"
        ? copy.platformDouyin
        : connected?.id === "twitch"
          ? copy.platformTwitch
          : connected?.id === "tiktok"
            ? copy.platformTiktok
            : connected?.label;
  const connectedRoom = connected ? roomLabel(connected.id, draft) : "";
  const connectedLabel = connected
    ? `${connectedPlatform}${connectedRoom ? ` · ${connectedRoom}` : ""}`
    : copy.connectLive;

  const cycleBackdrop = () => {
    setBackdrop((current) => BACKDROP_ORDER[(BACKDROP_ORDER.indexOf(current) + 1) % BACKDROP_ORDER.length]!);
  };

  const backdropLabel =
    backdrop === "moonlit"
      ? copy.backdropMoonlit
      : backdrop === "ocean"
        ? copy.backdropOcean
        : backdrop === "preview"
          ? copy.backdropLight
          : copy.backdropGrid;

  const resetPositions = () => {
    try {
      localStorage.removeItem("songrate.overlay.modulePositions");
    } catch {
      // Server reset still clears the live overlay.
    }
    patchOverlay({ modulePositions: { ...EMPTY_MODULE_POSITIONS } });
  };

  return (
    <div className="dash">
      <header className="topbar">
        <div className="brand">
          <span className="logo">SR</span>
          <strong>SongRate</strong>
          <span className="edition-badge">{draft.language === "en" ? "Standard" : "标准版"}</span>
          <UpdateBadge language={draft.language} />
        </div>
        <div className="top-status">
          <button className={`connect-pill ${connected ? "live" : ""}`} onClick={() => setModalOpen(true)}>
            <i />
            {connected && <b className="platform-badge">{connectedPlatform}</b>}
            <span>{connected ? connectedRoom || connectedLabel : connectedLabel}</span>
          </button>
          <span className={`music-pill ${state.musicStatus.status === "connected" ? "live" : ""}`} title={localizeStatus(state.musicStatus.detail, draft.language)}>
            <i />
            <b>{draft.language === "en" ? "Music" : "音乐"}</b>
            <span className="music-pill-text">
              {state.playback.track
                ? `${state.playback.track.title}${state.playback.track.artist ? ` · ${state.playback.track.artist}` : ""}`
                : localizeStatus(state.musicStatus.detail, draft.language)}
            </span>
            <button
              type="button"
              className="music-redetect"
              title={draft.language === "en" ? "Detect again" : "重新检测"}
              aria-label={draft.language === "en" ? "Detect music again" : "重新检测音乐"}
              onClick={() => void post("/api/music/redetect")}
            >
              ↻
            </button>
          </span>
        </div>
        <div className="top-actions">
          {isDashboardPage() && (
            <button
              ref={manualButtonRef}
              type="button"
              className="sr-help-trigger"
              aria-haspopup="dialog"
              aria-expanded={manualView === "manual"}
              onClick={() => setManualView("manual")}
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.3" />
                <path d="M6.35 6.1a1.7 1.7 0 0 1 3.3.55c0 1.15-1.65 1.4-1.65 2.4M8 11.3h.01" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
              {draft.language === "en" ? "User guide" : "使用说明"}
            </button>
          )}
          <button className="obs-cta" onClick={() => void copyObs()}>
            {copied ? copy.copiedCheck : copy.copyObs}
          </button>
          <div className="lang-seg" role="group" aria-label="Language / 语言">
            <button
              type="button"
              className={draft.language === "zh" ? "on" : ""}
              aria-pressed={draft.language === "zh"}
              onClick={() => { if (draft.language !== "zh") void commit({ language: "zh" }); }}
            >
              中
            </button>
            <button
              type="button"
              className={draft.language === "en" ? "on" : ""}
              aria-pressed={draft.language === "en"}
              onClick={() => { if (draft.language !== "en") void commit({ language: "en" }); }}
            >
              EN
            </button>
          </div>
          <button className="gear" aria-label={copy.moreSettings} onClick={() => setDrawerOpen(true)}>
            ⚙
          </button>
        </div>
      </header>

      <div className={`onboarding ${onboardingHidden ? "gone" : ""} ${stepsDone ? "complete" : ""}`}>
        <button className={musicReady ? "done" : ""} onClick={() => setDrawerOpen(true)}>
          {musicReady ? "✓ " : ""}① {copy.stepMusic}
        </button>
        <span>·</span>
        <button className={chatConnected ? "done" : ""} onClick={() => setModalOpen(true)}>
          {chatConnected ? "✓ " : ""}② {copy.stepChat}
        </button>
        <span>·</span>
        <button className={obsCopied ? "done" : ""} onClick={() => void copyObs()}>
          {obsCopied ? "✓ " : ""}③ {copy.stepObs}
        </button>
      </div>

      <main className="workspace">
        <section className="stage-panel studio-panel">
          <div className="stage-head">
            <h1>{copy.previewStage}</h1>
            <span className="stage-note">{draft.language === "en" ? "Preview only · not sent to OBS" : "演示预览 · 不推入 OBS"}</span>
          </div>
          <PreviewStage backdrop={backdrop} src={overlaySrc} title={copy.previewFrame} />
          <div className="rehearsal">
            {demoTransport && (
              <div className="media-pill">
                <button aria-label={copy.prevTrack} onClick={() => void runAction("/api/sim/track", { action: "prev" })}>‹</button>
                <button aria-label={copy.pause} onClick={() => void runAction("/api/sim/track", { action: "pause" })}>
                  {state.playback.state === "paused" ? <span className="sr-icon-play">▶</span> : <span className="sr-icon-pause">❚❚</span>}
                </button>
                <button aria-label={copy.nextTrack} onClick={() => void runAction("/api/sim/track", { action: "next" })}>›</button>
              </div>
            )}
            <div className="action-pills">
              <button className="action-pill" onClick={() => void runAction("/api/rating/trigger")}>{copy.startRating}</button>
              <button
                className="action-pill"
                disabled={state.phase !== "rating"}
                onClick={() => void runAction("/api/rating/finish", undefined, copy.settledEarlyToast)}
              >
                {copy.settleEarly}
              </button>
              <button
                className="action-pill"
                disabled={state.phase !== "rating"}
                onClick={() => void runAction("/api/rating/skip", undefined, copy.skippedToast)}
              >
                {copy.skipRating}
              </button>
              {demoMode && (
                <button className="action-pill demo-only" onClick={() => void runAction("/api/sim/viewers", { count: 30 })}>
                  {copy.simulateVotes}
                </button>
              )}
              {demoMode && <span className="demo-badge">{copy.demoModeBadge}</span>}
            </div>
            <span className="toolbar-sep" aria-hidden="true" />
            <div className="stage-tools">
              <button className="subtle-pill" onClick={cycleBackdrop}>{backdropLabel}</button>
              <button className="subtle-pill" onClick={resetPositions}>{copy.resetPositions}</button>
            </div>
            <label className="board-switch">
              <span>{copy.expandBoard}</span>
              <Switch
                checked={state.leaderboardVisible}
                onChange={(visible) => void runAction("/api/overlay/leaderboard", { visible })}
              />
            </label>
          </div>
          <div className="stage-lower">
            <LeaderboardTable copy={copy} state={state} />
            <RecentChatPanel copy={copy} state={state} />
          </div>
        </section>

        <section className="display-panel studio-panel">
          <h2>{copy.displayTitle}</h2>
          <GroupCard
            title={copy.nowPlaying}
            checked={draft.overlay.showNowPlaying}
            onMaster={(showNowPlaying) => patchOverlay({ showNowPlaying })}
          >
            <ToggleRow label={copy.albumCover} checked={draft.overlay.showCover !== false} onChange={(showCover) => patchOverlay({ showCover })} />
            <ToggleRow label={copy.spinDisc} checked={draft.overlay.coverSpin === true} onChange={(coverSpin) => patchOverlay({ coverSpin })} />
            <ToggleRow label={copy.titleArtist} checked={draft.overlay.showTitle !== false} onChange={(showTitle) => patchOverlay({ showTitle })} />
            <ToggleRow label={copy.syncedLyrics} checked={draft.overlay.showLyrics !== false} onChange={(showLyrics) => patchOverlay({ showLyrics })} />
            <ToggleRow label={copy.titleMarquee} checked={draft.overlay.marquee !== false} onChange={(marquee) => patchOverlay({ marquee })} />
          </GroupCard>
          <GroupCard
            title={copy.ratingCard}
            checked={draft.overlay.showRating}
            onMaster={(showRating) => patchOverlay({ showRating })}
          >
            <ChoiceRow
              label={copy.ratingLayout}
              value={normalizeRatingLayout(draft.overlay.ratingLayout)}
              options={[
                ["card", copy.ratingLayoutCard],
                ["standalone-bare", draft.language === "en" ? "Line A" : "浮光线 A"],
                ["standalone-glass", draft.language === "en" ? "Capsule B" : "玻璃胶囊 B"],
              ]}
              onChange={(ratingLayout) => patchOverlay({ ratingLayout })}
            />
            {normalizeRatingLayout(draft.overlay.ratingLayout) === "card" && (
              <ChoiceRow
                label={copy.ratingStyle}
                value={
                  (draft.overlay.ratingStyle ?? "card") !== "card"
                    ? draft.overlay.ratingStyle
                    : resolveDistributionMode(draft.overlay.distributionMode, draft.overlay.showDistribution) === "off"
                      ? "off"
                      : "curve"
                }
                options={[
                  ["curve", draft.language === "en" ? "Density" : "密度曲线"],
                  ["line-bare", draft.language === "en" ? "Line A" : "浮光线 A"],
                  ["line-glass", draft.language === "en" ? "Capsule B" : "胶囊 B"],
                  ["off", draft.language === "en" ? "Hidden" : "隐藏"],
                ]}
                onChange={(view: string) => {
                  if (view === "line-bare" || view === "line-glass") {
                    patchOverlay({ ratingStyle: view });
                  } else if (view === "curve" || view === "off") {
                    patchOverlay({
                      ratingStyle: "card",
                      distributionMode: view,
                      showDistribution: view !== "off",
                    });
                  }
                }}
              />
            )}
            {(normalizeRatingLayout(draft.overlay.ratingLayout) !== "card" ||
              (draft.overlay.ratingStyle ?? "card") !== "card") && (
              <ChoiceRow
                label={copy.ratingIndicator}
                value={draft.overlay.ratingIndicator ?? "dot"}
                options={[
                  ["dot", copy.ratingIndicatorDot],
                  ["rocket", copy.ratingIndicatorRocket],
                ]}
                onChange={(ratingIndicator) => patchOverlay({ ratingIndicator })}
              />
            )}
            {normalizeRatingLayout(draft.overlay.ratingLayout) !== "card" && (
              <ToggleRow
                label={copy.ratingLineShowMeta}
                checked={draft.overlay.ratingLineShowMeta !== false}
                onChange={(ratingLineShowMeta) => patchOverlay({ ratingLineShowMeta })}
              />
            )}
          </GroupCard>
          <GroupCard
            title={copy.sessionBoard}
            checked={draft.overlay.showLeaderboard !== false}
            onMaster={(showLeaderboard) => patchOverlay({ showLeaderboard, showTicker: showLeaderboard })}
          >
            <ToggleRow
              label={copy.autoExpand}
              checked={draft.overlay.leaderboardAutoPeek === true}
              onChange={(leaderboardAutoPeek) => patchOverlay({ leaderboardAutoPeek })}
            />
          </GroupCard>
          {/* Bright-scene fallback: mirrored with the same switch inside the ⚙ drawer (shared brightSceneFallback). */}
          <div className="toggle-row edge-bright-toggle inspector-bright-toggle">
            <span>
              {draft.language === "en" ? "Bright-scene fallback" : "亮场兜底"}
              <small>{draft.language === "en" ? "Darkens only the widget; saved opacity stays unchanged" : "只压暗挂件本身，不改已保存的透明度"}</small>
            </span>
            <Switch
              size="sub"
              checked={draft.overlay.brightSceneFallback === true}
              onChange={(brightSceneFallback) => patchOverlay({ brightSceneFallback })}
            />
          </div>
          <p className="inspector-foot-note">
            {draft.language === "en"
              ? "Appearance · music source · rating rules · leaderboard · backup → ⚙ More settings"
              : "外观 · 音乐源 · 打分规则 · 榜单 · 备份 → ⚙ 更多设置"}
          </p>
        </section>
      </main>

      {savedFlash && <div className="saved-flash">{copy.savedFlash}</div>}
      {toast && <div className="toast">{toast}</div>}

      {modalOpen && (
        <ConnectModal
          copy={copy}
          draft={draft}
          state={state}
          onClose={() => setModalOpen(false)}
          onDraft={setDraft}
          onCommit={commit}
        />
      )}
      {manualView !== "closed" && isDashboardPage() && (
        <ManualGuide
          key={manualView}
          view={manualView}
          language={draft.language}
          copy={copy}
          rating={draft.rating}
          overlayUrl={overlayUrl}
          onClose={closeManual}
          onRestart={() => setManualView("guide")}
          onOverlayCopied={() => {
            setObsCopied(true);
            writeFlag(OBS_COPIED_KEY);
          }}
          restoreFocus={() => manualButtonRef.current?.focus({ preventScroll: true })}
        />
      )}
      {drawerOpen && (
        <SettingsDrawer
          copy={copy}
          draft={draft}
          state={state}
          onClose={() => setDrawerOpen(false)}
          onDraft={setDraft}
          onCommit={commit}
        />
      )}
    </div>
  );
}
