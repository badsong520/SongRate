import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Badge,
  Button,
  SegmentedControl,
  Separator,
  Switch as RadixSwitch,
  Theme,
} from "@radix-ui/themes";
import {
  Check,
  ChevronRight,
  Copy,
  Eye,
  HelpCircle,
  Image as ImageIcon,
  Monitor,
  Music2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Settings,
  SkipBack,
  SkipForward,
  Sparkles,
} from "lucide-react";
import { buildOverlaySearch, buildOverlayUrl } from "../../shared/overlayUrl";
import { resolveDistributionMode } from "../../shared/distribution";
import { normalizeRatingLayout } from "../../shared/ratingStyle";
import { EMPTY_MODULE_POSITIONS } from "../../shared/modulePositions";
import type { AppSettings, LiveState } from "../../shared/types";
import { htmlLang } from "../../shared/language";
import { connectLive, fetchSettings, fetchState, post, saveSettings } from "../shared/api";
import { localizeStatus, t } from "../shared/i18n";
import {
  ManualGuide,
  isDashboardPage,
  markGuideDone,
  shouldShowFirstVisitGuide,
  type ManualView,
} from "./ManualGuide";
import { UpdateBadge, roomLabel } from "./DashboardControls";
import { BACKDROP_ORDER, PreviewStage, type Backdrop } from "./PreviewStage";
import { ConnectModal } from "./ConnectModal";
import { SettingsDrawer } from "./SettingsDrawer";
import { LeaderboardTable, RecentChatPanel } from "./StagePanels";

const OBS_COPIED_KEY = "songrate.dashboard.obsCopied";
const ICON = { strokeWidth: 1.5 } as const;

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
    // Ignore storage failures in restricted contexts.
  }
}

function InspectorSection({
  title,
  right,
  dimmed,
  children,
}: {
  title: string;
  right?: ReactNode;
  dimmed?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="section">
      <div className="section-head">
        <h3 className="section-title">{title}</h3>
        {right}
      </div>
      <div className={`group${dimmed ? " dimmed" : ""}`}>{children}</div>
    </section>
  );
}

function InspectorRow({
  label,
  checked,
  onChange,
  sub,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  sub?: boolean;
  hint?: string;
}) {
  return (
    <div className={`row${sub ? " sub" : ""}`}>
      <span className="row-label">
        {label}
        {hint && <span className="row-hint">{hint}</span>}
      </span>
      <RadixSwitch checked={checked} onCheckedChange={onChange} size="2" aria-label={label} />
    </div>
  );
}

