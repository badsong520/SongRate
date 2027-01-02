# 更新日志 / Changelog

本文件记录 SongRate 标准版（`main`）的重要变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。
极简版（`minimal` 分支）的记录见该分支的 CHANGELOG.md。

This file records notable changes to SongRate Standard Edition (`main`), following Keep a Changelog.

## [v1.2.0] — 2027-01-02

### Added & Changed / 新增与改进

- **控制台界面全面升级（v8.1）**：重构本地控制台视觉体系，采用四层暗色纵深面板、双层倒角边与严格同心圆角，引入真实 `@radix-ui/themes` 与 `lucide-react` 组件；内置离线 `Inter`、`Noto Sans SC`、`JetBrains Mono` 可变字体（400/500/600 真实字重，无需联网或回退系统默认字体）；顶栏状态精简为单颗就绪胶囊，同步统一更多设置抽屉、使用说明与连接直播间弹窗、暗玻璃 Toast 提示，并补齐分段控件与主按钮的阻尼微动效以及 `1280×720` 与窄屏自适应布局。
- **预览体验与细节打磨**：优化空闲「正在播放」预览卡片最小宽度与内边距以完整展示时间与标题，更新月夜剪影预览背景图，统一顶栏中文状态提示与预览底栏操作按钮间距及禁用态可读性。

- **Dashboard UI overhaul (v8.1)**: rebuilt the local dashboard with four-layer dark depth, double-bevel edges, strict concentric radii, real `@radix-ui/themes` and `lucide-react` components, and bundled offline variable fonts (`Inter`, `Noto Sans SC`, `JetBrains Mono`); streamlined the top status bar into a compact readiness pill, unified the More Settings drawer, Help & Connect modals, and dark-glass Toasts, and added damped micro-interactions plus responsive layout for `1280×720` and narrow viewports.
- **Preview polish**: expanded the idle Now Playing preview card spacing to prevent text clipping, refreshed the moonlit preview backdrop, and refined Chinese status labels, preview footer spacing, and disabled-button contrast.

## [v1.1.3] — 2027-01-02

### Fixed / 修复

- **切歌后结果卡展示期间继续收新歌分数**：在「边播边打分」（`during-song`）模式下，切到新歌后立即在后台开启新歌的实时评分轮次（原有 5 秒防串分冷却仍然生效），画面继续展示上一首的结果卡；结果卡到期或被跳过后，切换到新歌已经累计的分数和票数。此前这段展示期间（默认 30 秒）新歌开头的打分不会被计入。
- **畸形 JSON 请求不再返回堆栈**：新增 Express 统一错误处理。无法解析的 JSON 请求返回 `400 {"ok":false,"error":"Invalid JSON"}`，响应中不再包含错误堆栈或本机文件路径。

### Changed / 变更

- **运行日志补充观众与切歌记录**：全平台的 `rating.vote` 以及 `chat.duplicate` 现在记录 `userId` 与 `username`；切歌时单独写入 `playback.track_change` 事件，便于排查丢票和重复计票。

- **Keep collecting the next song's scores while the previous result card is shown**: in rate-while-playing mode (`during-song`), switching tracks now opens the new song's live rating round in the background immediately (the existing 5-second track-switch cooldown still applies), while the overlay keeps showing the previous song's result card. When that card expires or is skipped, the overlay switches to the score and vote count already collected for the new song. Previously, scores sent for the new song during this display period (30 seconds by default) were not counted.
- **Malformed JSON no longer returns a stack trace**: a shared Express error handler now answers unparseable JSON with `400 {"ok":false,"error":"Invalid JSON"}`, without a stack trace or local file paths.

- **Runtime logs now include viewer and track-change details**: `rating.vote` on every platform, and `chat.duplicate`, now record `userId` and `username`. Track changes are written as a separate `playback.track_change` event, which makes missing or duplicate votes easier to trace.

## [v1.1.2] — 2027-01-02

### Fixed / 修复

