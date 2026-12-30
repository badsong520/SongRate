import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  APPEARANCE_SWATCHES,
  DEFAULT_APPEARANCE,
  applyAppearancePreset,
  normalizeAppearance,
  type ScaleTarget,
} from "../../shared/appearance";
import { extractRoomId, shortLiveLinkHint, type ConnectPlatform } from "../../shared/roomId";
import { formatSessionRanking } from "../../shared/leaderboardText";
import { buildOverlaySearch, buildOverlayUrl } from "../../shared/overlayUrl";
import { resolveDistributionMode } from "../../shared/distribution";
import { normalizeRatingLayout } from "../../shared/ratingStyle";
import { buildWebBridgeUserscript } from "../../shared/webBridgeScript";
import { EMPTY_MODULE_POSITIONS } from "../../shared/modulePositions";
import type { AppSettings, LiveState } from "../../shared/types";
import { htmlLang } from "../../shared/language";
import { connectLive, fetchSettings, fetchState, post, saveSettings } from "../shared/api";
import { localizeReason, localizeStatus, t, type Copy } from "../shared/i18n";
import {
  ManualGuide,
  isDashboardPage,
  markGuideDone,
  shouldShowFirstVisitGuide,
  type ManualView,
} from "./ManualGuide";

type Backdrop = "moonlit" | "ocean" | "preview" | "grid";

const BACKDROP_ORDER: Backdrop[] = ["moonlit", "ocean", "preview", "grid"];

const ONBOARDING_KEY = "songrate.dashboard.onboardingDone";
const OBS_COPIED_KEY = "songrate.dashboard.obsCopied";
const NOW_PLAYING_RELEASES = "https://github.com/Widdit/now-playing-service/releases";
const PREVIEW_WIDTH = 1150;
const PREVIEW_HEIGHT = 647;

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

