import { Button, TextField } from "@radix-ui/themes";
import { FileCode2, Link2, RefreshCw } from "lucide-react";
import type { LivePlatform } from "../../shared/liveUrlParser";
import type { Language, LiveState } from "../../shared/types";
import { PlatformIcon } from "./MinimalControls";

const I = { strokeWidth: 1.5 } as const;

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
      <section className="section">
        <div className="section-head">
          <h3 className="section-title">{isZh ? "直播间连接" : "Live Room Connect"}</h3>
          {primaryAdapter && (
            <button
              type="button"
              className="section-action-link"
              onClick={() => void handleDisconnect(primaryAdapter.id)}
            >
              {isZh ? "断开" : "Disconnect"}
            </button>
          )}
        </div>
        <div className="group">
          <div className="row input-row">
            <TextField.Root
              size="2"
              className="url-field"
              value={liveInput}
              onChange={(e) => {
                setLiveInput(e.target.value);
                setConnectError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleConnect();
              }}
              placeholder={isZh ? "粘贴任意平台直播间链接" : "Paste any live room URL"}
              aria-label={isZh ? "直播间链接" : "Live room URL"}
            >
              <TextField.Slot>
                {parsed ? <PlatformIcon platform={parsed.platform} /> : <Link2 size={15} {...I} />}
              </TextField.Slot>
            </TextField.Root>
            <Button
              variant="soft"
              color="gray"
              size="2"
              disabled={connecting || !liveInput.trim()}
              onClick={() => void handleConnect()}
            >
              {connecting
                ? isZh ? "连接中…" : "Connecting…"
                : connectError
                  ? isZh ? "重试" : "Retry"
                  : isZh ? "连接" : "Connect"}
            </Button>
          </div>

          {parsed?.platform === "bilibili" && (
            <div className="row bili-extra-row">
              <button
                type="button"
                className="section-action-link"
                style={{ alignSelf: "flex-start" }}
                onClick={() => setShowSessdata((v) => !v)}
              >
                {showSessdata
                  ? isZh ? "收起 B站 SESSDATA（可选）" : "Hide Bilibili SESSDATA (optional)"
                  : isZh ? "可选：填写 B站 SESSDATA 防止匿名脱敏" : "Optional: Bilibili SESSDATA"}
              </button>
              {showSessdata && (
                <input
                  type="password"
                  className="mini-advanced-input"
                  value={sessdata}
                  onChange={(e) => setSessdata(e.target.value)}
                  placeholder="SESSDATA"
                />
              )}
            </div>
          )}

          {connectError && <div className="row connect-error-row">{connectError}</div>}

          {primaryAdapter && (
            <div className="row connect-status-row">
              <span className={primaryAdapter.status === "connected" ? "dot on" : "dot"} />
              <span className="connect-status-text">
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
      </section>

      <section className="section">
        <div className="section-head">
          <h3 className="section-title">{isZh ? "音乐识别" : "Auto Music Detection"}</h3>
          <span className="section-meta">
            <i className="dot on" />
            {musicReady
              ? isZh ? "已自动连接" : "Auto-connected"
              : isZh ? "自动监听中" : "Listening…"}
          </span>
        </div>
        <div className="group">
          {track ? (
            <div className="row music-track-row">
              <div className="music-track-title">{track.title}</div>
              <div className="music-track-artist">
                {track.artist || (isZh ? "未知歌手" : "Unknown Artist")}
                {state?.playback.lyric.hasLyric
                  ? isZh ? " · 已匹配同步歌词" : " · Synced lyrics"
                  : ""}
              </div>
            </div>
          ) : (
            <div className="row note-row">
              {isZh
                ? "直接用网易云 / QQ 音乐 / Spotify 放歌即可自动抓取，无需任何配置。"
                : "Play music in NetEase / QQ Music / Spotify — detected automatically."}
            </div>
          )}
          <div className="row btn-row">
            <Button variant="soft" color="gray" size="2" onClick={onRedetect}>
              <RefreshCw size={14} {...I} />
              {isZh ? "重新检测" : "Detect again"}
            </Button>
            <Button variant="soft" color="gray" size="2" onClick={() => void copyWebBridge()}>
              <FileCode2 size={14} {...I} />
              {isZh ? "复制网页抓歌脚本" : "Copy Web Player Script"}
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}
