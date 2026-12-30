#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "release", "SongRate-Minimal-win-x64");
const zipPath = join(root, "release", "SongRate-Minimal-win-x64.zip");
const bun = process.env.BUN_BIN || "bun";
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

function run(command, args, extraEnv = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, ...extraEnv },
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed`);
  }
}

if (!existsSync(join(root, "dist", "server", "index.js")) || !existsSync(join(root, "dist", "web", "index.html"))) {
  run("npm", ["run", "build"]);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

run(bun, [
  "build",
  "--compile",
  // Keep the optional AGPL-3.0 tiktok-live-connector out of the MIT Windows executable.
  "--external",
  "tiktok-live-connector",
  "--define",
  `__SONGRATE_BUILD_VERSION__=${JSON.stringify(pkg.version)}`,
  "--target=bun-windows-x64",
  "--outfile",
  join(outDir, "SongRate-Minimal.exe"),
  join(root, "dist", "server", "index.js"),
]);

cpSync(join(root, "dist", "web"), join(outDir, "dist", "web"), { recursive: true });
cpSync(join(root, "AI_SETUP.md"), join(outDir, "AI_SETUP.md"));
cpSync(join(root, "llms.txt"), join(outDir, "llms.txt"));
cpSync(join(root, "LICENSE"), join(outDir, "LICENSE"));
writeFileSync(
  join(outDir, "package.json"),
  JSON.stringify({ name: pkg.name, version: pkg.version }, null, 2) + "\n",
);
if (existsSync(join(root, "extension"))) {
  cpSync(join(root, "extension"), join(outDir, "extension"), { recursive: true });
}
writeFileSync(
  join(outDir, "Start-SongRate-Minimal.bat"),
  [
    "@echo off",
    "chcp 65001 >nul",
    "echo SongRate 极简版正在运行，请最小化此窗口，关闭它将停止插件 / SongRate Minimal Edition is running — minimize this window.",
    'cd /d "%~dp0"',
    'set "SONGRATE_PACKAGED=1"',
    'set "SONGRATE_OPEN=1"',
    "echo Dashboard: http://127.0.0.1:8787/dashboard",
    "echo Overlay:   http://127.0.0.1:8787/overlay",
    '"%~dp0SongRate-Minimal.exe"',
    "if errorlevel 1 pause",
    "",
  ].join("\r\n"),
);
writeFileSync(
  join(outDir, "README.txt"),
  [
    "SongRate 极简版 v1.0.0-minimal-release — Windows x64 免安装包 / Minimal Edition portable",
    "",
    "1. 双击 Start-SongRate-Minimal.bat 或 SongRate-Minimal.exe",
    "2. 打开控制台 http://127.0.0.1:8787/dashboard ，粘贴任意直播间链接（B 站 / 抖音 / Twitch / TikTok）并连接",
    "3. 在 OBS 添加浏览器源 http://127.0.0.1:8787/overlay （1920x1080）",
    "",
    "不需要安装 Node.js。",
    "请先把 zip「全部解压缩」再运行，不要在压缩包里直接打开。",
    "直播时请保持黑色窗口开着，可以最小化；关闭它会停止 SongRate。",
    "",
    "可选：SongRate Companion 浏览器扩展 v0.3.0（B 站 / 抖音 / TikTok 网页弹幕，网页音乐与歌词同步）",
    "在 chrome://extensions 或 edge://extensions 打开「开发者模式」，点「加载已解压的扩展程序」，选择 extension\\ 文件夹。",
    "",
    "遇到问题：控制台使用说明 →「导出运行日志」，把 songrate-runtime.log 附到",
    "https://github.com/badsong520/SongRate/issues",
    "日志不含 Cookie、密码、SESSDATA 或 API Key，但可能含观众昵称和弹幕，分享前请检查。",
    "",
    "Windows 提示「Windows 已保护你的电脑」：程序未签名。确认从官方 Releases 下载后，点「更多信息」→「仍要运行」。",
    "校验文件：Get-FileHash SongRate-Minimal-win-x64.zip -Algorithm SHA256 ，与 Release 附件 SHA256SUMS.txt 对比。",
    "",
    "AI 自动配置说明：见本文件夹中的 AI_SETUP.md 和 llms.txt。",
    "",
    "作者 / Credits: 1. 果冻殿下 (@badsong520) | 2. 歪比（测试者 / Tester） | 3. Grok Bot | 4. 编程助手（Grok Build） | 5. 视觉设计",
    "完整说明 / Full docs: https://github.com/badsong520/SongRate/tree/minimal",
    "",
  ].join("\r\n"),
);

rmSync(zipPath, { force: true });
const zip = spawnSync("zip", ["-r", "-q", zipPath, "SongRate-Minimal-win-x64"], {
  cwd: join(root, "release"),
  stdio: "inherit",
});
if (zip.status !== 0) {
  throw new Error("zip failed");
}

console.log(`Wrote ${zipPath}`);
