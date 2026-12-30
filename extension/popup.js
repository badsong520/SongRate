(function () {
  "use strict";

  var pill = document.getElementById("pill");
  var portInput = document.getElementById("port");
  var chatToggle = document.getElementById("chatEnabled");
  var musicToggle = document.getElementById("musicEnabled");
  var song = document.getElementById("song");
  var chatCount = document.getElementById("chatCount");
  var consoleLink = document.getElementById("consoleLink");
  var timer = null;

  function normalizePort(value) {
    var n = parseInt(String(value == null ? "" : value).trim(), 10);
    if (!Number.isInteger(n) || n < 1 || n > 65535) return 8787;
    return n;
  }

  function setConsole(port) {
    consoleLink.href = "http://127.0.0.1:" + normalizePort(port) + "/dashboard";
  }

  function renderSong(lastSong) {
    if (!lastSong || !lastSong.title) {
      song.textContent = "暂无歌曲";
      return;
    }
    var artist = lastSong.artist ? " · " + lastSong.artist : "";
    var paused = lastSong.state === "paused" ? "（已暂停）" : "";
    song.textContent = lastSong.title + artist + paused;
    song.title = song.textContent;
  }

  function refresh() {
    if (!chrome.runtime || !chrome.runtime.sendMessage) return;
    chrome.runtime.sendMessage({ type: "songrate:health" }).then(function (res) {
      if (!res) return;
      var connected = !!res.connected;
      pill.textContent = connected ? "已连接本地 SongRate" : "未检测到 SongRate";
      pill.className = "pill " + (connected ? "on" : "off");
      chatCount.textContent = String(res.chatPushed || 0);
      renderSong(res.lastSong);
      if (res.dashboardUrl) consoleLink.href = res.dashboardUrl;
    }).catch(function () {
      pill.textContent = "未检测到 SongRate";
      pill.className = "pill off";
    });
  }

  function load() {
    chrome.storage.local.get({ port: 8787, chatEnabled: true, musicEnabled: true }, function (stored) {
      var port = normalizePort(stored.port);
      portInput.value = String(port);
      chatToggle.checked = stored.chatEnabled !== false;
      musicToggle.checked = stored.musicEnabled !== false;
      setConsole(port);
      refresh();
    });
  }

  portInput.addEventListener("change", function () {
    var port = normalizePort(portInput.value);
    portInput.value = String(port);
    setConsole(port);
    chrome.storage.local.set({ port: port }, refresh);
  });

  chatToggle.addEventListener("change", function () {
    chrome.storage.local.set({ chatEnabled: chatToggle.checked });
  });

  musicToggle.addEventListener("change", function () {
    chrome.storage.local.set({ musicEnabled: musicToggle.checked });
  });


  var diagnoseButton = document.getElementById("diagnoseButton");
  var diagnosticBox = document.getElementById("diagnosticBox");
  var UNSUPPORTED_HINT = "当前标签页不在支持列表，请切到B 站 / 抖音 / TikTok 直播间或网页音乐页再测";
  var diagnosticSequence = 0;

  function addDiagnostic(parent, tag, text, className) {
    var el = document.createElement(tag);
    el.textContent = text == null ? "" : String(text);
    if (className) el.className = className;
    parent.appendChild(el);
    return el;
  }

  function diagnosticRow(label, value, code) {
    var row = addDiagnostic(diagnosticBox, "div", "", "diagnostic-row");
    addDiagnostic(row, "span", label, "k");
    addDiagnostic(row, code ? "code" : "span", value, code ? "diagnostic-code" : "diagnostic-value");
  }

  function timeText(ms) {
    if (typeof ms !== "number" || !isFinite(ms)) return "--:--";
    var total = Math.max(0, Math.floor(ms / 1000));
    var min = Math.floor(total / 60);
    var sec = total % 60;
    return String(min).padStart(2, "0") + ":" + String(sec).padStart(2, "0");
  }

  function showDiagnostic() {
    diagnosticBox.hidden = false;
    diagnoseButton.setAttribute("aria-expanded", "true");
  }

  function renderDiagnostic(report) {
    diagnosticBox.textContent = "";
    showDiagnostic();
    if (!report || !report.supported) {
      diagnosticRow("当前页面", "非支持页面");
      addDiagnostic(diagnosticBox, "p", UNSUPPORTED_HINT, "diagnostic-hint");
      return;
    }
    if (report.kind === "error") {
      addDiagnostic(diagnosticBox, "p", report.error || "读取当前页面失败，请刷新页面后重试", "diagnostic-hint");
      return;
    }
    diagnosticRow("当前页面", report.platformLabel || "非支持页面");
    if (report.kind === "chat") {
      diagnosticRow("弹幕容器", report.selector || "未命中弹幕容器", true);
      var messages = Array.isArray(report.messages) ? report.messages.slice(-5) : [];
      addDiagnostic(diagnosticBox, "div", "最近识别到的弹幕", "diagnostic-heading");
      if (!messages.length) {
        addDiagnostic(diagnosticBox, "p", report.selector && report.selector !== "未命中弹幕容器"
          ? "已找到弹幕容器，暂时还没有聊天弹幕。"
          : "没有识别到弹幕，请确认直播已开始，或刷新直播间页面后再试。", "diagnostic-hint");
      } else {
        var list = addDiagnostic(diagnosticBox, "ol", "", "diagnostic-messages");
        messages.forEach(function (item) {
          var li = addDiagnostic(list, "li", "");
          addDiagnostic(li, "span", String(item.username || "") + "：", "diagnostic-user");
          addDiagnostic(li, "span", String(item.message || ""));
        });
      }
    } else if (report.kind === "music") {
      if (report.track) {
        var track = report.track;
        diagnosticRow("当前歌曲", track.title + (track.artist ? " · " + track.artist : ""));
        var states = { playing: "播放中", paused: "已暂停", stopped: "已停止" };
        diagnosticRow("播放状态", (states[track.state] || "未知") + " " + timeText(track.positionMs) +
          (typeof track.durationMs === "number" ? " / " + timeText(track.durationMs) : ""));
      } else {
        addDiagnostic(diagnosticBox, "p", report.ad ? "正在播放广告，广告结束后再检测。" : "暂未识别到歌曲，请先在网页上播放音乐。", "diagnostic-hint");
      }
      var lyrics = report.lyrics || {};
      var lyricLabels = {
        synced: "已读取带时间轴的歌词（" + (lyrics.count || 0) + " 行）",
        current: "已读取当前高亮歌词",
        plain: "仅有无时间轴的歌词，由 SongRate 继续匹配同步歌词",
        none: "未读取到网页歌词，由 SongRate 继续匹配歌词"
      };
      diagnosticRow("歌词状态", lyricLabels[lyrics.status] || lyricLabels.none);
      if (lyrics.selector) diagnosticRow("歌词位置", lyrics.selector, true);
      if (lyrics.currentLine) diagnosticRow("当前歌词", lyrics.currentLine);
      if (lyrics.nextLine) diagnosticRow(lyrics.status === "plain" ? "歌词预览" : "下一句", lyrics.nextLine);
    }
    if (report.captureInactive) {
      addDiagnostic(diagnosticBox, "p", "页面已切换到直播间，请刷新此页面以开始推送弹幕。", "diagnostic-hint");
    } else if (report.enabled === false) {
      addDiagnostic(diagnosticBox, "p", report.kind === "chat"
        ? "弹幕直推已关闭，当前检测结果不会发送到 SongRate。"
        : "网页音乐同步已关闭，当前检测结果不会发送到 SongRate。", "diagnostic-hint");
    }
  }

  function reportScore(report) {
    if (!report || typeof report !== "object") return -1;
    if (!report.supported) return 0;
    if (report.kind === "error") return 1;
    var score = 10 + (report.topFrame ? 1 : 0);
    if (report.kind === "chat") {
      if (report.selector && report.selector !== "未命中弹幕容器") score += 10;
      score += Array.isArray(report.messages) ? report.messages.length : 0;
    } else if (report.kind === "music") {
      if (report.track) {
        score += 20;
        if (report.track.state === "playing") score += 5;
      }
      if (report.lyrics && report.lyrics.status && report.lyrics.status !== "none") {
        score += report.lyrics.status === "synced" ? 4 : 2;
      }
    }
    return score;
  }

  function bestReport(reports) {
    var best = null;
    reports.forEach(function (report) {
      if (reportScore(report) > reportScore(best)) best = report;
    });
    if (best && best.kind === "music" && best.track && (!best.lyrics || best.lyrics.status === "none")) {
      var same = reports.find(function (r) {
        return r && r.kind === "music" && r.platform === best.platform &&
          r.track && r.track.title === best.track.title &&
          r.lyrics && r.lyrics.status && r.lyrics.status !== "none";
      });
      if (same) best = Object.assign({}, best, { lyrics: same.lyrics });
    }
    return best;
  }

  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var timeout = setTimeout(function () { reject(new Error("timeout")); }, ms);
      Promise.resolve(promise).then(function (value) {
        clearTimeout(timeout);
        resolve(value);
      }, function (error) {
        clearTimeout(timeout);
        reject(error);
      });
    });
  }

  async function diagnoseCurrentTab() {
    if (diagnoseButton.disabled) return;
    diagnoseButton.disabled = true;
    diagnoseButton.textContent = "正在检测…";
    diagnosticBox.textContent = "";
    addDiagnostic(diagnosticBox, "p", "正在读取当前页面…", "diagnostic-hint");
    showDiagnostic();
    var requestId = String(Date.now()) + "-" + String(++diagnosticSequence) + "-" + Math.random().toString(36).slice(2);
    try {
      var tabs = await withTimeout(chrome.tabs.query({ active: true, currentWindow: true }), 2500);
      var tab = tabs && tabs[0];
      if (!tab || typeof tab.id !== "number") {
        renderDiagnostic(null);
        return;
      }
      if (tab.url) {
        var url = new URL(tab.url);
        var supported = false;
        if (url.protocol === "https:") {
          var host = url.hostname.toLowerCase();
          supported = ["live.bilibili.com", "live.douyin.com", "www.tiktok.com", "tiktok.com", "music.163.com", "y.qq.com",
            "www.youtube.com", "youtube.com", "music.youtube.com", "open.spotify.com"].indexOf(host) !== -1 ||
            (host === "www.bilibili.com" && url.pathname.indexOf("/video/") === 0);
        }
        if (!supported) {
          renderDiagnostic(null);
          return;
        }
      }
      var direct = await withTimeout(chrome.tabs.sendMessage(tab.id, {
        type: "SONGRATE_DIAGNOSE",
        collect: true,
        requestId: requestId
      }), 2500);
      var reports = direct ? [direct] : [];
      try {
        await new Promise(function (resolve) { setTimeout(resolve, 60); });
        var collected = await withTimeout(chrome.runtime.sendMessage({
          type: "songrate:diagnostic-collect",
          requestId: requestId,
          tabId: tab.id
        }), 700);
        if (collected && Array.isArray(collected.reports)) reports = reports.concat(collected.reports);
      } catch (e) {
        // The direct response is sufficient if the background collector is unavailable.
      }
      renderDiagnostic(bestReport(reports));
    } catch (e) {
      renderDiagnostic(null);
    } finally {
      diagnoseButton.disabled = false;
      diagnoseButton.textContent = "检测当前页面";
    }
  }

  diagnoseButton.addEventListener("click", diagnoseCurrentTab);

  document.addEventListener("DOMContentLoaded", load);
  timer = setInterval(refresh, 2000);
  window.addEventListener("unload", function () {
    if (timer) clearInterval(timer);
  });
})();
