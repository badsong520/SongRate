/**
 * Builds a ready-to-paste Tampermonkey / Violentmonkey userscript that reads the
 * currently playing track from QQ Music Web (y.qq.com) and NetEase Cloud Music Web
 * (music.163.com) and POSTs a heartbeat to SongRate's POST /api/music/ingest every 3 s.
 *
 * This module is shared (bundled for the browser too), so it must stay free of Node imports.
 */

export const WEB_BRIDGE_INTERVAL_MS = 3000;

function normalizeOrigin(serverOrigin: string): string {
  const raw = (serverOrigin || "").trim().replace(/\/+$/, "");
  if (/^https?:\/\/[^\s"'<>]+$/i.test(raw)) return raw;
  return "http://127.0.0.1:3210";
}

export function buildWebBridgeUserscript(serverOrigin: string): string {
  const origin = normalizeOrigin(serverOrigin);
  const endpoint = `${origin}/api/music/ingest`;
  const host = (() => {
    try {
      return new URL(origin).hostname;
    } catch {
      return "127.0.0.1";
    }
  })();

  return `// ==UserScript==
// @name         SongRate Web Music Bridge
// @namespace    https://github.com/badsong520/SongRate
// @version      0.2.0
// @description  Sends the song currently playing on QQ Music Web / NetEase Cloud Music Web to the local SongRate overlay.
// @match        *://y.qq.com/*
// @match        *://*.y.qq.com/*
// @match        *://music.163.com/*
// @match        *://*.music.163.com/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @connect      ${host}
// @connect      127.0.0.1
// @connect      localhost
// ==/UserScript==

(function () {
  "use strict";

  var ENDPOINT = ${JSON.stringify(endpoint)};
  var INTERVAL_MS = ${WEB_BRIDGE_INTERVAL_MS};
  var host = location.hostname;
  var SOURCE = /(^|\\.)y\\.qq\\.com$/.test(host) ? "qq-web" : /(^|\\.)music\\.163\\.com$/.test(host) ? "netease-web" : "web";

  function text(el) {
    return el && el.textContent ? el.textContent.replace(/\\s+/g, " ").trim() : "";
  }

  function firstText(selectors) {
    for (var i = 0; i < selectors.length; i++) {
      var nodes = document.querySelectorAll(selectors[i]);
      for (var j = 0; j < nodes.length; j++) {
        var t = text(nodes[j]);
        if (t) return t;
      }
    }
    return "";
  }

  function firstAttr(selectors, attr) {
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (!el) continue;
      var v = el.getAttribute(attr) || el.getAttribute("title") || "";
      if (v && v.trim()) return v.trim();
    }
    return "";
  }

  function firstSrc(selectors) {
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (el && el.src && /^https?:|^\\/\\//.test(el.src)) return el.src;
    }
    return "";
  }

  // "01:23" / "1:02:03" -> milliseconds
  function clockToMs(value) {
    var m = /^(\\d{1,2}):(\\d{2})(?::(\\d{2}))?$/.exec((value || "").trim());
    if (!m) return null;
    var h = m[3] ? Number(m[1]) : 0;
    var min = m[3] ? Number(m[2]) : Number(m[1]);
    var sec = m[3] ? Number(m[3]) : Number(m[2]);
    return ((h * 60 + min) * 60 + sec) * 1000;
  }

  function readClockPair(selector) {
    var t = firstText([selector]);
    var parts = t.split("/");
    if (parts.length < 2) return { positionMs: null, durationMs: null };
    return { positionMs: clockToMs(parts[0]), durationMs: clockToMs(parts[1]) };
  }

  function mediaElement() {
    var list = document.querySelectorAll("audio, video");
    var fallback = null;
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (!el.paused && !el.ended) return el;
      if (!fallback && isFinite(el.duration) && el.duration > 0) fallback = el;
    }
    return fallback;
  }

  function readQq() {
    var title = firstText([
      ".player_music__info .player_music__name a",
      ".player_music__name",
      ".mod_player .song_name",
      ".player .song_name"
    ]) || firstAttr([".player_music__name a", ".player_music__name"], "title");
    var artist = firstText([
      ".player_music__info .player_music__author",
      ".player_music__author",
      ".mod_player .singer_name"
    ]);
    var coverUrl = firstSrc([".player_music__cover img", ".mod_player .player_cover img"]);
    var clock = readClockPair(".player_music__time");
    return { title: title, artist: artist, album: "", coverUrl: coverUrl, clock: clock };
  }

  function readNetease() {
    var title = firstText([".m-playbar .words .name", ".m-playbar .name"]) ||
      firstAttr([".m-playbar .words .name", ".m-playbar .name"], "title");
    var artist = firstText([".m-playbar .words .by a", ".m-playbar .by"]) ||
      firstAttr([".m-playbar .words .by"], "title");
    var coverUrl = firstSrc([".m-playbar .head img", ".m-playbar img"]);
    var clock = readClockPair(".m-playbar .time");
    return { title: title, artist: artist, album: "", coverUrl: coverUrl, clock: clock };
  }

  function readTrack() {
    var info = SOURCE === "qq-web" ? readQq() : SOURCE === "netease-web" ? readNetease() : { title: "", artist: "", album: "", coverUrl: "", clock: {} };
    var session = navigator.mediaSession && navigator.mediaSession.metadata;
    if (!info.title && session && session.title) {
      info.title = session.title;
      info.artist = info.artist || session.artist || "";
      info.album = session.album || "";
      if (!info.coverUrl && session.artwork && session.artwork.length) info.coverUrl = session.artwork[session.artwork.length - 1].src || "";
    } else if (session && session.album) {
      info.album = session.album;
    }
    if (!info.title) return null;

    var media = mediaElement();
    var positionMs = null;
    var durationMs = null;
    var state = "playing";
    if (media) {
      if (isFinite(media.currentTime)) positionMs = Math.round(media.currentTime * 1000);
      if (isFinite(media.duration) && media.duration > 0) durationMs = Math.round(media.duration * 1000);
      state = media.paused || media.ended ? "paused" : "playing";
    }
    if (positionMs === null && info.clock && info.clock.positionMs !== null && info.clock.positionMs !== undefined) positionMs = info.clock.positionMs;
    if (durationMs === null && info.clock && info.clock.durationMs) durationMs = info.clock.durationMs;
    if (!media && navigator.mediaSession && navigator.mediaSession.playbackState === "paused") state = "paused";

    var payload = { title: info.title, artist: info.artist || "", state: state, source: SOURCE };
    if (info.album) payload.album = info.album;
    if (info.coverUrl) payload.coverUrl = info.coverUrl;
    if (positionMs !== null) payload.positionMs = positionMs;
    if (durationMs !== null) payload.durationMs = durationMs;
    return payload;
  }

  function post(payload) {
    var body = JSON.stringify(payload);
    var gm = typeof GM_xmlhttpRequest === "function"
      ? GM_xmlhttpRequest
      : (typeof GM !== "undefined" && GM && typeof GM.xmlHttpRequest === "function" ? GM.xmlHttpRequest : null);
    try {
      if (gm) {
        gm({
          method: "POST",
          url: ENDPOINT,
          headers: { "Content-Type": "application/json" },
          data: body,
          timeout: 2500,
          onload: function () {},
          onerror: function () {},
          ontimeout: function () {}
        });
        return;
      }
      if (typeof fetch === "function") {
        fetch(ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: body,
          mode: "cors",
          keepalive: true
        }).catch(function () {});
      }
    } catch (e) {
      // SongRate closed or unreachable: stay silent.
    }
  }

  function tick() {
    try {
      var payload = readTrack();
      if (payload) post(payload);
    } catch (e) {
      // Never disturb the music site.
    }
  }

  tick();
  setInterval(tick, INTERVAL_MS);
})();
`;
}
