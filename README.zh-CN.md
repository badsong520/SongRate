# SongRate

![Demo / Pre-release](https://img.shields.io/badge/Demo%20%2F%20Pre--release-v0.1.0--demo-orange)

[English](README.en.md) · [默认说明](README.md)

> [!WARNING]
> 当前为 **Demo 测试版（`v0.1.0-demo`）**，用于测试和收集社区反馈。This is an **early Demo preview (`v0.1.0-demo`)** for testing and community feedback.
>
> 已经验证：自动化测试、深色工作室控制台 v2、Liquid Glass OBS 叠加层，以及只读协议检查。Verified so far: automated tests, the dark studio dashboard v2, the Liquid Glass OBS overlay, and read-only protocol checks.
>
> 仍待真实 Windows 11 直播验证：Windows 11 双击 `.exe` 与 SmartScreen、通过 Now Playing / SMTC 读取真实的 Windows QQ 音乐 / 网易云 / Spotify，以及长时间 OBS 稳定性。Still awaiting real Windows 11 live-streaming verification: Windows 11 `.exe` double-click and SmartScreen, real Windows QQ Music / NetEase / Spotify capture via Now Playing / SMTC, and long-session OBS stability.
>
> 仓库 / Repository: [https://github.com/badsong520/SongRate](https://github.com/badsong520/SongRate)  
> 下载 / Releases: [https://github.com/badsong520/SongRate/releases](https://github.com/badsong520/SongRate/releases)

面向主播的直播歌曲评分叠加层。SongRate 识别当前播放的歌曲，在切歌后开启短暂的观众评分窗口，从弹幕读取 1–10 分，并把结果展示在可供 OBS 使用的透明叠加层上。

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

默认音乐来源是 **演示模式**。打开控制台后点击「下一首」，再点击「模拟 30 位观众评分」。评分倒计时结束后会进入结算展示，并把这首歌写入本场榜单。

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

Windows 10/11 可选择 **系统媒体**。SongRate 直接读取系统媒体会话，QQ 音乐、网易云、Spotify 等会向系统报告曲目的播放器都可以零额外安装使用。SMTC 不提供同步歌词；需要歌词时请改用 Now Playing。

Linux 可回退到 `playerctl`。其他系统请使用 Now Playing 或演示模式。真实 Windows 11 SMTC 采集仍待验证。

### 演示模式

演示模式内置模拟曲目、同步示例歌词，以及上一首 / 下一首 / 暂停控制。

## 弹幕接入

观众发送 `1`–`10`。可选允许 `8.5` 这类 0.5 步进。同一观众默认保留最新有效分数。

### Twitch

填写频道名即可。SongRate 使用匿名只读 IRC，不需要 OAuth。

### 哔哩哔哩

填写直播间房间号。可选填写 `SESSDATA` 以获取真实 UID。未填写时，匿名弹幕按发送者哈希或昵称去重。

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
| 评分窗口 | 60 秒 | 切歌后上一首的观众评分时间 |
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
