import { useEffect, useMemo, useRef, useState } from "react";
import { htmlLang } from "../../shared/language";
import { detectShortLiveLink, parseLiveUrl, shortLiveLinkHint, type LivePlatform } from "../../shared/liveUrlParser";
import { buildOverlayUrl } from "../../shared/overlayUrl";
import type { Language, LiveState, OverlaySettings } from "../../shared/types";
import { buildWebBridgeUserscript } from "../../shared/webBridgeScript";
import { connectLive, fetchState, post, saveSettings } from "../shared/api";
import { DashboardHelp } from "./DashboardHelp";
import { LivePreviewStage } from "./LivePreviewStage";
import { resolveConnectedPreview } from "../../shared/livePreview";

function PlatformIcon({ platform }: { platform: LivePlatform }) {
  if (platform === "bilibili") {
    return (
      <svg className="plat-svg plat-bilibili" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <rect x="1.5" y="4" width="13" height="9.5" rx="2.4" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M5 1.8L6.8 3.8M11 1.8L9.2 3.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx="5.8" cy="8.7" r="1.1" fill="currentColor" />
        <circle cx="10.2" cy="8.7" r="1.1" fill="currentColor" />
      </svg>
    );
  }
  if (platform === "twitch") {
    return (
      <svg className="plat-svg plat-twitch" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d="M2.5 2h11v7.5l-3 3H8l-2 2v-2H2.5V2z" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round" />
        <path d="M6.8 5.2v3M10.2 5.2v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (platform === "douyin") {
    return (
      <svg className="plat-svg plat-douyin" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d="M9.6 2.2v7.6a2.6 2.6 0 1 1-1.8-2.48" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M9.6 2.4c.7 1.4 1.9 2.3 3.4 2.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg className="plat-svg plat-tiktok" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M9.4 2v7.8a2.5 2.5 0 1 1-1.7-2.36" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9.4 2.3c.65 1.35 1.85 2.2 3.3 2.4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

const PLATFORM_LABELS: Record<LivePlatform, { zh: string; en: string }> = {
  bilibili: { zh: "B站", en: "Bilibili" },
  twitch: { zh: "Twitch", en: "Twitch" },
  douyin: { zh: "抖音", en: "Douyin" },
  tiktok: { zh: "TikTok", en: "TikTok" },
};

function SwitchRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="mini-switch-row">
      <span className="mini-switch-copy">
        <span className="mini-switch-label">{label}</span>
        {hint && <span className="mini-switch-hint">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className={`mini-switch ${checked ? "is-on" : ""}`}
        onClick={() => onChange(!checked)}
      >
        <span className="mini-switch-thumb" />
      </button>
    </label>
  );
}

export function DashboardApp() {
  const [state, setState] = useState<LiveState | null>(null);
  const [liveInput, setLiveInput] = useState("");
  const [sessdata, setSessdata] = useState("");
  const [showSessdata, setShowSessdata] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [advancedSessdata, setAdvancedSessdata] = useState("");
  const [preferredPreviewPlatform, setPreferredPreviewPlatform] = useState<LivePlatform | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void fetchState().then((initial) => {
      setState(initial);
      const c = initial.settings.connections;
      if (c.bilibiliRoomId) setLiveInput(`https://live.bilibili.com/${c.bilibiliRoomId}`);
      else if (c.twitchChannel) setLiveInput(`https://www.twitch.tv/${c.twitchChannel}`);
      else if (c.douyinRoomId) setLiveInput(`https://live.douyin.com/${c.douyinRoomId}`);
      else if (c.tiktokUsername) setLiveInput(`https://www.tiktok.com/@${c.tiktokUsername}/live`);
    }).catch(() => undefined);
    return connectLive(setState);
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

  const toggleLanguage = async () => {
    const next: Language = isZh ? "en" : "zh";
    if (state) setState({ ...state, settings: { ...state.settings, language: next } });
    await saveSettings({ language: next });
  };

  const handleConnect = async () => {
    if (shortLink) {
      setConnectError(shortLiveLinkHint(shortLink, isZh ? "zh" : "en"));
      return;
    }
    if (!parsed) {
      setConnectError(isZh ? "请输入有效的 B站 / 抖音 / Twitch / TikTok 直播间链接或房间号" : "Enter a valid Bilibili / Douyin / Twitch / TikTok live URL or room ID");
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

  const copyObsUrl = async () => {
    try {
      await navigator.clipboard.writeText(obsUrl);
      showToast(isZh ? "已复制 OBS 链接（推荐画布 1920×1080）" : "Copied OBS URL (recommended 1920×1080)");
    } catch {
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

  const activeAdapters = (state?.adapters ?? []).filter((a) => a.status !== "disconnected");
  const primaryAdapter = activeAdapters[0] ?? null;
  const isChatAlive = Boolean(
    primaryAdapter?.status === "connected" ||
      (state?.lastChatReceivedAt && Date.now() - state.lastChatReceivedAt < 60_000),
  );
  const recentMessages = (state?.recentMessages ?? []).slice(-5).reverse();
  const track = state?.playback.track ?? null;
  const musicReady = Boolean(track && state?.playback.state !== "none");
  const railStyle = overlay?.ratingStyle === "line-glass" ? "line-glass" : "line-bare";
  const indicator = overlay?.ratingIndicator === "rocket" ? "rocket" : "dot";

  return (
    <div className="mini-dash">
      <header className="mini-topbar">
        <div className="mini-brand">
          <span className="mini-logo-dot" />
          <span className="mini-brand-name">SongRate</span>
          <span className="mini-edition-pill">{isZh ? "极简版" : "Minimal"}</span>
          {state?.demoMode && <span className="mini-demo-pill">DEMO</span>}
        </div>

        <div className="mini-top-status">
          <span className={`mini-top-pill ${primaryAdapter?.status === "connected" ? "is-live" : ""}`}>
            <i />
            {primaryAdapter ? (
              <>
                <b>{primaryAdapter.label}</b>
                <span className="mini-top-pill-sub">{primaryAdapter.detail}</span>
              </>
            ) : (
              <span>{isZh ? "未连接直播间" : "Not connected"}</span>
            )}
          </span>
          <span className={`mini-top-pill ${musicReady ? "is-live" : ""}`}>
            <i />
            <b>{isZh ? "音乐" : "Music"}</b>
            <span className="mini-top-pill-sub">
              {track ? `${track.title}${track.artist ? ` · ${track.artist}` : ""}` : musicReady ? (isZh ? "已自动连接" : "Auto-connected") : (isZh ? "自动监听中" : "Listening…")}
            </span>
            <button
              type="button"
              className="mini-top-redetect"
              title={isZh ? "重新检测" : "Detect again"}
              aria-label={isZh ? "重新检测音乐" : "Detect music again"}
              onClick={() => void post("/api/music/redetect")}
            >
              ↻
            </button>
          </span>
        </div>

        <div className="mini-top-actions">
          <DashboardHelp
            lang={lang}
            ready={state !== null}
            obsUrl={obsUrl}
            origin={origin}
            rating={state?.settings.rating}
            idleReturnSec={overlay?.ratingIdleReturnSec ?? 7}
          />
          <div className="mini-lang-seg" role="group" aria-label="Language / 语言">
            <button
              type="button"
              className={isZh ? "is-active" : ""}
              aria-pressed={isZh}
              onClick={() => { if (!isZh) void toggleLanguage(); }}
            >
              中
            </button>
            <button
              type="button"
              className={!isZh ? "is-active" : ""}
              aria-pressed={!isZh}
              onClick={() => { if (isZh) void toggleLanguage(); }}
            >
              EN
            </button>
          </div>
          <button type="button" className="mini-btn-primary" onClick={copyObsUrl}>
            {isZh ? "一键复制 OBS 链接" : "Copy OBS URL"}
          </button>
        </div>
      </header>

      <main className="mini-grid">
        {/* Left: Live 16:9 Preview + 3-Second Self-Check */}
        <section className="mini-col-left">
          <LivePreviewStage
            lang={lang}
            previewUrl={previewUrl}
            source={resolveConnectedPreview(
              state?.adapters ?? [],
              state?.settings.connections,
              typeof window !== "undefined" ? window.location.hostname : "127.0.0.1",
              preferredPreviewPlatform,
            )}
          />

          <div className="mini-card mini-feed-card">
            <div className="mini-card-head">
              <span className="mini-card-title">
                <span className={`mini-pulse-dot ${isChatAlive ? "is-live" : ""}`} />
                {isZh ? "3 秒开播自检 · 最近弹幕流水" : "3-Second Live Check · Recent Chat"}
              </span>
              <span className="mini-subtle-tag">
                {state?.lastChatReceivedAt
                  ? isZh
                    ? "已收到弹幕"
                    : "Receiving"
                  : isZh
                    ? "发条「1」即可验证通路"
                    : "Send '1' in chat to verify"}
              </span>
            </div>

            {recentMessages.length === 0 ? (
              <div className="mini-feed-empty">
                {isZh
                  ? "连接直播间后，随便发一条弹幕或 1–10 分数，这里会立刻显示。"
                  : "Connect a live room and send any message or 1–10 score to confirm live flow."}
              </div>
            ) : (
              <ul className="mini-feed-list">
                {recentMessages.map((msg) => (
                  <li key={msg.id} className="mini-feed-item">
                    <span className="mini-feed-plat">{msg.platform}</span>
                    <span className="mini-feed-user">{msg.username}</span>
                    <span className="mini-feed-text">{msg.message}</span>
                    {msg.parsedScore !== null && (
                      <span className={`mini-feed-score ${msg.accepted ? "ok" : "skip"}`}>
                        {msg.accepted ? `+${msg.parsedScore}` : msg.reason}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Right: Single-Input Connect + Auto Music + 6 Clean Toggles */}
        <section className="mini-col-right">
          {/* 1. Single Auto-Detect Live URL Input */}
          <div className="mini-card">
            <div className="mini-card-head">
              <span className="mini-card-title">{isZh ? "直播间一键直连" : "Live Room Connect"}</span>
              {primaryAdapter && (
                <button
                  type="button"
                  className="mini-link-btn"
                  onClick={() => handleDisconnect(primaryAdapter.id)}
                >
                  {isZh ? "断开" : "Disconnect"}
                </button>
              )}
            </div>

            <div className="mini-url-bar">
              <div className={`mini-url-input-wrap ${parsed ? "has-badge" : ""}`}>
                <span className={`mini-plat-badge ${parsed ? "is-visible" : ""}`}>
                  {parsed && (
                    <>
                      <PlatformIcon platform={parsed.platform} />
                      <span>{PLATFORM_LABELS[parsed.platform][lang]}</span>
                    </>
                  )}
                </span>
                <input
                  type="text"
                  className="mini-url-input"
                  value={liveInput}
                  onChange={(e) => {
                    setLiveInput(e.target.value);
                    setConnectError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleConnect();
                  }}
                  placeholder={
                    isZh
                      ? "粘贴任意直播间链接（B站 / 抖音 / Twitch / TikTok）"
                      : "Paste any live URL (Bilibili / Douyin / Twitch / TikTok)"
                  }
                  aria-label={isZh ? "直播间链接" : "Live room URL"}
                />
              </div>
              <button
                type="button"
                className="mini-btn-primary mini-connect-btn"
                disabled={connecting || !liveInput.trim()}
                onClick={handleConnect}
              >
                {connecting
                  ? (isZh ? "连接中…" : "Connecting…")
                  : connectError
                    ? (isZh ? "立即重试" : "Retry now")
                    : (isZh ? "连接" : "Connect")}
              </button>
            </div>

            {parsed?.platform === "bilibili" && (
              <div className="mini-bili-extra">
                <button
                  type="button"
                  className="mini-link-btn"
                  onClick={() => setShowSessdata((v) => !v)}
                >
                  {showSessdata
                    ? isZh ? "收起 B站 SESSDATA（可选）" : "Hide Bilibili SESSDATA (optional)"
                    : isZh ? "可选：填写 B站 SESSDATA 防止匿名脱敏" : "Optional: Bilibili SESSDATA"}
                </button>
                {showSessdata && (
                  <input
                    type="password"
                    className="mini-sub-input"
                    value={sessdata}
                    onChange={(e) => setSessdata(e.target.value)}
                    placeholder="SESSDATA"
                  />
                )}
              </div>
            )}

            {connectError && <div className="mini-error-line">{connectError}</div>}

            {primaryAdapter && (
              <div className="mini-status-line">
                <span className={`mini-status-dot status-${primaryAdapter.status}`} />
                <span className="mini-status-text">
                  {primaryAdapter.label} · {primaryAdapter.detail}
                  {primaryAdapter.diagnostics && (
                    <>
                      {" · "}
                      {isZh
                        ? `收包 ${primaryAdapter.diagnostics.packetsReceived} / 弹幕 ${primaryAdapter.diagnostics.danmuCount}`
                        : `pkts ${primaryAdapter.diagnostics.packetsReceived} / msgs ${primaryAdapter.diagnostics.danmuCount}`}
                    </>
                  )}
                </span>
              </div>
            )}
          </div>

          {/* 2. Auto-Only Music Connection */}
          <div className="mini-card">
            <div className="mini-card-head">
              <span className="mini-card-title">{isZh ? "音乐自动识别" : "Auto Music Detection"}</span>
              <span className={`mini-music-pill ${musicReady ? "is-ready" : ""}`}>
                ● {musicReady
                  ? isZh ? "已自动连接" : "Auto-connected"
                  : isZh ? "自动监听中" : "Listening…"}
              </span>
            </div>

            <div className="mini-music-row">
              <div className="mini-music-track">
                {track ? (
                  <>
                    <div className="mini-music-title">{track.title}</div>
                    <div className="mini-music-artist">
                      {track.artist || (isZh ? "未知歌手" : "Unknown Artist")}
                      {state?.playback.lyric.hasLyric
                        ? isZh ? " · 已匹配同步歌词" : " · Synced lyrics"
                        : ""}
                    </div>
                  </>
                ) : (
                  <div className="mini-music-empty">
                    {isZh
                      ? "直接用网易云 / QQ 音乐 / Spotify 放歌即可自动抓取，无需任何配置。"
                      : "Play music in NetEase / QQ Music / Spotify — detected automatically."}
                  </div>
                )}
              </div>
              <button type="button" className="mini-btn-ghost" onClick={() => void post("/api/music/redetect")}>
                {isZh ? "重新检测" : "Detect again"}
              </button>
              <button type="button" className="mini-btn-ghost mini-bridge-btn" onClick={copyWebBridge}>
                {isZh ? "复制网页抓歌脚本（QQ / 网易云网页版）" : "Copy Web Player Script"}
              </button>
            </div>
          </div>

          {/* 3. All 6 Clean Toggles */}
          {overlay && (
            <div className="mini-card mini-toggles-card">
              <div className="mini-card-head">
                <span className="mini-card-title">{isZh ? "融合挂件开关" : "Unified Widget Toggles"}</span>
                <span className="mini-subtle-tag">{isZh ? "即时生效" : "Instant"}</span>
              </div>

              <div className="mini-toggle-group">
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
                  checked={overlay.coverSpin}
                  onChange={(v) => void updateOverlay({ coverSpin: v })}
                />
                <SwitchRow
                  label={isZh ? "同步歌词" : "Synced Lyrics"}
                  hint={isZh ? "无歌词时自动收起，不留空白" : "Auto-hides cleanly when no lyric is found"}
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
              </div>

              <div className="mini-seg-block">
                <span className="mini-seg-label">{isZh ? "进度 / 评分指示器" : "Rail Indicator"}</span>
                <div className="mini-seg">
                  <button
                    type="button"
                    className={`mini-seg-btn ${indicator === "dot" ? "is-active" : ""}`}
                    onClick={() => void updateOverlay({ ratingIndicator: "dot" })}
                  >
                    {isZh ? "纯白发光小球" : "White Dot"}
                  </button>
                  <button
                    type="button"
                    className={`mini-seg-btn ${indicator === "rocket" ? "is-active" : ""}`}
                    onClick={() => void updateOverlay({ ratingIndicator: "rocket" })}
                  >
                    {isZh ? "横向小火箭" : "Horizontal Rocket"}
                  </button>
                </div>
              </div>

              <div className="mini-seg-block">
                <span className="mini-seg-label">{isZh ? "单线轨道风格" : "Rail Style"}</span>
                <div className="mini-seg">
                  <button
                    type="button"
                    className={`mini-seg-btn ${railStyle === "line-bare" ? "is-active" : ""}`}
                    onClick={() => void updateOverlay({ ratingStyle: "line-bare" })}
                  >
                    {isZh ? "纯净浮光线" : "Bare Floating"}
                  </button>
                  <button
                    type="button"
                    className={`mini-seg-btn ${railStyle === "line-glass" ? "is-active" : ""}`}
                    onClick={() => void updateOverlay({ ratingStyle: "line-glass" })}
                  >
                    {isZh ? "玻璃微胶囊" : "Glass Micro-Capsule"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 4. Subtle collapsed advanced options */}
          {state && (
            <details className="mini-advanced">
              <summary className="mini-advanced-summary">{isZh ? "高级选项" : "Advanced options"}</summary>
              <div className="mini-advanced-body">
                <SwitchRow
                  label={isZh ? "忽略浏览器视频（仅识别音乐软件）" : "Ignore browser videos (music apps only)"}
                  hint={
                    isZh
                      ? "默认开启：优先识别网易云 / QQ 音乐 / Spotify 等音乐软件，不被浏览器视频抢走"
                      : "On by default: prefer NetEase / QQ Music / Spotify over browser video sessions"
                  }
                  checked={state.settings.connections.smtcIgnoreBrowsers !== false}
                  onChange={(v) => void saveAdvanced({ connections: { smtcIgnoreBrowsers: v } })}
                />
                <SwitchRow
                  label={isZh ? "防误触前缀打分" : "Prefix-only scoring"}
                  hint={
                    isZh
                      ? "开启后只有「#8」「8分」「评分8」「打分8.5」才算打分，聊天里的纯数字不计入"
                      : "When on, only #8, 8分, 评分8 or 打分8.5 count; bare chat numbers are ignored"
                  }
                  checked={state.settings.rating.scoreTriggerMode === "prefix"}
                  onChange={(v) => void saveAdvanced({ rating: { scoreTriggerMode: v ? "prefix" : "any-number" } })}
                />
                <label className="mini-advanced-field">
                  <span className="mini-switch-label">
                    {isZh ? "切歌防串分冷却（秒，0 = 关闭）" : "Track-switch cooldown (seconds, 0 = off)"}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={15}
                    step={1}
                    value={state.settings.rating.switchCooldownSec ?? 5}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      if (Number.isFinite(next)) {
                        void saveAdvanced({ rating: { switchCooldownSec: Math.min(15, Math.max(0, Math.round(next))) } });
                      }
                    }}
                  />
                  <span className="mini-switch-hint">
                    {isZh
                      ? "新歌开始后的前几秒不收打分，避免直播延迟让上一首歌的票串到新歌。手动开始评分不受影响。"
                      : "Votes in the first seconds after a new song starts are ignored, so delayed votes for the previous song do not bleed in. Manual start is not affected."}
                  </span>
                </label>
                <label className="mini-advanced-field">
                  <span className="mini-switch-label">
                    {isZh ? "可选 B 站 SESSDATA（风控时补填）" : "Optional Bilibili SESSDATA (for risk control)"}
                  </span>
                  <span className="mini-advanced-sess">
                    <input
                      type="password"
                      className="mini-sub-input"
                      value={advancedSessdata}
                      onChange={(e) => setAdvancedSessdata(e.target.value)}
                      placeholder={
                        state.settings.connections.bilibiliSessdata
                          ? isZh ? "已保存（输入新值可替换）" : "Saved (type to replace)"
                          : "SESSDATA"
                      }
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      className="mini-btn-ghost"
                      disabled={!advancedSessdata.trim()}
                      onClick={() => {
                        void saveAdvanced({ connections: { bilibiliSessdata: advancedSessdata.trim() } }).then(() => {
                          setAdvancedSessdata("");
                          setSessdata("");
                        });
                      }}
                    >
                      {isZh ? "保存" : "Save"}
                    </button>
                  </span>
                </label>
                <div className="mini-advanced-backup">
                  <span className="mini-switch-label">{isZh ? "配置备份与本场歌单" : "Settings backup & session songs"}</span>
                  <div className="mini-advanced-backup-actions">
                    <button type="button" className="mini-btn-ghost" onClick={() => downloadFile("/api/settings/export", "songrate-minimal-settings.json")}>
                      {isZh ? "导出配置" : "Export settings"}
                    </button>
                    <button type="button" className="mini-btn-ghost" onClick={() => importInputRef.current?.click()}>
                      {isZh ? "导入配置" : "Import settings"}
                    </button>
                    <button type="button" className="mini-btn-ghost" onClick={() => downloadFile("/api/session/export.csv", "songrate-session-songs.csv")}>
                      {isZh ? "导出歌单 CSV" : "Export songs CSV"}
                    </button>
                    <input
                      ref={importInputRef}
                      type="file"
                      accept="application/json,.json"
                      hidden
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void importSettingsFile(file);
                      }}
                    />
                  </div>
                  <span className="mini-switch-hint">
                    {isZh
                      ? "导出的配置不含 B 站 SESSDATA 和 TikTok Key；导入时也会忽略这两项，已保存的凭据保持不变。"
                      : "Exported settings never include Bilibili SESSDATA or the TikTok key; imports ignore them and keep saved credentials."}
                  </span>
                </div>
              </div>
            </details>
          )}
        </section>
      </main>

      {toast && <div className="mini-toast" role="status">{toast}</div>}
    </div>
  );
}
