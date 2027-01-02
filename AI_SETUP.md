# SongRate AI setup

> 当前版本为 **SongRate 标准版 `v1.1.3`**。This is **SongRate Standard Edition `v1.1.3`**.
This file is for an AI assistant that is configuring SongRate on the user's machine. Follow it exactly. Never print, log, or repeat secrets such as `SESSDATA` or an Euler / TikTok API key. If a secret is already stored, refer to it only as set or unset.

SongRate listens on `127.0.0.1:8787` after `npm start` or the Windows portable app.

## Endpoints

| Method | URL | Purpose |
| --- | --- | --- |
| GET | `http://127.0.0.1:8787/api/health` | Confirm the local server is running |
| GET | `http://127.0.0.1:8787/api/config` | Full JSON config, including the Bilibili SESSDATA and TikTok API Key. Do not read this endpoint, and do not give its response to an AI. Alias of `/api/settings` |
| PUT | `http://127.0.0.1:8787/api/config` | Merge a partial JSON config. Alias of `/api/settings` |
| GET | `http://127.0.0.1:8787/api/settings` | Same as `/api/config`: includes the Bilibili SESSDATA and TikTok API Key. Do not read it for an AI assistant |
| PUT | `http://127.0.0.1:8787/api/settings` | Same as `/api/config` |
| GET | `http://127.0.0.1:8787/api/state` | Live playback, rating, adapters, and a redacted config (`********` for secrets) |
| POST | `http://127.0.0.1:8787/api/chat/connect` | Connect one platform. Body: `{ "platform": "bilibili" \| "douyin" \| "twitch" \| "tiktok", "connections": { ... } }` |
| POST | `http://127.0.0.1:8787/api/chat/disconnect` | Disconnect one platform. Body: `{ "platform": "..." }` |
| POST | `http://127.0.0.1:8787/api/chat/ingest` | Forward one chat line. Messages sent here count as real votes during an active round |
| POST | `http://127.0.0.1:8787/api/music/ingest` | Push web player playback. Used when `musicSource` is `auto` |
| POST | `http://127.0.0.1:8787/api/rating/trigger` | Open a rating window now. Returns 400 with `no-track`, or 409 with `already-active` for the same song without clearing votes |
| POST | `http://127.0.0.1:8787/api/rating/finish` | Settle the active round early and add it to the leaderboard if it has votes. Alias: `/api/rating/settle` |
| POST | `http://127.0.0.1:8787/api/rating/skip` | Skip and discard the current round without ranking it |
| POST | `http://127.0.0.1:8787/api/sim/vote` | Local simulated vote. Requires `SONGRATE_DEMO_MODE=1`; otherwise returns 403 |
| POST | `http://127.0.0.1:8787/api/sim/viewers` | Simulate a burst of viewer scores. Body: `{ "count": 30 }`. Requires `SONGRATE_DEMO_MODE=1`; otherwise returns 403 |
| POST | `http://127.0.0.1:8787/api/sim/track` | Demo transport. Body: `{ "action": "next" \| "prev" \| "pause" }`. Requires `SONGRATE_DEMO_MODE=1`; otherwise returns 403 |
| POST | `http://127.0.0.1:8787/api/leaderboard/clear` | Clear the persistent leaderboard and broadcast the empty board to `/overlay`. `/api/leaderboard/reset` is the same action |
| WS | `ws://127.0.0.1:8787/ws/live` | Live state for the dashboard and overlay |
| WS | `ws://127.0.0.1:8787/ws/ingest` | External chat ingest |
| GET | `http://127.0.0.1:8787/dashboard` | Streamer dashboard |
| GET | `http://127.0.0.1:8787/overlay` | OBS browser source. Do not add `preview=1` |

Now Playing, if installed: `http://127.0.0.1:9863/api/query`  
Douyin bridge, if installed: `http://127.0.0.1:1088` and default WS `ws://127.0.0.1:1088/ws/<roomId>`

## Config fields

`PUT /api/config` accepts a partial object. Omitted fields stay unchanged.

