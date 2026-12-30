# SongRate Minimal Edition

![Release v1.0.0-minimal-release](https://img.shields.io/badge/Release-v1.0.0--minimal--release-brightgreen)
![License: MIT](https://img.shields.io/badge/License-MIT-blue)
![Windows x64](https://img.shields.io/badge/Windows-x64%20portable-informational)

[中文](README.md) · [Changelog](CHANGELOG.md) · [Standard Edition (Full Features)](https://github.com/badsong520/SongRate) · [Download](https://github.com/badsong520/SongRate/releases)

A **lightweight audience song-rating OBS overlay** built for gaming and chatting streams: one compact bottom widget that smoothly morphs between Now Playing and live scores — **no leaderboard, no flashy high-score effects**, completely unobtrusive. Everything runs locally on your PC.

<p align="center">
  <img src="docs/images/vinyl-classic-obsidian.png" alt="SongRate default vinyl cover: Classic Obsidian" width="180">
</p>

## Quick Start (Windows Portable)

1. Download **`SongRate-Minimal-win-x64.zip`** from [Releases](https://github.com/badsong520/SongRate/releases) and **Extract All** to a local folder.
2. Double-click **`Start-SongRate-Minimal.bat`** (or `SongRate-Minimal.exe` directly — no Node.js required) and minimize the console window.
3. Open [`http://127.0.0.1:8787/dashboard`](http://127.0.0.1:8787/dashboard), paste any live room URL (Bilibili / Douyin / Twitch / TikTok), and click Connect.
4. Add an OBS Browser Source at **`http://127.0.0.1:8787/overlay`** (`1920 × 1080`).

> Want full leaderboards, multi-widget layouts, or rich style controls? Use [**SongRate Standard Edition (`main` branch)**](https://github.com/badsong520/SongRate).

## Key Notes

- **Scoring**: Accepts strictly standalone `1`–`10` chat messages by default (optional `.5` decimals or prefix mode like `#8` / `8分`); numbers inside sentences are ignored. Includes a default 5 s track-switch cooldown (0–15 s).
- **Music Sources**: Windows SMTC, Now Playing, web players (via Companion extension), or manual entry. Clean idle state shows the Classic Obsidian vinyl and `0:00 / 0:00`.
- **Companion Extension (v0.3.0)**: Load the bundled `extension\` folder in Chrome/Edge Developer Mode to forward **Bilibili (real UID, no cookies), Douyin, and TikTok** web chat and sync web music/lyrics. See [extension/README.md](extension/README.md).
- **Windows SmartScreen & Checksum**: The portable binary is unsigned. If SmartScreen appears after downloading from official Releases, click *More info → Run anyway*. Verify with `Get-FileHash .\SongRate-Minimal-win-x64.zip -Algorithm SHA256` against `SHA256SUMS.txt`.
- **Troubleshooting**: Export `songrate-runtime.log` from the dashboard guide and attach it to [GitHub Issues](https://github.com/badsong520/SongRate/issues/new/choose) (contains no cookies/passwords/API keys, though viewer names and chat may appear).

## Run from Source / AI Setup

Requires Node.js 20+: `npm install && npm run build && npm start` (Windows zip: `npm run build:win`).
For AI-assisted setup, see [AI_SETUP.md](AI_SETUP.md) and [llms.txt](llms.txt).

## License

[MIT](LICENSE) · Third-party notices in [NOTICE](NOTICE).

## Authors / Credits

1. **果冻殿下** (`@badsong520`)
2. **歪比**（测试者 / Tester）
3. **Grok Bot**
4. **编程助手（Grok Build）**
5. **视觉设计**
