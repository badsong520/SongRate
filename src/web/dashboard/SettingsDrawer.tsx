import { useEffect, useRef, useState } from "react";
import {
  APPEARANCE_SWATCHES,
  DEFAULT_APPEARANCE,
  applyAppearancePreset,
  normalizeAppearance,
  type ScaleTarget,
} from "../../shared/appearance";
import { formatSessionRanking } from "../../shared/leaderboardText";
import type { AppSettings, LiveState } from "../../shared/types";
import { post } from "../shared/api";
import { localizeStatus, type Copy } from "../shared/i18n";
import {
  ChoiceRow,
  GroupCard,
  Stepper,
  Switch,
  ToggleRow,
  UpdateBadge,
  WebBridgeCopyButton,
} from "./DashboardControls";

const NOW_PLAYING_RELEASES = "https://github.com/Widdit/now-playing-service/releases";

export function SettingsDrawer({
  copy,
  draft,
  state,
  onClose,
  onDraft,
  onCommit,
}: {
  copy: Copy;
  draft: AppSettings;
  state: LiveState;
  onClose: () => void;
  onDraft: (next: AppSettings) => void;
  onCommit: (patch: Partial<AppSettings> | Record<string, unknown>) => Promise<AppSettings>;
}) {
  const nowPlayingDown =
    draft.musicSource === "now-playing"
      ? state.musicStatus.status !== "connected"
      : draft.musicSource === "auto" && state.musicStatus.detail.includes("demo");

  const setRating = (patch: Partial<AppSettings["rating"]>) => {
    void onCommit({ rating: { ...draft.rating, ...patch } });
  };
  const urlTimer = useRef<number | null>(null);
  const appearanceTimer = useRef<number | null>(null);
  const [scaleTarget, setScaleTarget] = useState<ScaleTarget>("all");
  const [customAccent, setCustomAccent] = useState(false);
  const appearance = normalizeAppearance(draft.overlay.appearance ?? DEFAULT_APPEARANCE);
  const saveNowPlayingUrl = (nowPlayingUrl: string) => {
    const connections = { ...draft.connections, nowPlayingUrl };
    onDraft({ ...draft, connections });
    if (urlTimer.current) window.clearTimeout(urlTimer.current);
    urlTimer.current = window.setTimeout(() => {
      void onCommit({ connections });
    }, 280);
  };
  const saveAppearance = (nextAppearance: ReturnType<typeof normalizeAppearance>) => {
    const overlay = { ...draft.overlay, appearance: nextAppearance };
    onDraft({ ...draft, overlay });
    if (appearanceTimer.current) window.clearTimeout(appearanceTimer.current);
    appearanceTimer.current = window.setTimeout(() => {
      void onCommit({ overlay: { appearance: nextAppearance } });
    }, 80);
  };
  const scaleValue =
    scaleTarget === "all"
      ? appearance.scaleAll
      : scaleTarget === "nowPlaying"
        ? appearance.scaleNowPlaying
        : scaleTarget === "rating"
          ? appearance.scaleRating
          : scaleTarget === "leaderboard"
            ? appearance.scaleLeaderboard
            : appearance.scaleBubble;
  const setScaleValue = (next: number) => {
    const key =
      scaleTarget === "all"
        ? "scaleAll"
        : scaleTarget === "nowPlaying"
          ? "scaleNowPlaying"
          : scaleTarget === "rating"
            ? "scaleRating"
            : scaleTarget === "leaderboard"
              ? "scaleLeaderboard"
              : "scaleBubble";
    saveAppearance(normalizeAppearance({ ...appearance, preset: "custom", [key]: next }, appearance));
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>{copy.moreSettings}</h2>
          <button className="gear" onClick={onClose} aria-label={copy.moreSettings}>×</button>
        </header>

        <section className="appearance-section">
          <div className="appearance-head">
            <h3>{copy.appearanceTitle}</h3>
            <button className="reset-look" onClick={() => saveAppearance({ ...DEFAULT_APPEARANCE })}>
              ↺ {copy.restoreDefault}
            </button>
          </div>
          <div className="preset-row">
            {([
              ["glacier", copy.presetGlacier, "#B6EEE0"],
              ["deepspace", copy.presetDeepspace, "#DCE8F2"],
              ["sakura", copy.presetSakura, "#F2D2DC"],
            ] as const).map(([id, label, color]) => (
              <button
                key={id}
                className={`preset-card ${appearance.preset === id ? "on" : ""}`}
                onClick={() => saveAppearance(applyAppearancePreset(id, appearance))}
              >
                <i style={{ background: color }} />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <div className="scale-pills">
            {([
              ["all", copy.scaleAll],
              ["nowPlaying", copy.nowPlaying],
              ["rating", copy.scaleRating],
              ["leaderboard", copy.scaleLeaderboard],
              ["bubble", copy.scaleBubble],
            ] as const).map(([id, label]) => (
              <button key={id} className={scaleTarget === id ? "on" : ""} onClick={() => setScaleTarget(id)}>
                {label}
              </button>
            ))}
          </div>
          <label className="slider-row">
            <span>{copy.sizeScale}</span>
            <b>{Math.round(scaleValue * 100)}%</b>
            <input
              className="studio-slider"
              type="range"
              min={70}
              max={140}
              step={5}
              value={Math.round(scaleValue * 100)}
              onChange={(event) => setScaleValue(Number(event.target.value) / 100)}
            />
          </label>
          <label className="slider-row">
            <span>{copy.cardOpacity}</span>
            <b>{Math.round(appearance.cardAlpha * 100)}%</b>
            <input
              className="studio-slider"
              type="range"
              min={30}
              max={90}
              step={1}
              value={Math.round(appearance.cardAlpha * 100)}
              onChange={(event) =>
                saveAppearance(normalizeAppearance({ ...appearance, preset: "custom", cardAlpha: Number(event.target.value) / 100 }, appearance))
              }
            />
          </label>
          <label className="slider-row">
            <span>{copy.bubbleOpacity}</span>
            <b>{Math.round(appearance.bubbleAlpha * 100)}%</b>
            <input
              className="studio-slider"
              type="range"
              min={40}
              max={100}
              step={1}
              value={Math.round(appearance.bubbleAlpha * 100)}
              onChange={(event) =>
                saveAppearance(normalizeAppearance({ ...appearance, preset: "custom", bubbleAlpha: Number(event.target.value) / 100 }, appearance))
              }
            />
          </label>
          <div className="swatch-row">
            {APPEARANCE_SWATCHES.map((color) => (
              <button
                key={color}
                className={`swatch ${appearance.accent === color ? "on" : ""}`}
                style={{ background: color }}
                aria-label={color}
                onClick={() =>
                  saveAppearance(
                    normalizeAppearance(
                      {
                        ...appearance,
                        preset: "custom",
                        accent: color,
                        bubbleColor: appearance.syncBubbleColor ? color : appearance.bubbleColor,
                      },
                      appearance,
                    ),
                  )
                }
              />
            ))}
            <label className={`swatch custom ${customAccent ? "on" : ""}`}>
              +
              <input
                type="color"
                value={appearance.accent}
                onChange={(event) => {
                  setCustomAccent(true);
                  const color = event.target.value.toUpperCase();
                  saveAppearance(
                    normalizeAppearance(
                      {
                        ...appearance,
                        preset: "custom",
                        accent: color,
                        bubbleColor: appearance.syncBubbleColor ? color : appearance.bubbleColor,
                      },
                      appearance,
                    ),
                  );
                }}
              />
            </label>
          </div>
          <div className="toggle-row">
            <span>{copy.syncBubbleColor}</span>
            <Switch
              size="sub"
              checked={appearance.syncBubbleColor}
              onChange={(syncBubbleColor) =>
                saveAppearance(
                  normalizeAppearance(
                    {
                      ...appearance,
                      preset: "custom",
                      syncBubbleColor,
                      bubbleColor: syncBubbleColor ? appearance.accent : appearance.bubbleColor,
                    },
                    appearance,
                  ),
                )
              }
            />
          </div>
          {!appearance.syncBubbleColor && (
            <div className="swatch-row bubble-swatches">
              {APPEARANCE_SWATCHES.map((color) => (
                <button
                  key={`bubble-${color}`}
                  className={`swatch ${appearance.bubbleColor === color ? "on" : ""}`}
                  style={{ background: color }}
                  aria-label={color}
                  onClick={() =>
                    saveAppearance(normalizeAppearance({ ...appearance, preset: "custom", bubbleColor: color }, appearance))
                  }
                />
              ))}
            </div>
          )}
          <div className="toggle-row edge-bright-toggle">
            <span>{draft.language === "en" ? "Bright-scene fallback" : "亮场兜底"}</span>
            <Switch
              size="sub"
              checked={draft.overlay.brightSceneFallback === true}
              onChange={(brightSceneFallback) =>
                void onCommit({ overlay: { ...draft.overlay, brightSceneFallback } })
              }
            />
          </div>

        </section>

        <section>
          <h3>{copy.musicSource}</h3>
          <div className="source-seg">
            {([
              ["auto", copy.autoDetect],
              ["demo", copy.demo],
              ["now-playing", copy.nowPlayingService],
              ["smtc", copy.smtc],
            ] as const)
              .filter(([id]) => state.demoMode === true || id !== "demo")
              .map(([id, label]) => (
              <button
                key={id}
                className={draft.musicSource === id ? "on" : ""}
                onClick={() => void onCommit({ musicSource: id })}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="helper">{localizeStatus(state.musicStatus.detail, draft.language)}</p>
          <div className="edge-reconnect-row">
            <button type="button" className="subtle-pill" onClick={() => void post("/api/music/redetect")}>
              {draft.language === "en" ? "Detect music again" : "重新检测"}
            </button>
          </div>
          {nowPlayingDown && (
            <p className="helper">
              {copy.nowPlayingMissing}{" "}
              <a href={NOW_PLAYING_RELEASES} target="_blank" rel="noreferrer">{copy.nowPlayingDownload}</a>
            </p>
          )}
          <WebBridgeCopyButton copy={copy} />
          {(draft.musicSource === "smtc" || draft.musicSource === "auto") && (
            <div className="smtc-lock-setting">
              <div className="toggle-row check-row smtc-ignore-row">
                <span>
                  {draft.language === "en"
                    ? "Prefer music apps; ignore browser tabs (Windows SMTC)"
                    : "优先识别音乐软件，忽略浏览器标签页（Windows SMTC）"}
                </span>
                <Switch
                  size="sub"
                  checked={draft.connections.smtcIgnoreBrowsers !== false}
                  onChange={(smtcIgnoreBrowsers) =>
                    void onCommit({ connections: { ...draft.connections, smtcIgnoreBrowsers } })
                  }
                />
              </div>
              <label>
                {draft.language === "en" ? "Lock to music app (optional)" : "锁定音乐软件（可选）"}
                <input
                  defaultValue={draft.connections.smtcPreferredApp ?? ""}
                  placeholder={draft.language === "en" ? "e.g. CloudMusic, QQMusic, Spotify" : "例如 CloudMusic、QQMusic、Spotify"}
                  onBlur={(event) =>
                    void onCommit({
                      connections: { ...draft.connections, smtcPreferredApp: event.target.value.trim() },
                    })
                  }
                />
              </label>
            </div>
          )}
          {(draft.musicSource === "now-playing" || draft.musicSource === "auto") && (
            <label>
              {copy.nowPlayingPort}
              <input
                value={draft.connections.nowPlayingUrl}
                onChange={(event) => saveNowPlayingUrl(event.target.value)}
              />
            </label>
          )}
        </section>

        <section>
          <h3>{copy.ratingRules}</h3>
          <div className="timing-setting">
            <span className="field-label">{copy.ratingTiming}</span>
            <div className="source-seg timing-seg" role="radiogroup" aria-label={copy.ratingTiming}>
              {([
                ["during-song", copy.ratingTimingDuring],
                ["after-song", copy.ratingTimingAfter],
              ] as const).map(([id, label]) => {
                const current = draft.rating.ratingTimingMode === "after-song" ? "after-song" : "during-song";
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={current === id}
                    className={current === id ? "on" : ""}
                    onClick={() => setRating({ ratingTimingMode: id })}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {draft.rating.ratingTimingMode === "during-song" && <p className="helper">{copy.ratingTimingHint}</p>}
          </div>
          <div className="timing-setting">
            <span className="field-label">{draft.language === "en" ? "Score trigger" : "打分触发方式"}</span>
            <div
              className="source-seg timing-seg"
              role="radiogroup"
              aria-label={draft.language === "en" ? "Score trigger" : "打分触发方式"}
            >
              {([
                ["any-number", draft.language === "en" ? "Any number" : "直接发数字"],
                ["prefix", draft.language === "en" ? "Prefix only" : "带标记才算"],
              ] as const).map(([id, label]) => {
                const current = draft.rating.scoreTriggerMode === "prefix" ? "prefix" : "any-number";
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={current === id}
                    className={current === id ? "on" : ""}
                    onClick={() => setRating({ scoreTriggerMode: id })}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <p className="helper">
              {draft.rating.scoreTriggerMode === "prefix"
                ? draft.language === "en"
                  ? "Only explicit scores count: #8, #8.5, 8分, 评分8, 打分8.5, score 8. A bare “6” in chat is ignored."
                  : "只有带标记的分数才计入：#8、#8.5、8分、评分8、打分8.5、score 8。聊天里随手发的「6」不会被当成打分。"
                : draft.language === "en"
                  ? "Only chat messages that are strictly a standalone number in range (1–10, or x.5 with decimals) count as a score; numbers inside sentences are ignored. Switch to Prefix only for stricter matching."
                  : "只有整条弹幕本身是范围内的纯数字（1–10，开小数时含 x.5）时才算打分，句子中夹带的数字不会误计入。如需更严格，可切换为「带标记才算」。"}
            </p>
          </div>
          <Stepper
            label={draft.language === "en" ? "Track-switch cooldown" : "切歌防串分冷却"}
            value={draft.rating.switchCooldownSec ?? 5}
            unit={copy.secondsUnit}
            min={0}
            max={15}
            onChange={(switchCooldownSec) => setRating({ switchCooldownSec })}
          />
          <p className="helper">
            {draft.language === "en"
              ? "During in-song rating, votes in the first seconds after a new song starts are ignored, so delayed votes for the previous song are not counted. 0 = off. Manual start is not affected."
              : "边播边评时，新歌开始后的前几秒不收打分，避免直播延迟导致上一首歌的票串到新歌。0 = 关闭；手动开始评分不受影响。"}
          </p>
          <Stepper
            label={copy.ratingDurationShort}
            value={draft.rating.ratingDurationSec}
            unit={copy.secondsUnit}
            min={5}
            max={600}
            onChange={(ratingDurationSec) => setRating({ ratingDurationSec })}
          />
          <Stepper
            label={copy.settlementStay}
            value={draft.rating.settlementDurationSec ?? 30}
            unit={copy.secondsUnit}
            min={5}
            max={60}
            onChange={(settlementDurationSec) => setRating({ settlementDurationSec, finalDisplaySec: settlementDurationSec })}
          />
          <Stepper
            label={copy.minPlayTrigger}
            value={draft.rating.minPlayDurationSec}
            unit={copy.secondsUnit}
            min={0}
            max={600}
            onChange={(minPlayDurationSec) => setRating({ minPlayDurationSec })}
          />
        </section>

        <section>
          <h3>{copy.boardDetails}</h3>
          <Stepper
            label={copy.boardCount}
            value={draft.overlay.leaderboardMaxItems ?? 5}
            min={1}
            max={10}
            onChange={(leaderboardMaxItems) => void onCommit({ overlay: { ...draft.overlay, leaderboardMaxItems } })}
          />
          <Stepper
            label={copy.autoExpandSec}
            value={draft.overlay.leaderboardPeekSec ?? 5}
            unit={copy.secondsUnit}
            min={2}
            max={15}
            onChange={(leaderboardPeekSec) => void onCommit({ overlay: { ...draft.overlay, leaderboardPeekSec } })}
          />
          <BoardQuickActions copy={copy} language={draft.language} entries={state.leaderboard} />
        </section>

        <BackupSection language={draft.language} onImported={onDraft} />

        <p className="drawer-foot">{copy.settingsLive}</p>
      </aside>
    </div>
  );
}

function BoardQuickActions({
  copy,
  language,
  entries,
}: {
  copy: Copy;
  language: AppSettings["language"];
  entries: LiveState["leaderboard"];
}) {
  const [copied, setCopied] = useState(false);
  const [cleared, setCleared] = useState(false);

  const copyRanking = async () => {
    await navigator.clipboard.writeText(formatSessionRanking(entries, language));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const clearRanking = async () => {
    await post("/api/leaderboard/clear");
    setCleared(true);
    window.setTimeout(() => setCleared(false), 1800);
  };

  return (
    <div className="board-actions">
      <button className="subtle-pill" onClick={() => void copyRanking()}>
        {copied ? copy.sessionRankingCopied : copy.copySessionRanking}
      </button>
      <button className="subtle-pill" onClick={() => void clearRanking()}>
        {cleared ? copy.sessionRankingCleared : copy.clearSessionRanking}
      </button>
    </div>
  );
}

function downloadUrl(url: string, filename: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** Settings backup / restore (secrets excluded) and session song rating CSV export. */
function BackupSection({
  language,
  onImported,
}: {
  language: AppSettings["language"];
  onImported: (settings: AppSettings) => void;
}) {
  const en = language === "en";
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");

  const importFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const response = await fetch("/api/settings/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      const data = (await response.json()) as { ok?: boolean; settings?: AppSettings; error?: string };
      if (!response.ok || !data.ok || !data.settings) throw new Error(data.error || String(response.status));
      onImported(data.settings);
      setMessage(en ? "Settings imported" : "配置已导入");
    } catch {
      setMessage(en ? "Import failed: not a valid SongRate settings file" : "导入失败：不是有效的 SongRate 配置文件");
    }
  };

  return (
    <section className="backup-section">
      <h3>{en ? "Backup & export" : "备份与导出"}</h3>
      <div className="board-actions">
        <button className="subtle-pill" onClick={() => downloadUrl("/api/settings/export", "songrate-settings.json")}>
          {en ? "Export settings" : "导出配置"}
        </button>
        <button className="subtle-pill" onClick={() => fileRef.current?.click()}>
          {en ? "Import settings" : "导入配置"}
        </button>
        <button className="subtle-pill" onClick={() => downloadUrl("/api/session/export.csv", "songrate-session-songs.csv")}>
          {en ? "Export song ratings (CSV)" : "导出歌单评分 (CSV)"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void importFile(file);
          }}
        />
      </div>
      <p className="helper">
        {en
          ? "Exported settings never include your Bilibili SESSDATA or TikTok API key."
          : "导出的配置不包含 B 站 SESSDATA 和 TikTok API Key，避免误分享泄露。"}
      </p>
      {message && (
        <p className="helper" role="status">
          {message}
        </p>
      )}
    </section>
  );
}

