# 参与贡献 / Contributing

感谢你愿意帮助 SongRate！反馈问题、提出建议、改进文档或提交代码都可以。

## 反馈问题 / Reporting bugs

1. 先在 [Issues](https://github.com/badsong520/SongRate/issues) 搜索是否已有相同问题。
2. 使用「问题反馈 / Bug report」模板，写明**标准版还是极简版**、版本号、系统和直播平台。
3. 附上导出的运行日志：控制台 →「使用说明」→「导出运行日志」（`songrate-runtime.log`）。日志可能含观众昵称和弹幕，请先检查；不要上传 SESSDATA、API Key、Cookie 或密码。

## 功能建议 / Feature requests

使用「功能建议 / Feature request」模板。请注意两个版本的定位：

- **标准版**：完整的观众打分系统，面向听歌打分、音乐表演打分和「万物皆可打分」直播。
- **极简版**：游戏和闲聊直播里克制、不打扰画面的陪衬挂件，不加排行榜、高分提醒或复杂特效。

## 开发 / Development

需要 Node.js 20+。

```bash
git clone -b main https://github.com/badsong520/SongRate.git
cd SongRate
npm install
npm run build
npm test
npm start
```

- `main` 分支是标准版，`minimal` 分支是极简版。修复通用问题时，请说明是否两个分支都需要。
- 提交前请运行 `npm run typecheck` 和 `npm test`。
- 界面改动请保持简洁、干净、有层次，颜色和动效不要过于鲜艳或高频。
- 不要提交 `data/` 目录、日志或任何密钥。
- 用户可见的文案请同时提供中文和英文。

## 文档 / Docs

README 有 `README.md`（中文）、`README.zh-CN.md` 和 `README.en.md`，修改时请同步。

## 许可证 / License

提交贡献即表示你同意以 [MIT 许可证](LICENSE) 发布你的贡献。
