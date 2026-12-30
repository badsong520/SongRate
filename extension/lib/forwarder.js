/**
 * Local SongRate forwarding helpers. No remote hosts are contacted.
 */
(function (root) {
  "use strict";

  var DEFAULT_PORT = 8787;
  var ALLOWED_PATHS = {
    "/api/chat/ingest": true,
    "/api/music/ingest": true,
    "/api/health": true
  };

  function normalizePort(value) {
    var n = typeof value === "number" ? value : parseInt(String(value == null ? "" : value).trim(), 10);
    if (!Number.isInteger(n) || n < 1 || n > 65535) return DEFAULT_PORT;
    return n;
  }

  function localUrl(port, path) {
    if (!ALLOWED_PATHS[path]) throw new Error("Unsupported local path");
    return "http://127.0.0.1:" + normalizePort(port) + path;
  }

  function dashboardUrl(port) {
    return "http://127.0.0.1:" + normalizePort(port) + "/dashboard";
  }

  async function requestLocal(fetchImpl, port, path, options) {
    var opts = options || {};
    var url = localUrl(port, path);
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = null;
    if (controller) {
      timer = setTimeout(function () { controller.abort(); }, opts.timeoutMs || 2500);
    }
    try {
      var init = {
        method: opts.method || "GET",
        headers: opts.body ? { "Content-Type": "application/json" } : undefined,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: controller ? controller.signal : undefined
      };
      var res = await fetchImpl(url, init);
      var data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      return { ok: !!res.ok, status: res.status, data: data, url: url };
    } catch (error) {
      return { ok: false, status: 0, error: String(error && error.message ? error.message : error), url: url };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function sanitizeChat(payload) {
    if (!payload || typeof payload !== "object") return null;
    var message = String(payload.message || "").trim();
    if (!message) return null;
    var username = String(payload.username || "").trim() || "viewer";
    var userId = String(payload.userId || username).trim() || username;
    var platform = payload.platform === "tiktok" || payload.platform === "douyin" || payload.platform === "bilibili" ? payload.platform : "";
    if (!platform) return null;
    return {
      platform: platform,
      userId: userId.slice(0, 120),
      username: username.slice(0, 120),
      message: message.slice(0, 500),
      timestamp: typeof payload.timestamp === "number" ? payload.timestamp : Date.now()
    };
  }

  function sanitizeMusic(payload) {
    if (!payload || typeof payload !== "object") return null;
    var title = String(payload.title || "").trim();
    if (!title) return null;
    var out = {
      title: title.slice(0, 300),
      artist: String(payload.artist || "").trim().slice(0, 300),
      state: String(payload.state || "playing"),
      source: String(payload.source || "web").slice(0, 60)
    };
    if (payload.album) out.album = String(payload.album).slice(0, 300);
    if (payload.coverUrl) out.coverUrl = String(payload.coverUrl).slice(0, 2048);
    if (typeof payload.positionMs === "number" && isFinite(payload.positionMs)) out.positionMs = Math.max(0, Math.round(payload.positionMs));
    if (typeof payload.durationMs === "number" && isFinite(payload.durationMs)) out.durationMs = Math.max(0, Math.round(payload.durationMs));
    if (typeof payload.lyricsLrc === "string" && payload.lyricsLrc.trim()) {
      var lyricLines = payload.lyricsLrc.split(String.fromCharCode(10));
      var keptLyrics = [];
      var lyricChars = 0;
      var lyricBytes = 0;
      var encoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
      for (var li = 0; li < lyricLines.length; li++) {
        var lyricLine = lyricLines[li].trim();
        if (!lyricLine) continue;
        var lyricSize = encoder ? encoder.encode(lyricLine).length : lyricLine.length * 3;
        if (lyricChars + lyricLine.length + 1 > 200000 || lyricBytes + lyricSize + 1 > 700000) break;
        keptLyrics.push(lyricLine);
        lyricChars += lyricLine.length + 1;
        lyricBytes += lyricSize + 1;
      }
      if (keptLyrics.length) out.lyricsLrc = keptLyrics.join(String.fromCharCode(10));
    }
    return out;
  }

  async function forwardChat(fetchImpl, port, payload) {
    var body = sanitizeChat(payload);
    if (!body) return { ok: false, status: 400, error: "invalid chat" };
    return requestLocal(fetchImpl, port, "/api/chat/ingest", { method: "POST", body: body });
  }

  async function forwardMusic(fetchImpl, port, payload) {
    var body = sanitizeMusic(payload);
    if (!body) return { ok: false, status: 400, error: "invalid music" };
    return requestLocal(fetchImpl, port, "/api/music/ingest", { method: "POST", body: body });
  }

  async function checkHealth(fetchImpl, port) {
    var result = await requestLocal(fetchImpl, port, "/api/health", { method: "GET" });
    var data = result.data || {};
    var healthy = result.ok && data && data.ok === true && (data.name === "songrate" || typeof data.version === "string");
    return {
      ok: !!healthy,
      status: result.status,
      version: data && data.version ? String(data.version) : "",
      url: result.url
    };
  }

  var api = {
    DEFAULT_PORT: DEFAULT_PORT,
    normalizePort: normalizePort,
    localUrl: localUrl,
    dashboardUrl: dashboardUrl,
    sanitizeChat: sanitizeChat,
    sanitizeMusic: sanitizeMusic,
    forwardChat: forwardChat,
    forwardMusic: forwardMusic,
    checkHealth: checkHealth
  };

  root.SongRateForwarder = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