```json
{
  "language": "zh",
  "musicSource": "auto",
  "rating": {
    "ratingDurationSec": 60,
    "settlementDurationSec": 30,
    "minPlayDurationSec": 15,
    "ratingTimingMode": "during-song"
  },
  "overlay": {
    "showNowPlaying": true,
    "showRating": true,
    "showLeaderboard": true,
    "showCover": true,
    "showTitle": true,
    "showLyrics": true,
    "distributionMode": "curve",
    "ratingLayout": "card",
    "ratingStyle": "card",
    "ratingIndicator": "dot",
    "ratingLineShowMeta": true,
    "modulePositions": {
      "nowPlaying": { "xPct": 2.08, "yPct": 62.4, "dockSide": "left", "collapsed": false },
      "rating": null,
      "leaderboard": null
    },
    "appearance": {
      "preset": "glacier",
      "cardAlpha": 0.62,
      "bubbleAlpha": 0.85,
      "accent": "#B6EEE0",
      "bubbleColor": "#B6EEE0",
      "syncBubbleColor": true,
      "scaleAll": 1,
      "scaleNowPlaying": 1,
      "scaleRating": 1,
      "scaleLeaderboard": 1,
      "scaleBubble": 1
    }
  },
  "connections": {
    "twitchChannel": "",
    "bilibiliRoomId": "",
    "bilibiliSessdata": "",
    "tiktokUsername": "",
    "tiktokApiKey": "",
    "douyinWsUrl": "ws://127.0.0.1:1088/ws/",
    "douyinRoomId": "",
    "nowPlayingUrl": "http://127.0.0.1:9863"
  }
}
```

- `musicSource`: `auto` (default) | `now-playing` | `smtc` | `demo` (demo tracks; hidden from the dashboard unless `SONGRATE_DEMO_MODE=1`, but still selectable through the config API. Use `auto` for live streaming)
- Platforms: Bilibili `bilibiliRoomId`, Douyin `douyinRoomId`, Twitch `twitchChannel`, TikTok `tiktokUsername`
- Module toggles live under `overlay.show*`
- Appearance presets: `glacier` (card 62%, bubble 85%, `#B6EEE0`), `deepspace` (76%, 88%, `#DCE8F2`), `sakura` (64%, 85%, `#F2D2DC`)
- Scales are `0.7`–`1.4`. Card alpha is `0.3`–`0.9`. Bubble alpha is `0.4`–`1.0`
- Dragged modules are stored as viewport percentages `xPct` / `yPct` in `[0, 100]`
- Default live timings stay `60 / 30 / 15`

`GET /api/state` redacts `bilibiliSessdata` and `tiktokApiKey` (`********` when set, empty when unset). AI assistants must read only `GET /api/state`. Do not call `GET /api/config` or `GET /api/settings`: those responses contain the Bilibili SESSDATA and TikTok API Key, and must not be given to an AI. Never echo a secret.

## Setup sequence

1. Confirm SongRate: `GET http://127.0.0.1:8787/api/health`. If it is down, start it with `npm start` from the project folder, or the Windows portable launcher.
2. Check Now Playing: `GET http://127.0.0.1:9863/api/query`. If it responds with a track, set `"musicSource": "now-playing"` or leave `"auto"`. If it fails, keep `"auto"`. Use `"demo"` only for a dry run when the user has started SongRate with `SONGRATE_DEMO_MODE=1`.
3. If the user streams on Douyin, check `http://127.0.0.1:1088`. If the bridge is down, tell the user to start douyinLive. Do not invent a room id.
4. Ask the user for the live platform and room / channel / username. Write only those public identifiers with `PUT /api/config`. Write `SESSDATA` or an API key only if the user explicitly provides one, and never repeat it back.
5. `POST /api/chat/connect` with the chosen platform.
6. Verify the loop without creating fake votes:
   - Start a song and confirm `GET /api/state` shows the track in `playback.track`.
   - If no rating is active and one is needed, `POST /api/rating/trigger`. Treat 409 `already-active` as meaning the current song is already open for rating.
   - Ask the user to send any message in live chat, then `GET /api/state` and confirm it appears in `recentMessages` and that `lastChatReceivedAt` updated.
   - Do not post synthetic scores to `/api/chat/ingest` or `/ws/ingest` during normal use: they count as votes and can persist to the leaderboard. For an offline dry run, use the `/api/sim/*` endpoints on a separate instance started with `SONGRATE_DEMO_MODE=1`.
7. Give the user the ready overlay link: `http://127.0.0.1:8787/overlay`
8. Tell them to add that URL as an OBS Browser Source at `1920×1080` with a transparent background.

If a rating round ends with 0 votes, SongRate quietly hides the card and does not write a `0.0` leaderboard row. That is expected.

