import { Button } from "@radix-ui/themes";
import {
  Eye,
  Image as ImageIcon,
  Maximize2,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Square,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { buildBlackPreviewUrl, type LivePreviewSource } from "../../shared/livePreview";
import type { Language } from "../../shared/types";

const I = { strokeWidth: 1.5 } as const;

export type BackdropPreset = "moonlit" | "black" | "ocean";
export type StageTabMode = "chat" | "room" | "obs";

const BACKDROP_META: Record<BackdropPreset, { zh: string; en: string; src?: string }> = {
  moonlit: { zh: "月夜剪影", en: "Moonlit", src: "/assets/preview-backdrop-girl-book.jpg" },
  black: { zh: "纯黑底", en: "Pure Black" },
  ocean: { zh: "海边日落", en: "Ocean", src: "/assets/backdrop-ocean.webp" },
};
const BACKDROP_ORDER: BackdropPreset[] = ["moonlit", "black", "ocean"];

export function LivePreviewStage({
  source,
  previewUrl,
  lang,
  stageTab,
  isPlaying,
  onResetPosition,
  onTransportHint,
  onTabChange,
}: {
  source: LivePreviewSource;
  previewUrl: string;
  lang: Language;
  stageTab: StageTabMode;
  isPlaying: boolean;
  onResetPosition: () => void;
  onTransportHint: () => void;
  onTabChange: (tab: StageTabMode) => void;
}) {
  const isZh = lang === "zh";
  const origin = typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:8787";
  const [backdrop, setBackdrop] = useState<BackdropPreset>("moonlit");
  const [capture, setCapture] = useState<MediaStream | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const captureRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pendingRef = useRef(false);
  const mountedRef = useRef(true);
  const requestRef = useRef(0);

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
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    video.srcObject = capture;
    if (capture) void video.play().catch(() => undefined);
    return () => {
      video.srcObject = null;
    };
  }, [capture]);

  const startCapture = async () => {
    if (captureRef.current || pendingRef.current) return;
    setNotice(null);
    const media = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!media || typeof media.getDisplayMedia !== "function") {
      setNotice(
        isZh
          ? "当前环境不支持捕获屏幕，请在 Chrome 或 Edge 中打开控制台再试。"
          : "Screen capture is unavailable here. Open the dashboard in Chrome or Edge and try again.",
      );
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

  useEffect(() => {
    if (stageTab === "obs" && !capture && !pending) {
      void startCapture();
    } else if (stageTab !== "obs" && capture) {
      stopCapture();
    }
    if (stageTab !== "obs") setNotice(null);
  }, [stageTab]);

  const openBlackPreview = () => {
    try {
      const popup = window.open(
        buildBlackPreviewUrl(origin),
        "songrate-black-preview",
        "popup=yes,width=960,height=540,resizable=yes,scrollbars=no",
      );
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

  const cycleBackdrop = () => {
    if (stageTab !== "chat") onTabChange("chat");
    setNotice(null);
    setBackdrop((cur) => BACKDROP_ORDER[(BACKDROP_ORDER.indexOf(cur) + 1) % BACKDROP_ORDER.length]!);
  };

  const effectiveMode =
    stageTab === "obs" && capture
      ? "capture"
      : stageTab === "room" && source.kind !== "none"
        ? "live"
        : backdrop;

  const backdropInfo = BACKDROP_META[backdrop];

  return (
    <div className="stage">
      <div className="stage-head">
        <span className="stage-title">
          <Monitor size={15} {...I} />
          {isZh ? "实时叠加层预览" : "Live Overlay Preview"}
        </span>
        <span className="stage-note">
          <Eye size={14} {...I} />
          {isZh ? "演示预览 · 不推入 OBS" : "Preview only · not sent to OBS"}
        </span>
      </div>

      <div className="monitor" data-preview-mode={effectiveMode}>
        {effectiveMode === "live" && source.kind === "embed" ? (
          <iframe
            key={source.url}
            className="monitor-stream"
            title={source.platform === "twitch" ? "Twitch live preview" : "Bilibili live preview"}
            src={source.url}
            allow="autoplay; fullscreen"
            tabIndex={-1}
          />
        ) : effectiveMode === "capture" && capture ? (
          <video ref={videoRef} className="monitor-video" autoPlay playsInline muted />
        ) : backdropInfo.src ? (
          <img className="monitor-bg" src={backdropInfo.src} alt="" />
        ) : null}

        <iframe
          title="SongRate Minimal Overlay Preview"
          className="monitor-overlay"
          src={previewUrl}
        />

        {stageTab === "room" && source.kind === "unsupported" && (
          <div className="monitor-hint">
            <span>
              {isZh
                ? "抖音 / TikTok 网页端禁止内嵌，可点「电脑 / OBS 画面」直接叠加预览"
                : "Douyin / TikTok cannot be embedded. Use Desktop / OBS to preview."}
            </span>
            <Button variant="soft" color="gray" size="1" disabled={pending} onClick={() => onTabChange("obs")}>
              {isZh ? "选择画面" : "Select Screen"}
            </Button>
          </div>
        )}

        {notice && (
          <div className="monitor-notice" role="status">
            {notice}
          </div>
        )}
      </div>

      <div className="toolbar">
        <div className="tb-group transport" role="group" aria-label={isZh ? "播放控制" : "Playback controls"}>
          <Button
            variant="ghost"
            color="gray"
            size="2"
            className="icon-btn"
            aria-label={isZh ? "上一首" : "Previous"}
            onClick={onTransportHint}
          >
            <SkipBack size={15} {...I} />
          </Button>
          <Button
            variant="soft"
            color="gray"
            size="2"
            className="icon-btn transport-center"
            aria-label={isPlaying ? (isZh ? "暂停" : "Pause") : (isZh ? "播放" : "Play")}
            onClick={onTransportHint}
          >
            {isPlaying ? <Pause size={15} {...I} /> : <Play size={15} {...I} />}
          </Button>
          <Button
            variant="ghost"
            color="gray"
            size="2"
            className="icon-btn"
            aria-label={isZh ? "下一首" : "Next"}
            onClick={onTransportHint}
          >
            <SkipForward size={15} {...I} />
          </Button>
        </div>

        <span className="spacer" />

        <div className="tool-right">
          {capture && (
            <Button
              variant="soft"
              color="gray"
              size="2"
              onClick={() => {
                stopCapture();
                onTabChange("chat");
              }}
            >
              <Square size={14} {...I} />
              {isZh ? "停止画面" : "Stop Capture"}
            </Button>
          )}
          <Button variant="soft" color="gray" size="2" onClick={openBlackPreview}>
            <Maximize2 size={15} {...I} />
            {isZh ? "弹出黑底预览" : "Black Preview"}
          </Button>
          <Button variant="ghost" color="gray" size="2" onClick={cycleBackdrop}>
            <ImageIcon size={15} {...I} />
            {isZh ? backdropInfo.zh : backdropInfo.en}
          </Button>
          <Button variant="ghost" color="gray" size="2" onClick={onResetPosition}>
            <RotateCcw size={15} {...I} />
            {isZh ? "重置位置" : "Reset Layout"}
          </Button>
        </div>
      </div>
    </div>
  );
}