function InspectorSegRow<T extends string>({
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
    <div className="row seg-row">
      <span className="row-label sub-label">{label}</span>
      <SegmentedControl.Root
        value={value}
        onValueChange={(next) => onChange(next as T)}
        size="1"
        className="seg"
        aria-label={label}
      >
        {options.map(([id, text]) => (
          <SegmentedControl.Item key={id} value={id}>
            {text}
          </SegmentedControl.Item>
        ))}
      </SegmentedControl.Root>
    </div>
  );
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
  const copyTimerRef = useRef<number | null>(null);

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
  const readyCount = (musicReady ? 1 : 0) + (chatConnected ? 1 : 0) + (obsCopied ? 1 : 0);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setModalOpen(false);
      setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!state || !draft) return <div className="boot">SongRate</div>;

  const en = draft.language === "en";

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
    try {
      await navigator.clipboard.writeText(overlayUrl);
    } catch {
      const area = document.createElement("textarea");
      area.value = overlayUrl;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
      } catch {
        // Best-effort fallback in restricted environments.
      }
      area.remove();
    }
    setCopied(true);
    setObsCopied(true);
    writeFlag(OBS_COPIED_KEY);
    showToast(copy.obsToast);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1400);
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

  const handleReadyChipClick = () => {
    if (!chatConnected) {
      setModalOpen(true);
    } else if (!musicReady) {
      setDrawerOpen(true);
    } else {
      void copyObs();
    }
  };

  const musicText = state.playback.track
    ? `${state.playback.track.title}${state.playback.track.artist ? ` · ${state.playback.track.artist}` : ""}`
    : localizeStatus(state.musicStatus.detail, draft.language);

  const ratingLayout = normalizeRatingLayout(draft.overlay.ratingLayout);
  const cardDistView =
    (draft.overlay.ratingStyle ?? "card") !== "card"
      ? (draft.overlay.ratingStyle as "line-bare" | "line-glass")
      : resolveDistributionMode(draft.overlay.distributionMode, draft.overlay.showDistribution) === "off"
        ? "off"
        : "curve";

  return (
    <Theme
      appearance="dark"
      grayColor="slate"
      radius="medium"
      scaling="95%"
      accentColor="teal"
      className="app edition-standard"
    >
      <header className="topbar">
        <div className="tb-left">
          <div className="brand-mark">SR</div>
          <span className="brand-name">SongRate</span>
          <Badge variant="soft" color="gray" radius="full" className="ed-badge">
            {en ? "Standard" : "标准版"}
          </Badge>
          <UpdateBadge language={draft.language} />
          <Separator orientation="vertical" size="1" className="tb-sep" />
          <Button
            variant="ghost"
            color="gray"
            size="2"
            className="status"
            onClick={() => setModalOpen(true)}
          >
            <span className={`dot${connected ? " on" : ""}`} />
            <Radio size={15} {...ICON} />
            {connected ? (
              <>
                {connectedPlatform} {connectedRoom && <span className="mono">{connectedRoom}</span>}
              </>
            ) : (
              connectedLabel
            )}
          </Button>
          <span
            className="status-music"
            title={localizeStatus(state.musicStatus.detail, draft.language)}
          >
            <Music2 size={15} {...ICON} style={{ flexShrink: 0 }} />
            <span className="status-music-text">
              {en ? "Music" : "音乐"} · {musicText}
            </span>
            <button
              type="button"
              className="icon-inline-btn"
              title={en ? "Detect again" : "重新检测"}
              aria-label={en ? "Detect music again" : "重新检测音乐"}
              onClick={() => void post("/api/music/redetect")}
            >
              <RefreshCw size={13} {...ICON} />
            </button>
          </span>
        </div>

        <div className="steps ready-slot">
          <button
            type="button"
            className="ready-chip"
            onClick={handleReadyChipClick}
            title={`${copy.stepMusic} · ${copy.stepChat} · ${copy.stepObs}`}
          >
            <i className={`dot${readyCount === 3 ? " on" : ""}`} />
            {readyCount === 3 ? (en ? "Ready" : "已就绪") : en ? "Setup" : "就绪"}
            <span className="ready-sep">·</span>
            <span className="mono">{readyCount}/3</span>
          </button>
        </div>

        <div className="tb-right">
          {isDashboardPage() && (
            <Button
              ref={manualButtonRef}
              variant="ghost"
              color="gray"
              size="2"
              aria-haspopup="dialog"
              aria-expanded={manualView === "manual"}
              onClick={() => setManualView("manual")}
            >
              <HelpCircle size={15} {...ICON} />
              {en ? "User guide" : "使用说明"}
            </Button>
          )}
          <SegmentedControl.Root
            value={draft.language}
            onValueChange={(next) => {
              if ((next === "zh" || next === "en") && next !== draft.language) {
                void commit({ language: next });
              }
            }}
            size="1"
            className="lang"
            aria-label="Language / 语言"
          >
            <SegmentedControl.Item value="zh">中</SegmentedControl.Item>
            <SegmentedControl.Item value="en">EN</SegmentedControl.Item>
          </SegmentedControl.Root>
          <Button
            variant="ghost"
            color="gray"
            size="2"
            className="icon-btn"
            aria-label={copy.moreSettings}
            onClick={() => setDrawerOpen(true)}
          >
            <Settings size={16} {...ICON} />
          </Button>
          <Button
            variant="solid"
            size="2"
            className={`cta${copied ? " is-copied" : ""}`}
            onClick={() => void copyObs()}
          >
            {copied ? <Check size={15} {...ICON} /> : <Copy size={15} {...ICON} />}
            {copied ? (en ? "Copied" : "已复制") : copy.copyObs}
          </Button>
        </div>
      </header>

      <div className="body">
        <main className="main">
          <div className="stage">
            <div className="stage-head">
              <span className="stage-title">
                <Monitor size={15} {...ICON} />
                {copy.previewStage}
              </span>
              <span className="stage-note">
                <Eye size={14} {...ICON} />
                {en ? "Preview only · not sent to OBS" : "演示预览 · 不推入 OBS"}
              </span>
            </div>
            <div className="monitor">
              <PreviewStage backdrop={backdrop} src={overlaySrc} title={copy.previewFrame} />
            </div>
            <div className="toolbar">
              {demoTransport && (
                <div className="tb-group transport" role="group" aria-label={en ? "Playback" : "播放控制"}>
                  <Button
                    variant="ghost"
                    color="gray"
                    size="2"
                    className="icon-btn"
                    aria-label={copy.prevTrack}
                    onClick={() => void runAction("/api/sim/track", { action: "prev" })}
                  >
                    <SkipBack size={15} {...ICON} />
                  </Button>
                  <Button
                    variant="soft"
                    color="gray"
                    size="2"
                    className="icon-btn transport-mid"
                    aria-label={copy.pause}
                    onClick={() => void runAction("/api/sim/track", { action: "pause" })}
                  >
                    {state.playback.state === "paused" ? (
                      <Play size={15} {...ICON} />
                    ) : (
                      <Pause size={15} {...ICON} />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    color="gray"
                    size="2"
                    className="icon-btn"
                    aria-label={copy.nextTrack}
                    onClick={() => void runAction("/api/sim/track", { action: "next" })}
                  >
                    <SkipForward size={15} {...ICON} />
                  </Button>
                </div>
              )}

              <div className="action-cluster" role="group" aria-label={en ? "Rating actions" : "评分操作"}>
                <Button
                  variant="soft"
                  color="gray"
                  size="2"
                  className="act act-primary"
                  onClick={() => void runAction("/api/rating/trigger")}
                >
                  <Sparkles size={15} {...ICON} />
                  {copy.startRating}
                </Button>
                <Button
                  variant="ghost"
                  color="gray"
                  size="2"
                  className="act"
                  disabled={state.phase !== "rating"}
                  onClick={() => void runAction("/api/rating/finish", undefined, copy.settledEarlyToast)}
                >
                  {copy.settleEarly}
                </Button>
                <Button
                  variant="ghost"
                  color="gray"
                  size="2"
                  className="act"
                  disabled={state.phase !== "rating"}
                  onClick={() => void runAction("/api/rating/skip", undefined, copy.skippedToast)}
                >
                  {copy.skipRating}
                </Button>
                {demoMode && (
                  <Button
                    variant="ghost"
                    color="gray"
                    size="2"
                    className="act"
                    onClick={() => void runAction("/api/sim/viewers", { count: 30 })}
                  >
                    {copy.simulateVotes}
                  </Button>
                )}
              </div>
              {demoMode && <span className="demo-badge">{copy.demoModeBadge}</span>}

              <span className="spacer" />

              <div className="tool-right">
                <Button variant="ghost" color="gray" size="2" onClick={cycleBackdrop}>
                  <ImageIcon size={15} {...ICON} />
                  {backdropLabel}
                </Button>
                <Button variant="ghost" color="gray" size="2" onClick={resetPositions}>
                  <RotateCcw size={15} {...ICON} />
                  {copy.resetPositions}
                </Button>
                <span className="tool-switch">
                  {copy.expandBoard}
                  <RadixSwitch
                    checked={state.leaderboardVisible}
                    onCheckedChange={(visible) => void runAction("/api/overlay/leaderboard", { visible })}
                    size="1"
                    aria-label={copy.expandBoard}
                  />
                </span>
              </div>
            </div>
          </div>

          <div className="bottom">
            <LeaderboardTable copy={copy} state={state} language={draft.language} />
            <RecentChatPanel copy={copy} state={state} language={draft.language} />
          </div>
        </main>

        <aside className="inspector">
          <InspectorSection title={copy.displayTitle} dimmed={!draft.overlay.showNowPlaying}>
            <InspectorRow
              label={copy.nowPlaying}
              checked={draft.overlay.showNowPlaying}
              onChange={(showNowPlaying) => patchOverlay({ showNowPlaying })}
            />
            <InspectorRow
              label={copy.albumCover}
              checked={draft.overlay.showCover !== false}
              onChange={(showCover) => patchOverlay({ showCover })}
              sub
            />
            <InspectorRow
              label={copy.spinDisc}
              checked={draft.overlay.coverSpin === true}
              onChange={(coverSpin) => patchOverlay({ coverSpin })}
              sub
            />
            <InspectorRow
              label={copy.titleArtist}
              checked={draft.overlay.showTitle !== false}
              onChange={(showTitle) => patchOverlay({ showTitle })}
              sub
            />
            <InspectorRow
              label={copy.syncedLyrics}
              checked={draft.overlay.showLyrics !== false}
              onChange={(showLyrics) => patchOverlay({ showLyrics })}
              sub
            />
            <InspectorRow
              label={copy.titleMarquee}
              checked={draft.overlay.marquee !== false}
              onChange={(marquee) => patchOverlay({ marquee })}
              sub
            />
          </InspectorSection>

          <InspectorSection title={copy.ratingCard} dimmed={!draft.overlay.showRating}>
            <InspectorRow
              label={en ? "Show rating card" : "显示评分卡"}
              checked={draft.overlay.showRating}
              onChange={(showRating) => patchOverlay({ showRating })}
            />
            <InspectorSegRow
              label={copy.ratingLayout}
              value={ratingLayout}
              options={[
                ["card", copy.ratingLayoutCard],
                ["standalone-bare", en ? "Line A" : "浮光线 A"],
                ["standalone-glass", en ? "Capsule B" : "玻璃胶囊 B"],
              ]}
              onChange={(next) => patchOverlay({ ratingLayout: next })}
            />
            {ratingLayout === "card" && (
              <InspectorSegRow
                label={copy.ratingStyle}
                value={cardDistView}
                options={[
                  ["curve", en ? "Density" : "密度曲线"],
                  ["line-bare", en ? "Line A" : "浮光线 A"],
                  ["line-glass", en ? "Capsule B" : "胶囊 B"],
                  ["off", en ? "Hidden" : "隐藏"],
                ]}
                onChange={(view) => {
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
            {(ratingLayout !== "card" || (draft.overlay.ratingStyle ?? "card") !== "card") && (
              <InspectorSegRow
                label={copy.ratingIndicator}
                value={draft.overlay.ratingIndicator ?? "dot"}
                options={[
                  ["dot", copy.ratingIndicatorDot],
                  ["rocket", copy.ratingIndicatorRocket],
                ]}
                onChange={(ratingIndicator) => patchOverlay({ ratingIndicator })}
              />
            )}
            {ratingLayout !== "card" && (
              <InspectorRow
                label={copy.ratingLineShowMeta}
                checked={draft.overlay.ratingLineShowMeta !== false}
                onChange={(ratingLineShowMeta) => patchOverlay({ ratingLineShowMeta })}
                sub
              />
            )}
          </InspectorSection>

          <InspectorSection title={copy.sessionBoard} dimmed={draft.overlay.showLeaderboard === false}>
            <InspectorRow
              label={en ? "Show leaderboard" : "显示排行榜"}
              checked={draft.overlay.showLeaderboard !== false}
              onChange={(showLeaderboard) => patchOverlay({ showLeaderboard, showTicker: showLeaderboard })}
            />
            <InspectorRow
              label={copy.autoExpand}
              checked={draft.overlay.leaderboardAutoPeek === true}
              onChange={(leaderboardAutoPeek) => patchOverlay({ leaderboardAutoPeek })}
              sub
            />
          </InspectorSection>

          <InspectorSection title={en ? "Scene fit" : "画面适配"}>
            <InspectorRow
              label={en ? "Bright-scene fallback" : "亮场兜底"}
              hint={
                en
                  ? "Darkens only the widget; saved opacity stays unchanged"
                  : "只压暗挂件本身，不改已保存的透明度"
              }
              checked={draft.overlay.brightSceneFallback === true}
              onChange={(brightSceneFallback) => patchOverlay({ brightSceneFallback })}
            />
          </InspectorSection>

          <button type="button" className="more-link" onClick={() => setDrawerOpen(true)}>
            <span>
              {en
                ? "Appearance · music · rules · board · backup"
                : "外观 · 音乐源 · 打分规则 · 榜单 · 备份"}
            </span>
            <span className="more-go">
              {en ? "More settings" : "更多设置"}
              <ChevronRight size={14} {...ICON} />
            </span>
          </button>
        </aside>
      </div>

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
    </Theme>
  );
}
