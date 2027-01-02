import { Badge, Button, SegmentedControl, Separator, Theme } from "@radix-ui/themes";
import { Check, ChevronRight, Copy, Music2, Radio, RefreshCw, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { htmlLang } from "../../shared/language";
import { resolveConnectedPreview } from "../../shared/livePreview";
import { EMPTY_MODULE_POSITIONS } from "../../shared/modulePositions";
import { detectShortLiveLink, parseLiveUrl, shortLiveLinkHint, type LivePlatform } from "../../shared/liveUrlParser";
import { buildOverlayUrl } from "../../shared/overlayUrl";
import type { Language, LiveState, OverlaySettings } from "../../shared/types";
import { buildWebBridgeUserscript } from "../../shared/webBridgeScript";
import { connectLive, fetchState, post, saveSettings } from "../shared/api";
import { DashboardHelp } from "./DashboardHelp";
import { LivePreviewStage, type StageTabMode } from "./LivePreviewStage";
import { MinimalAdvancedOptions } from "./MinimalAdvancedOptions";
import { MinimalConnectCards } from "./MinimalConnectCards";
import { PLATFORM_LABELS, SwitchRow } from "./MinimalControls";

const I = { strokeWidth: 1.5 } as const;

const ACCENT_STORAGE_KEY = "songrate_minimal_switch_accent_v8";
const ACCENT_SWATCHES = [
  { id: "glacier", color: "#3E9E8B", zh: "冰川青绿", en: "Glacier Teal" },
  { id: "sakura", color: "#DC94AB", zh: "樱花粉", en: "Sakura Pink" },
  { id: "mint", color: "#B6EEE0", zh: "原浅薄荷绿", en: "Soft Mint" },
] as const;

function loadInitialAccent(): string {
  try {
    const saved = window.localStorage.getItem(ACCENT_STORAGE_KEY);
    if (saved && ACCENT_SWATCHES.some((s) => s.color === saved)) return saved;
  } catch {
    // ignore storage failures
  }
  return "#DC94AB";
}

function formatTime(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return "";
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function DashboardApp() {
  const [state, setState] = useState<LiveState | null>(null);
  const [liveInput, setLiveInput] = useState("");
  const [sessdata, setSessdata] = useState("");
  const [showSessdata, setShowSessdata] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [preferredPreviewPlatform, setPreferredPreviewPlatform] = useState<LivePlatform | null>(null);
  const [stageTab, setStageTab] = useState<StageTabMode>("chat");
  const [switchAccent, setSwitchAccent] = useState<string>(loadInitialAccent);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [copiedObs, setCopiedObs] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    void fetchState()
      .then((initial) => {
        setState(initial);
        const c = initial.settings.connections;
        if (c.bilibiliRoomId) setLiveInput(`https://live.bilibili.com/${c.bilibiliRoomId}`);
        else if (c.twitchChannel) setLiveInput(`https://www.twitch.tv/${c.twitchChannel}`);
        else if (c.douyinRoomId) setLiveInput(`https://live.douyin.com/${c.douyinRoomId}`);
        else if (c.tiktokUsername) setLiveInput(`https://www.tiktok.com/@${c.tiktokUsername}/live`);
      })
      .catch(() => undefined);
    return connectLive(setState);
  }, []);

  useEffect(() => {
    if (!advancedOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAdvancedOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [advancedOpen]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const lang: Language = state?.settings.language ?? "zh";
  const isZh = lang === "zh";

  useEffect(() => {
    document.documentElement.lang = htmlLang(lang);
    document.title = isZh ? "SongRate 极简版控制台" : "SongRate Minimal Dashboard";
  }, [lang, isZh]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((current) => (current === msg ? null : current));
    }, 2600);
  };

  const selectAccent = (color: string) => {
    setSwitchAccent(color);
    try {
      window.localStorage.setItem(ACCENT_STORAGE_KEY, color);
    } catch {
      // ignore storage failures
    }
  };

  const parsed = useMemo(() => parseLiveUrl(liveInput), [liveInput]);
  const shortLink = useMemo(() => detectShortLiveLink(liveInput), [liveInput]);
  const overlay = state?.settings.overlay;
  const origin = typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:8787";

  const obsUrl = useMemo(() => {
    if (!overlay) return `${origin}/overlay`;
    return buildOverlayUrl(overlay, origin, lang);
  }, [overlay, origin, lang]);

  const previewUrl = `/overlay?preview=minimal&lang=${lang}`;

  const updateOverlay = async (patch: Partial<OverlaySettings>) => {
    if (!state) return;
    const nextOverlay = { ...state.settings.overlay, ...patch };
    setState({ ...state, settings: { ...state.settings, overlay: nextOverlay } });
    await saveSettings({ overlay: patch });
  };

  const saveAdvanced = async (patch: Record<string, unknown>) => {
    await saveSettings(patch);
    try {
      setState(await fetchState());
    } catch {
      // Live socket updates will refresh the state.
    }
  };

  const downloadFile = (url: string, filename: string) => {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const importSettingsFile = async (file: File) => {
    try {
      const parsedFile = JSON.parse(await file.text()) as unknown;
      const res = await post("/api/settings/import", parsedFile);
      if (!res.ok) {
        showToast((isZh ? "导入失败：" : "Import failed: ") + (res.error || `HTTP ${res.status}`));
        return;
      }
      try {
        setState(await fetchState());
      } catch {
        // Live socket updates will refresh the state.
      }
      showToast(isZh ? "配置已导入" : "Settings imported");
    } catch {
      showToast(isZh ? "导入失败：文件不是有效的 JSON 配置" : "Import failed: not a valid JSON settings file");
    }
  };

  const setLanguage = async (next: Language) => {
    if (next === lang) return;
    if (state) setState({ ...state, settings: { ...state.settings, language: next } });
    await saveSettings({ language: next });
  };

  const handleConnect = async () => {
    if (shortLink) {
      setConnectError(shortLiveLinkHint(shortLink, isZh ? "zh" : "en"));
      return;
    }
    if (!parsed) {
      setConnectError(
        isZh
          ? "请输入有效的 B站 / 抖音 / Twitch / TikTok 直播间链接或房间号"
          : "Enter a valid Bilibili / Douyin / Twitch / TikTok live URL or room ID",
      );
      return;
    }
    setConnecting(true);
    setConnectError(null);
    const res = await post("/api/live/connect-url", {
      url: liveInput.trim(),
      ...(parsed.platform === "bilibili" && sessdata.trim() ? { bilibiliSessdata: sessdata.trim() } : {}),
    });
    setConnecting(false);
    if (!res.ok) {
      setConnectError(res.error || (isZh ? "连接失败" : "Connection failed"));
      return;
    }
    setPreferredPreviewPlatform(parsed.platform);
    showToast(
      isZh
        ? `已连接 ${PLATFORM_LABELS[parsed.platform].zh} · ${parsed.roomId}`
        : `Connected ${PLATFORM_LABELS[parsed.platform].en} · ${parsed.roomId}`,
    );
  };

  const handleDisconnect = async (platform?: string) => {
    await post("/api/live/disconnect", platform ? { platform } : {});
    showToast(isZh ? "已断开直播间连接" : "Disconnected live chat");
  };

  const triggerCopiedFeedback = () => {
    setCopiedObs(true);
    if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedObs(false);
      copiedTimerRef.current = null;
    }, 1400);
  };

  const copyObsUrl = async () => {
    try {
      await navigator.clipboard.writeText(obsUrl);
      triggerCopiedFeedback();
      showToast(isZh ? "已复制 OBS 链接（推荐画布 1920×1080）" : "Copied OBS URL (recommended 1920×1080)");
    } catch {
      triggerCopiedFeedback();
      showToast(obsUrl);
    }
  };

  const copyWebBridge = async () => {
    const script = buildWebBridgeUserscript(origin);
    try {
      await navigator.clipboard.writeText(script);
      showToast(isZh ? "已复制网页抓歌脚本（粘贴到 Tampermonkey 即可）" : "Copied web player bridge userscript");
    } catch {
      showToast(isZh ? "复制失败，请检查浏览器剪贴板权限" : "Clipboard copy failed");
    }
  };

  const handleResetPosition = async () => {
    try {
      window.localStorage.removeItem("songrate.overlay.modulePositions");
    } catch {
      // ignore
    }
    await updateOverlay({ modulePositions: EMPTY_MODULE_POSITIONS });
    showToast(isZh ? "已重置挂件默认位置" : "Reset overlay position to default");
  };

  const handleTransportHint = () => {
    showToast(
      isZh
        ? "请在音乐播放器中控制播放，SongRate 会自动同步状态"
        : "Control playback in your music player — SongRate syncs automatically",
    );
  };

  const activeAdapters = (state?.adapters ?? []).filter((a) => a.status !== "disconnected");
  const primaryAdapter = activeAdapters[0] ?? null;
  const recentMessages = (state?.recentMessages ?? []).slice(-4).reverse();
  const track = state?.playback.track ?? null;
  const musicReady = Boolean(track && state?.playback.state !== "none");
  const isPlaying = state?.playback.state === "playing";
  const railStyle = overlay?.ratingStyle === "line-glass" ? "line-glass" : "line-bare";
  const indicator = overlay?.ratingIndicator === "rocket" ? "rocket" : "dot";
  const previewSource = resolveConnectedPreview(
    state?.adapters ?? [],
    state?.settings.connections,
    typeof window !== "undefined" ? window.location.hostname : "127.0.0.1",
    preferredPreviewPlatform,
  );

  return (
    <Theme
      appearance="dark"
      grayColor="slate"
      radius="medium"
      scaling="95%"
      accentColor="teal"
      className="app edition-minimal"
      style={{ ["--accent-track" as string]: switchAccent }}
    >
      <header className="topbar">
        <div className="tb-left">
          <div className="brand-mark">SR</div>
          <span className="brand-name">SongRate</span>
          <Badge variant="soft" color="gray" radius="full" className="ed-badge">
            {isZh ? "极简版" : "Minimal"}
          </Badge>
          {state?.demoMode && (
            <Badge variant="solid" radius="full" className="demo-badge">
              DEMO
            </Badge>
          )}
          <Separator orientation="vertical" size="1" className="tb-sep" />
          <Button variant="ghost" color="gray" size="2" className="status status-room">
            {primaryAdapter?.status === "connected" && <span className="dot on" />}
            <Radio size={15} {...I} />
            <span className="status-text">
              {primaryAdapter ? (
                <>
                  {primaryAdapter.label} <span className="mono">{primaryAdapter.detail}</span>
                </>
              ) : isZh ? (
                "未连接直播间"
              ) : (
                "Not connected"
              )}
            </span>
          </Button>
          <Button
            variant="ghost"
            color="gray"
            size="2"
            className="status status-music"
            title={isZh ? "点击重新检测音乐" : "Click to re-detect music"}
            onClick={() => void post("/api/music/redetect")}
          >
            <Music2 size={15} {...I} />
            <span className="status-track">
              {track
                ? `${isZh ? "音乐" : "Music"} · ${track.title}${track.artist ? ` · ${track.artist}` : ""}`
                : isZh
                  ? "音乐 · 自动侦听中"
                  : "Music · Listening"}
            </span>
            <span className="icon-inline" aria-hidden="true">
              <RefreshCw size={13} {...I} />
            </span>
          </Button>
        </div>

        <div className="tb-right">
          <DashboardHelp
            lang={lang}
            ready={state !== null}
            obsUrl={obsUrl}
            origin={origin}
            rating={state?.settings.rating}
            idleReturnSec={overlay?.ratingIdleReturnSec ?? 7}
          />
          <SegmentedControl.Root
            value={lang}
            onValueChange={(v) => void setLanguage(v === "en" ? "en" : "zh")}
            size="1"
            className="lang"
            aria-label="Language / 语言"
          >
            <SegmentedControl.Item value="zh">中</SegmentedControl.Item>
            <SegmentedControl.Item value="en">EN</SegmentedControl.Item>
          </SegmentedControl.Root>
          <Button
            variant="solid"
            size="2"
            className={copiedObs ? "cta is-copied" : "cta"}
            onClick={() => void copyObsUrl()}
          >
            {copiedObs ? <Check size={15} {...I} /> : <Copy size={15} {...I} />}
            {copiedObs ? (isZh ? "已复制" : "Copied") : isZh ? "一键复制 OBS 链接" : "Copy OBS URL"}
          </Button>
        </div>
      </header>

      <div className="body">
        <main className="main">
          <LivePreviewStage
            lang={lang}
            previewUrl={previewUrl}
            source={previewSource}
            stageTab={stageTab}
            isPlaying={isPlaying}
            onResetPosition={() => void handleResetPosition()}
            onTransportHint={handleTransportHint}
            onTabChange={setStageTab}
          />

          <div className="bottom single">
            <div className="panel feed-panel">
              <div className="panel-head">
                <SegmentedControl.Root
                  value={stageTab}
                  onValueChange={(v) => setStageTab(v as StageTabMode)}
                  size="1"
                  className="seg"
                >
                  <SegmentedControl.Item value="chat">{isZh ? "弹幕流水" : "Chat Feed"}</SegmentedControl.Item>
                  <SegmentedControl.Item value="room">{isZh ? "直播间画面" : "Live Stream"}</SegmentedControl.Item>
                  <SegmentedControl.Item value="obs">{isZh ? "电脑 / OBS 画面" : "Desktop / OBS"}</SegmentedControl.Item>
                </SegmentedControl.Root>
                <span className="panel-meta">
                  <i className="dot on" />
                  {state?.lastChatReceivedAt
                    ? isZh ? "已收到弹幕" : "Receiving chat"
                    : isZh ? "发条「9」即可验证通路" : "Send '9' in chat to verify"}
                </span>
              </div>

              <div className="feed">
                {stageTab === "room" && previewSource.kind === "none" ? (
                  <div className="feed-empty">
                    <span>
                      {isZh
                        ? "连接直播间后，这里会自动切换到对应平台的直播间画面（B站 / Twitch 直接内嵌）。"
                        : "Connect a live room to display the live stream backdrop (Bilibili / Twitch embed directly)."}
                    </span>
                  </div>
                ) : recentMessages.length === 0 ? (
                  <div className="feed-empty">
                    <span>
                      {isZh
                        ? "连接直播间后，观众发送的弹幕或 1–10 分数会实时显示在这里。"
                        : "Connect a live room and send any message or 1–10 score to verify the live feed."}
                    </span>
                  </div>
                ) : (
                  recentMessages.map((msg) => (
                    <div key={msg.id} className="fr">
                      <span className="fr-p">{msg.platform}</span>
                      <span className="fr-u">{msg.username}</span>
                      <span className="fr-c">{msg.message}</span>
                      <span className={`mono fr-s ${msg.parsedScore !== null && !msg.accepted ? "skip" : ""}`}>
                        {msg.parsedScore !== null
                          ? msg.accepted
                            ? String(msg.parsedScore)
                            : msg.reason || "—"
                          : "—"}
                      </span>
                      <span className="mono fr-t">{formatTime(msg.timestamp)}</span>
                    </div>
                  ))
                )}
              </div>

              <div className="panel-foot">
                {isZh
                  ? "开播前在直播间发个「1」或「测试」，这里 1 秒内出现即表示弹幕通路正常"
                  : "Send '1' or 'test' in your live room before going live — it should appear here within 1 second."}
              </div>
            </div>
          </div>
        </main>

        <aside className="inspector">
          <MinimalConnectCards
            isZh={isZh}
            lang={lang}
            state={state}
            primaryAdapter={primaryAdapter}
            parsed={parsed}
            liveInput={liveInput}
            setLiveInput={setLiveInput}
            setConnectError={setConnectError}
            connecting={connecting}
            connectError={connectError}
            showSessdata={showSessdata}
            setShowSessdata={setShowSessdata}
            sessdata={sessdata}
            setSessdata={setSessdata}
            musicReady={musicReady}
            track={track}
            handleConnect={handleConnect}
            handleDisconnect={handleDisconnect}
            onRedetect={() => void post("/api/music/redetect")}
            copyWebBridge={copyWebBridge}
          />

          {overlay && (
            <section className="section">
              <div className="section-head">
                <h3 className="section-title">{isZh ? "融合挂件" : "Unified Widget"}</h3>
                <span className="section-meta">{isZh ? "即时生效" : "Instant"}</span>
              </div>
              <div className="group">
                <SwitchRow
                  label={isZh ? "投票气泡" : "Vote Bubbles"}
                  hint={isZh ? "观众打分时从挂件上方轻盈浮出" : "Float score bubbles on incoming votes"}
                  checked={overlay.showTicker}
                  onChange={(v) => void updateOverlay({ showTicker: v })}
                />
                <SwitchRow
                  label={isZh ? "专辑封面" : "Album Cover"}
                  checked={overlay.showCover}
                  onChange={(v) => void updateOverlay({ showCover: v })}
                />
                <SwitchRow
                  label={isZh ? "旋转专辑封面" : "Spinning Album Cover"}
                  sub
                  checked={overlay.coverSpin}
                  onChange={(v) => void updateOverlay({ coverSpin: v })}
                />
                <SwitchRow
                  label={isZh ? "同步歌词" : "Synced Lyrics"}
                  checked={overlay.showLyrics}
                  onChange={(v) => void updateOverlay({ showLyrics: v })}
                />
                <SwitchRow
                  label={isZh ? "歌名与歌手" : "Song Title & Artist"}
                  checked={overlay.showTitle}
                  onChange={(v) => void updateOverlay({ showTitle: v })}
                />
                <SwitchRow
                  label={isZh ? "亮场兜底" : "Bright-scene fallback"}
                  hint={isZh ? "只压暗挂件本身，不改已保存的透明度" : "Darkens only the widget; saved opacity stays unchanged"}
                  checked={overlay.brightSceneFallback === true}
                  onChange={(v) => void updateOverlay({ brightSceneFallback: v })}
                />
                <div className="row seg-row">
                  <span className="row-label sub-label">{isZh ? "进度 / 评分指示器" : "Rail Indicator"}</span>
                  <SegmentedControl.Root
                    value={indicator}
                    onValueChange={(v) => void updateOverlay({ ratingIndicator: v === "rocket" ? "rocket" : "dot" })}
                    size="1"
                    className="seg"
                  >
                    <SegmentedControl.Item value="dot">{isZh ? "纯白发光小球" : "White Dot"}</SegmentedControl.Item>
                    <SegmentedControl.Item value="rocket">{isZh ? "横向小火箭" : "Rocket"}</SegmentedControl.Item>
                  </SegmentedControl.Root>
                </div>
                <div className="row seg-row">
                  <span className="row-label sub-label">{isZh ? "单轨轨道风格" : "Rail Style"}</span>
                  <SegmentedControl.Root
                    value={railStyle}
                    onValueChange={(v) => void updateOverlay({ ratingStyle: v === "line-glass" ? "line-glass" : "line-bare" })}
                    size="1"
                    className="seg"
                  >
                    <SegmentedControl.Item value="line-bare">{isZh ? "纯净浮光线" : "Bare Line"}</SegmentedControl.Item>
                    <SegmentedControl.Item value="line-glass">{isZh ? "玻璃微胶囊" : "Glass Pill"}</SegmentedControl.Item>
                  </SegmentedControl.Root>
                </div>
              </div>
            </section>
          )}

          {state && (
            <div className="mini-advanced">
              <button
                type="button"
                className="more-link"
                aria-haspopup="dialog"
                aria-expanded={advancedOpen}
                onClick={() => setAdvancedOpen(true)}
              >
                <span>{isZh ? "高级选项" : "Advanced options"}</span>
                <ChevronRight size={14} {...I} />
              </button>
            </div>
          )}

          <div className="swatch-note">
            <span>{isZh ? "开关配色" : "Switch Accent"}</span>
            <span className="swatches" role="group" aria-label={isZh ? "开关配色" : "Switch Accent"}>
              {ACCENT_SWATCHES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  className={`swatch-btn ${switchAccent === sw.color ? "is-active" : ""}`}
                  style={{ background: sw.color }}
                  title={isZh ? sw.zh : sw.en}
                  aria-label={isZh ? sw.zh : sw.en}
                  aria-pressed={switchAccent === sw.color}
                  onClick={() => selectAccent(sw.color)}
                />
              ))}
            </span>
          </div>
        </aside>
      </div>

      {state && advancedOpen && (
        <div
          className="v8-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAdvancedOpen(false);
          }}
        >
          <div
            className="v8-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={isZh ? "高级选项" : "Advanced options"}
          >
            <div className="v8-drawer-head">
              <div>
                <h2 className="v8-drawer-title">{isZh ? "高级选项" : "Advanced options"}</h2>
                <p className="v8-drawer-sub">
                  {isZh ? "识别策略、防误触规则、风控凭据与配置备份" : "Detection, anti-misclick scoring, credentials & backup"}
                </p>
              </div>
              <button
                type="button"
                className="v8-drawer-close"
                aria-label={isZh ? "关闭高级选项" : "Close advanced options"}
                onClick={() => setAdvancedOpen(false)}
              >
                <X size={15} {...I} />
              </button>
            </div>

            <div className="v8-drawer-body">
              <MinimalAdvancedOptions
                isZh={isZh}
                state={state}
                saveAdvanced={saveAdvanced}
                onSessdataSaved={() => {
                  setSessdata("");
                  showToast(isZh ? "已保存 B 站 SESSDATA" : "Saved Bilibili SESSDATA");
                }}
                downloadFile={downloadFile}
                importSettingsFile={importSettingsFile}
              />
            </div>

            <div className="v8-drawer-foot">
              <Button variant="solid" size="2" className="cta" onClick={() => setAdvancedOpen(false)}>
                {isZh ? "完成" : "Done"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="mini-toast" role="status">
          {toast}
        </div>
      )}
    </Theme>
  );
}
