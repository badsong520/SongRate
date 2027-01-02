import type { LivePlatform } from "../../shared/liveUrlParser";

export function PlatformIcon({ platform }: { platform: LivePlatform }) {
  if (platform === "bilibili") {
    return (
      <svg className="plat-svg plat-bilibili" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <rect x="1.5" y="4" width="13" height="9.5" rx="2.4" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M5 1.8L6.8 3.8M11 1.8L9.2 3.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx="5.8" cy="8.7" r="1.1" fill="currentColor" />
        <circle cx="10.2" cy="8.7" r="1.1" fill="currentColor" />
      </svg>
    );
  }
  if (platform === "twitch") {
    return (
      <svg className="plat-svg plat-twitch" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d="M2.5 2h11v7.5l-3 3H8l-2 2v-2H2.5V2z" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round" />
        <path d="M6.8 5.2v3M10.2 5.2v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (platform === "douyin") {
    return (
      <svg className="plat-svg plat-douyin" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d="M9.6 2.2v7.6a2.6 2.6 0 1 1-1.8-2.48" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M9.6 2.4c.7 1.4 1.9 2.3 3.4 2.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg className="plat-svg plat-tiktok" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M9.4 2v7.8a2.5 2.5 0 1 1-1.7-2.36" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9.4 2.3c.65 1.35 1.85 2.2 3.3 2.4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export const PLATFORM_LABELS: Record<LivePlatform, { zh: string; en: string }> = {
  bilibili: { zh: "B站", en: "Bilibili" },
  twitch: { zh: "Twitch", en: "Twitch" },
  douyin: { zh: "抖音", en: "Douyin" },
  tiktok: { zh: "TikTok", en: "TikTok" },
};

export function SwitchRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="mini-switch-row">
      <span className="mini-switch-copy">
        <span className="mini-switch-label">{label}</span>
        {hint && <span className="mini-switch-hint">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className={`mini-switch ${checked ? "is-on" : ""}`}
        onClick={() => onChange(!checked)}
      >
        <span className="mini-switch-thumb" />
      </button>
    </label>
  );
}
