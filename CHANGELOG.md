# 更新日志 / Changelog — 极简版 Minimal Edition

本文件记录 SongRate 极简版（`minimal` 分支）的重要变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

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
