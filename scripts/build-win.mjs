#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "release", "SongRate-Minimal-win-x64");
const zipPath = join(root, "release", "SongRate-Minimal-win-x64.zip");
const bun = process.env.BUN_BIN || "bun";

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
  "--target=bun-windows-x64",
  "--outfile",
  join(outDir, "SongRate-Minimal.exe"),
  join(root, "dist", "server", "index.js"),
]);

cpSync(join(root, "dist", "web"), join(outDir, "dist", "web"), { recursive: true });
cpSync(join(root, "AI_SETUP.md"), join(outDir, "AI_SETUP.md"));
cpSync(join(root, "llms.txt"), join(outDir, "llms.txt"));
cpSync(join(root, "LICENSE"), join(outDir, "LICENSE"));
if (existsSync(join(root, "extension"))) {
  cpSync(join(root, "extension"), join(outDir, "extension"), { recursive: true });
}
writeFileSync(
  join(outDir, "Start-SongRate-Minimal.bat"),
  [
    "@echo off",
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
    "SongRate Minimal Edition Windows x64 portable — Demo 2 测试版 v0.2.0-minimal-demo",
    "",
    "1. Double-click Start-SongRate-Minimal.bat or SongRate-Minimal.exe",
    "2. Open http://127.0.0.1:8787/dashboard",
    "3. Paste ANY live room URL (Bilibili / Douyin / Twitch / TikTok) and click Connect",
    "4. Add http://127.0.0.1:8787/overlay as an OBS Browser Source (1920x1080)",
    "",
    "Optional Chrome/Edge companion extension (Douyin/TikTok live chat & web music sync): load the extension\\ folder in chrome://extensions (Developer mode -> Load unpacked).",
    "AI self-operation guide: see AI_SETUP.md and llms.txt in this folder.",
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
