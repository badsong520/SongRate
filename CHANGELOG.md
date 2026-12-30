# 更新日志 / Changelog

本文件记录 SongRate 标准版（`main`）的重要变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。
极简版（`minimal` 分支）的记录见该分支的 CHANGELOG.md。

This file records notable changes to SongRate Standard Edition (`main`), following Keep a Changelog.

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
