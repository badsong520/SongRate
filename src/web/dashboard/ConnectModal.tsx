import { useEffect, useRef, useState } from "react";
import { extractRoomId, shortLiveLinkHint, type ConnectPlatform } from "../../shared/roomId";
import type { AppSettings, LiveState } from "../../shared/types";
import { post } from "../shared/api";
import { localizeStatus, type Copy } from "../shared/i18n";
import { SecretField, roomLabel } from "./DashboardControls";

export function ConnectModal({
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
  const [platform, setPlatform] = useState<ConnectPlatform>("bilibili");
  const [advanced, setAdvanced] = useState(false);
  const saveTimer = useRef<number | null>(null);
  const queueSave = (connections: AppSettings["connections"]) => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void onCommit({ connections });
    }, 280);
  };
  const [connectError, setConnectError] = useState("");
  const status = state.adapters.find((item) => item.id === platform);
  const connected = status?.status === "connected";
  const value = roomLabel(platform, draft);
  const placeholder =
    platform === "bilibili"
      ? copy.bilibiliPlaceholder
      : platform === "douyin"
        ? copy.douyinPlaceholder
        : platform === "twitch"
          ? copy.twitchPlaceholder
          : copy.tiktokPlaceholder;

  const setRoom = (raw: string) => {
    const shortHint = shortLiveLinkHint(raw);
    if (shortHint) {
      // Keep the short link visible and explain how to get the full live room link.
      const connections = { ...draft.connections };
      if (platform === "douyin") connections.douyinRoomId = raw.trim();
      if (platform === "tiktok") connections.tiktokUsername = raw.trim();
      onDraft({ ...draft, connections });
      setConnectError(draft.language === "en" ? shortHint.en : shortHint.zh);
      return;
    }
    if (connectError) setConnectError("");
    const extracted = extractRoomId(platform, raw);
    const connections = { ...draft.connections };
    if (platform === "bilibili") connections.bilibiliRoomId = extracted;
    if (platform === "douyin") connections.douyinRoomId = extracted;
    if (platform === "twitch") connections.twitchChannel = extracted;
    if (platform === "tiktok") connections.tiktokUsername = extracted;
    onDraft({ ...draft, connections });
    queueSave(connections);
  };

  const patchConnections = (patch: Partial<AppSettings["connections"]>) => {
    const connections = { ...draft.connections, ...patch };
    onDraft({ ...draft, connections });
    queueSave(connections);
  };

  const connect = async () => {
    const shortHint = shortLiveLinkHint(value);
    if (shortHint) {
      setConnectError(draft.language === "en" ? shortHint.en : shortHint.zh);
      return;
    }
    const extracted = extractRoomId(platform, value);
    const connections = { ...draft.connections };
    if (platform === "bilibili") connections.bilibiliRoomId = extracted;
    if (platform === "douyin") connections.douyinRoomId = extracted;
    if (platform === "twitch") connections.twitchChannel = extracted;
    if (platform === "tiktok") connections.tiktokUsername = extracted;
    await onCommit({ connections });
    const result = await post("/api/chat/connect", { platform, connections });
    if (!result.ok) setConnectError(result.error || copy.errRequestFailed);
    else setConnectError("");
  };

  const roomFieldLabel =
    platform === "bilibili"
      ? copy.bilibili
      : platform === "douyin"
        ? copy.douyinLiveRoom
        : platform === "twitch"
          ? copy.twitch
          : copy.tiktok;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="glass-modal" onClick={(event) => event.stopPropagation()}>
        <header className="modal-head">
          <div>
            <h2>{copy.connectLive}</h2>
            <p className="modal-sub">{copy.connectSubtitle}</p>
          </div>
          <button className="modal-close" onClick={onClose} aria-label={copy.closeModal}>×</button>
        </header>
        <div className="platform-seg">
          {([
            ["bilibili", copy.platformBilibili, <BilibiliIcon key="bili" />],
            ["douyin", copy.platformDouyin, <DouyinIcon key="douyin" />],
            ["twitch", copy.platformTwitch, <TwitchIcon key="twitch" />],
            ["tiktok", copy.platformTiktok, <TiktokIcon key="tiktok" />],
          ] as const).map(([id, label, icon]) => (
            <button key={id} className={platform === id ? "on" : ""} onClick={() => setPlatform(id)}>
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </div>
        <label className="field-label">
          {roomFieldLabel}
          <input
            value={value}
            placeholder={placeholder}
            onChange={(event) => setRoom(event.target.value)}
            onPaste={(event) => {
              const text = event.clipboardData.getData("text");
              if (!text) return;
              event.preventDefault();
              setRoom(text);
            }}
          />
        </label>
        {platform === "douyin" && <p className="helper">{copy.douyinBridgeNote}</p>}
        <button className="advanced-toggle" onClick={() => setAdvanced((open) => !open)}>
          {advanced ? "▾" : "▸"} {copy.advancedOptions}
        </button>
        {advanced && (
          <div className="advanced">
            <SecretField
              label={copy.bilibiliSessdata}
              value={draft.connections.bilibiliSessdata}
              showLabel={copy.showSecret}
              hideLabel={copy.hideSecret}
              onChange={(bilibiliSessdata) => patchConnections({ bilibiliSessdata })}
            />
            <p className="helper">{copy.sessdataDedupeNote}</p>
            <SecretField
              label={copy.tiktokApiKey}
              value={draft.connections.tiktokApiKey}
              showLabel={copy.showSecret}
              hideLabel={copy.hideSecret}
              onChange={(tiktokApiKey) => patchConnections({ tiktokApiKey })}
            />
            <label>
              {copy.douyinUrl}
              <input
                value={draft.connections.douyinWsUrl}
                onChange={(event) => patchConnections({ douyinWsUrl: event.target.value })}
              />
            </label>
          </div>
        )}
        <footer>
          <span className="status-line">
            <i className={status?.status || "disconnected"} />
            {localizeStatus(status?.detail, draft.language)}
          </span>
          {status?.diagnostics && (
            <dl className="adapter-diagnostics">
              <div><dt>{copy.diagAuthMode}</dt><dd>{status.diagnostics.authMode === "authenticated" ? copy.diagAuthenticated : copy.diagAnonymous}</dd></div>
              <div><dt>{copy.diagPackets}</dt><dd>{status.diagnostics.packetsReceived}</dd></div>
              <div><dt>{copy.diagDanmu}</dt><dd>{status.diagnostics.danmuCount}</dd></div>
              <div><dt>{copy.diagLastMessage}</dt><dd>{status.diagnostics.lastMessageAt ? new Date(status.diagnostics.lastMessageAt).toLocaleTimeString() : copy.diagNone}</dd></div>
              <div><dt>{copy.diagLastError}</dt><dd className={status.diagnostics.lastError ? "has-error" : ""}>{status.diagnostics.lastError || copy.diagNone}</dd></div>
            </dl>
          )}
          {connectError && <p className="helper error-text">{connectError}</p>}
          {connected ? (
            <button className="disconnect" onClick={() => void post("/api/chat/disconnect", { platform })}>
              {copy.disconnectLive}
            </button>
          ) : (
            <button className="obs-cta" onClick={() => void connect()}>
              {status?.status === "error" || status?.status === "disconnected"
                ? (draft.language === "en" ? "Retry now" : "立即重试")
                : copy.connectLive}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

function BilibiliIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="6" width="18" height="13" rx="3.5" stroke="#00AEEC" strokeWidth="2" />
      <path d="M8 3.5L10.5 6M16 3.5L13.5 6" stroke="#00AEEC" strokeWidth="2" strokeLinecap="round" />
      <circle cx="9.2" cy="12.5" r="1.3" fill="#00AEEC" />
      <circle cx="14.8" cy="12.5" r="1.3" fill="#00AEEC" />
    </svg>
  );
}

function DouyinIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M14.5 4v10.2a3.3 3.3 0 1 1-2.5-3.2" stroke="#FE2C55" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14.5 4c.8 2.2 2.4 3.6 4.5 4" stroke="#25F4EE" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

function TwitchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 3h15v11l-4 4h-3.5L9.5 21v-3H5V3z" fill="#9146FF" />
      <path d="M11 7.5v4M15.5 7.5v4" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function TiktokIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M14 4v10.2a3.3 3.3 0 1 1-2.4-3.2" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14 4c.8 2.1 2.4 3.5 4.5 3.9" stroke="#25F4EE" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M13.2 4.8v9.8a3.3 3.3 0 0 1-4.8 2.9" stroke="#FE2C55" strokeWidth="1.3" strokeLinecap="round" opacity="0.85" />
    </svg>
  );
}