Anonymous Bilibili rooms report `uid = 0`. SongRate keys those viewers by sender hash or masked nickname. `SESSDATA` enables strict per-UID dedupe.

## Configuration and features

Demo 3 adds: GET `/api/version/check`, GET `/api/settings/export` and POST `/api/settings/import` (secrets stripped), GET `/api/session/export.csv` (UTF-8 BOM), clean adapter teardown on room/platform switch, small OBS canvas auto-fit, unified vinyl fallback cover.


### Rating timing

- `rating.ratingTimingMode`: `"during-song"` lets viewers rate while the song plays. Each viewer's latest valid score replaces their previous one by default, and the round settles when the track changes. `"during-song"` is the default. `"after-song"` opens the rating window after the song.
- Only settled songs with at least one vote enter the leaderboard. The leaderboard persists in `data/leaderboard.json` and is shown on the dashboard. Use `POST /api/rating/finish` to settle early, or `POST /api/rating/skip` to discard; ask the user before discarding votes.

### Minimalist rating display

- Inside the original card: set `overlay.ratingLayout` to `"card"` and `overlay.ratingStyle` to `"line-bare"` (Style A, bare) or `"line-glass"` (Style B, glass capsule). `"card"` keeps the existing distribution curve or hidden setting.
- Standalone line: set `overlay.ratingLayout` to `"standalone-bare"` or `"standalone-glass"`. `overlay.ratingLineShowMeta: false` hides the score and vote count on the standalone line.
- `overlay.ratingIndicator`: `"dot"` (glowing white dot) or `"rocket"` (21px horizontal rocket with a slowly breathing flame, 2.2–2.6 seconds). The indicator glides slowly and grows brighter from 0 to 10.
- Overlay URL parameters: `ratingLayout`, `ratingStyle`, `ratingIndicator`, and `ratingLineMeta`. Prefer the `overlayUrl` returned by `GET /api/state`.
- The rating card border is static. The settlement shimmer is a separate layer.

### Lyrics and web players

- If the player supplies no lyrics, SongRate fetches synced LRC lyrics from LRCLIB and caches up to 300 tracks in `data/lyrics-cache.json`. If none are found, the lyric line is hidden.
- For QQ Music Web or NetEase Cloud Music Web, copy the userscript with the dashboard's copy button and install it in Tampermonkey or Violentmonkey. The script is generated by `src/shared/webBridgeScript.ts`.
- Custom bridges can send JSON to `POST /api/music/ingest` with `Content-Type: application/json`. Keep `musicSource` set to `"auto"`; an active web bridge takes priority over other sources.

```json
{
  "title": "Lemon",
  "artist": "米津玄師",
  "album": "Lemon",
  "coverUrl": "https://example.com/cover.jpg",
  "positionMs": 1000,
  "durationMs": 274301,
  "state": "playing",
  "source": "MyPlayer"
}
```

Only `title` is required; a missing title returns 400. Optional `lyricsLrc` supplies inline LRC. `state` can be `playing`, `paused`, `stopped`, or `none`. Send a heartbeat every 3 seconds; the web source expires after 35 seconds without one.

### Chat diagnostics

- The dashboard's pre-stream check highlights chat received within the last 3 seconds. The same recent messages are available as `recentMessages` in `GET /api/state`.
- Runtime logs are written to `data/logs/songrate-runtime.log` (2 MB per file, plus `.1` and `.2` rotations). Timestamps are UTC. `data/` is relative to the working directory.
- Bilibili: SongRate accepts `DANMU_MSG` and `DANMU_MSG:...`, includes `buvid` in authentication, waits for a successful authentication reply before reporting connected, and rotates through `host_list` servers on reconnect. If no Bilibili chat arrives, check the adapter status and runtime log. Anonymous connections may be restricted by Bilibili; use the user's `SESSDATA` only if they explicitly provide it.

### Normal mode and simulation

By default `demoMode` in `GET /api/state` is `false`. The preview shows only real ratings, with no placeholder scores or votes, and SongRate does not fall back to demo tracks. The `/api/sim/*` endpoints return 403. This applies to the published Demo pre-release as well. Enable simulation only by setting `SONGRATE_DEMO_MODE=1` before starting the server, and only with the user's agreement.

## Authors / Credits (作者与致谢)

1. **果冻殿下** (`@badsong520`)
2. **歪比**（测试者 / Tester）
3. **Grok Bot**
4. **编程助手（Grok Build）**
5. **视觉设计**