- **分数范围与去重模式校验**：`mergeSettings` 现在只接受有限数字的 `minScore` / `maxScore`，取整后分别限制在 `0`–`99` 与 `1`–`100`，并保证 `minScore < maxScore`；非法值（如 `"x"`、`100000`、`minScore >= maxScore`）回退到原有有效范围或默认 `1`–`10`。`dedupeMode` 仅接受 `latest` / `first`。`PUT /api/settings`、`PUT /api/config` 与 `POST /api/settings/import` 均经过同一校验。
- **损坏配置与榜单先备份**：`settings.json` 或 `leaderboard.json` 存在但无法解析时，先复制为 `.bak`（若已有 `.bak` 则写入带时间戳的 `.corrupt-<timestamp>.bak`），再回退默认值，避免下次保存静默覆盖 `SESSDATA`、房间号或历史榜单；同时写入 `console.warn` 与运行时日志，日志不包含文件原文。

### Changed / 变更

- CI 在 `ubuntu-latest` 与 `windows-latest` 上运行，并增加 `npm run typecheck`。
- 升级开发依赖（vitest、vite、electron、electron-builder 等）。
- 按模块拆分控制台 `DashboardApp.tsx`，界面与交互保持不变。
- 补齐 `CHANGELOG.md` 中 `v1.1.0` 与 `v1.1.1` 的记录。
- 标准版 README（中文、`README.zh-CN.md` 与英文）待机状态说明改为描述未播放音乐时挂件的显示内容。

## [v1.1.1] — 2027-01-02

### Security / 安全修复

- **本地接口跨站与 DNS 重绑定防护**：新增 `originGuard` 中间件与 WebSocket `upgrade` 来源校验，拦截陌生网页、`Origin: null` 及陌生 `Host` 对本地 HTTP API 与 WebSocket 的访问（返回 `403` 或直接断开），防止浏览其他网页时被读取 `/api/config` 中的 B 站 `SESSDATA` / TikTok API Key 或被篡改设置、清空榜单。
- 本机控制台、OBS 浏览器源、`chrome-extension://` 伴侣扩展、`/api/music/ingest` 网页抓歌脚本及抖音桥接保持正常放行。

### Changed / 变更

- 更新 `AI_SETUP.md` 与 `llms.txt` 至 `v1.1.1`，明确要求 AI 助手只读取已脱敏的 `GET /api/state`，不要读取含密钥的 `/api/config` 或 `/api/settings`。

## [v1.1.0] — 2026-12-30

### Changed / 变更

- **默认打分时机改为「边播边打分」（`during-song`）**：开箱即可在播放歌曲期间实时收分，仍可在控制台切回「播完打分」（`after-song`）。
- **控制台 UI v3 重设计**：采用中性暗灰层级与高对比主按钮，清理冗余渐变与装饰，精简右侧分段控件为单行并统一开关控件；在右侧主面板底部与「更多设置」抽屉同步提供「亮场兜底」开关。
- **全离线字体与 CSS 统一**：统一两版字体与样式方案，内置 Geist、霞鹜文楷、Nunito、Shippori Mincho、JetBrains Mono 离线字体。

### Added / 新增

- **本场榜单 v1**：升级标准版场内实时排行榜卡片样式与排版。
- **六大边界状态兜底**：0 票不显示 `0.0`、超长歌名仅在溢出时触发慢速跑马灯、高频弹幕 250ms 批处理防抖、断连柔和暖黄提示与控制台「立即重试 / 重新检测」、以及「亮场兜底」开关。

### Fixed / 修复

- **重复播放同曲自动合并计分**：同一首歌再次播放时自动合并累计票数并重新计算均分，不再出现重复榜单行。
- **0 票轮次防误开空白新轮次**：无投票轮次因短暂中断或退出消失后保留 45 秒，在相近进度恢复时续接原轮次。
- 修复标准版榜单已结算条目因 `voterCount` 字段漏读导致分数显示为 `—` 的问题。
- 修复 1080p 安全区体检发现的 3 处问题：排行榜预留高度自适应防切底、清理未打包回退字体引用、完整画布默认安全边距调整为 `32px`，并清除空闲态左侧孤立竖条把手。

## [v1.0.0] — 2026-12-30

### Changed / 变更

