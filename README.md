# SongRate 标准版（Standard Edition）

![Release v1.1.1](https://img.shields.io/badge/Release-v1.1.1-brightgreen)
![License: MIT](https://img.shields.io/badge/License-MIT-blue)
![Windows x64](https://img.shields.io/badge/Windows-x64%20portable-informational)

[English](README.en.md) · [更新日志](CHANGELOG.md) · [反馈问题](https://github.com/badsong520/SongRate/issues/new/choose) · [下载](https://github.com/badsong520/SongRate/releases)

本地运行的 OBS 浏览器源实时评歌挂件。观众在弹幕里给正在播放的歌打 `1`–`10` 分，分数显示在直播画面上。MIT 开源。

<p align="center">
  <img src="docs/preview-standard-overlay.png" alt="SongRate 标准版挂件：正在播放与本场榜单" width="960">
</p>
<p align="center"><sub>OBS 挂件实机画面：正在播放，以及本场榜单。</sub></p>

<p align="center">
  <img src="docs/preview-standard-dashboard.png" alt="SongRate 标准版控制台" width="960">
</p>
<p align="center"><sub>控制台实机画面：左侧预览，右侧画面设置。</sub></p>

> **Windows 免安装**：到 [Latest Release](https://github.com/badsong520/SongRate/releases/latest) 下载 `SongRate-win-x64.zip`，右键「全部解压缩」后运行 `Start-SongRate.bat`。不用安装 Node.js。程序没有代码签名，第一次运行可能弹出 SmartScreen「Windows 已保护你的电脑」。确认文件来自本仓库 Releases 后，点「更多信息」→「仍要运行」。也可以用 `Get-FileHash .\SongRate-win-x64.zip -Algorithm SHA256` 对照该版本附件 `SHA256SUMS.txt`。

## 两个版本怎么选

| | **标准版 Standard**（`main` 分支） | **极简版 Minimal**（[`minimal` 分支](https://github.com/badsong520/SongRate/tree/minimal)） |
| --- | --- | --- |
| 适合 | 专门的听歌打分直播、钢琴 / 吉他弹唱等音乐表演打分，以及「万物皆可打分」类直播 | 游戏直播和闲聊直播（如 Fortnite、Minecraft）里的安静陪衬挂件 |
| 画面 | 正在播放卡片、评分卡 / 单线评分、排行榜，可分别拖动 | 一个贴在底部的小挂件，在播放进度和实时评分之间平滑互变 |
| 排行榜 | 有，重启后保留 | 没有 |
| 样式自定义 | 完整：卡片 / 单线、款式 A/B、白点 / 小火箭、透明度、缩放、位置 | 保留核心开关，风格克制 |
| 动画 | 结算扫光等完整动效 | 只保留轻量的互变与闪动，不加高分特效 |
| 控制台 | 完整设置 | 单屏零分页，直播间链接一框自动识别 |
| 下载 | `SongRate-win-x64.zip` | `SongRate-Minimal-win-x64.zip` |

两个版本共用同一套打分规则、音乐识别、浏览器扩展和日志导出。

支持的弹幕平台：Twitch（免登录）、哔哩哔哩、抖音、TikTok。打分记录存在本机。同步歌词来自 [LRCLIB](https://lrclib.net)。

## 快速开始（Windows 免安装）

1. 在 [Releases](https://github.com/badsong520/SongRate/releases) 下载 **`SongRate-win-x64.zip`**（标准版）。
2. **右键 zip → 全部解压缩**，解压到一个固定文件夹（不要直接在压缩包里双击运行）。
3. 双击 `Start-SongRate.bat`（或 `SongRate.exe`）。会弹出一个黑色窗口，**最小化即可，不要关闭**，关掉它 SongRate 就停了。Windows 上不需要安装 Node.js。
4. 浏览器会自动打开控制台 [http://127.0.0.1:8787/dashboard](http://127.0.0.1:8787/dashboard)。按页面顶部的三步走：连接直播间 → 连接音乐 → 复制 OBS 链接。
5. 在 OBS 里添加浏览器源，粘贴叠加层地址 [http://127.0.0.1:8787/overlay](http://127.0.0.1:8787/overlay)。

如果第一次运行出现「Windows 已保护你的电脑」，见下方 [Windows 安全提示](#windows-安全提示smartscreen--杀毒软件)。

> 请保持 `dist\web` 文件夹和 `SongRate.exe` 在同一个目录里，否则控制台和叠加层无法加载。

### 从源码运行（开发者）

需要 Node.js 20+。

```bash
npm install
npm run build
npm start
npm run build:win   # 生成 release/SongRate-win-x64.zip
```

## OBS 浏览器源设置

| 项目 | 建议值 |
| --- | --- |
| 地址 URL | `http://127.0.0.1:8787/overlay`（用 `127.0.0.1`，不要写 `localhost`） |
| 宽度 × 高度 | `1920 × 1080`（与画布一致）。小尺寸如 `520×180`、`600×200` 也会自动缩小并保持在画面内 |
| 自定义 CSS | 保持 OBS 默认值即可（默认已是透明背景） |
| 控制音频通过 OBS | 不勾选 |
| 当源不可见时关闭源 | 不勾选 |
| 场景激活时刷新浏览器 | 可不勾选；SongRate 的状态保存在本机服务里，刷新后会恢复 |

- 在 OBS「来源」列表里把浏览器源放到其他画面**上方**。
- 不要在地址里加 `bg=preview`，那只用于控制台预览背景。
- 直播姬、TikTok LIVE Studio 等支持网页源的软件同样可用。
- 如果 8787 端口被占用，SongRate 会自动改用下一个端口，黑色窗口和控制台会显示实际端口，OBS 地址也要跟着改。

正在播放、评分卡和排行榜可以在控制台预览里分别拖动，拖近左右边缘会吸附。

## 观众怎么打分

- **默认规则：整条弹幕就是一个数字才算打分**，例如 `8`、`10`、`8.5`（全角数字 `８` 也可以）。像「两票7.5了呀」「已经8点了」「我觉得9分吧」这种句子里夹着数字的聊天**不会**被计入。
- **带标记才算**（可选）：只有 `#8`、`8分`、`评分8`、`打分8.5`、`score 8` 这类写法才计入，适合聊天里经常单独发数字的直播间。
- 分数范围 `1`–`10`；可选允许 `8.5` 这类 0.5 步进。同一观众默认保留最新一次有效分数。
- **切歌防串分冷却**：边播边评时，新歌开始后的前 **5 秒**（可在 0–15 秒间调整，0 = 关闭）不收打分，避免直播延迟让上一首歌的票串到新歌。手动点「发起评分」不受影响。
- **暂停不会丢票**：暂停歌曲时已有投票会保留；暂停期间播放器短暂读不到歌曲，也不会结算或清空。切歌或歌曲结束时，有投票的这一轮会按这些票正常结算。
- **同一条弹幕不会算两次**：同时开着内置直连和浏览器扩展时，2 秒内从两个来源收到的同一条弹幕只算一次；B 站匿名来源和真实 UID 来源重复时，以真实 UID 为准。

| 设置 | 默认 | 含义 |
| --- | --- | --- |
| 评分时机 | `during-song` | `after-song` 播完后开评；`during-song` 播歌中可评 |
| 打分触发方式 | 整条是数字 | 可改为「带标记才算」 |
| 切歌防串分冷却 | 5 秒 | 新歌开始后暂不收分的时间 |
| 评分窗口 | 60 秒 | `after-song` 模式下切歌后上一首的评分时间 |
| 结算展示 | 30 秒 | 最终得分展示结束后收起评分卡 |
| 最短播放 | 15 秒 | 播放不足此时长的歌不进入评分（已有投票的轮次仍会结算） |

## 支持的平台

| 平台 | 接入方式 | 说明 |
| --- | --- | --- |
| Twitch | 填频道名 | 匿名只读连接，不需要登录或 OAuth |
| 哔哩哔哩 | 填直播间号 | 匿名连接可能被脱敏；可在高级选项填 SESSDATA，或改用 Companion 扩展读取已登录网页上的真实 UID |
| 抖音 | 本机弹幕桥接，或 Companion 扩展 | 桥接默认地址 `ws://127.0.0.1:1088/ws/<房间号>` |
| TikTok | 填 `@用户名`，或 Companion 扩展 | 免费签名额度用完时可填 Euler Stream API Key |

外部程序也可以把弹幕推到 `POST http://127.0.0.1:8787/api/chat/ingest` 或 `ws://127.0.0.1:8787/ws/ingest`。

### 音乐来源

- **自动**（默认）：依次寻找网页播放器、Now Playing 和 Windows 系统媒体（SMTC）。
- **Windows 系统媒体**：QQ 音乐、网易云、Spotify 等向系统报告曲目的播放器可零额外安装使用；SMTC 不提供歌词，SongRate 会从 [LRCLIB](https://lrclib.net) 自动补全同步歌词。
- **Now Playing**：[Widdit/now-playing-service](https://github.com/Widdit/now-playing-service)，地址 `http://127.0.0.1:9863`。
- **网页播放器**：用 SongRate Companion 扩展，或控制台里的网页抓歌脚本。
- 没有连上音乐时，挂件显示干净的待机状态：经典黑曜黑胶封面，歌名和歌词为「无」，进度 `0:00 / 0:00`，不会出现演示歌曲或假数据。

## SongRate Companion 浏览器扩展（v0.3.0）

Windows 压缩包里已经带了 `extension` 文件夹。

1. 在 Chrome 打开 `chrome://extensions`，或在 Edge 打开 `edge://extensions`。
2. 打开「开发者模式」。
3. 点「加载已解压的扩展程序」，选择 SongRate 文件夹里的 `extension`。
4. 先启动 SongRate，再点浏览器工具栏里的扩展图标，显示「已连接本地 SongRate」即成功。

扩展能做的事：

- 把 **B 站、抖音、TikTok** 已登录网页直播间里的新弹幕推送到本机 SongRate。B 站登录后可读取页面上的真实 UID 和完整昵称，不需要复制 SESSDATA，也不读取浏览器 Cookie。
- 同步网页音乐的歌名、歌手和播放进度：网易云音乐网页版、QQ 音乐网页版、YouTube、YouTube Music、Spotify Web、哔哩哔哩视频页。
- 在网易云音乐网页版、QQ 音乐网页版、YouTube Music 上同步网页歌词。

更新扩展后，请在扩展管理页重新加载它，并刷新已打开的直播间或音乐网页。详见 [extension/README.md](extension/README.md)。

## 数据、备份与升级

- 设置、排行榜、歌词缓存和运行日志都保存在 SongRate 文件夹下的 `data\` 目录，不会上传。
- **升级**：先在控制台「设置」底部点「导出配置」，得到 `songrate-settings.json`；解压新版本到**新文件夹**后，再「导入配置」。也可以直接把旧文件夹里的 `data\` 整个复制到新文件夹。导出的配置会去掉 B 站 SESSDATA 和 TikTok API Key。
- **导出歌单评分 (CSV)**：导出本场已评分歌曲，带 UTF-8 BOM，Windows Excel 打开中文不乱码。

## 反馈问题：导出运行日志

1. 打开控制台，点右上角「使用说明」。
2. 在「常见问题排查」下方点「导出运行日志」，会下载 `songrate-runtime.log`。
3. 用记事本打开看一眼再分享：日志里**不包含** Cookie、密码、SESSDATA 或 API Key，但**可能包含观众昵称和弹幕内容**。
4. 到 [GitHub Issues](https://github.com/badsong520/SongRate/issues/new/choose) 选择「问题反馈 / Bug report」，把 `.log` 文件拖进输入框即可（也可以先压缩成 zip）。

如果导出失败，可以直接到 SongRate 文件夹里的 `data\logs\songrate-runtime.log` 手动复制。

## Windows 安全提示（SmartScreen / 杀毒软件）

SongRate 的 Windows 程序**目前没有代码签名**。Windows SmartScreen 对没见过的未签名程序会提示「Windows 已保护你的电脑」，这不代表文件有病毒。确认下载来自本仓库的 Releases 后：

1. 点提示里的「更多信息」。
2. 点「仍要运行」。

如果杀毒软件直接删除或隔离了文件，请先核对 SHA-256，再决定是否恢复。

**核对 SHA-256**（确认下载的文件和发布的一致）：

```powershell
Get-FileHash .\SongRate-win-x64.zip -Algorithm SHA256
# 或在 cmd 中：
certutil -hashfile SongRate-win-x64.zip SHA256
```

把结果和该版本 Release 附件里的 `SHA256SUMS.txt` 对比，完全一致即可。

**端口与防火墙**：SongRate 默认只监听本机 `127.0.0.1:8787`，其他电脑访问不到。Windows 防火墙如果弹出提示，允许「专用网络」即可正常使用。

## 常见问题

- **双击后黑色窗口一闪就没了**：看窗口里的报错；多半是文件没解压完整。请重新「全部解压缩」。
- **控制台打不开**：确认黑色窗口还开着；如果提示端口被占用，使用窗口里显示的新端口。
- **OBS 里是空白**：确认地址是 `http://127.0.0.1:8787/overlay`，浏览器源在最上层且可见，右键「刷新」。
- **收到弹幕但分数不变**：看控制台「弹幕实时流水」里的未计入原因，例如「切歌冷却中，暂不计入」「重复弹幕（另一来源已收到）」，或弹幕不是单独的数字。
- **识别不到歌名**：确认音乐正在播放，音乐来源为「自动」；网页播放器请确认扩展已连接。

## 开发与测试

```bash
npm test
```

```text
src/server/     本地 HTTP + WebSocket 服务、评分引擎、平台适配
src/web/        控制台与透明叠加层
src/shared/     共享 TypeScript 类型
extension/      SongRate Companion 浏览器扩展
tests/          单元测试与集成测试
```

参与开发请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)，安全问题请看 [SECURITY.md](SECURITY.md)。

**让你的 AI 帮你自动配置：** `请阅读 AI_SETUP.md 和 llms.txt，在这台电脑上配置 SongRate，然后把 http://127.0.0.1:8787/overlay 发给我。不要复述 SESSDATA 或 API Key。`

## 许可证

[MIT](LICENSE)。第三方组件说明见 [NOTICE](NOTICE)。

## 作者与致谢 (Authors / Credits)

1. **果冻殿下** (`@badsong520`) — 项目发起、产品策划与验收
2. **歪比** — 测试者（Tester）
3. **Grok Bot** — 项目统筹、架构拆解与联调测试
4. **编程助手（Grok Build）** — 代码开发与工程实现
5. **视觉设计** — 界面审美、视觉概念与动效规范
