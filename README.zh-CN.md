# SongRate 极简版（Minimal Edition）

![Release v1.1.2-minimal-release](https://img.shields.io/badge/Release-v1.1.2--minimal--release-brightgreen)
![License: MIT](https://img.shields.io/badge/License-MIT-blue)
![Windows x64](https://img.shields.io/badge/Windows-x64%20portable-informational)

[English](README.en.md) · [更新日志](CHANGELOG.md) · [标准版（完整功能）](https://github.com/badsong520/SongRate) · [下载](https://github.com/badsong520/SongRate/releases)

给游戏和闲聊直播用的轻量 OBS 评歌挂件。画面底部只有一个小挂件，在正在播放和实时评分之间切换。没有排行榜。MIT 开源。

<p align="center">
  <img src="docs/preview-minimal-overlay.png" alt="SongRate 极简版挂件空闲状态" width="960">
</p>
<p align="center"><sub>挂件空闲状态：歌名和歌词为「无」，进度 `0:00 / 0:00`。</sub></p>

<p align="center">
  <img src="docs/preview-minimal-dashboard.png" alt="SongRate 极简版控制台" width="960">
</p>
<p align="center"><sub>极简版控制台。</sub></p>

> **Windows 免安装**：下载 `SongRate-Minimal-win-x64.zip`，解压后运行 `Start-SongRate-Minimal.bat`。不用安装 Node.js。程序没有代码签名，第一次运行可能弹出 SmartScreen。确认来自本仓库 Releases 后，点「更多信息」→「仍要运行」。可用 `Get-FileHash .\SongRate-Minimal-win-x64.zip -Algorithm SHA256` 对照附件 `SHA256SUMS.txt`。

需要排行榜、多卡片排版或更多样式时，用 [标准版（`main` 分支）](https://github.com/badsong520/SongRate)。

## 快速开始（Windows 免安装）

1. 在 [Releases](https://github.com/badsong520/SongRate/releases) 下载 **`SongRate-Minimal-win-x64.zip`**，右键**全部解压缩**到任意文件夹。
2. 双击 **`Start-SongRate-Minimal.bat`**（或直接双击 `SongRate-Minimal.exe`，无需安装 Node.js），最小化黑色窗口即可。
3. 浏览器自动打开控制台 [`http://127.0.0.1:8787/dashboard`](http://127.0.0.1:8787/dashboard)：粘贴任意直播间链接（B 站 / 抖音 / Twitch / TikTok）点击连接。
4. 在 OBS 添加浏览器源：地址填 **`http://127.0.0.1:8787/overlay`**，尺寸 `1920 × 1080`。

> 需要歌单排行榜、多卡片排版或更多样式自定义？请使用 [**SongRate 标准版（`main` 分支）**](https://github.com/badsong520/SongRate)。

## 实用说明

- **观众怎么打分**：默认识别整条弹幕为 `1`–`10` 的纯数字（可开 `.5` 小数，也可切为 `#8` / `8分` 前缀模式），句子里夹带的数字不会误判。新歌开始默认有 5 秒防串分冷却（可调 0–15 秒）。
- **音乐来源**：支持 Windows 系统媒体（SMTC）、Now Playing、网页音乐（配合扩展）或手动填歌；未播歌时安静显示「经典黑曜」黑胶与 `0:00 / 0:00`。
- **浏览器扩展（Companion v0.3.0）**：在 Chrome / Edge 扩展管理页开启开发者模式，加载程序目录下的 `extension\` 文件夹，即可推送 **B 站（真实 UID，不读 Cookie）、抖音、TikTok** 网页弹幕并同步网页音乐歌词。详见 [extension/README.md](extension/README.md)。
- **Windows 安全提示与校验**：程序未做商业代码签名，若 SmartScreen 弹窗，确认来自官方 Releases 后点「更多信息 → 仍要运行」。可用 `Get-FileHash .\SongRate-Minimal-win-x64.zip -Algorithm SHA256` 对照附件 `SHA256SUMS.txt` 校验。
- **遇到问题**：在控制台使用说明里点击「导出运行日志」，将 `songrate-runtime.log` 附到 [GitHub Issues](https://github.com/badsong520/SongRate/issues/new/choose)（不含 Cookie / 密码 / API Key，但可能含观众昵称与弹幕，上传前请自查）。

## 从源码运行 / AI 配置

需要 Node.js 20+：`npm install && npm run build && npm start`（打包 Windows 版：`npm run build:win`）。
AI 自动配置说明见 [AI_SETUP.md](AI_SETUP.md) 与 [llms.txt](llms.txt)。

## 许可证

[MIT](LICENSE) · 第三方说明见 [NOTICE](NOTICE)。

## 作者 / Credits

1. **果冻殿下** (`@badsong520`)
2. **歪比**（测试者 / Tester）
3. **Grok Bot**
4. **编程助手（Grok Build）**
5. **视觉设计**
