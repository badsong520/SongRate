# 更新日志 / Changelog — 极简版 Minimal Edition

本文件记录 SongRate 极简版（`minimal` 分支）的重要变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [v1.2.0-minimal-release] — 2027-01-02

### Added & Changed / 新增与改进

- **控制台界面全面升级（v8.1）**：重构本地控制台视觉体系，采用四层暗色纵深面板、双层倒角边与严格同心圆角，引入真实 `@radix-ui/themes` 与 `lucide-react` 组件；内置离线 `Inter`、`Noto Sans SC`、`JetBrains Mono` 可变字体（400/500/600 真实字重，无需联网或回退系统默认字体）；同步统一高级选项抽屉、使用说明与连接直播间弹窗、暗玻璃 Toast 提示，并补齐分段控件与主按钮的阻尼微动效以及 `1280×720` 与窄屏自适应布局。
- **1920×1080 观众视角默认挂件布局优化**：调整默认挂件位置至左下偏上（距左 `56px`、距底 `140px`，默认宽 `410px`），避开手机横屏底部播放控制栏与游戏快捷栏，投票气泡动画保持默认开启，继续严守 0 排行榜的极简定位。
- **预览背景与细节打磨**：更新月夜剪影预览背景图，优化直连输入框占位文案与预览底栏按钮间距。

- **Dashboard UI overhaul (v8.1)**: rebuilt the local dashboard with four-layer dark depth, double-bevel edges, strict concentric radii, real `@radix-ui/themes` and `lucide-react` components, and bundled offline variable fonts (`Inter`, `Noto Sans SC`, `JetBrains Mono`); unified the Advanced Options drawer, Help & Connect modals, and dark-glass Toasts, with damped micro-interactions and responsive layout down to `1280×720` and narrow viewports.
- **Viewer-oriented 1920×1080 default overlay layout**: positioned the default overlay at bottom-left (`left: 56px`, `bottom: 140px`, default width `410px`) to stay clear of mobile landscape player bars and game HUDs, with vote-bubble animations enabled by default and zero leaderboard clutter.
- **Preview backdrop & polish**: updated the moonlit preview backdrop and refined direct-connect input placeholder and preview footer button spacing.

## [v1.1.3-minimal-release] — 2027-01-02

### Fixed / 修复

- **切歌后结果卡展示期间继续收新歌分数**：在「边播边打分」（`during-song`）模式下，切到新歌后立即在后台开启新歌的实时评分轮次（原有 5 秒防串分冷却仍然生效），画面继续展示上一首的结果卡；结果卡到期或被跳过后，切换到新歌已经累计的分数和票数。此前这段展示期间（默认 30 秒）新歌开头的打分不会被计入。
- **畸形 JSON 请求不再返回堆栈**：新增 Express 统一错误处理。无法解析的 JSON 请求返回 `400 {"ok":false,"error":"Invalid JSON"}`，响应中不再包含错误堆栈或本机文件路径。

### Changed / 变更

- **运行日志补充观众与切歌记录**：全平台的 `rating.vote` 以及 `chat.duplicate` 现在记录 `userId` 与 `username`；切歌时单独写入 `playback.track_change` 事件，便于排查丢票和重复计票。

- **Keep collecting the next song's scores while the previous result card is shown**: in rate-while-playing mode (`during-song`), switching tracks now opens the new song's live rating round in the background immediately (the existing 5-second track-switch cooldown still applies), while the overlay keeps showing the previous song's result card. When that card expires or is skipped, the overlay switches to the score and vote count already collected for the new song. Previously, scores sent for the new song during this display period (30 seconds by default) were not counted.
- **Malformed JSON no longer returns a stack trace**: a shared Express error handler now answers unparseable JSON with `400 {"ok":false,"error":"Invalid JSON"}`, without a stack trace or local file paths.

- **Runtime logs now include viewer and track-change details**: `rating.vote` on every platform, and `chat.duplicate`, now record `userId` and `username`. Track changes are written as a separate `playback.track_change` event, which makes missing or duplicate votes easier to trace.

## [v1.1.2-minimal-release] — 2027-01-02

### Fixed / 修复

- **分数范围与去重模式校验**：`mergeSettings` 现在只接受有限数字的 `minScore` / `maxScore`，取整后分别限制在 `0`–`99` 与 `1`–`100`，并保证 `minScore < maxScore`；非法值（如 `"x"`、`100000`、`minScore >= maxScore`）回退到原有有效范围或默认 `1`–`10`。`dedupeMode` 仅接受 `latest` / `first`。`PUT /api/settings`、`PUT /api/config` 与 `POST /api/settings/import` 均经过同一校验。
- **损坏配置与榜单先备份**：`settings.json` 或 `leaderboard.json` 存在但无法解析时，先复制为 `.bak`（若已有 `.bak` 则写入带时间戳的 `.corrupt-<timestamp>.bak`），再回退默认值，避免下次保存静默覆盖 `SESSDATA`、房间号或历史榜单；同时写入 `console.warn` 与运行时日志，日志不包含文件原文。

### Changed / 变更

