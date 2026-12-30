/* Web music player sync content script. */
(function () {
  "use strict";

  var X = globalThis.SongRateExtractors;
  if (!X) return;

  var platform = X.detectMusicPlatform(location.hostname, location.pathname);
  if (!platform) return;

  var enabled = false;
  var timer = null;
  var gate = X.createMusicPushGate();
  var lyricTracker = X.createLyricTracker();

  function tick() {
    if (!enabled) return;
    var snapshot = null;
    try {
      snapshot = X.extractWebMusic(document, { platform: platform, lyricTracker: lyricTracker });
    } catch (e) {
      snapshot = null;
    }
    if (!snapshot) return;
    if (!gate.shouldPush(snapshot, Date.now())) return;
    try {
      chrome.runtime.sendMessage({ type: "songrate:music", payload: snapshot }).catch(function () {});
    } catch (e) {}
  }

  function start() {
    if (enabled && timer) return;
    enabled = true;
    gate.reset();
    tick();
    timer = setInterval(tick, 500);
  }

  function stop() {
    enabled = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    gate.reset();
  }

  function apply(nextEnabled) {
    if (nextEnabled) start();
    else stop();
  }

  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    if (!msg || msg.type !== "SONGRATE_DIAGNOSE") return false;
    var report;
    try {
      report = X.diagnosePage(document, { location: location, enabled: enabled });
    } catch (e) {
      report = { ok: false, supported: true, kind: "error", platform: platform, error: "读取当前页面失败，请刷新页面后重试" };
    }
    try { report.topFrame = window === window.top; } catch (e) { report.topFrame = false; }
    if (msg.collect && msg.requestId) {
      try {
        chrome.runtime.sendMessage({ type: "songrate:diagnostic-report", requestId: msg.requestId, report: report }).catch(function () {});
      } catch (e) {}
    }
    sendResponse(report);
    return false;
  });

  chrome.storage.local.get({ musicEnabled: true }, function (stored) {
    apply(stored.musicEnabled !== false);
  });

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== "local" || !changes.musicEnabled) return;
    apply(changes.musicEnabled.newValue !== false);
  });

  window.addEventListener("pagehide", function () {
    stop();
  });
})();
