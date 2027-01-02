import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Language, RatingSettings } from "../../shared/types";
import { buildWebBridgeUserscript } from "../../shared/webBridgeScript";
import type { Copy } from "../shared/i18n";
import "./manual.css";

export const MANUAL_ONBOARDING_KEY = "songrate_onboarding_done_v1";
export type ManualView = "closed" | "manual" | "guide";

export function isDashboardPage(): boolean {
  if (typeof window === "undefined") return false;
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  return path === "/" || path === "/dashboard" || path === "/index.html";
}

export function shouldShowFirstVisitGuide(): boolean {
  if (!isDashboardPage()) return false;
  try {
    if (window.self !== window.top) return false;
  } catch {
    return false;
  }
  try {
    return localStorage.getItem(MANUAL_ONBOARDING_KEY) !== "1";
  } catch {
    return true;
  }
}

export function markGuideDone(): void {
  try {
    localStorage.setItem(MANUAL_ONBOARDING_KEY, "1");
  } catch {
    // The guide still closes for this session when storage is unavailable.
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const previous = document.activeElement as HTMLElement | null;
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    // Keep the fallback inside the active dialog.
    const host = document.querySelector(".sr-help-dialog") ?? document.body;
    host.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    previous?.focus();
    return ok;
  }
}

interface Props {
  view: Exclude<ManualView, "closed">;
  language: Language;
  copy: Copy;
  rating: RatingSettings;
  overlayUrl: string;
  onClose: () => void;
  onRestart: () => void;
  onOverlayCopied: () => void;
  restoreFocus: () => void;
}