- CI 在 `ubuntu-latest` 与 `windows-latest` 上运行，并增加 `npm run typecheck`。
- 升级开发依赖（vitest、vite、electron、electron-builder 等）。
- 按模块拆分控制台 `DashboardApp.tsx`，界面与交互保持不变。
- 补齐 `CHANGELOG.md` 中 `v1.1.0` 与 `v1.1.1` 的记录。

## [v1.1.1-minimal-release] — 2027-01-02

### Security / 安全修复

- **本地接口跨站与 DNS 重绑定防护**：同步标准版 `originGuard` 来源校验，拦截陌生网页、`Origin: null` 及陌生 `Host` 对本地 HTTP API 与 WebSocket 的访问，保护 `/api/config` 中的 B 站 `SESSDATA` 与 TikTok API Key；本机、OBS、伴侣扩展、`/api/music/ingest` 网页抓歌脚本及抖音桥接照常放行。

### Changed / 变更

- 更新 `AI_SETUP.md` 与 `llms.txt` 至 `v1.1.1-minimal-release`，明确要求 AI 助手只读取已脱敏的 `GET /api/state`，不要读取 `/api/config` 或 `/api/settings`。

## [v1.1.0-minimal-release] — 2026-12-30

### Changed / 变更

- **控制台 UI v3 重设计**：与标准版同步升级中性暗灰工具面板，1440px 满宽对齐、去掉按钮装饰 emoji、优化开关间距确保首屏完整露出高级选项。
- **全离线字体与 CSS 统一**：内置 Geist、霞鹜文楷、Nunito 等离线字体，无外部字体请求。
- 默认打分模式兜底同步为「边播边打分」（`during-song`），仍可按需切回。

### Added / 新增

- **六大边界状态兜底**：0 票不显示 `0.0`、超长歌名仅溢出时慢速跑马灯、高频弹幕 250ms 批处理防抖、断连柔和暖黄提示与控制台「重新检测」、以及「亮场兜底」开关。

### Fixed / 修复

- 同步核心修复：同曲重播自动合并累计票数与均分、0 票轮次短暂中断/退出 45 秒内续接不误开空白新轮次。
- 完整画布默认安全边距调整为 `32px`。

### Unchanged / 保持不变

- 继续坚持无排行榜、无重特效的底部轻巧陪伴定位。

## [v1.0.0-minimal-release] — 2026-12-30

### Changed / 变更

- **极简版正式发布（v1.0.0-minimal-release）**：精简说明文档，补齐 Issue 反馈模板、`SECURITY.md`、`CONTRIBUTING.md` 与自动生成的 `SHA256SUMS.txt` 校验文件。
- 默认黑胶封面统一换成「经典黑曜」，通过静态路径 `/assets/vinyl-default.png` 加载，避免大体积 Base64 进 WebSocket 广播。
- 默认打分规则改为**严格独立数字**：只有整条弹幕是 `1`–`10` 的数字才算打分，句子中夹带的数字不再计入。
- SongRate Companion 浏览器扩展升级到 **v0.3.0**，新增 B 站已登录网页直播间弹幕（真实 UID，不读取 Cookie），并修复 B 站 / TikTok 首页无刷新跳转进直播间不自动激活的问题。

### Added / 新增

- **切歌防串分冷却**：新歌开始后默认前 5 秒不收打分（可设 0–15 秒，0 = 关闭）。
- **跨来源重复弹幕防护**：内置连接与 Companion 扩展同时收到同一条弹幕时只算一次。

### Fixed / 修复

- 修复直接双击 `SongRate-Minimal.exe` 不自动打开控制台的问题。
- 修复便携包缺少版本号导致检查更新永久误报的问题，并兼容旧极简版（`v0.2.0-minimal-demo`）接收正式版更新提示。
- 暂停歌曲不再丢失投票；切歌或歌曲结束时，已有投票的轮次正常结算。
- 稳定性加固：`settings.json` 写入异常保护、SMTC 轮询防重入锁、优雅退出、`Cache-Control: no-store`、`.bat` 启用 `chcp 65001`、气泡队列上限（8 条）与长时直播 `seenVotes` 清理。

### Unchanged / 保持不变

- 继续保持克制：只保留播放进度与实时评分之间的轻量互变和闪动，没有排行榜，不加高分提醒或复杂特效。

## [v0.2.0-minimal-demo] — 2026-12-30

### Added

- 内置使用说明、配置导出 / 导入、歌单 CSV 导出、检查更新、运行日志导出。
- SongRate Companion 浏览器扩展 v0.2.0。
- 无封面时统一黑胶唱片图；待机状态不显示演示数据。

## [v0.1.0-minimal-demo] — 2026-12-29

### Added

- 极简版首次发布：单一挂件在播放进度与实时评分之间平滑互变，无排行榜，直播间链接单框自动识别，单屏控制台。

[v1.0.0-minimal-release]: https://github.com/badsong520/SongRate/compare/v0.2.0-minimal-demo...v1.0.0-minimal-release
[v0.2.0-minimal-demo]: https://github.com/badsong520/SongRate/releases/tag/v0.2.0-minimal-demo
[v0.1.0-minimal-demo]: https://github.com/badsong520/SongRate/releases/tag/v0.1.0-minimal-demo
