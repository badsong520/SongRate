const { app, BrowserWindow, shell } = require("electron");
const path = require("node:path");

process.env.SONGRATE_AUTOSTART = "1";
process.env.SONGRATE_HOST = process.env.SONGRATE_HOST || "127.0.0.1";

async function boot() {
  await import(path.join(__dirname, "../dist/server/index.js"));
  const port = process.env.SONGRATE_PORT || "8787";
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    backgroundColor: "#090b11",
    autoHideMenuBar: true,
    webPreferences: {
      sandbox: true,
    },
  });
  await win.loadURL(`http://127.0.0.1:${port}/dashboard`);
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
}

app.whenReady().then(() => {
  void boot();
});

app.on("window-all-closed", () => {
  app.quit();
});