export function ManualGuide({
  view,
  language,
  copy,
  rating,
  overlayUrl,
  onClose,
  onRestart,
  onOverlayCopied,
  restoreFocus,
}: Props) {
  const L = (zh: string, en: string) => (language === "en" ? en : zh);
  const [step, setStep] = useState(0);
  const [activeSection, setActiveSection] = useState("sr-help-start");
  const jumpTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (jumpTimer.current !== null) window.clearTimeout(jumpTimer.current);
  }, []);
  const [status, setStatus] = useState<{ kind: string; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const pointerOnBackdrop = useRef(false);
  const closeRef = useRef(onClose);
  const restoreRef = useRef(restoreFocus);
  closeRef.current = onClose;
  restoreRef.current = restoreFocus;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const dash = document.querySelector<HTMLElement>(".dash");
    const wasInert = dash?.hasAttribute("inert") ?? false;
    const previousOverflow = document.body.style.overflow;
    dash?.setAttribute("inert", "");
    document.body.style.overflow = "hidden";
    dialog.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea, summary, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((item) => item.getClientRects().length > 0);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === dialog || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = previousOverflow;
      if (!wasInert) dash?.removeAttribute("inert");
      restoreRef.current();
    };
  }, [view]);

  const handleCopy = async (kind: "overlay" | "bridge" | "ai") => {
    const text =
      kind === "overlay"
        ? overlayUrl
        : kind === "bridge"
          ? buildWebBridgeUserscript(window.location.origin)
          : L(
              "请阅读 AI_SETUP.md 和 llms.txt，在这台电脑上配置 SongRate，然后把直播挂件地址发给我。不要复述 SESSDATA 或 API Key。",
              "Please read AI_SETUP.md and llms.txt, set up SongRate on this computer, and give me the overlay URL. Do not repeat SESSDATA or API keys.",
            );
    const ok = await copyText(text);
    if (ok && kind === "overlay") onOverlayCopied();
    setStatus({
      kind,
      text: ok
        ? L("已复制", "Copied")
        : L("复制失败，请检查浏览器的剪贴板权限后重试", "Could not copy. Check the browser's clipboard permission and try again."),
    });
  };

  const exportLogs = async () => {
    setExporting(true);
    setStatus(null);
    try {
      const response = await fetch("/api/logs/export", { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "songrate-runtime.log";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus({ kind: "logs", text: L("运行日志已导出", "Runtime log exported") });
    } catch {
      setStatus({
        kind: "logs",
        text: L(
          "导出失败，请到 SongRate 的 data/logs/songrate-runtime.log 手动获取",
          "Export failed. Get data/logs/songrate-runtime.log from the SongRate working folder manually.",
        ),
      });
    } finally {
      setExporting(false);
    }
  };

  const feedback = (kind: string) =>
    status?.kind === kind ? (
      <span className="sr-help-feedback" role="status">
        {status.text}
      </span>
    ) : null;

  const releaseJump = () => {
    if (jumpTimer.current !== null) window.clearTimeout(jumpTimer.current);
    jumpTimer.current = window.setTimeout(() => {
      jumpTimer.current = null;
    }, 180);
  };

  const syncActiveSection = () => {
    if (jumpTimer.current !== null) {
      releaseJump();
      return;
    }
    const body = bodyRef.current;
    if (!body) return;
    const elements = Array.from(body.querySelectorAll<HTMLElement>(":scope > section[id]"));
    if (!elements.length) return;
    let current = elements[0]!.id;
    const bodyTop = body.getBoundingClientRect().top;
    for (const element of elements) {
      if (element.getBoundingClientRect().top - bodyTop <= 24) current = element.id;
    }
    if (body.scrollTop > 0 && body.scrollTop + body.clientHeight >= body.scrollHeight - 2) {
      current = elements[elements.length - 1]!.id;
    }
    setActiveSection(current);
  };

  const jump = (id: string) => {
    const body = bodyRef.current;
    const target = document.getElementById(id);
    if (!body || !target) return;
    setActiveSection(id);
    releaseJump();
    const top = target.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    body.scrollTo({ top: Math.max(0, top - 8), behavior: reduce ? "auto" : "smooth" });
  };

  const settingsPath = (zh: string, en: string) =>
    L("右上角 ⚙「" + copy.moreSettings + "」→「" + zh + "」", "the ⚙ " + copy.moreSettings + " button → " + en);

  const range = rating.minScore + "–" + rating.maxScore;
  let scoreText: string;
  if (rating.scoreStep === 0.5) {
    scoreText = L(
      "观众在弹幕中发送 " + range + " 之间的分数即可打分，当前支持整数和 0.5 分一档的小数，例如 " + (rating.minScore <= 8.5 && rating.maxScore >= 8.5 ? "8.5" : String(rating.minScore)) + "。",
      "Viewers can send a score from " + range + " in chat. Whole numbers and half-point scores are currently accepted" + (rating.minScore <= 8.5 && rating.maxScore >= 8.5 ? ", such as 8.5." : "."),
    );
  } else {
    scoreText = L(
      "观众在弹幕中发送 " + range + " 之间的整数即可打分，例如 " + (rating.minScore <= 8 && rating.maxScore >= 8 ? "8" : String(rating.minScore)) + "。当前仅接受整数。",
      "Viewers can rate by sending a whole number from " + range + " in chat" + (rating.minScore <= 8 && rating.maxScore >= 8 ? ", such as 8." : ".") + " Only whole numbers are currently accepted.",
    );
  }

  const overlayCopy = (
    <div className="sr-help-copy">
      <code title={overlayUrl}>{overlayUrl}</code>
      <button type="button" className="sr-help-primary" onClick={() => void handleCopy("overlay")}>
        {L("复制挂件地址", "Copy overlay URL")}
      </button>
      {feedback("overlay")}
    </div>
  );

  const guideSteps = [
    {
      title: L("连接直播间", "Connect your live room"),
      text: L(
        "点击顶部「" + copy.connectLive + "」，选择 B 站、抖音、Twitch 或 TikTok，填写房间号或用户名。连接后，在直播间发一条「测试」，到「" + copy.chatFeedTitle + "」确认消息已收到。",
        "Click " + copy.connectLive + " at the top, choose Bilibili, Douyin, Twitch, or TikTok, and enter your room number or username. Send a test message in chat and check " + copy.chatFeedTitle + " to confirm it arrived.",
      ),
      hint: L("抖音需要先启动本机弹幕桥接。", "Douyin requires a local chat bridge to be running first."),
    },
    {
      title: L("连接音乐", "Connect your music"),
      text: L(
        "打开播放器开始播放歌曲。SongRate 默认自动识别 Windows 系统媒体；使用网页版 QQ 音乐或网易云音乐时，可在设置中复制网页抓歌脚本。没有同步歌词时会自动从 LRCLIB 匹配。",
        "Start playing a song. SongRate automatically detects Windows system media by default. For QQ Music or NetEase Cloud Music in a browser, copy the web player bridge script from settings. Missing synchronized lyrics are looked up on LRCLIB.",
      ),
      hint: L("识别到歌曲后，实时预览中会显示歌名和歌手。", "Once a song is detected, its title and artist appear in the live preview."),
    },
    {
      title: L("放进 OBS", "Add the overlay to OBS"),
      text: L(
        "复制挂件地址，在 OBS「来源」中添加「浏览器」并粘贴。推荐宽度 1920、高度 1080。挂件背景透明，请保持 SongRate 运行。",
        "Copy the overlay URL, then add a Browser source in OBS and paste it there. Use a width of 1920 and a height of 1080. The background is transparent. Keep SongRate running while streaming.",
      ),
      hint: L("之后可随时点击右上角「使用说明」查看完整说明。", "You can open the full manual anytime from User guide in the top right."),
    },
  ];
  const guide = guideSteps[step] ?? guideSteps[0]!;

  const sections = [
    ["sr-help-start", L("快速上手", "Quick start")],
    ["sr-help-features", L("核心玩法", "How it works")],
    ["sr-help-faq", L("常见问题", "Troubleshooting")],
    ["sr-help-ai", L("AI 配置", "AI setup")],
  ] as const;

  return createPortal(
    <div
      className={"sr-help-backdrop " + (view === "manual" ? "is-drawer" : "is-guide")}
      onPointerDown={(event) => {
        pointerOnBackdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (pointerOnBackdrop.current && event.target === event.currentTarget) onClose();
        pointerOnBackdrop.current = false;
      }}
    >
      {view === "guide" ? (
        <div
          ref={dialogRef}
          className="sr-help-dialog sr-guide"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sr-guide-title"
          tabIndex={-1}
        >
          <div className="sr-guide-top">
            <span>{L("SongRate 新手引导", "Welcome to SongRate")}</span>
            <button type="button" className="sr-help-quiet" onClick={onClose}>
              {L("跳过", "Skip")}
            </button>
          </div>
          <ol className="sr-guide-progress" aria-label={L("引导进度", "Guide progress")}>
            {[0, 1, 2].map((index) => (
              <li
                key={index}
                className={index === step ? "active" : index < step ? "done" : ""}
                aria-current={index === step ? "step" : undefined}
              >
                <i aria-hidden="true" />
                <span>{L("第 " + (index + 1) + " 步", "Step " + (index + 1))}</span>
              </li>
            ))}
          </ol>
          <div className="sr-guide-content" aria-live="polite">
            <h2 id="sr-guide-title">{guide.title}</h2>
            <p>{guide.text}</p>
            {step === 2 && overlayCopy}
            <p className="sr-help-note">{guide.hint}</p>
          </div>
          <div className="sr-guide-actions">
            <button
              type="button"
              className="sr-help-secondary"
              disabled={step === 0}
              onClick={() => {
                setStatus(null);
                setStep((current) => Math.max(0, current - 1));
              }}
            >
              {L("上一步", "Back")}
            </button>
            {step < 2 ? (
              <button
                type="button"
                className="sr-help-primary"
                onClick={() => {
                  setStatus(null);
                  setStep((current) => Math.min(2, current + 1));
                }}
              >
                {L("下一步", "Next")}
              </button>
            ) : (
              <button type="button" className="sr-help-primary" onClick={onClose}>
                {L("知道了，开始使用", "Got it, let's start")}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div
          ref={dialogRef}
          className="sr-help-dialog sr-manual"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sr-manual-title"
          tabIndex={-1}
        >
          <header className="sr-manual-head">
            <div>
              <h2 id="sr-manual-title">{L("使用说明", "User guide")}</h2>
              <p>{L("三步把歌曲评分挂件放进你的直播画面。", "Add song ratings to your stream in three steps.")}</p>
            </div>
            <button type="button" className="sr-manual-close" onClick={onClose} aria-label={copy.closeModal}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </header>
          <nav className="sr-manual-nav" aria-label={L("说明目录", "Manual contents")}>
            {sections.map(([id, label]) => (
              <button
                type="button"
                key={id}
                className={activeSection === id ? "on" : ""}
                aria-current={activeSection === id ? "location" : undefined}
                onClick={() => jump(id)}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="sr-manual-body" ref={bodyRef} tabIndex={0} onScroll={syncActiveSection}>
            <section id="sr-help-start">
              <h3>{L("3 步快速上手", "Quick start in 3 steps")}</h3>
              <ol className="sr-manual-steps">
                <li>
                  <span className="sr-step-number" aria-hidden="true">1</span>
                  <div>
                    <h4>{L("连接直播间", "Connect your live room")}</h4>
                    <p>
                      {L(
                        "点击顶部「" + copy.connectLive + "」，选择 B 站、抖音、Twitch 或 TikTok。B 站和抖音填写房间号，Twitch 和 TikTok 填写用户名，也可以直接粘贴直播间链接。抖音需先运行本机弹幕桥接。",
                        "Click " + copy.connectLive + " at the top and choose Bilibili, Douyin, Twitch, or TikTok. Enter a room number for Bilibili or Douyin, or a username for Twitch or TikTok. You can also paste a live room link. Start a local chat bridge before connecting Douyin.",
                      )}
                    </p>
                    <p>
                      {L(
                        "连接后发送一条「测试」，在「" + copy.chatFeedTitle + "」中确认消息已收到。",
                        "Send a test message after connecting and check " + copy.chatFeedTitle + ". The dashboard indicates live activity for 3 seconds after each received message.",
                      )}
                    </p>
                  </div>
                </li>
                <li>
                  <span className="sr-step-number" aria-hidden="true">2</span>
                  <div>
                    <h4>{L("连接音乐", "Connect your music")}</h4>
                    <p>
                      {L(
                        "开始播放歌曲即可。默认的「" + copy.autoDetect + "」会识别 Windows 系统媒体（SMTC），无需额外安装。",
                        "Start playing a song. The music source defaults to " + copy.autoDetect + ", which detects Windows system media (SMTC) without additional software.",
                      )}
                    </p>
                    <p>
                      {L(
                        "使用网页版 QQ 音乐或网易云音乐时，复制下方脚本（也位于右上角 ⚙「" + copy.moreSettings + "」→「" + copy.musicSource + "」），粘贴到 Tampermonkey 或 Violentmonkey 新建脚本并保存，再刷新音乐网页。",
                        "For QQ Music or NetEase Cloud Music in a browser, open " + settingsPath(copy.musicSource, copy.musicSource) + " and choose " + copy.copyWebBridge + ". Paste it into a new Tampermonkey or Violentmonkey script, save it, and refresh the music page.",
                      )}
                    </p>
                    <p>
                      {L(
                        "播放器未提供歌词时，SongRate 会根据歌名和歌手自动匹配 LRCLIB 同步歌词。",
                        "If the player does not provide lyrics, SongRate automatically looks up synchronized lyrics on LRCLIB by title and artist.",
                      )}
                    </p>
                    <div className="sr-help-inline">
                      <button type="button" className="sr-help-secondary" onClick={() => void handleCopy("bridge")}>
                        {L("复制网页抓歌脚本", "Copy web player script")}
                      </button>
                      {feedback("bridge")}
                    </div>
                  </div>
                </li>
                <li>
                  <span className="sr-step-number" aria-hidden="true">3</span>
                  <div>
                    <h4>{L("放进 OBS 浏览器源", "Add a browser source in OBS")}</h4>
                    <p>
                      {L(
                        "复制下方地址，在 OBS「来源」中点击「＋」添加「浏览器」，粘贴到 URL，取消勾选「本地文件」。",
                        "Copy the URL below. In OBS Sources, click + and add Browser. Paste the URL and leave Local file unchecked.",
                      )}
                    </p>
                    {overlayCopy}
                    <p>
                      <strong>{L("推荐尺寸：", "Recommended size: ")}</strong>
                      {L("横屏 1920 × 1080，竖屏 1080 × 1920。", "1920 × 1080 landscape, or 1080 × 1920 portrait.")}
                    </p>
                    <p>
                      {L(
                        "挂件背景默认为透明。使用直播姬等其他软件时，如有「透明背景」选项，请将其勾选。需要节省电脑资源，可在 OBS 中勾选「不可见时关闭源」；经常切换场景、希望挂件立即显示，则保持不勾选。",
                        "The overlay background is transparent by default. In other streaming apps, enable the transparent background option if one is available. In OBS, you can enable Shutdown source when not visible to save resources, or leave it off for quicker scene switches.",
                      )}
                    </p>
                    
                  </div>
                </li>
              </ol>
            </section>

            <section id="sr-help-features">
              <h3>{L("核心玩法说明", "How SongRate works")}</h3>
              <div className="sr-manual-items">
                <div>
                  <h4>{L("弹幕打分", "Chat ratings")}</h4>
                  <p>
                    {scoreText}
                    {L("分数会立即计入，同一观众默认以最新一次有效分数为准。", "Scores are counted immediately. By default, each viewer's latest valid score replaces their previous one.")}
                  </p>
                  {(rating.minScore !== 0 || rating.scoreStep !== 0.5) && (
                    <p>
                      {L(
                        "如需调整评分范围或启用小数，可让 AI 助手修改配置中的最低分和评分步长。评分范围可设为 0–10；小数目前支持 0.5 分一档（如 8.5），暂不支持 8.3 这样的任意一位小数。",
                        "An AI assistant can change the minimum score and scoring step in the configuration. The range can be set to 0–10. When enabled, decimals use half-point steps, such as 8.5; other tenths, such as 8.3, are not supported.",
                      )}
                    </p>
                  )}
                </div>
                <div>
                  <h4>{L("歌中评分与排行榜", "Live ratings and leaderboard")}</h4>
                  <p>
                    {L(
                      "默认在歌曲播放中就可以评分，切歌后结算。想改成播完后再开评，请打开" + settingsPath(copy.ratingRules, copy.ratingRules) + "，将「" + copy.ratingTiming + "」改为「" + copy.ratingTimingAfter + "」。有有效评分且播放时长足够的歌曲会进入排行榜。",
                      "By default, viewers can rate while a song is playing, and the rating settles when the song changes. To rate only after a song ends, open " + settingsPath(copy.ratingRules, copy.ratingRules) + " and set " + copy.ratingTiming + " to " + copy.ratingTimingAfter + ". Songs with valid scores that played long enough are added to the leaderboard.",
                    )}
                  </p>
                </div>
                <div>
                  <h4>{L("评分样式", "Rating styles")}</h4>
                  <p>
                    {L(
                      "在右侧「" + copy.displayTitle + "」的「" + copy.ratingCard + "」中，「" + copy.ratingLayout + "」可选独立极简线条；保留「" + copy.ratingLayoutCard + "」时，可在「" + copy.ratingStyle + "」中使用卡片内置线条。「" + copy.ratingIndicator + "」可切换为「" + copy.ratingIndicatorDot + "」或「" + copy.ratingIndicatorRocket + "」。",
                      "Under " + copy.displayTitle + " → " + copy.ratingCard + ", use " + copy.ratingLayout + " to choose a standalone minimal line. If you keep " + copy.ratingLayoutCard + ", choose a line inside the card under " + copy.ratingStyle + ". Set " + copy.ratingIndicator + " to " + copy.ratingIndicatorDot + " or " + copy.ratingIndicatorRocket + ".",
                    )}
                  </p>
                </div>
              </div>
            </section>

            <section id="sr-help-companion">
              <h3>{L("轻量浏览器扩展与新开关", "Companion extension and new options")}</h3>
              <div className="sr-manual-items">
                <div>
                  <h4>{L("SongRate Companion 轻量浏览器扩展", "SongRate Companion browser extension")}</h4>
                  <p>
                    {L(
                      "连接 B 站、抖音或 TikTok 直播间弹幕、以及网页音乐播放器时，推荐使用 SongRate Companion 扩展（v0.3.0）：在 Chrome 或 Edge 中加载软件文件夹里的 extension 文件夹，用已登录的浏览器打开直播间或音乐网页，扩展会把弹幕和歌曲信息直接推送到本机 SongRate（B 站可读取真实 UID 且不读取 Cookie），无需安装弹幕桥接或油猴脚本。手机复制的 v.douyin.com、vm.tiktok.com 短链无法直接识别，请先在浏览器打开直播间再复制完整链接。",
                      "To connect Bilibili, Douyin, or TikTok live chat, or a web music player, the SongRate Companion extension (v0.3.0) is the recommended one-step option: load the extension folder from the software folder in Chrome or Edge, open the live room or music page in your signed-in browser, and the extension forwards chat and song info straight to the local SongRate (reads real Bilibili UIDs without accessing cookies), with no chat bridge or userscript required. Mobile share short links such as v.douyin.com or vm.tiktok.com cannot be resolved directly; open the live room in the browser first and copy the full link.",
                    )}
                  </p>
                </div>
                <div>
                  <h4>{L("锁定音乐软件", "Lock onto your music app")}</h4>
                  <p>
                    {L(
                      "在「" + copy.moreSettings + "」→「" + copy.musicSource + "」中，默认开启「优先识别音乐软件，忽略浏览器标签页」，后台的 B 站或 YouTube 视频不会抢走当前歌曲；也可以填写要锁定的软件名（如 CloudMusic、QQMusic）。播放器不持续上报进度时，SongRate 会按播放状态在本地平滑推算进度。",
                      "Under " + copy.moreSettings + " → " + copy.musicSource + ", “Prefer music apps; ignore browser tabs” is on by default, so a background Bilibili or YouTube tab will not replace the current song. You can also type the app to lock onto (such as CloudMusic or QQMusic). When a player stops reporting its position, SongRate advances the progress locally while the song is playing.",
                    )}
                  </p>
                </div>
                <div>
                  <h4>{L("防止误打分", "Prevent accidental scores")}</h4>
                  <p>
                    {L(
                      "如果观众聊天时随手发的「6」「1」被算成了打分，可在「" + copy.moreSettings + "」→「" + copy.ratingRules + "」把「打分触发方式」切换为「带标记才算」。此时只有 #8、#8.5、8分、评分8、打分8.5、score 8 这类写法才会计入。",
                      "If casual chat numbers such as “6” or “1” get counted as scores, open " + copy.moreSettings + " → " + copy.ratingRules + " and set Score trigger to Prefix only. Then only explicit forms such as #8, #8.5, 8分, 评分8, 打分8.5 or score 8 are counted.",
                    )}
                  </p>
                </div>
              </div>
            </section>

            <section id="sr-help-faq">
              <h3>{L("常见问题排查", "Troubleshooting")}</h3>
              <div className="sr-manual-faq">
                <details>
                  <summary>{L("连不上弹幕", "Chat is not connecting")}</summary>
                  <p>
                    {L(
                      "确认直播间已开播，房间号或用户名正确，然后断开并重新连接。抖音请检查本机弹幕桥接是否运行；B 站匿名连接受限时，可在连接窗口的高级选项中填写 SESSDATA；TikTok 可检查网络及 Euler Stream API Key。",
                      "Make sure the stream is live and the room number or username is correct, then disconnect and reconnect. For Douyin, check that the local chat bridge is running. If Bilibili restricts anonymous connections, add SESSDATA under advanced connection options. For TikTok, check your network and Euler Stream API key.",
                    )}
                  </p>
                </details>
                <details>
                  <summary>{L("识别不到歌名或歌词", "Song title or lyrics are missing")}</summary>
                  <p>
                    {L(
                      "确认音乐正在播放，并将" + settingsPath(copy.musicSource, copy.musicSource) + "设为「" + copy.autoDetect + "」。网页播放器请确认脚本已启用并刷新网页；桌面播放器仍无法识别时，可切换为「" + copy.nowPlayingService + "」。没有歌词时，请检查「" + copy.syncedLyrics + "」是否开启以及网络是否可用；LRCLIB 未收录的歌曲会自动隐藏歌词。",
                      "Make sure music is playing and set " + settingsPath(copy.musicSource, copy.musicSource) + " to " + copy.autoDetect + ". For web players, enable the script and refresh the page. If a desktop player is still not detected, try " + copy.nowPlayingService + ". For missing lyrics, check that " + copy.syncedLyrics + " is on and the internet is available. Lyrics remain hidden when LRCLIB has no match.",
                    )}
                  </p>
                </details>
                <details>
                  <summary>{L("OBS 里看不到画面", "Nothing appears in OBS")}</summary>
                  <p>
                    {L(
                      "确认 SongRate 仍在运行，OBS 与 SongRate 在同一台电脑上，并使用本页复制的完整地址。将浏览器源放到其他来源上方，确认其可见，右键刷新缓存，并检查控制台中对应模块是否开启。模块跑出画面时，点击预览上方的「" + copy.resetPositions + "」。",
                      "Make sure SongRate is running on the same computer as OBS and use the full URL copied here. Place the browser source above other sources, make it visible, right-click to refresh its cache, and check that the relevant modules are enabled. If a module is off-screen, click " + copy.resetPositions + " above the preview.",
                    )}
                  </p>
                </details>
                <details>
                  <summary>{L("收到了弹幕，但分数没有变化", "Chat arrives, but the score does not change")}</summary>
                  <p>
                    {L(
                      "查看「" + copy.chatFeedTitle + "」中的未计入原因。确认当前处于评分时间、歌曲已播放足够时长，并且分数符合上面的评分规则。",
                      "Check why the message was not counted in " + copy.chatFeedTitle + ". Make sure rating is open, the song has played long enough, and the score follows the rating rules above.",
                    )}
                  </p>
                </details>
              </div>
              <div className="sr-manual-logs">
                <div className="sr-help-inline">
                  <button type="button" className="sr-help-secondary" disabled={exporting} onClick={() => void exportLogs()}>
                    {exporting ? L("正在导出…", "Exporting…") : L("导出运行日志", "Export runtime log")}
                  </button>
                  {feedback("logs")}
                </div>
                <p className="sr-help-note">
                  {L(
                    "日志包含近期弹幕和运行记录，分享前请检查其中的内容。也可以手动打开 SongRate 工作目录下的 data/logs/songrate-runtime.log。",
                    "Logs contain recent chat messages and runtime events. Review them before sharing. You can also open data/logs/songrate-runtime.log in the SongRate working folder.",
                  )}
                </p>
              </div>
            </section>

            <section id="sr-help-ai">
              <h3>{L("AI 自动配置", "Set up with an AI assistant")}</h3>
              <p>
                {L(
                  "软件文件夹中附带 AI_SETUP.md 和 llms.txt。把它们交给 AI 助手，或将下面的提示词发给能够访问此文件夹的 AI 助手，即可让它协助完成配置。请勿向无关人员分享登录凭据或 API Key。",
                  "The software folder includes AI_SETUP.md and llms.txt. Give these files to an AI assistant, or send the prompt below to an assistant that can access the folder, to get help with setup. Do not share login credentials or API keys with others.",
                )}
              </p>
              <div className="sr-help-inline">
                <button type="button" className="sr-help-secondary" onClick={() => void handleCopy("ai")}>
                  {L("复制 AI 配置提示词", "Copy AI setup prompt")}
                </button>
                {feedback("ai")}
              </div>
            </section>
          </div>
          <footer className="sr-manual-foot">
            <span>{L("按 Esc 关闭", "Press Esc to close")}</span>
            <button type="button" className="sr-help-secondary" onClick={onRestart}>
              {L("重新查看新手引导", "Replay welcome guide")}
            </button>
          </footer>
        </div>
      )}
    </div>,
    document.body,
  );
}
