import { DEFAULT_APPEARANCE, type OverlayAppearance } from "./appearance.js";
import { EMPTY_MODULE_POSITIONS, type OverlayModulePositions } from "./modulePositions.js";

export type Language = "zh" | "en";
export type MusicSourceKind = "auto" | "demo" | "now-playing" | "smtc";
export type OverlayTheme = "dark-glass" | "minimal-light" | "neon";
export type OverlayStyle = "frameless" | "light-frost" | "dark-glass";
export type OverlayPosition =
  | "bottom-left"
  | "bottom-right"
  | "top-left"
  | "top-right"
  | "center";
export type ScoreStep = 1 | 0.5;
export type DedupeMode = "latest" | "first";
export type OverlapPolicy = "finalize" | "queue";
export type PlaybackState = "playing" | "paused" | "stopped" | "none";
export type RatingPhase = "docked" | "rating" | "settlement";
export type ChatPlatform = "twitch" | "bilibili" | "tiktok" | "douyin" | "mock" | "ingest";
export type ConnectionStatus = "disconnected" | "connecting" | "connected" | "error";
export type DistributionMode = "off" | "curve";

export type { DockSide, ModulePlacement, ModulePoint, OverlayModuleId, OverlayModulePositions } from "./modulePositions.js";
export type { AppearancePreset, OverlayAppearance, ScaleTarget } from "./appearance.js";

export interface TrackInfo {
  id: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string | null;
  durationMs: number;
  source: string;
}

export interface LyricSnapshot {
  currentLine: string | null;
  nextLine: string | null;
  hasLyric: boolean;
}

export interface PlaybackSnapshot {
  track: TrackInfo | null;
  state: PlaybackState;
  positionMs: number;
  updatedAt: number;
  lyric: LyricSnapshot;
}

export interface ChatEvent {
  platform: ChatPlatform | string;
  userId: string;
  username: string;
  message: string;
  timestamp: number;
}

export interface ScoreVote {
  platform: string;
  userId: string;
  username: string;
  score: number;
  timestamp: number;
}

export interface RatingSettings {
  ratingDurationSec: number;
  minPlayDurationSec: number;
  minScore: number;
  maxScore: number;
  scoreStep: ScoreStep;
  allowLooseParse: boolean;
  dedupeMode: DedupeMode;
  overlapPolicy: OverlapPolicy;
  settlementDurationSec: number;
  finalDisplaySec: number;
}

export interface OverlaySettings {
  style: OverlayStyle;
  theme: OverlayTheme;
  position: OverlayPosition;
  scale: number;
  opacity: number;
  showNowPlaying: boolean;
  showRating: boolean;
  showTicker: boolean;
  showLeaderboard: boolean;
  leaderboardMaxItems: number;
  leaderboardAutoPeek: boolean;
  leaderboardPeekSec: number;
  showCover: boolean;
  coverSpin: boolean;
  nowPlayingExpanded: boolean;
  showDistribution: boolean;
  distributionMode: DistributionMode;
  showTitle: boolean;
  showLyrics: boolean;
  marquee: boolean;
  marqueeSpeed: number;
  modulePositions: OverlayModulePositions;
  appearance: OverlayAppearance;
}

export interface ConnectionSettings {
  twitchChannel: string;
  bilibiliRoomId: string;
  bilibiliSessdata: string;
  tiktokUsername: string;
  tiktokApiKey: string;
  douyinWsUrl: string;
  douyinRoomId: string;
  nowPlayingUrl: string;
}

export interface AppSettings {
  language: Language;
  musicSource: MusicSourceKind;
  demoAutoAdvanceSec: number;
  rating: RatingSettings;
  overlay: OverlaySettings;
  connections: ConnectionSettings;
}

export interface ScoreBucket {
  score: number;
  count: number;
}

export interface ActiveRating {
  sessionId: string;
  track: TrackInfo;
  startedAt: number;
  endsAt: number;
  durationMs: number;
  votes: ScoreVote[];
  average: number | null;
  voterCount: number;
  distribution: ScoreBucket[];
  remainingMs: number;
}

export interface FinalRating {
  sessionId: string;
  track: TrackInfo;
  average: number | null;
  voterCount: number;
  distribution: ScoreBucket[];
  lockedAt: number;
  hideAt: number;
  durationMs: number;
}

export interface LeaderboardEntry {
  rank: number;
  sessionId: string;
  track: TrackInfo;
  average: number | null;
  voterCount: number;
  distribution: ScoreBucket[];
  lockedAt: number;
  skipped: boolean;
}

export interface AdapterStatus {
  id: string;
  label: string;
  status: ConnectionStatus;
  detail: string;
}

export interface ScoreLogItem {
  id: string;
  timestamp: number;
  platform: string;
  username: string;
  message: string;
  score: number | null;
  accepted: boolean;
  reason: string;
}

export interface LiveState {
  now: number;
  playback: PlaybackSnapshot;
  phase: RatingPhase;
  rating: ActiveRating | null;
  finalRating: FinalRating | null;
  queuedCount: number;
  leaderboard: LeaderboardEntry[];
  leaderboardVisible: boolean;
  adapters: AdapterStatus[];
  musicStatus: AdapterStatus;
  scoreLog: ScoreLogItem[];
  settings: AppSettings;
  overlayUrl: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: "zh",
  musicSource: "auto",
  demoAutoAdvanceSec: 0,
  rating: {
    ratingDurationSec: 60,
    minPlayDurationSec: 15,
    minScore: 1,
    maxScore: 10,
    scoreStep: 1,
    allowLooseParse: true,
    dedupeMode: "latest",
    overlapPolicy: "finalize",
    settlementDurationSec: 30,
    finalDisplaySec: 30,
  },
  overlay: {
    style: "frameless",
    theme: "dark-glass",
    position: "bottom-left",
    scale: 1,
    opacity: 0.14,
    showNowPlaying: true,
    showRating: true,
    showTicker: true,
    showLeaderboard: true,
    leaderboardMaxItems: 5,
    leaderboardAutoPeek: false,
    leaderboardPeekSec: 5,
    showCover: true,
    coverSpin: false,
    nowPlayingExpanded: true,
    showDistribution: true,
    distributionMode: "curve",
    showTitle: true,
    showLyrics: true,
    marquee: true,
    marqueeSpeed: 36,
    modulePositions: { ...EMPTY_MODULE_POSITIONS },
    appearance: { ...DEFAULT_APPEARANCE },
  },
  connections: {
    twitchChannel: "",
    bilibiliRoomId: "",
    bilibiliSessdata: "",
    tiktokUsername: "",
    tiktokApiKey: "",
    douyinWsUrl: "ws://127.0.0.1:1088/ws/",
    douyinRoomId: "",
    nowPlayingUrl: "http://127.0.0.1:9863",
  },
};
