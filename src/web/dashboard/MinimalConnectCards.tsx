import type { LivePlatform } from "../../shared/liveUrlParser";
import type { Language, LiveState } from "../../shared/types";
import { PLATFORM_LABELS, PlatformIcon } from "./MinimalControls";

interface MinimalConnectCardsProps {
  isZh: boolean;
  lang: Language;
  state: LiveState | null;
  primaryAdapter: LiveState["adapters"][number] | null | undefined;
  parsed: { platform: LivePlatform } | null;
  liveInput: string;
  setLiveInput: (value: string) => void;
  setConnectError: (value: string | null) => void;
  connecting: boolean;
  connectError: string | null;
  showSessdata: boolean;
  setShowSessdata: (updater: (v: boolean) => boolean) => void;
  sessdata: string;
  setSessdata: (value: string) => void;
  musicReady: boolean;
  track: LiveState["playback"]["track"];
  handleConnect: () => Promise<void>;
  handleDisconnect: (platform?: string) => Promise<void>;
  onRedetect: () => void;
  copyWebBridge: () => Promise<void>;
}

export function MinimalConnectCards({
  isZh,
  lang,
  state,
  primaryAdapter,
  parsed,
  liveInput,
  setLiveInput,
  setConnectError,
  connecting,
  connectError,
  showSessdata,
  setShowSessdata,
  sessdata,
  setSessdata,
  musicReady,
  track,
  handleConnect,
  handleDisconnect,
  onRedetect,
  copyWebBridge,
}: MinimalConnectCardsProps) {
  return (
    <>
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
              <button type="button" className="mini-btn-ghost" onClick={onRedetect}>
                {isZh ? "重新检测" : "Detect again"}
              </button>
              <button type="button" className="mini-btn-ghost mini-bridge-btn" onClick={copyWebBridge}>
                {isZh ? "复制网页抓歌脚本（QQ / 网易云网页版）" : "Copy Web Player Script"}
              </button>
            </div>
          </div>
    </>
  );
}
