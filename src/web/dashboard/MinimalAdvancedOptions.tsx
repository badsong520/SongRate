import { useRef, useState } from "react";
import type { LiveState } from "../../shared/types";
import { SwitchRow } from "./MinimalControls";

interface MinimalAdvancedOptionsProps {
  isZh: boolean;
  state: LiveState;
  saveAdvanced: (patch: Record<string, unknown>) => Promise<void>;
  onSessdataSaved: () => void;
  downloadFile: (url: string, filename: string) => void;
  importSettingsFile: (file: File) => Promise<void>;
}

export function MinimalAdvancedOptions({
  isZh,
  state,
  saveAdvanced,
  onSessdataSaved,
  downloadFile,
  importSettingsFile,
}: MinimalAdvancedOptionsProps) {
  const [advancedSessdata, setAdvancedSessdata] = useState("");
  const importInputRef = useRef<HTMLInputElement | null>(null);

  return (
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
                          onSessdataSaved();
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
  );
}
