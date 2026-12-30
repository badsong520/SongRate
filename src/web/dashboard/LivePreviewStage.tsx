import { useEffect, useRef, useState } from "react";
import { buildBlackPreviewUrl, type LivePreviewSource, type PreviewMode } from "../../shared/livePreview";
import type { Language } from "../../shared/types";

type ManualMode = Exclude<PreviewMode, "capture">;

export function LivePreviewStage({
  source,
  previewUrl,
  lang,
}: {
  source: LivePreviewSource;
  previewUrl: string;
  lang: Language;
}) {
  const isZh = lang === "zh";
  const origin = typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:8787";
  const sourceKey = source.kind === "none" ? "none" : source.platform + ":" + source.roomId;
  const [selection, setSelection] = useState<{ key: string; mode: ManualMode } | null>(null);
  const [capture, setCapture] = useState<MediaStream | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const captureRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pendingRef = useRef(false);
  const mountedRef = useRef(true);
  const requestRef = useRef(0);

  const automaticMode: ManualMode = source.kind === "none" ? "black" : "live";
  const selectedMode = selection && selection.key === sourceKey ? selection.mode : automaticMode;
  const baseMode: ManualMode = selectedMode === "live" && source.kind === "none" ? "black" : selectedMode;
  const mode: PreviewMode = capture ? "capture" : baseMode;

  const releaseCapture = () => {
    const stream = captureRef.current;
    captureRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) {
        track.onended = null;
        track.stop();
      }
    }
    if (videoRef.current) videoRef.current.srcObject = null;
  };

  const stopCapture = () => {
    requestRef.current += 1;
    pendingRef.current = false;
    setPending(false);
    releaseCapture();
    setCapture(null);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
      pendingRef.current = false;
      releaseCapture();
    };
  }, []);

  useEffect(() => {
    setSelection((current) => (current && current.key !== sourceKey ? null : current));
  }, [sourceKey]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    video.srcObject = capture;
    if (capture) void video.play().catch(() => undefined);
    return () => {
      video.srcObject = null;
    };
  }, [capture]);

  const chooseMode = (next: ManualMode) => {
    if (next === "live" && source.kind === "none") return;
    stopCapture();
    setNotice(null);
    setSelection({ key: sourceKey, mode: next });
  };

  const startCapture = async () => {
    if (captureRef.current || pendingRef.current) return;
    setNotice(null);
    const media = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!media || typeof media.getDisplayMedia !== "function") {
      setNotice(isZh
        ? "当前环境不支持捕获屏幕，请在 Chrome 或 Edge 中打开控制台再试。"
        : "Screen capture is unavailable here. Open the dashboard in Chrome or Edge and try again.");
      return;
    }
    const request = ++requestRef.current;
    pendingRef.current = true;
    setPending(true);
    try {
      const stream = await media.getDisplayMedia({ video: true, audio: false });
      if (!mountedRef.current || request !== requestRef.current) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      const videoTracks = stream.getVideoTracks();
      if (!videoTracks.length || videoTracks.every((track) => track.readyState === "ended")) {
        for (const track of stream.getTracks()) track.stop();
        setNotice(isZh ? "没有获取到画面，请重新选择屏幕或窗口。" : "No video was captured. Please select a screen or window again.");
        return;
      }
      captureRef.current = stream;
      for (const track of videoTracks) {
        track.onended = () => {
          if (captureRef.current !== stream) return;
          releaseCapture();
          if (mountedRef.current) setCapture(null);
        };
      }
      setCapture(stream);
    } catch (error) {
      if (!mountedRef.current || request !== requestRef.current) return;
      const name = error && typeof error === "object" && "name" in error ? String((error as { name: unknown }).name) : "";
      if (name === "AbortError" || name === "NotAllowedError") {
        // Browsers use NotAllowedError both for cancelling the picker and denying permission.
        setNotice(isZh ? "未开始捕获，已保留原来的预览画面。" : "Capture did not start. The previous preview is unchanged.");
      } else {
        setNotice(isZh ? "无法捕获画面，请重试或选择其他屏幕或窗口。" : "Unable to capture the screen. Try again or select another window.");
      }
    } finally {
      if (mountedRef.current && request === requestRef.current) {
        pendingRef.current = false;
        setPending(false);
      }
    }
  };

  const openBlackPreview = () => {
    try {
      const popup = window.open(buildBlackPreviewUrl(origin), "songrate-black-preview", "popup=yes,width=960,height=540,resizable=yes,scrollbars=no");
      if (popup) {
        popup.opener = null;
        popup.focus();
      } else {
        setNotice(isZh ? "弹出窗口被阻止，请允许此页面打开弹出窗口。" : "The popup was blocked. Allow popups for this page and try again.");
      }
    } catch {
      setNotice(isZh ? "无法打开预览窗口，请重试。" : "Unable to open the preview window. Please try again.");
    }
  };

  return (
    <div className="mini-card mini-preview-card">
      <div className="mini-card-head">
        <span className="mini-card-title">{isZh ? "实时叠加层预览" : "Live Overlay Preview"}</span>
        <span className="stage-note mini-stage-note">{isZh ? "演示预览 · 不推入 OBS" : "Preview only · not sent to OBS"}</span>
        <button type="button" className="mini-link-btn mini-preview-popout" onClick={openBlackPreview}>
          {isZh ? "弹出黑底预览" : "Open Black Preview"}
          <span aria-hidden="true"> ↗</span>
        </button>
      </div>

      <div className="mini-preview-toolbar">
        <div className="mini-preview-modes" role="group" aria-label={isZh ? "预览背景" : "Preview background"}>
          <button type="button" aria-pressed={mode === "black"} className={mode === "black" ? "is-active" : ""} onClick={() => chooseMode("black")}>
            {isZh ? "纯黑底" : "Pure Black"}
          </button>
          <button
            type="button"
            aria-pressed={mode === "live"}
            className={mode === "live" ? "is-active" : ""}
            disabled={source.kind === "none"}
            title={source.kind === "none" ? (isZh ? "连接直播间后可用" : "Available after connecting to a live room") : undefined}
            onClick={() => chooseMode("live")}
          >
            {isZh ? "直播间画面" : "Live Stream"}
          </button>
          <button type="button" aria-pressed={mode === "capture"} className={mode === "capture" ? "is-active" : ""} disabled={pending} onClick={() => void startCapture()}>
            {isZh ? "电脑 / OBS 画面" : "Desktop / OBS"}
          </button>
        </div>
        {capture && (
          <button type="button" className="mini-preview-stop" onClick={() => { stopCapture(); setNotice(null); }}>
            {isZh ? "停止画面" : "Stop Capture"}
          </button>
        )}
      </div>

      <div className="mini-preview-frame" data-preview-mode={mode}>
        <div className="mini-preview-backdrop" aria-hidden="true">
          {mode === "live" && source.kind === "embed" && (
            <iframe
              key={source.url}
              className="mini-preview-stream"
              title={source.platform === "twitch" ? "Twitch live preview" : "Bilibili live preview"}
              src={source.url}
              allow="autoplay; fullscreen"
              tabIndex={-1}
            />
          )}
          {capture && (
            <video ref={videoRef} className="mini-preview-video" autoPlay playsInline muted />
          )}
        </div>
        <iframe title="SongRate Minimal Overlay Preview" className="mini-preview-overlay" src={previewUrl}  />
        {mode === "live" && source.kind === "unsupported" && (
          <div className="mini-preview-hint">
            <span>{isZh
              ? "抖音 / TikTok 网页端禁止内嵌，可点「电脑/OBS 画面」直接叠加预览"
              : "Douyin / TikTok cannot be embedded. Use Desktop / OBS to preview."}</span>
            <button type="button" disabled={pending} onClick={() => void startCapture()}>
              {isZh ? "选择画面" : "Select Screen"}
            </button>
          </div>
        )}
      </div>
      {notice && <div className="mini-preview-notice" role="status">{notice}</div>}
    </div>
  );
}
