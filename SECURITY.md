# 安全政策 / Security Policy

## 支持的版本 / Supported versions

安全修复只针对最新的标准版和极简版正式发布。请先升级到 [Releases](https://github.com/badsong520/SongRate/releases) 中的最新版本再报告。

## 报告安全问题 / Reporting a vulnerability

**请不要在公开 Issue 中报告安全或隐私问题。**

- 首选：在仓库的 **Security** 页面使用 **Report a vulnerability**（私密漏洞报告）。如果该按钮没有出现，说明维护者尚未开启此功能。
- 或者：通过维护者 [果冻殿下 (@badsong520)](https://github.com/badsong520) 的 GitHub 主页上公开的联系方式私下联系。

报告时请说明版本、版本类型（标准版 / 极简版）、复现步骤和影响。请勿附上真实的 SESSDATA、API Key、Cookie 或密码。

Please do **not** open a public issue for security or privacy problems. Use GitHub private vulnerability reporting on the Security tab if available, or contact the maintainer privately.

## SongRate 如何处理数据 / How SongRate handles data

- **只在本机运行**：SongRate 默认只监听 `127.0.0.1:8787`，控制台和叠加层都在你自己的电脑上。
- **本地保存**：设置、排行榜、歌词缓存和运行日志保存在程序文件夹的 `data/` 目录。
- **不收集账号凭据**：Twitch 使用匿名只读连接。B 站 SESSDATA 和 TikTok API Key 是可选项，只保存在本机设置中；控制台接口返回时会打码，导出配置时会去掉。
- **Companion 扩展**只使用 `storage` 权限和访问本机 SongRate 及所列网站的权限，不读取浏览器 Cookie，只把数据转发到 `127.0.0.1`。
- **运行日志**记录连接状态、评分事件，以及观众昵称和弹幕内容，不记录 Cookie、密码、SESSDATA 或 API Key。日志导出接口只接受本机控制台的同源请求。分享日志前请检查其中的观众信息。
- **对外请求**：连接直播平台读取弹幕、从 LRCLIB 获取歌词、向 GitHub 检查更新时会访问这些服务。

## 下载安全 / Download safety

- 只从 [本仓库的 Releases](https://github.com/badsong520/SongRate/releases) 下载。
- Windows 程序目前没有代码签名，SmartScreen 可能提示「Windows 已保护你的电脑」。
- 可用 `Get-FileHash <文件> -Algorithm SHA256` 与 Release 附件 `SHA256SUMS.txt` 核对。
