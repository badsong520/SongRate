import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@radix-ui/themes";
import { buildWebBridgeUserscript } from "../../shared/webBridgeScript";
import type { AppSettings } from "../../shared/types";
import type { Copy } from "../shared/i18n";

export function roomLabel(platform: string, settings: AppSettings): string {
  if (platform === "bilibili") return settings.connections.bilibiliRoomId;
  if (platform === "douyin") return settings.connections.douyinRoomId;
  if (platform === "twitch") return settings.connections.twitchChannel;
  if (platform === "tiktok") return settings.connections.tiktokUsername;
  return "";
}

export function Switch({
  checked,
  onChange,
  size = "master",
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  size?: "master" | "sub";
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`switch ${size} ${checked ? "on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

export function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="toggle-row">
      <span>{label}</span>
      <Switch size="sub" checked={checked} onChange={onChange} />
    </div>
  );
}

export function ChoiceRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (next: T) => void;
}) {
  return (
    <div className="choice-row">
      <span className="choice-label">{label}</span>
      <div className={`scale-pills choice-pills choice-cols-${options.length}`} role="radiogroup" aria-label={label}>
        {options.map(([id, text]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value === id}
            className={value === id ? "on" : ""}
            onClick={() => onChange(id)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function GroupCard({
  title,
  checked,
  onMaster,
  children,
}: {
  title: string;
  checked: boolean;
  onMaster: (next: boolean) => void;
  children: ReactNode;
}) {
  return (
    <article className={`group-card module-card ${checked ? "" : "dimmed"}`}>
      <header>
        <h3>{title}</h3>
        <Switch checked={checked} onChange={onMaster} />
      </header>
      <div className="group-body">{children}</div>
    </article>
  );
}

export function SecretField({
  label,
  value,
  showLabel,
  hideLabel,
  onChange,
}: {
  label: string;
  value: string;
  showLabel: string;
  hideLabel: string;
  onChange: (next: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <label>
      {label}
      <span className="secret-field">
        <input
          type={visible ? "text" : "password"}
          value={value}
          autoComplete="off"
          onChange={(event) => onChange(event.target.value)}
        />
        <button type="button" className="secret-eye" onClick={() => setVisible((open) => !open)} aria-label={visible ? hideLabel : showLabel}>
          {visible ? "🙈" : "👁"}
        </button>
      </span>
    </label>
  );
}

export function Stepper({
  label,
  value,
  unit,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  unit?: string;
  min: number;
  max: number;
  onChange: (next: number) => void;
}) {
  const clamp = (next: number) => Math.min(max, Math.max(min, next));
  return (
    <div className="stepper">
      <span>{label}</span>
      <div>
        <button onClick={() => onChange(clamp(value - 1))}>−</button>
        <b>{value}{unit ?? ""}</b>
        <button onClick={() => onChange(clamp(value + 1))}>+</button>
      </div>
    </div>
  );
}

export function WebBridgeCopyButton({ copy }: { copy: Copy }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const copyScript = async () => {
    const script = buildWebBridgeUserscript(window.location.origin);
    try {
      await navigator.clipboard.writeText(script);
      setStatus("copied");
    } catch {
      // Fallback for contexts where the async clipboard API is unavailable.
      const area = document.createElement("textarea");
      area.value = script;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      area.remove();
      setStatus(ok ? "copied" : "failed");
    }
    window.setTimeout(() => setStatus("idle"), 2200);
  };
  return (
    <div className="web-bridge-copy">
      <button type="button" className="subtle-pill web-bridge-btn" onClick={() => void copyScript()}>
        {status === "copied" ? copy.webBridgeCopied : status === "failed" ? copy.webBridgeCopyFailed : copy.copyWebBridge}
      </button>
      <p className="helper">{copy.webBridgeHint}</p>
    </div>
  );
}

interface VersionCheckInfo {
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  releaseUrl: string;
  checkedAt: string;
  offline: boolean;
}

const RELEASES_PAGE = "https://github.com/badsong520/SongRate/releases";

/** Subtle header control: shows the current version, and turns into an update pill when a newer release exists. */
export function UpdateBadge({ language }: { language: AppSettings["language"] }) {
  const en = language === "en";
  const [info, setInfo] = useState<VersionCheckInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState("");

  const check = async (force: boolean) => {
    setChecking(true);
    try {
      const response = await fetch("/api/version/check" + (force ? "?force=1" : ""), { cache: "no-store" });
      const data = (await response.json()) as VersionCheckInfo;
      setInfo(data);
      if (force) {
        if (data.offline) setNote(en ? "Could not reach GitHub" : "暂时无法连接 GitHub");
        else if (!data.hasUpdate) setNote(en ? "Up to date" : "已是最新版本");
        else setNote("");
        window.setTimeout(() => setNote(""), 2600);
      }
    } catch {
      if (force) {
        setNote(en ? "Check failed" : "检查失败");
        window.setTimeout(() => setNote(""), 2600);
      }
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    void check(false);
    // Run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (info?.hasUpdate) {
    return (
      <a
        className="sr-update-pill has-update"
        href={info.releaseUrl || RELEASES_PAGE}
        target="_blank"
        rel="noreferrer"
        title={en ? "Current " + info.currentVersion : "当前版本 " + info.currentVersion}
      >
        {en ? "Update " + info.latestVersion : "发现新版本 " + info.latestVersion}
      </a>
    );
  }
  return (
    <Button
      type="button"
      variant="ghost"
      color="gray"
      size="2"
      className="quiet"
      disabled={checking}
      onClick={() => void check(true)}
      title={info ? "v" + info.currentVersion : undefined}
    >
      {note || (checking ? (en ? "Checking…" : "检查中…") : en ? "Check for updates" : "检查更新")}
    </Button>
  );
}
