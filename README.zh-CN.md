# SongRate

![Demo / Pre-release](https://img.shields.io/badge/Demo%20%2F%20Pre--release-v0.3.0--demo-orange)

[English](README.en.md) · [默认说明](README.md)

> [!WARNING]
> 当前为 **Demo 3 测试版（`v0.3.0-demo`）**，用于测试和收集社区反馈。This is a **Demo 3 preview (`v0.3.0-demo`)** for testing and community feedback.
>
> 已经验证：自动化测试、深色工作室控制台 v2、Liquid Glass OBS 叠加层，以及只读协议检查。Verified so far: automated tests, the dark studio dashboard v2, the Liquid Glass OBS overlay, and read-only protocol checks.
>
> 仍待真实 Windows 11 直播验证：Windows 11 双击 `.exe` 与 SmartScreen、通过 Now Playing / SMTC 读取真实的 Windows QQ 音乐 / 网易云 / Spotify，以及长时间 OBS 稳定性。Still awaiting real Windows 11 live-streaming verification: Windows 11 `.exe` double-click and SmartScreen, real Windows QQ Music / NetEase / Spotify capture via Now Playing / SMTC, and long-session OBS stability.
>
> 仓库 / Repository: [https://github.com/badsong520/SongRate](https://github.com/badsong520/SongRate)  
> 下载 / Releases: [https://github.com/badsong520/SongRate/releases](https://github.com/badsong520/SongRate/releases)

面向主播的直播歌曲评分叠加层。SongRate 识别当前播放的歌曲，可在播歌中或切歌后让观众评分，从弹幕读取 1–10 分，并把结果展示在可供 OBS 使用的透明叠加层上。

## v0.3.0-demo（Demo 3 测试版）新功能

- **检查更新**：控制台左上角新增低调的「检查更新」按钮，自动对比 GitHub Releases（含预发布版）；发现新版本时变成「发现新版本」提示，点击直达发布页。离线或被限流时静默忽略。
- **配置导出 / 导入**：设置抽屉底部可「导出配置」为 `songrate-settings.json`，升级换目录后可「导入配置」恢复。导出文件会去掉 B 站 SESSDATA 和 TikTok API Key，避免误分享泄露。
- **导出歌单评分 (CSV)**：一键导出本场已评分歌曲（歌名、歌手、均分、票数、结算时间），CSV 带 UTF-8 BOM，Windows Excel 打开中文不乱码。
- **切换直播间 / 平台时清理旧连接**：连接新直播间前会停止其他平台的旧连接，已停止连接的迟到弹幕会被丢弃，不会混入新一场打分。
- **OBS 小画布自适应**：OBS 浏览器源设成 `520×180`、`600×200` 等小尺寸时，挂件会自动缩小并保持在画面内；`1920×1080` 显示不变。
- **统一黑胶唱片封面**：歌曲没有封面或封面加载失败时，统一显示同一张简洁的黑胶唱片图。
- **正式模式不出现演示曲**：未开启 `SONGRATE_DEMO_MODE=1` 时，即使配置里音乐来源为 demo，也只显示等待音乐，不显示演示歌曲。
- 另含内置「使用说明」与首次打开引导、音乐软件优先识别与进度补帧、歌词歌名清洗与网易云兜底、带标记才算打分、端口占用自动顺延、SongRate Companion 浏览器扩展（`extension/`）。

## v0.2.0-demo 新功能

- **播歌中随时评分**：在控制台的评分时机中选择 `during-song`（播歌中可评）或 `after-song`（播完后开评，默认，兼容旧配置）。`during-song` 下观众可在歌曲播放时直接发分，同一观众默认以最新有效分数覆盖，切歌后结算并写入排行榜；播放不足最短时长的歌曲不入榜。
- **极简单线评分**：保留原评分卡片。**款式 A（纯净浮光线）** 无底托，**款式 B（玻璃微胶囊）** 使用玻璃背景。两款都可替换原卡片内的得分分布曲线，也可作为独立模块显示。指示器可选发光白点或 **21px 横向小火箭 🚀**，从 0 到 10 分越来越亮。指示器缓缓滑动，火箭尾焰按 2.2–2.6 秒的周期轻轻明暗伸缩。独立单线可隐藏分值与票数。
- **静态边框与长歌名**：评分卡片边框保持静态，不再随投票闪烁；结算时的扫光在独立图层显示。过长的歌名只在标题区域内滚动，不会遮住封面或分数。
- **自动同步歌词**：播放器未提供歌词时，SongRate 按歌名和歌手从 [LRCLIB](https://lrclib.net) 获取时间轴 LRC 歌词，并缓存到本地 `data/lyrics-cache.json`（最多 300 首）。没有歌词时自动隐藏歌词行。
- **网页播放器抓歌**：在控制台点击「复制网页抓歌脚本（QQ / 网易云网页版）」，安装到 Tampermonkey 或 Violentmonkey。音乐来源设为 **自动** 后，脚本每 3 秒向 `POST /api/music/ingest` 推送当前歌曲；35 秒内没有新数据会视为网页桥接已断开。
- **开播前 3 秒自检与运行日志**：控制台的「弹幕实时流水 · 3 秒开播自检」显示收到弹幕的状态和最近消息。开播前发一条任意弹幕（如 `测试`）即可确认通路。运行记录写入 `data/logs/songrate-runtime.log`，单个文件 2 MB，另保留 2 个轮转文件。
- **哔哩哔哩弹幕兼容**：同时识别 `DANMU_MSG` 和带后缀的 `DANMU_MSG:...` 命令，鉴权时发送 `buvid`，收到鉴权成功回包后才显示已连接；连接失败时在 `host_list` 返回的弹幕服务器之间轮换重连。控制台显示收包、识别弹幕和错误信息。
- **正式运行不混入模拟数据**：默认只显示真实评分，预览也是如此。没有播放器时等待音乐，不会自动切到演示曲；模拟接口返回 403。只有设置环境变量 `SONGRATE_DEMO_MODE=1` 启动时才启用模拟功能。发布标签中的 Demo 测试版指预发布版本，与这个模拟开关无关。
- **排行榜持久化**：已结算且至少有 1 票的歌曲保存到 `data/leaderboard.json`，重启后恢复，控制台同时显示实时榜单。「提前结算并入榜」会正常结束当前评分并入榜，「跳过」则作废当前轮次、不入榜。同一首歌评分进行中再次点击发起评分，不会清空已有投票；没有歌曲时会提示错误。

**许可证：** MIT

**让你的 AI 帮我自动配置：** `请阅读 AI_SETUP.md 和 llms.txt，在这台电脑上配置 SongRate，然后把 http://127.0.0.1:8787/overlay 发给我。不要复述 SESSDATA 或 API Key。`

## 快速开始

开发环境需要 Node.js 20+。Windows 也可以直接使用免安装便携包。

```bash
npm install
npm run build
npm start
```

- 控制台：[http://127.0.0.1:8787/dashboard](http://127.0.0.1:8787/dashboard)
- 叠加层：[http://127.0.0.1:8787/overlay](http://127.0.0.1:8787/overlay)

默认音乐来源是 **自动**。先播放歌曲，SongRate 会依次寻找网页播放器桥接、Now Playing 和系统媒体。在控制台连接直播弹幕后，观众即可按所选评分时机打分。有投票的歌曲结算后会展示最终得分并写入排行榜。

控制台右上角可切换中文和 English。语言会写入设置，叠加层同步更新。叠加层地址也可以用 `?lang=zh` 或 `?lang=en` 单独指定语言。

### Windows 便携包

从 [GitHub Releases](https://github.com/badsong520/SongRate/releases) 下载 `SongRate-win-x64.zip`，或在本机构建：

```bash
npm run build:win
```

产物是 `release/SongRate-win-x64.zip`。解压后运行 `Start-SongRate.bat` 或 `SongRate.exe`。程序会打开 `http://127.0.0.1:8787/dashboard`，Windows 电脑上不需要安装 Node.js。

这是 Demo 测试版。Windows 11 上的双击启动、SmartScreen 提示，以及真实直播环境，都还需要继续验证。

## OBS 浏览器源

1. 启动 SongRate。
2. 在控制台复制叠加层地址。
3. 在 OBS、直播姬、TikTok LIVE Studio 或其他支持网页源的软件中添加浏览器源。
4. 宽高建议 `1920×1080`，并勾选透明背景。
5. 不要带上 `bg=preview`。这个参数只用于控制台预览。

示例：

```text
/overlay?style=frameless&position=bottom-left&scale=1&opacity=0.14&showCover=true&showTitle=true&showLyrics=true&distributionMode=curve&lang=zh
```

正在播放、评分卡和排行榜可以分别拖动。拖近左右边缘会吸附停靠。控制台的「重置各模块位置」可恢复默认摆放。

## 音乐来源

### 通过 Now Playing 接入 QQ 音乐、网易云音乐和 Spotify

1. 安装并启动 [Widdit/now-playing-service](https://github.com/Widdit/now-playing-service) v2.2.1，默认地址是 `http://127.0.0.1:9863`。
2. 在 QQ 音乐、网易云音乐或 Spotify 中播放歌曲。
3. 在 SongRate 中选择 **Now Playing**，地址保持 `http://127.0.0.1:9863`。

SongRate 会轮询 `GET /api/query` 读取歌名、歌手、专辑、封面、时长和进度，并连接 `WS /api/ws/lyric` 获取同步 LRC 歌词。切歌按歌曲 id 或 `歌名 + 歌手` 判断。

真实 Windows 播放器采集仍待直播环境验证。当前自动化检查覆盖的是 Now Playing 只读协议。

### Windows 系统媒体（SMTC）

Windows 10/11 可选择 **系统媒体**。SongRate 直接读取系统媒体会话，QQ 音乐、网易云、Spotify 等会向系统报告曲目的播放器都可以零额外安装使用。SMTC 本身不提供同步歌词；SongRate 会自动从 LRCLIB 补全。

Linux 可回退到 `playerctl`。其他系统请使用 Now Playing 或演示模式。真实 Windows 11 SMTC 采集仍待验证。

### 网页播放器

除了控制台提供的 QQ 音乐 / 网易云音乐网页脚本，其他网页播放器或本地工具也可以通过下面的接口推送歌曲。只需必填 `title`；可选字段还有 `album`、`coverUrl` 和 `lyricsLrc`。

```bash
curl -X POST http://127.0.0.1:8787/api/music/ingest \
  -H "Content-Type: application/json" \
  -d '{"title":"Lemon","artist":"米津玄師","positionMs":1000,"durationMs":274301,"state":"playing","source":"MyPlayer"}'
```

### 演示模式

设置 `SONGRATE_DEMO_MODE=1` 后启动，才可使用内置模拟曲目、示例歌词、上一首 / 下一首 / 暂停，以及模拟观众评分。

```bash
# Linux / macOS
SONGRATE_DEMO_MODE=1 npm start

# Windows PowerShell
$env:SONGRATE_DEMO_MODE="1"; npm start
```

## 弹幕接入

观众发送 `1`–`10`。可选允许 `8.5` 这类 0.5 步进。同一观众默认保留最新有效分数。

### Twitch

填写频道名即可。SongRate 使用匿名只读 IRC，不需要 OAuth。

### 哔哩哔哩

填写直播间房间号。可选填写 `SESSDATA` 以获取真实 UID。未填写时，匿名弹幕按发送者哈希或昵称去重。匿名连接可能受到哔哩哔哩限制，收不到弹幕或只能看到脱敏信息。

### TikTok

填写 `@username`。如果免费签名额度用完，可填写 Euler Stream API Key。也可以把 TikTok 弹幕转发到 ingest API。

### 抖音

先运行 [douyinLive](https://github.com/jwwsjlm/douyinLive) 或 [DouyinLiveWebFetcher](https://github.com/saermart/DouyinLiveWebFetcher) 这类桥接，再填写桥接 WebSocket 和房间号。默认地址是 `ws://127.0.0.1:1088/ws/<房间号>`。

也可以把外部弹幕发到本机：

```bash
curl -X POST http://127.0.0.1:8787/api/chat/ingest \
  -H "Content-Type: application/json" \
  -d "{\"platform\":\"douyin\",\"userId\":\"1\",\"username\":\"观众\",\"message\":\"8\"}"
```

WebSocket 推送：`ws://127.0.0.1:8787/ws/ingest`

## 评分默认值

| 设置 | 默认 | 含义 |
| --- | --- | --- |
| 评分时机 | `after-song` | `after-song` 播完后开评；`during-song` 播歌中可评 |
| 评分窗口 | 60 秒 | `after-song` 模式下切歌后上一首的观众评分时间 |
| 结算展示 | 30 秒 | 最终得分展示结束后收起评分卡 |
| 最短播放 | 15 秒 | 播放不足此时长的歌不进入评分 |

## 测试

```bash
npm test
```

测试覆盖评分状态机、分数解析、弹幕接入、叠加层设置，以及一套 QQ 音乐 now-playing-service 协议流程：同步歌词、60 秒评分窗口、结算和本场榜单。

## 目录

```text
src/server/     本地 HTTP + WebSocket 服务、评分引擎、平台适配
src/web/        控制台与透明叠加层
src/shared/     共享 TypeScript 类型
tests/          单元测试与集成测试
```

源码与发布包：[https://github.com/badsong520/SongRate](https://github.com/badsong520/SongRate)

## 作者与致谢 (Authors / Credits)

1. **果冻殿下** (`@badsong520`) — 项目发起、产品策划与验收
2. **Grok Bot** — 项目统筹、架构拆解与联调测试
3. **编程助手（Grok Build）** — 代码开发与工程实现
4. **视觉设计** — 界面审美、视觉概念与动效规范
