import { Button } from "@radix-ui/themes";
import { HelpCircle } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Language, RatingSettings } from "../../shared/types";
import { buildWebBridgeUserscript } from "../../shared/webBridgeScript";
import "./help.css";

export const ONBOARDING_KEY = "songrate_minimal_onboarding_done_v1";

type View = "manual" | "onboarding" | null;

function hasCompletedOnboarding(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_KEY) === "1";
  } catch {
    return false;
  }
}

async function writeClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall back to the legacy copy method when clipboard access is unavailable.
    }
  }
  const active = document.activeElement as HTMLElement | null;
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  (document.querySelector(".help-dialog") ?? document.body).appendChild(area);
  area.select();
  try {
    if (!document.execCommand("copy")) throw new Error("copy failed");
  } finally {
    area.remove();
    active?.focus({ preventScroll: true });
  }
}

interface Props {
  lang: Language;
  ready: boolean;
  obsUrl: string;
  origin: string;
  rating?: RatingSettings;
  idleReturnSec?: number;
}

export function DashboardHelp({ lang, ready, obsUrl, origin, rating, idleReturnSec = 7 }: Props) {
  const zh = lang === "zh";
  const t = <T,>(cn: T, en: T): T => (zh ? cn : en);
  const [view, setView] = useState<View>(null);
  const [step, setStep] = useState(0);
  const [feedback, setFeedback] = useState<{ key: string; text: string; error?: boolean } | null>(null);
  const initialized = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const [activeHelpSection, setActiveHelpSection] = useState("start");
  const [navIndicator, setNavIndicator] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const navJumpRef = useRef<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const viewRef = useRef<View>(null);
  viewRef.current = view;

  const minScore = rating?.minScore ?? 1;
  const maxScore = rating?.maxScore ?? 10;
  const scoreStep = rating?.scoreStep ?? 1;
  const scoreRange = `${minScore}–${maxScore}`;
  const scoreDescription = zh
    ? scoreStep === 1
      ? `${scoreRange} 之间的整数（当前不接受小数）`
      : `${scoreRange} 之间的分数，支持以 ${scoreStep} 为单位的小数`
    : scoreStep === 1
      ? `a whole number from ${minScore} to ${maxScore} (decimals are currently disabled)`
      : `a score from ${minScore} to ${maxScore}, in increments of ${scoreStep}`;

  useEffect(() => {
    if (!ready || initialized.current) return;
    initialized.current = true;
    if (!hasCompletedOnboarding()) {
      setStep(0);
      setView("onboarding");
    }
  }, [ready]);

  const close = () => {
    if (viewRef.current === "onboarding") {
      try {
        window.localStorage.setItem(ONBOARDING_KEY, "1");
      } catch {
        // Keep working for this session if browser storage is disabled.
      }
    }
    setView(null);
    setFeedback(null);
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  const isOpen = view !== null;
  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = document.getElementById("root");
    const wasInert = root?.inert ?? false;
    const overflow = document.body.style.overflow;
    if (root) root.inert = true;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const items = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.getClientRects().length > 0);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (root) root.inert = wasInert;
      document.body.style.overflow = overflow;
      const target = previous && previous !== document.body && previous.isConnected ? previous : triggerRef.current;
      target?.focus({ preventScroll: true });
    };
  }, [isOpen]);

  useEffect(() => {
    if (!view) return;
    setFeedback(null);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    dialogRef.current?.focus({ preventScroll: true });
  }, [view]);

  useEffect(() => {
    if (!feedback || feedback.error) return;
    const timer = window.setTimeout(() => setFeedback(null), 2400);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const copy = async (key: string, text: string) => {
    try {
      await writeClipboard(text);
      setFeedback({ key, text: t("已复制", "Copied") });
    } catch {
      setFeedback({
        key,
        error: true,
        text:
          key === "obs"
            ? t(`复制失败，请手动复制：${obsUrl}`, `Copy failed. Copy manually: ${obsUrl}`)
            : t("复制失败，请检查浏览器剪贴板权限", "Copy failed. Check your browser's clipboard permissions."),
      });
    }
  };

  const exportLogs = async () => {
    try {
      const response = await fetch("/api/logs/export", { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "songrate-runtime.log";
      dialogRef.current?.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setFeedback({ key: "logs", text: t("运行日志已导出", "Runtime log exported") });
    } catch {
      setFeedback({
        key: "logs",
        error: true,
        text: t("导出失败，请到软件目录读取 data/logs/songrate-runtime.log", "Export failed. Open data/logs/songrate-runtime.log in the app folder."),
      });
    }
  };

  const backdropStart = useRef(false);

  const renderCopyButton = (id: "obs" | "live" | "bridge" | "ai", label: string) => {
    const text =
      id === "obs"
        ? obsUrl
        : id === "live"
          ? `${origin}/overlay`
          : id === "bridge"
            ? buildWebBridgeUserscript(origin)
            : t(
                `请阅读 SongRate 极简版软件目录中的 AI_SETUP.md 或 llms.txt，帮我检查并配置 SongRate。本地控制台地址：${origin}/dashboard`,
                `Please read AI_SETUP.md or llms.txt in the SongRate Minimal app folder and help me check and configure SongRate. Local dashboard: ${origin}/dashboard`,
              );
    const key = view === "onboarding" && id === "obs" ? "obs-guide" : id;
    const active = feedback?.key === key;
    return (
      <span className="help-action">
        <button
          type="button"
          className="mini-btn-ghost help-small-btn"
          disabled={!ready && (id === "obs")}
          onClick={() => void copy(key, text)}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="5.5" y="5.5" width="8" height="8" rx="1.8" stroke="currentColor" strokeWidth="1.3" />
            <path d="M10.5 3.5v-.2A1.8 1.8 0 0 0 8.7 1.5H3.3a1.8 1.8 0 0 0-1.8 1.8v5.4a1.8 1.8 0 0 0 1.8 1.8h.2" stroke="currentColor" strokeWidth="1.3" />
          </svg>
          {active && !feedback?.error ? t("已复制", "Copied") : label}
        </button>
        {active && (
          <span className={feedback?.error ? "help-feedback is-error" : "help-feedback"} role="status">
            {feedback?.error ? feedback.text : ""}
          </span>
        )}
      </span>
    );
  };

  const guide = [
    {
      title: t("贴入直播间链接", "Connect your live room"),
      text: t(
        "在右侧「直播间一键直连」中粘贴 B 站、抖音、Twitch 或 TikTok 的完整直播间链接。软件会自动识别平台，点击「连接」或按 Enter 即可连接。",
        "Paste the full live URL from Bilibili, Douyin, Twitch, or TikTok into Live Room Connect. SongRate detects the platform automatically. Click Connect or press Enter to connect.",
      ),
    },
    {
      title: t("自动同步音乐", "Sync your music automatically"),
      text: t(
        "在 Windows 上打开网易云、QQ 音乐或 Spotify 播放歌曲，软件会自动识别系统正在播放的音乐（SMTC），并从 LRCLIB 匹配同步歌词。",
        "Play a song in NetEase Cloud Music, QQ Music, or Spotify on Windows. SongRate detects the system media (SMTC) automatically and finds synced lyrics on LRCLIB.",
      ),
    },
    {
      title: t("添加到 OBS", "Add to OBS"),
      text: t(
        "复制极简挂件地址，在 OBS「来源」中点击 ＋，添加「浏览器」。粘贴到 URL，不要勾选「本地文件」。挂件背景默认透明。",
        "Copy the widget URL. In OBS Sources, click + and add a Browser source. Paste the URL and leave Local file unchecked. The widget background is transparent by default.",
      ),
    },
  ];
  const guideStep = guide[step] ?? guide[0]!;

  useEffect(() => {
    if (view !== "manual") return;
    setActiveHelpSection("start");
    navJumpRef.current = null;
  }, [view]);

  useLayoutEffect(() => {
    if (view !== "manual") {
      setNavIndicator(null);
      return;
    }
    const nav = navRef.current;
    if (!nav) return;
    const measure = () => {
      const active = nav.querySelector<HTMLElement>('button[aria-current="location"]');
      if (!active) return;
      const next = { left: active.offsetLeft, top: active.offsetTop, width: active.offsetWidth, height: active.offsetHeight };
      setNavIndicator((prev) => prev && prev.left === next.left && prev.top === next.top && prev.width === next.width && prev.height === next.height ? prev : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    for (const button of nav.querySelectorAll("button")) observer.observe(button);
    return () => observer.disconnect();
  }, [view, activeHelpSection, lang]);

  const jump = (id: string) => {
    setActiveHelpSection(id);
    navJumpRef.current = id;
    const target = dialogRef.current?.querySelector<HTMLElement>(`[data-help-section="${id}"]`);
    const body = bodyRef.current;
    if (!target || !body) return;
    const top = target.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
    body.scrollTo({
      top: Math.max(0, top - 8),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };

  const examples = [
    ["B 站", "https://live.bilibili.com/1925375298"],
    [t("抖音", "Douyin"), "https://live.douyin.com/123456"],
    ["Twitch", "https://www.twitch.tv/channel"],
    ["TikTok", "https://www.tiktok.com/@username/live"],
  ];

  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        variant="ghost"
        color="gray"
        size="2"
        className="help-trigger"
        aria-haspopup="dialog"
        aria-expanded={view === "manual"}
        onClick={() => setView("manual")}
      >
        <HelpCircle size={15} strokeWidth={1.5} />
        {t("使用说明", "User Guide")}
      </Button>

      {view &&
        createPortal(
          <div
            className={`help-backdrop ${view === "manual" ? "is-drawer" : "is-onboarding"}`}
            onPointerDown={(event) => {
              backdropStart.current = event.target === event.currentTarget;
            }}
            onClick={(event) => {
              if (backdropStart.current && event.target === event.currentTarget) close();
              backdropStart.current = false;
            }}
          >
            {view === "manual" ? (
              <aside
                ref={dialogRef}
                className="help-dialog help-drawer"
                role="dialog"
                aria-modal="true"
                aria-labelledby="help-manual-title"
                tabIndex={-1}
              >
                <div className="help-header">
                  <div className="help-header-row">
                    <div>
                      <h2 id="help-manual-title">{t("使用说明", "User Guide")}</h2>
                      <p className="help-subtitle">{t("SongRate 极简版 · 三步开始直播", "SongRate Minimal · Start streaming in three steps")}</p>
                    </div>
                    <button type="button" className="help-close" onClick={close} aria-label={t("关闭使用说明", "Close user guide")}>
                      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                        <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                      </svg>
                    </button>
                  </div>
                  <nav ref={navRef} className="help-nav" aria-label={t("说明目录", "Guide contents")}>
                    {navIndicator && (
                      <span
                        className="help-nav-indicator"
                        aria-hidden="true"
                        style={{ width: navIndicator.width, height: navIndicator.height, transform: `translate(${navIndicator.left}px, ${navIndicator.top}px)` }}
                      />
                    )}
                    {[
                      ["start", t("快速上手", "Quick start")],
                      ["widget", t("挂件玩法", "Widget")],
                      ["companion", t("浏览器扩展", "Extension")],
                      ["faq", t("常见问题", "Troubleshooting")],
                      ["ai", t("AI 配置", "AI setup")],
                    ].map(([id, label]) => (
                      <button type="button" key={id} aria-current={activeHelpSection === id ? "location" : undefined} onClick={() => jump(id!)}>{label}</button>
                    ))}
                  </nav>
                </div>

                <div
                  className="help-body"
                  ref={bodyRef}
                  onWheel={() => { navJumpRef.current = null; }}
                  onTouchStart={() => { navJumpRef.current = null; }}
                  onPointerDown={() => { navJumpRef.current = null; }}
                  onKeyDown={() => { navJumpRef.current = null; }}
                  onScroll={(event) => {
                    const body = event.currentTarget;
                    const bodyTop = body.getBoundingClientRect().top;
                    const sections = Array.from(body.querySelectorAll<HTMLElement>("[data-help-section]"));
                    const atBottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 2;
                    const locked = navJumpRef.current;
                    if (locked) {
                      const target = sections.find((section) => section.dataset.helpSection === locked);
                      if (!target) return;
                      const desired = Math.max(0, Math.min(body.scrollHeight - body.clientHeight, target.getBoundingClientRect().top - bodyTop + body.scrollTop - 8));
                      if (Math.abs(body.scrollTop - desired) <= 2) navJumpRef.current = null;
                      return;
                    }
                    let current = sections[0]?.dataset.helpSection ?? "start";
                    for (const section of sections) {
                      if (section.getBoundingClientRect().top - bodyTop <= 24) current = section.dataset.helpSection ?? current;
                    }
                    if (atBottom && body.scrollTop > 0) current = sections[sections.length - 1]?.dataset.helpSection ?? current;
                    setActiveHelpSection(current);
                  }}
                >
                  <section className="help-section" data-help-section="start">
                    <h3>{t("3 步快速上手", "Quick start in 3 steps")}</h3>
                    <ol className="help-steps">
                      <li>
                        <span className="help-number">1</span>
                        <div className="help-step-content">
                          <h4>{t("贴入直播间链接", "Paste your live room URL")}</h4>
                          <p>
                            {t(
                              "在右侧「直播间一键直连」粘贴 B 站 / 抖音 / Twitch / TikTok 直播间完整链接，自动识别平台后点击「连接」或按 Enter。连接后，观众发送的真实消息会立刻显示在左下方的弹幕自检区。",
                              "Paste a full Bilibili / Douyin / Twitch / TikTok live URL into Live Room Connect. The platform is detected automatically; click Connect or press Enter. Real viewer messages will appear immediately in the chat check on the lower left.",
                            )}
                          </p>
                        </div>
                      </li>
                      <li>
                        <span className="help-number">2</span>
                        <div className="help-step-content">
                          <h4>{t("全自动同步音乐", "Sync music automatically")}</h4>
                          <p>
                            {t(
                              "打开音乐播放器开始播放，Windows 会通过系统媒体（SMTC）自动识别歌曲，歌词自动从 LRCLIB 匹配。使用网页版 QQ 音乐或网易云音乐时，复制网页桥接脚本，粘贴到 Tampermonkey（篡改猴）或 Violentmonkey 并保存，然后刷新音乐网页。",
                              "Start playing music. On Windows, SongRate detects it through system media (SMTC) and finds synced lyrics on LRCLIB. For QQ Music or NetEase Cloud Music in a browser, copy the bridge script into Tampermonkey or Violentmonkey, save it, and refresh the music page.",
                            )}
                          </p>
                          {renderCopyButton("bridge", t("复制网页桥接脚本", "Copy web bridge script"))}
                        </div>
                      </li>
                      <li>
                        <span className="help-number">3</span>
                        <div className="help-step-content">
                          <h4>{t("添加到 OBS 浏览器源", "Add an OBS browser source")}</h4>
                          <p>
                            {t("在 OBS「来源」中点击 ＋，选择「浏览器」，粘贴下面复制的地址，不要勾选「本地文件」。", "In OBS Sources, click +, choose Browser, and paste the copied URL. Leave Local file unchecked.")}
                          </p>
                          {renderCopyButton("obs", t("一键复制极简挂件地址", "Copy minimal widget URL"))}
                          <p className="help-note">
                            {t(
                              <>推荐尺寸 <strong>1920×1080</strong>，与直播画布保持一致。挂件背景默认透明，无需绿幕；可在 OBS 中直接移动整个浏览器源。</>,
                              <>Recommended size: <strong>1920×1080</strong>, matching your stream canvas. The background is transparent by default, so no green screen is needed.</>,
                            )}
                          </p>
                        </div>
                      </li>
                    </ol>
                  </section>

                  <section className="help-section" data-help-section="widget">
                    <h3>{t("一个挂件，两种状态", "One widget, two views")}</h3>
                    <p>
                      {t(
                        "极简版没有排行榜，直播画面中只有一个极简挂件。平时它安静显示歌曲播放进度条与时间。",
                        "Minimal Edition has no leaderboard. A single widget quietly shows the song's playback progress and time.",
                      )}
                    </p>
                    <div className="help-morph">
                      <span>{t("播放进度", "Playback")}</span>
                      <span aria-hidden="true">⇄</span>
                      <span>{t("实时打分", "Live rating")}</span>
                    </div>
                    <p>
                      {zh ? (
                        <>歌曲播放时，观众发送 <code>{scoreRange}</code> 打分。当前接受{scoreDescription}。收到有效评分后，平均分与投票人数会柔和淡入，白点或小火箭平滑移动，变成实时打分条。连续 <strong>{idleReturnSec} 秒</strong>没有新投票，挂件会自动柔和退回播放进度条。</>
                      ) : (
                        <>While a song is playing, viewers can send {scoreDescription}. The average score and voter count fade in, and the white dot or rocket glides to the current rating. After <strong>{idleReturnSec} seconds</strong> without a new vote, the widget gently returns to playback progress.</>
                      )}
                    </p>
                    <p>{t("右侧「融合挂件开关」可自由组合以下内容，修改会立即显示在预览中：", "Freely combine these options under Unified Widget Toggles. Changes appear immediately in the preview:")}</p>
                    <ul className="help-options">
                      {(zh
                        ? ["投票气泡", "专辑封面与封面旋转", "同步歌词", "歌名与歌手", "白点 / 小火箭", "纯净浮光线 / 玻璃微胶囊"]
                        : ["Vote bubbles", "Album cover & rotation", "Synced lyrics", "Title & artist", "White dot / rocket", "Bare / glass rail"]
                      ).map((item) => <li key={item}>{item}</li>)}
                    </ul>
                  </section>

                  <section className="help-section" data-help-section="companion">
                    <h3>{t("SongRate Companion 轻量浏览器扩展", "SongRate Companion browser extension")}</h3>
                    <ol className="help-steps">
                      <li>
                        <div>
                          <h4>{t("找到扩展文件夹", "Find the extension folder")}</h4>
                          <p>{t(<>在 SongRate 文件夹中找到 <code>extension/</code> 文件夹（SongRate Companion 轻量浏览器扩展）。</>, <>Find the <code>extension/</code> folder (SongRate Companion) inside the SongRate folder.</>)}</p>
                        </div>
                      </li>
                      <li>
                        <div>
                          <h4>{t("在 Chrome / Edge 中加载", "Load it in Chrome / Edge")}</h4>
                          <p>{t(<>打开 <code>chrome://extensions</code> 或 <code>edge://extensions</code>，开启右上角「开发者模式」，点击「加载已解压的扩展程序」，选择 <code>extension/</code> 文件夹。</>, <>Open <code>chrome://extensions</code> or <code>edge://extensions</code>, turn on Developer mode, click “Load unpacked”, and choose the <code>extension/</code> folder.</>)}</p>
                        </div>
                      </li>
                      <li>
                        <div>
                          <h4>{t("打开抖音 / TikTok 直播间或网页音乐", "Open a Douyin / TikTok live room or web music player")}</h4>
                          <p>{t("保持 SongRate 运行，用已登录的浏览器打开抖音或 TikTok 直播间网页，扩展会把页面上的新弹幕推送到本机 SongRate，无需弹幕桥接程序。网页版音乐播放器也可以通过扩展同步歌曲。手机分享短链请先在浏览器打开，再使用扩展或复制完整链接。", "Keep SongRate running and open the Douyin or TikTok live room in your signed-in browser. The extension forwards new chat to local SongRate, so no chat bridge is needed. Web music players can also sync songs through the extension. Open mobile share short links in the browser first, then use the extension or copy the full URL.")}</p>
                        </div>
                      </li>
                    </ol>
                    <p className="help-note">{t("页面底部的「高级选项」默认收起，里面有：忽略浏览器视频（仅识别音乐软件）、防误触前缀打分、可选 B 站 SESSDATA（风控时补填）。", "The collapsed Advanced options at the bottom of the page contain: ignore browser videos (music apps only), prefix-only scoring, and optional Bilibili SESSDATA for risk control.")}</p>
                  </section>

                  <section className="help-section" data-help-section="faq">
                    <h3>{t("常见问题排查", "Troubleshooting")}</h3>
                    <div className="help-faqs">
                      <details>
                        <summary>{t("链接无法识别，或连不上弹幕", "Live URL not recognized, or no chat")}</summary>
                        <div className="help-faq-content">
                          <p>{t("请从电脑浏览器地址栏复制完整的直播间链接。手机分享短链、视频页或个人主页可能无法识别。", "Copy the full live room URL from your desktop browser's address bar. Mobile short links, video pages, and profile pages may not be recognized.")}</p>
                          <dl className="help-examples">
                            {examples.map(([name, url]) => (
                              <div key={name}><dt>{name}</dt><dd><code>{url}</code></dd></div>
                            ))}
                          </dl>
                          <p>{t("纯数字房间号按 B 站识别，抖音直播间请使用完整链接。连接后查看下方状态；若没有弹幕，确认直播已开始并发送一条「你好」测试普通消息，或断开后重新连接。", "A numeric room ID is treated as Bilibili; use a full URL for Douyin. Check the connection status and confirm the stream is live. Send a plain message such as “hello” to test, or disconnect and reconnect.")}</p>
                          <p>{t("抖音需要本机运行弹幕桥接程序（默认端口 1088）。Twitch 和 TikTok 需要电脑能访问对应平台。", "Douyin requires a local chat bridge (default port 1088). Twitch and TikTok require network access to those platforms.")}</p>
                        </div>
                      </details>
                      <details>
                        <summary>{t("歌名或歌词没有同步", "Song title or lyrics are not syncing")}</summary>
                        <div className="help-faq-content">
                          <p>{t("确认音乐正在播放，可暂停后重新播放，或切换到下一首再切回。优先只保留一个正在播放的音乐来源。", "Make sure music is playing. Pause and resume, or switch songs and switch back. Keep only one music source playing if possible.")}</p>
                          <p>{t("网页版请确认脚本已启用、音乐网页未关闭；端口变化后需重新复制脚本并刷新网页。软件会优先使用网页桥接传来的歌曲。", "For web players, check that the script is enabled and the music page is open. If the port changes, copy the script again and refresh the page. Web bridge music takes priority while active.")}</p>
                          <p>{t("歌词需要联网从 LRCLIB 匹配。请检查「同步歌词」开关和网络；若 LRCLIB 没有收录该歌曲，歌词会自动隐藏，不影响播放进度和打分。", "Lyrics require an internet connection to LRCLIB. Check the Synced Lyrics toggle and your network. If LRCLIB has no lyrics for the song, the lyric line hides automatically without affecting playback or ratings.")}</p>
                        </div>
                      </details>
                      <details>
                        <summary>{t("OBS 里看不到画面", "Nothing appears in OBS")}</summary>
                        <div className="help-faq-content">
                          <p>{t("保持 SongRate 运行窗口开启（可以最小化）。确认 OBS 添加的是「浏览器」源、未勾选「本地文件」，且该来源位于画面上层并已开启小眼睛。没有识别到歌曲时，挂件会隐藏。", "Keep SongRate running (minimizing is fine). Use a Browser source with Local file unchecked, and place it above other sources with visibility enabled. The widget hides when no song is detected.")}</p>
                          <p>{t("重新复制最新的挂件地址，或在 OBS 浏览器源属性中刷新缓存。若 OBS 与 SongRate 在同一台电脑上，请保留地址中的 127.0.0.1 和端口。", "Copy the latest widget URL again, or refresh the cache in the OBS browser source properties. Keep the 127.0.0.1 address and port when OBS and SongRate run on the same computer.")}</p>
                        </div>
                      </details>
                      <details>
                        <summary>{t("弹幕打分或开关更改没有生效", "Ratings or toggle changes don't appear")}</summary>
                        <div className="help-faq-content">
                          <p>{zh ? <>先确认控制台已识别到歌曲，再发送{scoreDescription}，同一位观众以最新一次评分计算。未计入的弹幕会在自检区显示原因。</> : <>Make sure a song is detected, then send {scoreDescription}. Each viewer's latest rating is used by default. Messages that don't count show a reason in the chat check.</>}</p>
                          <p>{t("控制台复制的完整地址包含当时的显示设置。若 OBS 未随开关变化而更新，请重新复制地址并替换。也可以使用不带参数的挂件地址，它会始终跟随控制台设置。", "The full URL copied from the dashboard includes the display settings at that moment. If OBS doesn't reflect later changes, replace its URL with a fresh copy. You can also use the plain widget URL, which always follows the dashboard settings.")}</p>
                          {renderCopyButton("live", t("复制自动跟随设置的地址", "Copy auto-syncing widget URL"))}
                        </div>
                      </details>
                    </div>
                    <div className="help-logs">
                      <div>
                        <h4>{t("运行日志", "Runtime logs")}</h4>
                        <p>{t(<>遇到无法解决的问题，可导出日志，或在软件目录中找到 <code>data/logs/songrate-runtime.log</code>。日志可能包含观众昵称和弹幕，分享前请先检查。</>, <>If a problem persists, export the logs or find <code>data/logs/songrate-runtime.log</code> in the app folder. Logs may contain viewer names and chat; review them before sharing.</>)}</p>
                      </div>
                      <button type="button" className="mini-btn-ghost help-small-btn" onClick={() => void exportLogs()}>
                        {t("导出运行日志", "Export runtime logs")}
                      </button>
                      {feedback?.key === "logs" && (
                        <span className={feedback.error ? "help-feedback is-error help-full" : "help-feedback help-full"} role="status">{feedback.text}</span>
                      )}
                    </div>
                  </section>

                  <section className="help-section" data-help-section="ai">
                    <h3>{t("AI 自动配置", "AI-assisted setup")}</h3>
                    <p>
                      {t(
                        <>将软件目录中的 <code>AI_SETUP.md</code> 或 <code>llms.txt</code> 交给外部 AI 助手，即可让它接管启动、连接直播间、同步音乐和挂件配置。只需告知它你的直播间地址，无需发送登录凭据。</>,
                        <>Give <code>AI_SETUP.md</code> or <code>llms.txt</code> from the app folder to an external AI assistant to handle startup, live chat, music sync, and widget setup. Provide your live room URL, and don't share login credentials unnecessarily.</>,
                      )}
                    </p>
                    {renderCopyButton("ai", t("复制给 AI 助手的指令", "Copy instructions for AI assistant"))}
                  </section>
                </div>

                <div className="help-footer">
                  <UpdateCheck zh={zh} />
                  <button
                    type="button"
                    className="mini-btn-ghost help-replay"
                    onClick={() => {
                      setStep(0);
                      setView("onboarding");
                    }}
                  >
                    {t("重新查看新手引导", "Replay onboarding guide")}
                  </button>
                </div>
              </aside>
            ) : (
              <div
                ref={dialogRef}
                className="help-dialog help-onboarding"
                role="dialog"
                aria-modal="true"
                aria-labelledby="help-onboarding-title"
                tabIndex={-1}
              >
                <div className="help-onboarding-top">
                  <span className="help-kicker">{t("SongRate 极简版 · 新手引导", "SongRate Minimal · Getting started")}</span>
                  <button type="button" className="mini-link-btn" onClick={close}>{t("跳过", "Skip")}</button>
                </div>
                <ol className="help-progress" aria-label={t(`第 ${step + 1} 步，共 3 步`, `Step ${step + 1} of 3`)}>
                  {[0, 1, 2].map((index) => (
                    <li key={index} className={index === step ? "is-current" : index < step ? "is-done" : ""} aria-current={index === step ? "step" : undefined}>
                      <span className="help-progress-line" />
                      <span>Step {index + 1}</span>
                    </li>
                  ))}
                </ol>
                <div className="help-onboarding-content" aria-live="polite">
                  <h2 id="help-onboarding-title">{guideStep.title}</h2>
                  <p>{guideStep.text}</p>
                  {step === 0 && (
                    <p className="help-note">{t("连接后，在直播间发一条「你好」，左下方的弹幕自检区会显示这条消息。", "Once connected, send “hello” in chat. It will appear in the chat check on the lower left.")}</p>
                  )}
                  {step === 1 && (
                    <div className="help-onboarding-extra">
                      <p className="help-note">{t("使用网页版 QQ 音乐 / 网易云音乐？将桥接脚本安装到 Tampermonkey 等脚本管理器，再刷新音乐网页。", "Using QQ Music or NetEase Cloud Music on the web? Install the bridge in Tampermonkey or a similar extension, then refresh the music page.")}</p>
                      {renderCopyButton("bridge", t("复制网页桥接脚本", "Copy web bridge script"))}
                    </div>
                  )}
                  {step === 2 && (
                    <div className="help-onboarding-extra">
                      <p className="help-note">{t(<>推荐尺寸 <strong>1920×1080</strong>。观众发送 {scoreRange} 即可给歌曲打分。随时可点击右上角「使用说明」查看详情。</>, <>Recommended size: <strong>1920×1080</strong>. Viewers can send {scoreRange} to rate a song. Open User Guide at the top right anytime.</>)}</p>
                      {renderCopyButton("obs", t("一键复制极简挂件地址", "Copy minimal widget URL"))}
                    </div>
                  )}
                </div>
                <div className="help-onboarding-footer">
                  <button type="button" className="mini-btn-ghost" disabled={step === 0} onClick={() => { setFeedback(null); setStep((s) => Math.max(0, s - 1)); }}>
                    {t("上一步", "Back")}
                  </button>
                  {step < 2 ? (
                    <button type="button" className="mini-btn-primary" onClick={() => { setFeedback(null); setStep((s) => Math.min(2, s + 1)); }}>
                      {t("下一步", "Next")}
                    </button>
                  ) : (
                    <button type="button" className="mini-btn-primary" onClick={close}>{t("知道了，开始使用", "Got it, let's start")}</button>
                  )}
                </div>
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

interface VersionCheckPayload {
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  releaseUrl: string;
  offline: boolean;
}

/** Subtle in-app update check (GitHub Releases, minimal releases preferred). Never blocks the UI. */
function UpdateCheck({ zh }: { zh: boolean }) {
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<VersionCheckPayload | null>(null);
  const [failed, setFailed] = useState(false);

  const check = async () => {
    setChecking(true);
    setFailed(false);
    try {
      const response = await fetch("/api/version/check?force=1", { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setResult((await response.json()) as VersionCheckPayload);
    } catch {
      setFailed(true);
    } finally {
      setChecking(false);
    }
  };

  let note: string | null = null;
  if (failed) note = zh ? "暂时无法检查更新" : "Unable to check right now";
  else if (result?.offline) note = zh ? `当前 v${result.currentVersion} · 离线，未能连接 GitHub` : `Current v${result.currentVersion} · offline, GitHub unreachable`;
  else if (result?.hasUpdate && result.latestVersion) note = zh ? `发现新版本 v${result.latestVersion}` : `New version v${result.latestVersion}`;
  else if (result) note = zh ? `当前 v${result.currentVersion} · 已是最新` : `Current v${result.currentVersion} · up to date`;

  return (
    <span className="help-update-check">
      <button type="button" className="mini-link-btn help-update-btn" disabled={checking} onClick={() => void check()}>
        {checking ? (zh ? "检查中…" : "Checking…") : zh ? "检查更新" : "Check for updates"}
      </button>
      {note && (
        <span className="help-update-note" role="status">
          {note}
          {result?.hasUpdate && (
            <>
              {" · "}
              <a href={result.releaseUrl} target="_blank" rel="noreferrer">{zh ? "前往下载" : "Download"}</a>
            </>
          )}
        </span>
      )}
    </span>
  );
}
