# SongRate 极简版 (Minimal Edition) — AI 全自动操作指南

> **当前版本**：SongRate 极简版 `v1.1.1-minimal-release`。所有接口均为本地 HTTP/WebSocket，默认运行在 `http://127.0.0.1:8787`（可通过 `SONGRATE_PORT` 环境变量覆盖）。正式模式默认关闭模拟投票（`demoMode: false`）。

这份文档专为 **AI 助手 / 自动化 Agent** 编写，目标是让对面 AI **零猜测、3 步内完成启动、连直播间、连音乐、配置挂件与排障**。

---

## 一、核心概念（极简版与标准版的区别）

1. **单一融合挂件（无排行榜）**：画面里只有一个轻量挂件。
   - 默认底线显示 **实时歌曲播放进度**（`1.5px` 银白细线 + 右侧时间戳）。
   - 观众在播歌中随时发 `1–10` 分数时，底线丝滑变成 **实时评分轨**（`2.5px` 冰薄荷→纯白光带，右侧淡入 `均分 · 票数`，指示器从当前播放进度用临界阻尼弹簧平滑滑到 `score/10`）。
   - 连续 **7 秒**（可配）无人发新票后，分值淡出，指示器再丝滑滑回 **实时歌曲播放进度**。
2. **直播间单入口自动识别**：无需选择平台，直接把任意直播间链接（B 站 / 抖音 / Twitch / TikTok）发给 `POST /api/live/connect-url`。
3. **音乐源全自动**：后台自动监听 Windows SMTC / Now Playing + 自动接收网页抓歌 `POST /api/music/ingest` + 自动通过 LRCLIB 拉取同步歌词（带本地缓存，无歌词时自动隐藏歌词行）。

---

## 二、AI 3 步快速操作流程

### 第 1 步：确认服务存活
```bash
curl -s http://127.0.0.1:8787/api/health
# 期望返回: {"ok":true,...}
```
若未运行，执行 `npm run build && npm start`（或 Windows 下运行 `Start-SongRate-Minimal.bat`）。

### 第 2 步：一键连接直播间（自动识别平台）
```bash
curl -s -X POST http://127.0.0.1:8787/api/live/connect-url \
  -H "Content-Type: application/json" \
  -d '{"url":"https://live.bilibili.com/1925375298"}'
```
支持的 `url` 格式：
- B 站：`https://live.bilibili.com/1925375298` 或纯数字房间号 `1925375298`（可选传 `"bilibiliSessdata":"..."` 防止 5 分钟后匿名脱敏）
- Twitch：`https://www.twitch.tv/badsong520` 或 `@badsong520`
- 抖音：`https://live.douyin.com/123456`（可选传 `"douyinWsUrl":"ws://127.0.0.1:1088/ws/"`）
- TikTok：`https://www.tiktok.com/@username/live`

断开连接：
```bash
curl -s -X POST http://127.0.0.1:8787/api/live/disconnect -H "Content-Type: application/json" -d '{}'
```

### 第 3 步：推送/检查音乐与验证挂件
本地播放器（网易云 / QQ 音乐 / Spotify）会自动抓取；若是网页播放器或外部脚本，每 3 秒发一次心跳（35 秒 TTL，已开 CORS）：
```bash
curl -s -X POST http://127.0.0.1:8787/api/music/ingest \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Lemon",
    "artist": "米津玄師",
    "durationMs": 255000,
    "positionMs": 42000,
    "state": "playing",
    "coverUrl": "https://example.com/cover.jpg"
  }'
```

---

## 三、全部开关与 OBS 叠加层 URL 参数

可通过 `PUT /api/settings` 持久化，或直接拼在 OBS 浏览器源地址 `http://127.0.0.1:8787/overlay?...`（推荐画布 `1920×1080`）：

| 功能 | `overlay` 设置字段 | URL 查询参数 | 可选值 / 默认值 |
| --- | --- | --- | --- |
| 投票气泡 | `showTicker` | `showTicker` / `ticker` | `true` / `false`（默认 `true`） |
| 专辑封面 | `showCover` | `showCover` | `true` / `false`（默认 `true`） |
| 旋转专辑封面 | `coverSpin` | `coverSpin` | `true` / `false`（默认 `false`） |
| 同步歌词 | `showLyrics` | `showLyrics` | `true` / `false`（默认 `true`） |
| 歌名与歌手 | `showTitle` | `showTitle` | `true` / `false`（默认 `true`） |
| 指示器样式 | `ratingIndicator` | `ratingIndicator` | `dot`（白球）/ `rocket`（21px 横向小火箭） |
| 轨道风格 | `ratingStyle` | `ratingStyle` | `line-bare`（纯净浮光线）/ `line-glass`（玻璃微胶囊） |
| 无票退回秒数 | `ratingIdleReturnSec` | `idleReturnSec` | `2–30`（默认 `7`） |

示例：
```
http://127.0.0.1:8787/overlay?ratingIndicator=rocket&ratingStyle=line-glass&coverSpin=true&showTicker=true
```

---

## 四、3 秒排障与日志诊断

1. **看实时状态与最近 5 条原始弹幕**：`GET http://127.0.0.1:8787/api/state`
   - `/api/state` 里的配置已脱敏：已保存的 B 站 SESSDATA 和 TikTok API Key 只显示为 `********`。AI 只读这个接口。
   - **不要读取** `GET /api/config` 或 `GET /api/settings`：这两个接口会返回完整配置，包含 B 站 SESSDATA 和 TikTok API Key 等密钥，不要把它们交给 AI。
   - 检查 `adapters` 中的 `status` 和 `diagnostics`（`packetsReceived` / `danmuCount` / `authMode` / `lastError`）。
   - 检查 `recentMessages` 和 `lastChatReceivedAt`：直播间发一条 `1`，1 秒内应出现。
   - 检查 `playback.track` 和 `playback.lyric.hasLyric`。
2. **本地滚动运行日志**：`data/logs/songrate-runtime.log`（记录每次 WS/HTTP 弹幕、B 站鉴权、节点轮换与评分事件）。
3. **测试端注入弹幕**：`POST /api/chat/ingest` 传入 `{"platform":"twitch","userId":"u1","username":"tester","message":"9"}` 可直接验证评分轨互变。

---

## 五、作者署名 / Credits

1. **果冻殿下** (`@badsong520`)
2. **歪比**（测试者 / Tester）
3. **Grok Bot**
4. **编程助手（Grok Build）**
5. **视觉设计**
