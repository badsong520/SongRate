# SongRate

![Demo / Pre-release](https://img.shields.io/badge/Demo%20%2F%20Pre--release-v0.3.0--demo-orange)

[简体中文](README.md)

> [!WARNING]
> This is a **Demo 3 preview / Pre-release (`v0.3.0-demo`)** for testing and community feedback. 当前为 **Demo 3 测试版（`v0.3.0-demo`）**，用于测试和收集社区反馈。
>
> Verified so far: automated tests, the dark studio dashboard v2, the Liquid Glass OBS overlay, and read-only protocol checks. 已经验证：自动化测试、深色工作室控制台 v2、Liquid Glass OBS 叠加层，以及只读协议检查。
>
> Still awaiting real Windows 11 live-streaming verification: Windows 11 `.exe` double-click and SmartScreen, real Windows QQ Music / NetEase / Spotify capture via Now Playing / SMTC, and long-session OBS stability. 仍待真实 Windows 11 直播验证：Windows 11 双击 `.exe` 与 SmartScreen、通过 Now Playing / SMTC 读取真实的 Windows QQ 音乐 / 网易云 / Spotify，以及长时间 OBS 稳定性。
>
> Repository: [https://github.com/badsong520/SongRate](https://github.com/badsong520/SongRate)  
> Releases: [https://github.com/badsong520/SongRate/releases](https://github.com/badsong520/SongRate/releases)

Live song rating overlay for streamers. SongRate watches the current track, lets viewers rate it during playback or after it ends, reads 1–10 scores from chat, and shows a transparent overlay for OBS.

## What's new in v0.3.0-demo (Demo 3 preview)

- **Check for updates**: a subtle "Check for updates" button in the dashboard header compares against GitHub Releases (pre-releases included) and turns into an update pill linking to the release page. Offline or rate-limited checks fail silently.
- **Export / import settings**: export `songrate-settings.json` from the settings drawer and import it after upgrading to a new folder. Bilibili SESSDATA and the TikTok API key are stripped from exports.
- **Export song ratings (CSV)**: export this session's rated songs (title, artist, average, votes, settled time) as UTF-8 CSV with BOM so Excel on Windows shows Chinese correctly.
- **Clean switch between rooms / platforms**: connecting a new room stops connections on other platforms first, and late messages from stopped connections are dropped.
- **Small OBS canvas auto-fit**: with a small browser source such as `520×180` or `600×200`, the overlay scales down to stay inside the frame; `1920×1080` is unchanged.
- **Unified vinyl cover**: songs without artwork, or whose cover fails to load, show one clean vinyl record image.
- **No demo tracks in production**: without `SONGRATE_DEMO_MODE=1`, a saved `demo` music source stays idle instead of showing demo songs.
- Also includes the built-in user guide and first-run tour, music-app priority with progress interpolation, lyric title cleanup with NetEase fallback, prefix-only scoring, automatic port fallback, and the SongRate Companion browser extension (`extension/`).

## What's new in v0.2.0-demo

- **Rate while the song plays**: Choose `during-song` or `after-song` (the default, compatible with older settings). With `during-song`, viewers can rate the current song during playback; by default each viewer's latest valid score replaces their previous one, and the result settles onto the leaderboard when the track changes. Songs played for less than the minimum play time are not ranked.
- **Minimalist single-line rating**: The original rating card remains available. **Style A (bare line)** has no background, and **Style B (glass capsule)** sits on a glass background. Either style can replace the score distribution curve inside the original card or appear as a standalone module. Choose a glowing white dot or a **21px horizontal rocket 🚀**. The indicator grows brighter from 0 to 10 and glides slowly; the rocket flame breathes gently on a 2.2–2.6 second cycle. Standalone lines can hide the score and vote count.
- **Static border and long titles**: The rating card border stays static and no longer flashes on votes. The settlement shimmer is drawn on a separate layer. Long titles scroll only within the title area and no longer run under the cover or score.
- **Automatic synced lyrics**: When the player provides no lyrics, SongRate looks up time-synced LRC lyrics by title and artist on [LRCLIB](https://lrclib.net) and caches them in `data/lyrics-cache.json` (up to 300 tracks). The lyric line hides when no lyrics are available.
- **Web player bridge**: Copy the web music bridge script for QQ Music / NetEase Cloud Music from the dashboard and install it in Tampermonkey or Violentmonkey. Keep the music source on **Auto**. The script posts the current song to `POST /api/music/ingest` every 3 seconds; after 35 seconds without an update, the bridge is treated as disconnected.
- **3-second pre-stream check and runtime logs**: The dashboard's live chat feed shows recent messages and indicates when a message arrived within the last 3 seconds. Send any chat message before going live to confirm that chat is reaching SongRate. Runtime events are written to `data/logs/songrate-runtime.log`, which rotates at 2 MB and keeps 2 older files.
- **Bilibili chat compatibility**: SongRate accepts both `DANMU_MSG` and suffixed `DANMU_MSG:...` commands, sends `buvid` during authentication, and reports connected only after a successful authentication reply. If a connection fails, it rotates through the chat servers returned in `host_list`. The dashboard shows packet, message, and error counts.
- **No simulated data in normal use**: By default, the overlay and dashboard preview show only real ratings. If no player is found, SongRate waits for music instead of switching to a demo track, and simulation endpoints return 403. Start with `SONGRATE_DEMO_MODE=1` to enable simulation. The "Demo" in the release name means this is a pre-release; it does not enable simulation.
- **Persistent leaderboard**: Settled songs with at least one vote are saved to `data/leaderboard.json`, restored after a restart, and shown live on the dashboard. Settling early ends the round normally and ranks the song; skipping discards the round. Starting a rating again for the same active song does not clear its votes, and trying to start one with no song shows an error.

**License:** MIT

**Let your AI set up SongRate:** `Read AI_SETUP.md and llms.txt, configure SongRate on this machine, then give me http://127.0.0.1:8787/overlay. Never echo SESSDATA or API keys.`

## Quick start

Node.js 20+ is enough for development. Windows users can also run the portable package with no Node install.

```bash
npm install
npm run build
npm start
```

- Dashboard: [http://127.0.0.1:8787/dashboard](http://127.0.0.1:8787/dashboard)
- Overlay: [http://127.0.0.1:8787/overlay](http://127.0.0.1:8787/overlay)

The default music source is **Auto**. Start playing a song, and SongRate looks for the web player bridge, then Now Playing, then the system media session. Connect live chat on the dashboard and viewers can rate according to the selected timing. Songs that received votes show their final score at settlement and are added to the leaderboard.

Use the language button on the dashboard to switch Chinese and English. The choice is saved, and the overlay follows it. An overlay URL can also force a language with `?lang=en` or `?lang=zh`.

### Windows portable package

Download `SongRate-win-x64.zip` from [GitHub Releases](https://github.com/badsong520/SongRate/releases), or build it locally:

```bash
npm run build:win
```

This writes `release/SongRate-win-x64.zip`. Unzip it and run `Start-SongRate.bat` or `SongRate.exe`. The app serves `http://127.0.0.1:8787/dashboard` and does not need Node.js on the Windows PC.

This is a Demo preview. Windows 11 double-click launch, SmartScreen, and real live-streaming use still need verification.

## OBS Browser Source

1. Start SongRate.
2. Copy the overlay URL from the dashboard.
3. Add a Browser Source in OBS, 直播姬, TikTok LIVE Studio, or another tool that can load a web page.
4. Set the size to `1920×1080` and enable a transparent background.
5. Leave `bg=preview` off. That parameter is only for the dashboard preview.

Example:

```text
/overlay?style=frameless&position=bottom-left&scale=1&opacity=0.14&showCover=true&showTitle=true&showLyrics=true&distributionMode=curve&lang=en
```

Now Playing, the rating card, and the leaderboard can be dragged separately. Drop a module near the left or right edge to dock it. **Reset module positions** on the dashboard restores the defaults.

## Music sources

### QQ Music, NetEase Cloud Music, and Spotify via Now Playing

1. Install [Widdit/now-playing-service](https://github.com/Widdit/now-playing-service) v2.2.1 and start it. The default address is `http://127.0.0.1:9863`.
2. Play a song in QQ Music, NetEase Cloud Music, or Spotify.
3. In SongRate, choose **Now Playing** and keep the URL `http://127.0.0.1:9863`.

SongRate polls `GET /api/query` for title, artist, album, cover, duration, and progress, and connects to `WS /api/ws/lyric` for synced LRC lines. Track changes are detected from the track id or `title + artist`.

Real Windows player capture is still awaiting live verification. The automated checks cover the read-only Now Playing protocol.

### Windows SMTC

On Windows 10/11, choose **SMTC**. SongRate reads the system media session directly, so QQ Music, NetEase, Spotify, and other players that publish SMTC metadata work with no extra install. SMTC itself does not provide synced lyrics; SongRate fills them in automatically from LRCLIB.

Linux can fall back to `playerctl`. Other systems should use Now Playing or Demo mode. Real Windows 11 SMTC capture is still awaiting verification.

### Web players

Besides the QQ Music / NetEase Cloud Music userscript available on the dashboard, other web players or local tools can push tracks through this endpoint. Only `title` is required; `album`, `coverUrl`, and `lyricsLrc` are also optional.

```bash
curl -X POST http://127.0.0.1:8787/api/music/ingest \
  -H "Content-Type: application/json" \
  -d '{"title":"Lemon","artist":"米津玄師","positionMs":1000,"durationMs":274301,"state":"playing","source":"MyPlayer"}'
```

### Demo

Start SongRate with `SONGRATE_DEMO_MODE=1` to use built-in mock tracks, sample lyrics, manual next / previous / pause controls, and simulated viewer votes.

```bash
# Linux / macOS
SONGRATE_DEMO_MODE=1 npm start

# Windows PowerShell
$env:SONGRATE_DEMO_MODE="1"; npm start
```

## Chat setup

Viewers send `1`–`10`. Half-point scores such as `8.5` are optional. The latest valid score from the same viewer is kept by default.

### Twitch

Enter the channel name. SongRate uses anonymous read-only IRC and does not need an OAuth token.

### Bilibili

Enter the live room ID. Optional `SESSDATA` lets SongRate read the real viewer UID. Without it, anonymous messages are deduplicated by sender hash or nickname. Bilibili may restrict anonymous connections, withholding chat or masking viewer details.

### TikTok

Enter `@username`. If the free signature quota is exhausted, add an Euler Stream API key. You can also forward TikTok chat to the ingest API.

### Douyin

Run a bridge such as [douyinLive](https://github.com/jwwsjlm/douyinLive) or [DouyinLiveWebFetcher](https://github.com/saermart/DouyinLiveWebFetcher), then enter the bridge WebSocket and room ID. The default bridge is `ws://127.0.0.1:1088/ws/<roomId>`.

External chat can also be posted locally:

```bash
curl -X POST http://127.0.0.1:8787/api/chat/ingest \
  -H "Content-Type: application/json" \
  -d "{\"platform\":\"douyin\",\"userId\":\"1\",\"username\":\"viewer\",\"message\":\"8\"}"
```

WebSocket ingest: `ws://127.0.0.1:8787/ws/ingest`

## Rating defaults

| Setting | Default | Meaning |
| --- | --- | --- |
| Rating timing | `after-song` | `after-song`: rate after the song; `during-song`: rate during playback |
| Rating window | 60s | Audience scoring after a track change in `after-song` mode |
| Settlement display | 30s | Final score shown before the card docks |
| Min play time | 15s | Songs shorter than this are not rated |

## Tests

```bash
npm test
```

The suite covers the rating state machine, score parsing, chat ingest, overlay settings, and a QQ Music now-playing-service protocol loop with synced lyrics, a 60-second rating window, settlement, and the session leaderboard.

## Project layout

```text
src/server/     local HTTP + WebSocket server, rating engine, adapters
src/web/        dashboard and transparent overlay
src/shared/     shared TypeScript types
tests/          unit and integration tests
```

Source and downloads: [https://github.com/badsong520/SongRate](https://github.com/badsong520/SongRate)

## Authors / Credits (作者与致谢)

1. **果冻殿下 (`@badsong520`)** — Creator, Product Direction & QA
2. **Grok Bot** — Project Coordination, Architecture & Integration Testing
3. **编程助手（Grok Build）** — Software Engineering & Implementation
4. **视觉设计** — UI Aesthetics, Visual Concepts & Motion Spec
