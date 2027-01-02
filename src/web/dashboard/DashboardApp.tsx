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
import { PLATFORM_LABELS, SwitchRow } from "./MinimalControls";
import { MinimalConnectCards } from "./MinimalConnectCards";
import { MinimalAdvancedOptions } from "./MinimalAdvancedOptions";

export function DashboardApp() {
  const [state, setState] = useState<LiveState | null>(null);
  const [liveInput, setLiveInput] = useState("");
  const [sessdata, setSessdata] = useState("");
  const [showSessdata, setShowSessdata] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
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
              <MinimalAdvancedOptions
                isZh={isZh}
                state={state}
                saveAdvanced={saveAdvanced}
                onSessdataSaved={() => setSessdata("")}
                downloadFile={downloadFile}
                importSettingsFile={importSettingsFile}
              />
            </details>
          )}
        </section>
      </main>

      {toast && <div className="mini-toast" role="status">{toast}</div>}
    </div>
  );
}

