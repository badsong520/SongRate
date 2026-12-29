# SongRate

![Demo / Pre-release](https://img.shields.io/badge/Demo%20%2F%20Pre--release-v0.1.0--demo-orange)

[简体中文](README.md)

> [!WARNING]
> This is an **early Demo preview (`v0.1.0-demo`)** for testing and community feedback. 当前为 **Demo 测试版（`v0.1.0-demo`）**，用于测试和收集社区反馈。
>
> Verified so far: automated tests, the dark studio dashboard v2, the Liquid Glass OBS overlay, and read-only protocol checks. 已经验证：自动化测试、深色工作室控制台 v2、Liquid Glass OBS 叠加层，以及只读协议检查。
>
> Still awaiting real Windows 11 live-streaming verification: Windows 11 `.exe` double-click and SmartScreen, real Windows QQ Music / NetEase / Spotify capture via Now Playing / SMTC, and long-session OBS stability. 仍待真实 Windows 11 直播验证：Windows 11 双击 `.exe` 与 SmartScreen、通过 Now Playing / SMTC 读取真实的 Windows QQ 音乐 / 网易云 / Spotify，以及长时间 OBS 稳定性。
>
> Repository: [https://github.com/badsong520/SongRate](https://github.com/badsong520/SongRate)  
> Releases: [https://github.com/badsong520/SongRate/releases](https://github.com/badsong520/SongRate/releases)

Live song rating overlay for streamers. SongRate watches the current track, opens a short audience rating window when the song changes, reads 1–10 scores from chat, and shows a transparent overlay for OBS.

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

The default music source is **Demo mode**. Open the dashboard, click **Next track**, then **Simulate 30 viewers rating**. After the rating countdown, SongRate shows the settlement score and writes the song onto the session leaderboard.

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

On Windows 10/11, choose **SMTC**. SongRate reads the system media session directly, so QQ Music, NetEase, Spotify, and other players that publish SMTC metadata work with no extra install. SMTC does not provide synced lyrics. Use Now Playing when you want lyric lines on the overlay.

Linux can fall back to `playerctl`. Other systems should use Now Playing or Demo mode. Real Windows 11 SMTC capture is still awaiting verification.

### Demo

Demo mode includes mock tracks, synced sample lyrics, and manual next / previous / pause controls.

## Chat setup

Viewers send `1`–`10`. Half-point scores such as `8.5` are optional. The latest valid score from the same viewer is kept by default.

### Twitch

Enter the channel name. SongRate uses anonymous read-only IRC and does not need an OAuth token.

### Bilibili

Enter the live room ID. Optional `SESSDATA` lets SongRate read the real viewer UID. Without it, anonymous messages are deduplicated by sender hash or nickname.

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
| Rating window | 60s | Audience scoring after a track change |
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
3. **Grok Build (Coding Agent)** — Software Engineering & Implementation
4. **Visual Design (`视觉设计`)** — UI Aesthetics, Visual Concepts & Motion Spec
