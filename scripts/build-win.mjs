#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "release", "SongRate-win-x64");
const zipPath = join(root, "release", "SongRate-win-x64.zip");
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
  join(outDir, "SongRate.exe"),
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
  join(outDir, "Start-SongRate.bat"),
  [
    "@echo off",
    "echo SongRate 正在运行，请最小化此窗口，关闭它将停止插件 / SongRate is running — minimize this window (closing it stops the plugin).",
    "cd /d \"%~dp0\"",
    "set \"SONGRATE_PACKAGED=1\"",
    "set \"SONGRATE_OPEN=1\"",
    "echo SongRate dashboard: http://127.0.0.1:8787/dashboard",
    "echo SongRate overlay:   http://127.0.0.1:8787/overlay",
    "\"%~dp0SongRate.exe\"",
    "if errorlevel 1 pause",
    "",
  ].join("\r\n"),
);
writeFileSync(
  join(outDir, "README.txt"),
  [
    "SongRate Windows x64 portable — Demo 测试版 / Demo Preview v0.3.0-demo",
    "",
    "This is an early Demo preview for testing and community feedback.",
    "Windows 11 double-click launch, SmartScreen, real player capture, and long OBS sessions still need verification.",
    "",
    "1. Double-click Start-SongRate.bat or SongRate.exe",
    "2. Open http://127.0.0.1:8787/dashboard",
    "3. Add http://127.0.0.1:8787/overlay as an OBS Browser Source",
    "",
    "No Node.js install is required.",
    "Keep dist\\web next to SongRate.exe so the dashboard, overlay, preview backdrops, and Inter fonts can load.",
    "Keep this window open while streaming. Minimize it if needed; closing it stops the plugin.",
    "Optional Chrome/Edge companion extension (Douyin/TikTok live chat & web music sync): load the extension\\ folder in chrome://extensions (Developer mode -> Load unpacked).",
    "",
  ].join("\r\n"),
);

rmSync(zipPath, { force: true });
const zip = spawnSync("zip", ["-r", "-q", zipPath, "SongRate-win-x64"], {
  cwd: join(root, "release"),
  stdio: "inherit",
});
if (zip.status !== 0) {
  throw new Error("zip failed");
}

console.log(`Wrote ${zipPath}`);