function PreviewStage({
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

function roomLabel(platform: string, settings: AppSettings): string {
  if (platform === "bilibili") return settings.connections.bilibiliRoomId;
  if (platform === "douyin") return settings.connections.douyinRoomId;
  if (platform === "twitch") return settings.connections.twitchChannel;
  if (platform === "tiktok") return settings.connections.tiktokUsername;
  return "";
}

function Switch({
  checked,
  onChange,
  size = "master",
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  size?: "master" | "sub";
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`switch ${size} ${checked ? "on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="toggle-row">
      <span>{label}</span>
      <Switch size="sub" checked={checked} onChange={onChange} />
    </div>
  );
}

function ChoiceRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (next: T) => void;
}) {
  return (
    <div className="choice-row">
      <span className="choice-label">{label}</span>
      <div className={`scale-pills choice-pills choice-cols-${options.length}`} role="radiogroup" aria-label={label}>
        {options.map(([id, text]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value === id}
            className={value === id ? "on" : ""}
            onClick={() => onChange(id)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function GroupCard({
  title,
  checked,
  onMaster,
  children,
}: {
  title: string;
  checked: boolean;
  onMaster: (next: boolean) => void;
  children: ReactNode;
}) {
  return (
    <article className={`group-card module-card ${checked ? "" : "dimmed"}`}>
      <header>
        <h3>{title}</h3>
        <Switch checked={checked} onChange={onMaster} />
      </header>
      <div className="group-body">{children}</div>
    </article>
  );
}

function ConnectModal({
  copy,
  draft,
  state,
  onClose,
  onDraft,
  onCommit,
}: {
  copy: Copy;
  draft: AppSettings;
  state: LiveState;
  onClose: () => void;
  onDraft: (next: AppSettings) => void;
  onCommit: (patch: Partial<AppSettings> | Record<string, unknown>) => Promise<AppSettings>;
}) {
  const [platform, setPlatform] = useState<ConnectPlatform>("bilibili");
  const [advanced, setAdvanced] = useState(false);
  const saveTimer = useRef<number | null>(null);
  const queueSave = (connections: AppSettings["connections"]) => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void onCommit({ connections });
    }, 280);
  };
  const [connectError, setConnectError] = useState("");
  const status = state.adapters.find((item) => item.id === platform);
  const connected = status?.status === "connected";
  const value = roomLabel(platform, draft);
  const placeholder =
    platform === "bilibili"
      ? copy.bilibiliPlaceholder
      : platform === "douyin"
        ? copy.douyinPlaceholder
        : platform === "twitch"
          ? copy.twitchPlaceholder
          : copy.tiktokPlaceholder;

  const setRoom = (raw: string) => {
    const shortHint = shortLiveLinkHint(raw);
    if (shortHint) {
      // Keep the short link visible and explain how to get the full live room link.
      const connections = { ...draft.connections };
      if (platform === "douyin") connections.douyinRoomId = raw.trim();
      if (platform === "tiktok") connections.tiktokUsername = raw.trim();
      onDraft({ ...draft, connections });
      setConnectError(draft.language === "en" ? shortHint.en : shortHint.zh);
      return;
    }
    if (connectError) setConnectError("");
    const extracted = extractRoomId(platform, raw);
    const connections = { ...draft.connections };
    if (platform === "bilibili") connections.bilibiliRoomId = extracted;
    if (platform === "douyin") connections.douyinRoomId = extracted;
    if (platform === "twitch") connections.twitchChannel = extracted;
    if (platform === "tiktok") connections.tiktokUsername = extracted;
    onDraft({ ...draft, connections });
    queueSave(connections);
  };

  const patchConnections = (patch: Partial<AppSettings["connections"]>) => {
    const connections = { ...draft.connections, ...patch };
    onDraft({ ...draft, connections });
    queueSave(connections);
  };

  const connect = async () => {
    const shortHint = shortLiveLinkHint(value);
    if (shortHint) {
      setConnectError(draft.language === "en" ? shortHint.en : shortHint.zh);
      return;
    }
    const extracted = extractRoomId(platform, value);
    const connections = { ...draft.connections };
    if (platform === "bilibili") connections.bilibiliRoomId = extracted;
    if (platform === "douyin") connections.douyinRoomId = extracted;
    if (platform === "twitch") connections.twitchChannel = extracted;
    if (platform === "tiktok") connections.tiktokUsername = extracted;
    await onCommit({ connections });
    const result = await post("/api/chat/connect", { platform, connections });
    if (!result.ok) setConnectError(result.error || copy.errRequestFailed);
    else setConnectError("");
  };

  const roomFieldLabel =
    platform === "bilibili"
      ? copy.bilibili
      : platform === "douyin"
        ? copy.douyinLiveRoom
        : platform === "twitch"
          ? copy.twitch
          : copy.tiktok;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="glass-modal" onClick={(event) => event.stopPropagation()}>
        <header className="modal-head">
          <div>
            <h2>{copy.connectLive}</h2>
            <p className="modal-sub">{copy.connectSubtitle}</p>
          </div>
          <button className="modal-close" onClick={onClose} aria-label={copy.closeModal}>×</button>
        </header>
        <div className="platform-seg">
          {([
            ["bilibili", copy.platformBilibili, <BilibiliIcon key="bili" />],
            ["douyin", copy.platformDouyin, <DouyinIcon key="douyin" />],
            ["twitch", copy.platformTwitch, <TwitchIcon key="twitch" />],
            ["tiktok", copy.platformTiktok, <TiktokIcon key="tiktok" />],
          ] as const).map(([id, label, icon]) => (
            <button key={id} className={platform === id ? "on" : ""} onClick={() => setPlatform(id)}>
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </div>
        <label className="field-label">
          {roomFieldLabel}
          <input
            value={value}
            placeholder={placeholder}
            onChange={(event) => setRoom(event.target.value)}
            onPaste={(event) => {
              const text = event.clipboardData.getData("text");
              if (!text) return;
              event.preventDefault();
              setRoom(text);
            }}
          />
        </label>
        {platform === "douyin" && <p className="helper">{copy.douyinBridgeNote}</p>}
        <button className="advanced-toggle" onClick={() => setAdvanced((open) => !open)}>
          {advanced ? "▾" : "▸"} {copy.advancedOptions}
        </button>
        {advanced && (
          <div className="advanced">
            <SecretField
              label={copy.bilibiliSessdata}
              value={draft.connections.bilibiliSessdata}
              showLabel={copy.showSecret}
              hideLabel={copy.hideSecret}
              onChange={(bilibiliSessdata) => patchConnections({ bilibiliSessdata })}
            />
            <p className="helper">{copy.sessdataDedupeNote}</p>
            <SecretField
              label={copy.tiktokApiKey}
              value={draft.connections.tiktokApiKey}
              showLabel={copy.showSecret}
              hideLabel={copy.hideSecret}
              onChange={(tiktokApiKey) => patchConnections({ tiktokApiKey })}
            />
            <label>
              {copy.douyinUrl}
              <input
                value={draft.connections.douyinWsUrl}
                onChange={(event) => patchConnections({ douyinWsUrl: event.target.value })}
              />
            </label>
          </div>
        )}
        <footer>
          <span className="status-line">
            <i className={status?.status || "disconnected"} />
            {localizeStatus(status?.detail, draft.language)}
          </span>
          {status?.diagnostics && (
            <dl className="adapter-diagnostics">
              <div><dt>{copy.diagAuthMode}</dt><dd>{status.diagnostics.authMode === "authenticated" ? copy.diagAuthenticated : copy.diagAnonymous}</dd></div>
              <div><dt>{copy.diagPackets}</dt><dd>{status.diagnostics.packetsReceived}</dd></div>
              <div><dt>{copy.diagDanmu}</dt><dd>{status.diagnostics.danmuCount}</dd></div>
              <div><dt>{copy.diagLastMessage}</dt><dd>{status.diagnostics.lastMessageAt ? new Date(status.diagnostics.lastMessageAt).toLocaleTimeString() : copy.diagNone}</dd></div>
              <div><dt>{copy.diagLastError}</dt><dd className={status.diagnostics.lastError ? "has-error" : ""}>{status.diagnostics.lastError || copy.diagNone}</dd></div>
            </dl>
          )}
          {connectError && <p className="helper error-text">{connectError}</p>}
          {connected ? (
            <button className="disconnect" onClick={() => void post("/api/chat/disconnect", { platform })}>
              {copy.disconnectLive}
            </button>
          ) : (
            <button className="obs-cta" onClick={() => void connect()}>
              {status?.status === "error" || status?.status === "disconnected"
                ? (draft.language === "en" ? "Retry now" : "立即重试")
                : copy.connectLive}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

function SecretField({
  label,
  value,
  showLabel,
  hideLabel,
  onChange,
}: {
  label: string;
  value: string;
  showLabel: string;
  hideLabel: string;
  onChange: (next: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <label>
      {label}
      <span className="secret-field">
        <input
          type={visible ? "text" : "password"}
          value={value}
          autoComplete="off"
          onChange={(event) => onChange(event.target.value)}
        />
        <button type="button" className="secret-eye" onClick={() => setVisible((open) => !open)} aria-label={visible ? hideLabel : showLabel}>
          {visible ? "🙈" : "👁"}
        </button>
      </span>
    </label>
  );
}

function BilibiliIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="6" width="18" height="13" rx="3.5" stroke="#00AEEC" strokeWidth="2" />
      <path d="M8 3.5L10.5 6M16 3.5L13.5 6" stroke="#00AEEC" strokeWidth="2" strokeLinecap="round" />
      <circle cx="9.2" cy="12.5" r="1.3" fill="#00AEEC" />
      <circle cx="14.8" cy="12.5" r="1.3" fill="#00AEEC" />
    </svg>
  );
}

function DouyinIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M14.5 4v10.2a3.3 3.3 0 1 1-2.5-3.2" stroke="#FE2C55" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14.5 4c.8 2.2 2.4 3.6 4.5 4" stroke="#25F4EE" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

function TwitchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 3h15v11l-4 4h-3.5L9.5 21v-3H5V3z" fill="#9146FF" />
      <path d="M11 7.5v4M15.5 7.5v4" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function TiktokIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M14 4v10.2a3.3 3.3 0 1 1-2.4-3.2" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14 4c.8 2.1 2.4 3.5 4.5 3.9" stroke="#25F4EE" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M13.2 4.8v9.8a3.3 3.3 0 0 1-4.8 2.9" stroke="#FE2C55" strokeWidth="1.3" strokeLinecap="round" opacity="0.85" />
    </svg>
  );
}

function SettingsDrawer({
  copy,
  draft,
  state,
  onClose,
  onDraft,
  onCommit,
}: {
  copy: Copy;
  draft: AppSettings;
  state: LiveState;
  onClose: () => void;
  onDraft: (next: AppSettings) => void;
  onCommit: (patch: Partial<AppSettings> | Record<string, unknown>) => Promise<AppSettings>;
}) {
  const nowPlayingDown =
    draft.musicSource === "now-playing"
      ? state.musicStatus.status !== "connected"
      : draft.musicSource === "auto" && state.musicStatus.detail.includes("demo");

  const setRating = (patch: Partial<AppSettings["rating"]>) => {
    void onCommit({ rating: { ...draft.rating, ...patch } });
  };
  const urlTimer = useRef<number | null>(null);
  const appearanceTimer = useRef<number | null>(null);
  const [scaleTarget, setScaleTarget] = useState<ScaleTarget>("all");
  const [customAccent, setCustomAccent] = useState(false);
  const appearance = normalizeAppearance(draft.overlay.appearance ?? DEFAULT_APPEARANCE);
  const saveNowPlayingUrl = (nowPlayingUrl: string) => {
    const connections = { ...draft.connections, nowPlayingUrl };
    onDraft({ ...draft, connections });
    if (urlTimer.current) window.clearTimeout(urlTimer.current);
    urlTimer.current = window.setTimeout(() => {
      void onCommit({ connections });
    }, 280);
  };
  const saveAppearance = (nextAppearance: ReturnType<typeof normalizeAppearance>) => {
    const overlay = { ...draft.overlay, appearance: nextAppearance };
    onDraft({ ...draft, overlay });
    if (appearanceTimer.current) window.clearTimeout(appearanceTimer.current);
    appearanceTimer.current = window.setTimeout(() => {
      void onCommit({ overlay: { appearance: nextAppearance } });
    }, 80);
  };
  const scaleValue =
    scaleTarget === "all"
      ? appearance.scaleAll
      : scaleTarget === "nowPlaying"
        ? appearance.scaleNowPlaying
        : scaleTarget === "rating"
          ? appearance.scaleRating
          : scaleTarget === "leaderboard"
            ? appearance.scaleLeaderboard
            : appearance.scaleBubble;
  const setScaleValue = (next: number) => {
    const key =
      scaleTarget === "all"
        ? "scaleAll"
        : scaleTarget === "nowPlaying"
          ? "scaleNowPlaying"
          : scaleTarget === "rating"
            ? "scaleRating"
            : scaleTarget === "leaderboard"
              ? "scaleLeaderboard"
              : "scaleBubble";
    saveAppearance(normalizeAppearance({ ...appearance, preset: "custom", [key]: next }, appearance));
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>{copy.moreSettings}</h2>
          <button className="gear" onClick={onClose} aria-label={copy.moreSettings}>×</button>
        </header>

        <section className="appearance-section">
          <div className="appearance-head">
            <h3>{copy.appearanceTitle}</h3>
            <button className="reset-look" onClick={() => saveAppearance({ ...DEFAULT_APPEARANCE })}>
              ↺ {copy.restoreDefault}
            </button>
          </div>
          <div className="preset-row">
            {([
              ["glacier", copy.presetGlacier, "#B6EEE0"],
              ["deepspace", copy.presetDeepspace, "#DCE8F2"],
              ["sakura", copy.presetSakura, "#F2D2DC"],
            ] as const).map(([id, label, color]) => (
              <button
                key={id}
                className={`preset-card ${appearance.preset === id ? "on" : ""}`}
                onClick={() => saveAppearance(applyAppearancePreset(id, appearance))}
              >
                <i style={{ background: color }} />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <div className="scale-pills">
            {([
              ["all", copy.scaleAll],
              ["nowPlaying", copy.nowPlaying],
              ["rating", copy.scaleRating],
              ["leaderboard", copy.scaleLeaderboard],
              ["bubble", copy.scaleBubble],
            ] as const).map(([id, label]) => (
              <button key={id} className={scaleTarget === id ? "on" : ""} onClick={() => setScaleTarget(id)}>
                {label}
              </button>
            ))}
          </div>
          <label className="slider-row">
            <span>{copy.sizeScale}</span>
            <b>{Math.round(scaleValue * 100)}%</b>
            <input
              className="studio-slider"
              type="range"
              min={70}
              max={140}
              step={5}
              value={Math.round(scaleValue * 100)}
              onChange={(event) => setScaleValue(Number(event.target.value) / 100)}
            />
          </label>
          <label className="slider-row">
            <span>{copy.cardOpacity}</span>
            <b>{Math.round(appearance.cardAlpha * 100)}%</b>
            <input
              className="studio-slider"
              type="range"
              min={30}
              max={90}
              step={1}
              value={Math.round(appearance.cardAlpha * 100)}
              onChange={(event) =>
                saveAppearance(normalizeAppearance({ ...appearance, preset: "custom", cardAlpha: Number(event.target.value) / 100 }, appearance))
              }
            />
          </label>
          <label className="slider-row">
            <span>{copy.bubbleOpacity}</span>
            <b>{Math.round(appearance.bubbleAlpha * 100)}%</b>
            <input
              className="studio-slider"
              type="range"
              min={40}
              max={100}
              step={1}
              value={Math.round(appearance.bubbleAlpha * 100)}
              onChange={(event) =>
                saveAppearance(normalizeAppearance({ ...appearance, preset: "custom", bubbleAlpha: Number(event.target.value) / 100 }, appearance))
              }
            />
          </label>
          <div className="swatch-row">
            {APPEARANCE_SWATCHES.map((color) => (
              <button
                key={color}
                className={`swatch ${appearance.accent === color ? "on" : ""}`}
                style={{ background: color }}
                aria-label={color}
                onClick={() =>
                  saveAppearance(
                    normalizeAppearance(
                      {
                        ...appearance,
                        preset: "custom",
                        accent: color,
                        bubbleColor: appearance.syncBubbleColor ? color : appearance.bubbleColor,
                      },
                      appearance,
                    ),
                  )
                }
              />
            ))}
            <label className={`swatch custom ${customAccent ? "on" : ""}`}>
              +
              <input
                type="color"
                value={appearance.accent}
                onChange={(event) => {
                  setCustomAccent(true);
                  const color = event.target.value.toUpperCase();
                  saveAppearance(
                    normalizeAppearance(
                      {
                        ...appearance,
                        preset: "custom",
                        accent: color,
                        bubbleColor: appearance.syncBubbleColor ? color : appearance.bubbleColor,
                      },
                      appearance,
                    ),
                  );
                }}
              />
            </label>
          </div>
          <div className="toggle-row">
            <span>{copy.syncBubbleColor}</span>
            <Switch
              size="sub"
              checked={appearance.syncBubbleColor}
              onChange={(syncBubbleColor) =>
                saveAppearance(
                  normalizeAppearance(
                    {
                      ...appearance,
                      preset: "custom",
                      syncBubbleColor,
                      bubbleColor: syncBubbleColor ? appearance.accent : appearance.bubbleColor,
                    },
                    appearance,
                  ),
                )
              }
            />
          </div>
          {!appearance.syncBubbleColor && (
            <div className="swatch-row bubble-swatches">
              {APPEARANCE_SWATCHES.map((color) => (
                <button
                  key={`bubble-${color}`}
                  className={`swatch ${appearance.bubbleColor === color ? "on" : ""}`}
                  style={{ background: color }}
                  aria-label={color}
                  onClick={() =>
                    saveAppearance(normalizeAppearance({ ...appearance, preset: "custom", bubbleColor: color }, appearance))
                  }
                />
              ))}
            </div>
          )}
          <div className="toggle-row edge-bright-toggle">
            <span>{draft.language === "en" ? "Bright-scene fallback" : "亮场兜底"}</span>
            <Switch
              size="sub"
              checked={draft.overlay.brightSceneFallback === true}
              onChange={(brightSceneFallback) =>
                void onCommit({ overlay: { ...draft.overlay, brightSceneFallback } })
              }
            />
          </div>

        </section>

        <section>
          <h3>{copy.musicSource}</h3>
          <div className="source-seg">
            {([
              ["auto", copy.autoDetect],
              ["demo", copy.demo],
              ["now-playing", copy.nowPlayingService],
              ["smtc", copy.smtc],
            ] as const)
              .filter(([id]) => state.demoMode === true || id !== "demo")
              .map(([id, label]) => (
              <button
                key={id}
                className={draft.musicSource === id ? "on" : ""}
                onClick={() => void onCommit({ musicSource: id })}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="helper">{localizeStatus(state.musicStatus.detail, draft.language)}</p>
          <div className="edge-reconnect-row">
            <button type="button" className="subtle-pill" onClick={() => void post("/api/music/redetect")}>
              {draft.language === "en" ? "Detect music again" : "重新检测"}
            </button>
          </div>
          {nowPlayingDown && (
            <p className="helper">
              {copy.nowPlayingMissing}{" "}
              <a href={NOW_PLAYING_RELEASES} target="_blank" rel="noreferrer">{copy.nowPlayingDownload}</a>
            </p>
          )}
          <WebBridgeCopyButton copy={copy} />
          {(draft.musicSource === "smtc" || draft.musicSource === "auto") && (
            <div className="smtc-lock-setting">
              <div className="toggle-row check-row smtc-ignore-row">
                <span>
                  {draft.language === "en"
                    ? "Prefer music apps; ignore browser tabs (Windows SMTC)"
                    : "优先识别音乐软件，忽略浏览器标签页（Windows SMTC）"}
                </span>
                <Switch
                  size="sub"
                  checked={draft.connections.smtcIgnoreBrowsers !== false}
                  onChange={(smtcIgnoreBrowsers) =>
                    void onCommit({ connections: { ...draft.connections, smtcIgnoreBrowsers } })
                  }
                />
              </div>
              <label>
                {draft.language === "en" ? "Lock to music app (optional)" : "锁定音乐软件（可选）"}
                <input
                  defaultValue={draft.connections.smtcPreferredApp ?? ""}
                  placeholder={draft.language === "en" ? "e.g. CloudMusic, QQMusic, Spotify" : "例如 CloudMusic、QQMusic、Spotify"}
                  onBlur={(event) =>
                    void onCommit({
                      connections: { ...draft.connections, smtcPreferredApp: event.target.value.trim() },
                    })
                  }
                />
              </label>
            </div>
          )}
          {(draft.musicSource === "now-playing" || draft.musicSource === "auto") && (
            <label>
              {copy.nowPlayingPort}
              <input
                value={draft.connections.nowPlayingUrl}
                onChange={(event) => saveNowPlayingUrl(event.target.value)}
              />
            </label>
          )}
        </section>

        <section>
          <h3>{copy.ratingRules}</h3>
          <div className="timing-setting">
            <span className="field-label">{copy.ratingTiming}</span>
            <div className="source-seg timing-seg" role="radiogroup" aria-label={copy.ratingTiming}>
              {([
                ["during-song", copy.ratingTimingDuring],
                ["after-song", copy.ratingTimingAfter],
              ] as const).map(([id, label]) => {
                const current = draft.rating.ratingTimingMode === "after-song" ? "after-song" : "during-song";
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={current === id}
                    className={current === id ? "on" : ""}
                    onClick={() => setRating({ ratingTimingMode: id })}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {draft.rating.ratingTimingMode === "during-song" && <p className="helper">{copy.ratingTimingHint}</p>}
          </div>
          <div className="timing-setting">
            <span className="field-label">{draft.language === "en" ? "Score trigger" : "打分触发方式"}</span>
            <div
              className="source-seg timing-seg"
              role="radiogroup"
              aria-label={draft.language === "en" ? "Score trigger" : "打分触发方式"}
            >
              {([
                ["any-number", draft.language === "en" ? "Any number" : "直接发数字"],
                ["prefix", draft.language === "en" ? "Prefix only" : "带标记才算"],
              ] as const).map(([id, label]) => {
                const current = draft.rating.scoreTriggerMode === "prefix" ? "prefix" : "any-number";
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={current === id}
                    className={current === id ? "on" : ""}
                    onClick={() => setRating({ scoreTriggerMode: id })}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <p className="helper">
              {draft.rating.scoreTriggerMode === "prefix"
                ? draft.language === "en"
                  ? "Only explicit scores count: #8, #8.5, 8分, 评分8, 打分8.5, score 8. A bare “6” in chat is ignored."
                  : "只有带标记的分数才计入：#8、#8.5、8分、评分8、打分8.5、score 8。聊天里随手发的「6」不会被当成打分。"
                : draft.language === "en"
                  ? "Only chat messages that are strictly a standalone number in range (1–10, or x.5 with decimals) count as a score; numbers inside sentences are ignored. Switch to Prefix only for stricter matching."
                  : "只有整条弹幕本身是范围内的纯数字（1–10，开小数时含 x.5）时才算打分，句子中夹带的数字不会误计入。如需更严格，可切换为「带标记才算」。"}
            </p>
          </div>
          <Stepper
            label={draft.language === "en" ? "Track-switch cooldown" : "切歌防串分冷却"}
            value={draft.rating.switchCooldownSec ?? 5}
            unit={copy.secondsUnit}
            min={0}
            max={15}
            onChange={(switchCooldownSec) => setRating({ switchCooldownSec })}
          />
          <p className="helper">
            {draft.language === "en"
              ? "During in-song rating, votes in the first seconds after a new song starts are ignored, so delayed votes for the previous song are not counted. 0 = off. Manual start is not affected."
              : "边播边评时，新歌开始后的前几秒不收打分，避免直播延迟导致上一首歌的票串到新歌。0 = 关闭；手动开始评分不受影响。"}
          </p>
          <Stepper
            label={copy.ratingDurationShort}
            value={draft.rating.ratingDurationSec}
            unit={copy.secondsUnit}
            min={5}
            max={600}
            onChange={(ratingDurationSec) => setRating({ ratingDurationSec })}
          />
          <Stepper
            label={copy.settlementStay}
            value={draft.rating.settlementDurationSec ?? 30}
            unit={copy.secondsUnit}
            min={5}
            max={60}
            onChange={(settlementDurationSec) => setRating({ settlementDurationSec, finalDisplaySec: settlementDurationSec })}
          />
          <Stepper
            label={copy.minPlayTrigger}
            value={draft.rating.minPlayDurationSec}
            unit={copy.secondsUnit}
            min={0}
            max={600}
            onChange={(minPlayDurationSec) => setRating({ minPlayDurationSec })}
          />
        </section>

        <section>
          <h3>{copy.boardDetails}</h3>
          <Stepper
            label={copy.boardCount}
            value={draft.overlay.leaderboardMaxItems ?? 5}
            min={1}
            max={10}
            onChange={(leaderboardMaxItems) => void onCommit({ overlay: { ...draft.overlay, leaderboardMaxItems } })}
          />
          <Stepper
            label={copy.autoExpandSec}
            value={draft.overlay.leaderboardPeekSec ?? 5}
            unit={copy.secondsUnit}
            min={2}
            max={15}
            onChange={(leaderboardPeekSec) => void onCommit({ overlay: { ...draft.overlay, leaderboardPeekSec } })}
          />
          <BoardQuickActions copy={copy} language={draft.language} entries={state.leaderboard} />
        </section>

        <BackupSection language={draft.language} onImported={onDraft} />

        <p className="drawer-foot">{copy.settingsLive}</p>
      </aside>
    </div>
  );
}

function BoardQuickActions({
  copy,
  language,
  entries,
}: {
  copy: Copy;
  language: AppSettings["language"];
  entries: LiveState["leaderboard"];
}) {
  const [copied, setCopied] = useState(false);
  const [cleared, setCleared] = useState(false);

  const copyRanking = async () => {
    await navigator.clipboard.writeText(formatSessionRanking(entries, language));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const clearRanking = async () => {
    await post("/api/leaderboard/clear");
    setCleared(true);
    window.setTimeout(() => setCleared(false), 1800);
  };

  return (
    <div className="board-actions">
      <button className="subtle-pill" onClick={() => void copyRanking()}>
        {copied ? copy.sessionRankingCopied : copy.copySessionRanking}
      </button>
      <button className="subtle-pill" onClick={() => void clearRanking()}>
        {cleared ? copy.sessionRankingCleared : copy.clearSessionRanking}
      </button>
    </div>
  );
}

function Stepper({
  label,
  value,
  unit,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  unit?: string;
  min: number;
  max: number;
  onChange: (next: number) => void;
}) {
  const clamp = (next: number) => Math.min(max, Math.max(min, next));
  return (
    <div className="stepper">
      <span>{label}</span>
      <div>
        <button onClick={() => onChange(clamp(value - 1))}>−</button>
        <b>{value}{unit ?? ""}</b>
        <button onClick={() => onChange(clamp(value + 1))}>+</button>
      </div>
    </div>
  );
}

function LeaderboardTable({ copy, state }: { copy: Copy; state: LiveState }) {
  const entries = state.leaderboard;
  const active = state.rating;
  const provisional = active && active.voterCount >= 1 ? active : null;
  return (
    <div className="board-table-wrap">
      <h2>{copy.boardTableTitle}</h2>
      <table className="board-table">
        <thead>
          <tr>
            <th>{copy.boardRank}</th>
            <th>{copy.boardTrack}</th>
            <th>{copy.boardScore}</th>
            <th>{copy.boardVotes}</th>
          </tr>
        </thead>
        <tbody>
          {entries.length === 0 && !provisional && (
            <tr>
              <td colSpan={4} className="board-empty">{copy.boardEmpty}</td>
            </tr>
          )}
          {entries.map((entry) => (
            <tr key={entry.sessionId}>
              <td>#{entry.rank}</td>
              <td>
                <b>{entry.track.title}</b>
                <span>{entry.track.artist}</span>
              </td>
              <td>{entry.average === null ? "—" : entry.average.toFixed(1)}</td>
              <td>{entry.voterCount}</td>
            </tr>
          ))}
          {provisional && (
            <tr className="provisional" key={provisional.sessionId}>
              <td>{copy.boardProvisional}</td>
              <td>
                <b>{provisional.track.title}</b>
                <span>{provisional.track.artist}</span>
              </td>
              <td>{provisional.average === null ? "—" : provisional.average.toFixed(1)}</td>
              <td>{provisional.voterCount}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

const CHAT_FEED_LIVE_MS = 3000;

function RecentChatPanel({ copy, state }: { copy: Copy; state: LiveState }) {
  const [, forceTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => forceTick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const last = state.lastChatReceivedAt ?? null;
  const live = last !== null && Date.now() - last <= CHAT_FEED_LIVE_MS;
  const messages = (state.recentMessages ?? []).slice(-5).reverse();
  return (
    <section className="chat-feed-panel studio-panel" aria-live="polite">
      <div className="chat-feed-head">
        <h2>{copy.chatFeedTitle}</h2>
        <span className={`chat-feed-status ${live ? "live" : ""}`}>
          <i className="chat-feed-dot" aria-hidden="true" />
          {live ? copy.chatFeedLive : copy.chatFeedWaiting}
        </span>
      </div>
      <p className="chat-feed-last">
        {copy.chatFeedLastReceived} {last !== null ? new Date(last).toLocaleTimeString() : copy.chatFeedNever}
      </p>
      {messages.length === 0 ? (
        <p className="helper">{copy.chatFeedEmpty}</p>
      ) : (
        <ul className="chat-feed-list">
          {messages.map((entry) => (
            <li key={entry.id} className={entry.accepted ? "accepted" : ""}>
              <span className={`chat-feed-platform platform-${entry.platform}`}>{entry.platform}</span>
              <span className="chat-feed-user" title={entry.username}>{entry.username}</span>
              <span className="chat-feed-text" title={entry.message}>{entry.message}</span>
              <span className="chat-feed-result">
                {entry.parsedScore !== null ? (
                  <b className="chat-feed-score">{entry.parsedScore}</b>
                ) : null}
                <span className="chat-feed-reason">
                  {entry.parsedScore === null && !entry.reason
                    ? copy.chatFeedNoScore
                    : localizeReason(entry.reason, copy)}
                </span>
              </span>
              <time>{new Date(entry.timestamp).toLocaleTimeString()}</time>
            </li>
          ))}
        </ul>
      )}
      <p className="helper chat-feed-tip">{copy.chatFeedTip}</p>
    </section>
  );
}

function WebBridgeCopyButton({ copy }: { copy: Copy }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const copyScript = async () => {
    const script = buildWebBridgeUserscript(window.location.origin);
    try {
      await navigator.clipboard.writeText(script);
      setStatus("copied");
    } catch {
      // Fallback for contexts where the async clipboard API is unavailable.
      const area = document.createElement("textarea");
      area.value = script;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      area.remove();
      setStatus(ok ? "copied" : "failed");
    }
    window.setTimeout(() => setStatus("idle"), 2200);
  };
  return (
    <div className="web-bridge-copy">
      <button type="button" className="subtle-pill web-bridge-btn" onClick={() => void copyScript()}>
        {status === "copied" ? copy.webBridgeCopied : status === "failed" ? copy.webBridgeCopyFailed : copy.copyWebBridge}
      </button>
      <p className="helper">{copy.webBridgeHint}</p>
    </div>
  );
}

interface VersionCheckInfo {
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  releaseUrl: string;
  checkedAt: string;
  offline: boolean;
}

const RELEASES_PAGE = "https://github.com/badsong520/SongRate/releases";

/** Subtle header control: shows the current version, and turns into an update pill when a newer release exists. */
function UpdateBadge({ language }: { language: AppSettings["language"] }) {
  const en = language === "en";
  const [info, setInfo] = useState<VersionCheckInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState("");

  const check = async (force: boolean) => {
    setChecking(true);
    try {
      const response = await fetch("/api/version/check" + (force ? "?force=1" : ""), { cache: "no-store" });
      const data = (await response.json()) as VersionCheckInfo;
      setInfo(data);
      if (force) {
        if (data.offline) setNote(en ? "Could not reach GitHub" : "暂时无法连接 GitHub");
        else if (!data.hasUpdate) setNote(en ? "Up to date" : "已是最新版本");
        else setNote("");
        window.setTimeout(() => setNote(""), 2600);
      }
    } catch {
      if (force) {
        setNote(en ? "Check failed" : "检查失败");
        window.setTimeout(() => setNote(""), 2600);
      }
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    void check(false);
    // Run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (info?.hasUpdate) {
    return (
      <a
        className="sr-update-pill has-update"
        href={info.releaseUrl || RELEASES_PAGE}
        target="_blank"
        rel="noreferrer"
        title={en ? "Current " + info.currentVersion : "当前版本 " + info.currentVersion}
      >
        {en ? "Update " + info.latestVersion : "发现新版本 " + info.latestVersion}
      </a>
    );
  }
  return (
    <button
      type="button"
      className="sr-update-pill"
      disabled={checking}
      onClick={() => void check(true)}
      title={info ? "v" + info.currentVersion : undefined}
    >
      {note || (checking ? (en ? "Checking…" : "检查中…") : en ? "Check for updates" : "检查更新")}
    </button>
  );
}

function downloadUrl(url: string, filename: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** Settings backup / restore (secrets excluded) and session song rating CSV export. */
function BackupSection({
  language,
  onImported,
}: {
  language: AppSettings["language"];
  onImported: (settings: AppSettings) => void;
}) {
  const en = language === "en";
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");

  const importFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const response = await fetch("/api/settings/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      const data = (await response.json()) as { ok?: boolean; settings?: AppSettings; error?: string };
      if (!response.ok || !data.ok || !data.settings) throw new Error(data.error || String(response.status));
      onImported(data.settings);
      setMessage(en ? "Settings imported" : "配置已导入");
    } catch {
      setMessage(en ? "Import failed: not a valid SongRate settings file" : "导入失败：不是有效的 SongRate 配置文件");
    }
  };

  return (
    <section className="backup-section">
      <h3>{en ? "Backup & export" : "备份与导出"}</h3>
      <div className="board-actions">
        <button className="subtle-pill" onClick={() => downloadUrl("/api/settings/export", "songrate-settings.json")}>
          {en ? "Export settings" : "导出配置"}
        </button>
        <button className="subtle-pill" onClick={() => fileRef.current?.click()}>
          {en ? "Import settings" : "导入配置"}
        </button>
        <button className="subtle-pill" onClick={() => downloadUrl("/api/session/export.csv", "songrate-session-songs.csv")}>
          {en ? "Export song ratings (CSV)" : "导出歌单评分 (CSV)"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void importFile(file);
          }}
        />
      </div>
      <p className="helper">
        {en
          ? "Exported settings never include your Bilibili SESSDATA or TikTok API key."
          : "导出的配置不包含 B 站 SESSDATA 和 TikTok API Key，避免误分享泄露。"}
      </p>
      {message && (
        <p className="helper" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
