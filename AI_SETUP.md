# SongRate AI setup

This file is for an AI assistant that is configuring SongRate on the user's machine. Follow it exactly. Never print, log, or repeat secrets such as `SESSDATA` or an Euler / TikTok API key. If a secret is already stored, refer to it only as set or unset.

SongRate listens on `127.0.0.1:8787` after `npm start` or the Windows portable app.

## Endpoints

| Method | URL | Purpose |
| --- | --- | --- |
| GET | `http://127.0.0.1:8787/api/health` | Confirm the local server is running |
| GET | `http://127.0.0.1:8787/api/config` | Read the full JSON config, including secrets. Alias of `/api/settings` |
| PUT | `http://127.0.0.1:8787/api/config` | Merge a partial JSON config. Alias of `/api/settings` |
| GET | `http://127.0.0.1:8787/api/settings` | Same as `/api/config` |
| PUT | `http://127.0.0.1:8787/api/settings` | Same as `/api/config` |
| GET | `http://127.0.0.1:8787/api/state` | Live playback, rating, adapters, and a redacted config (`********` for secrets) |
| POST | `http://127.0.0.1:8787/api/chat/connect` | Connect one platform. Body: `{ "platform": "bilibili" \| "douyin" \| "twitch" \| "tiktok", "connections": { ... } }` |
| POST | `http://127.0.0.1:8787/api/chat/disconnect` | Disconnect one platform. Body: `{ "platform": "..." }` |
| POST | `http://127.0.0.1:8787/api/chat/ingest` | Inject one chat line for a test vote |
| POST | `http://127.0.0.1:8787/api/rating/trigger` | Open a rating window now |
| POST | `http://127.0.0.1:8787/api/sim/vote` | Local simulated vote |
| POST | `http://127.0.0.1:8787/api/sim/viewers` | Simulate a burst of viewer scores. Body: `{ "count": 30 }` |
| POST | `http://127.0.0.1:8787/api/sim/track` | Demo transport. Body: `{ "action": "next" \| "prev" \| "pause" }` |
| POST | `http://127.0.0.1:8787/api/leaderboard/clear` | Clear the current session leaderboard and broadcast the empty board to `/overlay`. `/api/leaderboard/reset` is the same action |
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
    "minPlayDurationSec": 15
  },
  "overlay": {
    "showNowPlaying": true,
    "showRating": true,
    "showLeaderboard": true,
    "showCover": true,
    "showTitle": true,
    "showLyrics": true,
    "distributionMode": "curve",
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

- `musicSource`: `auto` | `demo` | `now-playing` | `smtc`
- Platforms: Bilibili `bilibiliRoomId`, Douyin `douyinRoomId`, Twitch `twitchChannel`, TikTok `tiktokUsername`
- Module toggles live under `overlay.show*`
- Appearance presets: `glacier` (card 62%, bubble 85%, `#B6EEE0`), `deepspace` (76%, 88%, `#DCE8F2`), `sakura` (64%, 85%, `#F2D2DC`)
- Scales are `0.7`–`1.4`. Card alpha is `0.3`–`0.9`. Bubble alpha is `0.4`–`1.0`
- Dragged modules are stored as viewport percentages `xPct` / `yPct` in `[0, 100]`
- Default live timings stay `60 / 30 / 15`

`GET /api/state` redacts `bilibiliSessdata` and `tiktokApiKey`. Use `GET /api/config` only on localhost when you must know whether a secret is already set. Never echo the value.

## Setup sequence

1. Confirm SongRate: `GET http://127.0.0.1:8787/api/health`. If it is down, start it with `npm start` from the project folder, or the Windows portable launcher.
2. Check Now Playing: `GET http://127.0.0.1:9863/api/query`. If it responds with a track, set `"musicSource": "now-playing"` or leave `"auto"`. If it fails, keep `"auto"` or use `"demo"` for a dry run.
3. If the user streams on Douyin, check `http://127.0.0.1:1088`. If the bridge is down, tell the user to start douyinLive. Do not invent a room id.
4. Ask the user for the live platform and room / channel / username. Write only those public identifiers with `PUT /api/config`. Write `SESSDATA` or an API key only if the user explicitly provides one, and never repeat it back.
5. `POST /api/chat/connect` with the chosen platform.
6. Verify the loop:
   - `POST /api/rating/trigger`
   - `POST /api/chat/ingest` with `{ "platform": "ingest", "userId": "ai-setup", "username": "AI setup", "message": "9" }`
   - `GET /api/state` and confirm `rating.voterCount` is at least `1`
7. Give the user the ready overlay link: `http://127.0.0.1:8787/overlay`
8. Tell them to add that URL as an OBS Browser Source at `1920×1080` with a transparent background.

If a rating round ends with 0 votes, SongRate quietly hides the card and does not write a `0.0` leaderboard row. That is expected.

Anonymous Bilibili rooms report `uid = 0`. SongRate keys those viewers by sender hash or masked nickname. `SESSDATA` enables strict per-UID dedupe.