- **正式版发布（v1.0.0）**：完善中英文文档、Issue 反馈模板、`SECURITY.md`、`CONTRIBUTING.md`，并在每次发布自动生成 `SHA256SUMS.txt` 校验文件。
- 默认黑胶封面换成「经典黑曜」，通过静态路径 `/assets/vinyl-default.png` 加载，不再经 WebSocket 反复传输 412 KB Base64。
- 默认打分规则改为**严格独立数字**：只有整条弹幕是 `1`–`10` 的数字（含 `8.5`、全角数字）才算打分；句子中夹带的数字不再计入。`#8`、`8分`、`评分8` 等写法在「带标记才算」模式下生效。
- SongRate Companion 浏览器扩展升级到 **v0.3.0**，新增 B 站已登录网页直播间弹幕（读取真实 UID，不读取 Cookie），支持 B 站 / TikTok 首页无刷新跳转进直播间自动激活，并继续支持抖音、TikTok 弹幕与网页音乐歌词同步。

### Added / 新增

- **切歌防串分冷却**：边播边评时，新歌开始后默认前 5 秒不收打分（可设 0–15 秒，0 = 关闭）；手动发起评分不受影响。
- **跨来源重复弹幕防护**：同时使用内置连接和 Companion 扩展时，2 秒内重复弹幕只算一次；B 站匿名与实名 UID 副本自动合并到实名 UID，不重复计票。

### Fixed / 修复

- 暂停歌曲不再丢失投票；切歌或歌曲结束时，已有投票的评分轮次按当时分数正常结算。
- 修复便携包缺少 `package.json` 与构建版本号导致检查更新永久误报的问题，以及标准版与极简版交叉提示更新的问题。
- 稳定性加固：`settings.json` 写入异常保护、SMTC 轮询防重入锁、`SIGINT`/`SIGTERM` 优雅退出、`/overlay` 与 `/dashboard` 添加 `Cache-Control: no-store`、`.bat` 启用 `chcp 65001` 避免中文乱码、WebSocket 假活重连与错误监听。

## [v0.3.0-demo] — 2026-12-30

### Added

- 控制台「检查更新」，对比 GitHub Releases（含预发布）。
- 配置导出 / 导入（`songrate-settings.json`，导出时去掉 B 站 SESSDATA 和 TikTok API Key）。
- 导出歌单评分 CSV（UTF-8 BOM）。
- 内置中英双语「使用说明」与首次打开引导；运行日志 `data/logs/songrate-runtime.log` 与导出。
- SongRate Companion 浏览器扩展 v0.2.0（抖音 / TikTok 弹幕、网页音乐同步）。

### Changed

- 切换直播间 / 平台时先断开其他平台连接，丢弃旧连接的迟到弹幕。
- OBS 小画布（如 `520×180`、`600×200`）自动缩小并保持在画面内。
- 无封面时统一显示黑胶唱片图。

### Fixed

- 正式模式下不再出现演示曲。

## [v0.2.0-demo] — 2026-12-29

### Added

- 播歌中随时评分（`during-song`）与播完后评分（`after-song`）。
- 极简单线评分：款式 A 纯净浮光线、款式 B 玻璃微胶囊，指示器可选白点或小火箭。
- 自动从 LRCLIB 获取同步歌词并本地缓存。
- 网页播放器抓歌脚本；3 秒开播自检与运行日志。
- 排行榜持久化到 `data/leaderboard.json`。

### Fixed

- 哔哩哔哩 `DANMU_MSG:*` 命令识别、鉴权与弹幕服务器轮换重连。

## [v0.1.0-demo] — 2026-12-29

### Added

- 首次开源 Demo：Twitch / 哔哩哔哩 / TikTok / 抖音弹幕打分，OBS 透明叠加层，Windows 便携包，MIT 许可证。

[v1.0.0]: https://github.com/badsong520/SongRate/compare/v0.3.0-demo...v1.0.0
[v0.3.0-demo]: https://github.com/badsong520/SongRate/releases/tag/v0.3.0-demo
[v0.2.0-demo]: https://github.com/badsong520/SongRate/releases/tag/v0.2.0-demo
[v0.1.0-demo]: https://github.com/badsong520/SongRate/releases/tag/v0.1.0-demo
