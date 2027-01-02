# SongRate Standard Edition

![Release v1.1.1](https://img.shields.io/badge/Release-v1.1.1-brightgreen)
![License: MIT](https://img.shields.io/badge/License-MIT-blue)
![Windows x64](https://img.shields.io/badge/Windows-x64%20portable-informational)

[简体中文](README.md) · [Changelog](CHANGELOG.md) · [Report an issue](https://github.com/badsong520/SongRate/issues/new/choose) · [Download](https://github.com/badsong520/SongRate/releases)

A local OBS Browser Source overlay for live song rating. Viewers score the current song from `1` to `10` in chat, and the score shows on the stream. MIT licensed.

<p align="center">
  <img src="docs/preview-standard-overlay.png" alt="SongRate Standard overlay: now playing and session leaderboard" width="960">
</p>
<p align="center"><sub>Overlay capture: now playing, and the session leaderboard.</sub></p>

<p align="center">
  <img src="docs/preview-standard-dashboard.png" alt="SongRate Standard dashboard" width="960">
</p>
<p align="center"><sub>Dashboard capture: preview on the left, display settings on the right.</sub></p>

> **Windows, no install**: download `SongRate-win-x64.zip` from the [Latest Release](https://github.com/badsong520/SongRate/releases/latest), right-click it and choose Extract All, then run `Start-SongRate.bat`. Node.js is not required. The program is unsigned, so Windows SmartScreen may say "Windows protected your PC" on first launch. If the file came from this repository's Releases, click "More info" and then "Run anyway". You can also compare `Get-FileHash .\SongRate-win-x64.zip -Algorithm SHA256` with the `SHA256SUMS.txt` attached to that release.

## Which edition?

| | **Standard** (`main` branch) | **Minimal** ([`minimal` branch](https://github.com/badsong520/SongRate/tree/minimal)) |
| --- | --- | --- |
| Best for | Dedicated song-rating streams, live music performances (piano / guitar singing), and general "rate anything" streams | A quiet companion widget for gaming and chill-chat streams (e.g. Fortnite, Minecraft) |
| On screen | Now-playing card, rating card / single-line rating, leaderboard, each draggable | One small widget near the bottom that morphs smoothly between playback progress and the live rating |
| Leaderboard | Yes, kept across restarts | No |
| Customization | Full: card / line, styles A/B, dot / rocket, opacity, scale, position | Core toggles only, restrained look |
| Animation | Full settlement effects | Only the light morph and flash; no high-score effects |
| Dashboard | Full settings | Single screen, one live-room field that detects the platform |
| Download | `SongRate-win-x64.zip` | `SongRate-Minimal-win-x64.zip` |

Both editions share the same scoring rules, music detection, browser extension, and log export.

Chat platforms: Twitch (no login), Bilibili, Douyin, and TikTok. Scores stay on this computer. Synced lyrics come from [LRCLIB](https://lrclib.net).

## Quick start (Windows, no install)

1. Download **`SongRate-win-x64.zip`** (Standard) from [Releases](https://github.com/badsong520/SongRate/releases).
2. **Right-click the zip → Extract All** into a permanent folder. Do not run it from inside the zip.
3. Double-click `Start-SongRate.bat` (or `SongRate.exe`). A black console window opens. **Minimize it, do not close it**, because closing it stops SongRate. Node.js is not required.
4. The dashboard opens at [http://127.0.0.1:8787/dashboard](http://127.0.0.1:8787/dashboard). Follow the three steps at the top: connect your live room → connect music → copy the OBS link.
5. In OBS, add a Browser Source with [http://127.0.0.1:8787/overlay](http://127.0.0.1:8787/overlay).

If Windows says "Windows protected your PC", see [Windows security prompts](#windows-security-prompts-smartscreen--antivirus).

> Keep the `dist\web` folder next to `SongRate.exe`, otherwise the dashboard and overlay cannot load.

### From source (developers)

Requires Node.js 20+.

```bash
npm install
npm run build
npm start
npm run build:win   # creates release/SongRate-win-x64.zip
```

## OBS Browser Source settings

| Setting | Recommended |
| --- | --- |
| URL | `http://127.0.0.1:8787/overlay` (use `127.0.0.1`, not `localhost`) |
| Width × Height | `1920 × 1080` (same as the canvas). Small sizes such as `520×180` or `600×200` scale down and stay inside the frame |
| Custom CSS | Leave the OBS default (already transparent) |
| Control audio via OBS | Off |
| Shutdown source when not visible | Off |
| Refresh browser when scene becomes active | Optional. State lives in the local server and is restored after a refresh |

- Put the browser source **above** other sources in the OBS Sources list.
- Do not add `bg=preview` to the URL; that is only for the dashboard preview background.
- Other apps with web sources, such as TikTok LIVE Studio, work the same way.
- If port 8787 is busy, SongRate moves to the next free port. The console window and dashboard show the actual port; update the OBS URL to match.

## How viewers rate

- **Default rule: the whole message must be a single number**, such as `8`, `10`, `8.5` (full-width `８` works too). Numbers inside a sentence, such as "already 8 o'clock" or "I'd give it 9", are **not** counted.
- **Prefix only** (optional): only `#8`, `8分`, `评分8`, `打分8.5`, `score 8` and similar marked forms count.
- Range `1`–`10`; optional 0.5 steps such as `8.5`. By default each viewer keeps their latest valid score.
- **Track-switch cooldown**: during in-song rating, votes in the first **5 seconds** after a new song starts (adjustable 0–15, 0 = off) are ignored, so delayed votes for the previous song do not bleed into the new one. Manually started rounds are not affected.
- **Pause keeps votes**: pausing a song keeps its votes. If the player briefly stops reporting the paused song, the round is not settled or cleared. When the song ends or is switched, a round that has votes is settled with exactly those votes.
- **No double counting**: if both the built-in connection and the browser extension are running, the same message received from both within 2 seconds counts once. When a Bilibili anonymous copy and a real-UID copy overlap, the real UID wins.

| Setting | Default | Meaning |
| --- | --- | --- |
| Rating timing | `during-song` | `after-song`: rate after the song ends; `during-song`: rate while it plays |
| Score trigger | Whole message is a number | Can switch to "prefix only" |
| Track-switch cooldown | 5 s | Time after a new song starts during which votes are ignored |
| Rating window | 60 s | In `after-song` mode, how long the previous song stays open for votes |
| Settlement display | 30 s | How long the final score stays before the card hides |
| Minimum play time | 15 s | Songs played for less than this are not rated (a round that already has votes is still settled) |

## Supported platforms

| Platform | How to connect | Notes |
| --- | --- | --- |
| Twitch | Channel name | Anonymous read-only connection, no login or OAuth |
| Bilibili | Room number | Anonymous connections may be masked; add SESSDATA in advanced options, or use the Companion extension to read real UIDs from a logged-in web page |
| Douyin | Local chat bridge, or the Companion extension | Default bridge `ws://127.0.0.1:1088/ws/<roomId>` |
| TikTok | `@username`, or the Companion extension | Euler Stream API key optional when the free signing quota runs out |

External tools can push chat to `POST http://127.0.0.1:8787/api/chat/ingest` or `ws://127.0.0.1:8787/ws/ingest`.

### Music sources

- **Auto** (default): tries the web player bridge, Now Playing, and Windows media sessions (SMTC).
- **Windows media sessions (SMTC)**: works without extra installs for QQ Music, NetEase, Spotify and other players that report to Windows. SMTC has no lyrics, so SongRate fills in synced lyrics from [LRCLIB](https://lrclib.net).
- **Now Playing**: [Widdit/now-playing-service](https://github.com/Widdit/now-playing-service) at `http://127.0.0.1:9863`.
- **Web players**: the SongRate Companion extension, or the web player script from the dashboard.
- When no music is connected, the widget shows a clean idle state: the Classic Obsidian vinyl, 「无」 for title and lyrics, and `0:00 / 0:00`. No demo songs or fake data appear.

## SongRate Companion browser extension (v0.3.0)

The Windows zip already includes the `extension` folder.

1. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder inside the SongRate folder.
4. Start SongRate first, then click the extension icon. "Connected to local SongRate" means it works.

What it does:

- Forwards new chat from logged-in **Bilibili, Douyin and TikTok** web live rooms to local SongRate. On Bilibili, when logged in, it reads the real UID and full nickname from the page, with no SESSDATA copying and no access to browser cookies.
- Syncs title, artist and progress from web music players: NetEase web, QQ Music web, YouTube, YouTube Music, Spotify Web, and Bilibili video pages.
- Syncs web lyrics from NetEase web, QQ Music web and YouTube Music.

After updating the extension, reload it on the extensions page and refresh open live room or music tabs. See [extension/README.md](extension/README.md).

## Data, backup and upgrades

- Settings, leaderboard, lyrics cache and runtime logs live in the `data\` folder inside the SongRate folder. Nothing is uploaded.
- **Upgrading**: click **Export settings** at the bottom of the dashboard Settings drawer to get `songrate-settings.json`. Extract the new version into a **new folder**, then use **Import settings**. You can also copy the whole `data\` folder across. Exported settings leave out Bilibili SESSDATA and the TikTok API key.
- **Export song ratings (CSV)**: exports this session's rated songs with a UTF-8 BOM so Excel on Windows shows Chinese correctly.

## Reporting a problem: export the runtime log

1. Open the dashboard and click **使用说明 / User guide** at the top right.
2. Under Troubleshooting, click **导出运行日志 / Export runtime log**. It downloads `songrate-runtime.log`.
3. Open it in a text editor before sharing. It contains **no** cookies, passwords, SESSDATA or API keys, but it **may contain viewer nicknames and chat messages**.
4. Open [GitHub Issues](https://github.com/badsong520/SongRate/issues/new/choose), choose **Bug report**, and drag the `.log` file into the box (or zip it first).

If the export fails, copy `data\logs\songrate-runtime.log` from the SongRate folder manually.

## Windows security prompts (SmartScreen / antivirus)

The SongRate Windows program is **not code-signed yet**. SmartScreen warns about unrecognized unsigned programs with "Windows protected your PC". This does not mean the file is a virus. After confirming the download came from this repository's Releases:

1. Click **More info**.
2. Click **Run anyway**.

If antivirus software deletes or quarantines the file, check the SHA-256 first before restoring it.

**Verify SHA-256**:

```powershell
Get-FileHash .\SongRate-win-x64.zip -Algorithm SHA256
# or in cmd:
certutil -hashfile SongRate-win-x64.zip SHA256
```

Compare the result with `SHA256SUMS.txt` attached to that release.

**Port and firewall**: SongRate listens only on `127.0.0.1:8787` by default, so other computers cannot reach it. If Windows Firewall asks, allowing private networks is enough.

## FAQ

- **The black window flashes and closes**: read the error in the window. Usually the zip was not fully extracted; use Extract All again.
- **Dashboard does not open**: make sure the black window is still open. If the port was busy, use the new port shown in the window.
- **Nothing in OBS**: check the URL is `http://127.0.0.1:8787/overlay`, the source is on top and visible, then right-click → Refresh.
- **Chat arrives but the score does not change**: check the reason in the dashboard chat feed, such as track-switch cooldown, duplicate from another source, or a message that is not a standalone number.
- **Song title missing**: make sure music is playing and the music source is Auto; for web players, check the extension is connected.

## Development

```bash
npm test
```

```text
src/server/     local HTTP + WebSocket server, rating engine, platform adapters
src/web/        dashboard and transparent overlay
src/shared/     shared TypeScript types
extension/      SongRate Companion browser extension
tests/          unit and integration tests
```

See [CONTRIBUTING.md](CONTRIBUTING.md) to contribute and [SECURITY.md](SECURITY.md) for security reports.

**Let your AI set it up:** `Read AI_SETUP.md and llms.txt, set up SongRate on this computer, and send me http://127.0.0.1:8787/overlay. Do not repeat SESSDATA or API keys.`

## License

[MIT](LICENSE). Third-party notices: [NOTICE](NOTICE).

## Authors / Credits

1. **果冻殿下** (`@badsong520`) — project creator, product planning and acceptance
2. **歪比** — Tester (测试者)
3. **Grok Bot** — coordination, architecture breakdown and integration testing
4. **编程助手（Grok Build）** — code development and engineering
5. **视觉设计** — interface aesthetics, visual concepts and motion guidelines
