/* SongRate Companion background service worker. */
importScripts("lib/forwarder.js");

const DEFAULTS = {
  port: 8787,
  chatEnabled: true,
  musicEnabled: true
};

async function readSettings() {
  const stored = await chrome.storage.local.get(DEFAULTS);
  return {
    port: SongRateForwarder.normalizePort(stored.port),
    chatEnabled: stored.chatEnabled !== false,
    musicEnabled: stored.musicEnabled !== false
  };
}

async function readSession() {
  try {
    return await chrome.storage.session.get({ chatPushed: 0, lastSong: null });
  } catch (e) {
    return { chatPushed: 0, lastSong: null };
  }
}

async function writeSession(patch) {
  try {
    await chrome.storage.session.set(patch);
  } catch (e) {
    // Session storage can be unavailable; popup then shows idle.
  }
}

const diagnosticCollections = new Map();

function collectDiagnostic(msg, sender) {
  const requestId = String(msg.requestId || "");
  if (!requestId || requestId.length > 100) return { ok: false };
  const now = Date.now();
  for (const [key, value] of diagnosticCollections) {
    if (now - value.at > 10000) diagnosticCollections.delete(key);
  }
  if (msg.type === "songrate:diagnostic-report") {
    if (!sender || !sender.tab || typeof sender.tab.id !== "number" || !msg.report) return { ok: false };
    let entry = diagnosticCollections.get(requestId);
    if (!entry) {
      if (diagnosticCollections.size >= 20) diagnosticCollections.delete(diagnosticCollections.keys().next().value);
      entry = { at: now, tabId: sender.tab.id, reports: [] };
      diagnosticCollections.set(requestId, entry);
    }
    if (entry.tabId !== sender.tab.id) return { ok: false };
    if (entry.reports.length < 30) entry.reports.push(msg.report);
    return { ok: true };
  }
  const entry = diagnosticCollections.get(requestId);
  diagnosticCollections.delete(requestId);
  return { ok: true, reports: entry && entry.tabId === msg.tabId ? entry.reports : [] };
}

async function handleMessage(msg) {
  const settings = await readSettings();
  const type = msg && msg.type;

  if (type === "songrate:health") {
    const health = await SongRateForwarder.checkHealth(fetch, settings.port);
    const session = await readSession();
    return {
      ok: true,
      connected: health.ok,
      version: health.version,
      port: settings.port,
      chatEnabled: settings.chatEnabled,
      musicEnabled: settings.musicEnabled,
      chatPushed: session.chatPushed || 0,
      lastSong: session.lastSong || null,
      dashboardUrl: SongRateForwarder.dashboardUrl(settings.port)
    };
  }

  if (type === "songrate:chat") {
    if (!settings.chatEnabled) return { ok: false, skipped: true };
    const result = await SongRateForwarder.forwardChat(fetch, settings.port, msg.payload);
    if (result.ok) {
      const session = await readSession();
      await writeSession({ chatPushed: (session.chatPushed || 0) + 1 });
    }
    return result;
  }

  if (type === "songrate:music") {
    if (!settings.musicEnabled) return { ok: false, skipped: true };
    const result = await SongRateForwarder.forwardMusic(fetch, settings.port, msg.payload);
    if (result.ok && msg.payload && msg.payload.title) {
      await writeSession({
        lastSong: {
          title: String(msg.payload.title).slice(0, 300),
          artist: String(msg.payload.artist || "").slice(0, 300),
          state: String(msg.payload.state || "playing"),
          source: String(msg.payload.source || "web").slice(0, 60),
          at: Date.now()
        }
      });
    }
    return result;
  }

  return { ok: false, error: "unknown message" };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && (msg.type === "songrate:diagnostic-report" || msg.type === "songrate:diagnostic-collect")) {
    sendResponse(collectDiagnostic(msg, sender));
    return false;
  }
  handleMessage(msg).then(sendResponse).catch((error) => {
    sendResponse({ ok: false, error: String(error && error.message ? error.message : error) });
  });
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(DEFAULTS).then((stored) => {
    chrome.storage.local.set({
      port: SongRateForwarder.normalizePort(stored.port),
      chatEnabled: stored.chatEnabled !== false,
      musicEnabled: stored.musicEnabled !== false
    });
  });
});
